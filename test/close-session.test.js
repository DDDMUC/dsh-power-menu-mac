import { test } from 'node:test'
import assert from 'node:assert/strict'
import { CLOSE_SESSION_HINT, closeSession, idVariants } from '../lib/index.js'

/**
 * 造一个只有 sessions / sessionPersistence 的 ctx，并把调用顺序记下来。
 * 宿主里这两个服务就是这两个名字（log-trim、delete-session 也这么取）。
 */
function makeCtx(options = {}) {
  const order = options.order ?? []
  const live = options.live ?? {}
  const records = options.records ?? {}
  const open = options.open ?? (async () => ({ close: async () => {} }))
  const retirements = options.retirements ?? new Map()
  const ctx = {
    get(name) {
      if (name === 'sessions') {
        return {
          get: (id) => live[id],
          flush: async (session) => { order.push(`flush:${session.id}`) },
          store: { get: (id) => records[id] },
        }
      }
      if (name === 'sessionPersistence') return { open, retirements }
      return undefined
    },
  }
  return { ctx, order }
}

const detacher = (order) => ({ detach() { order.push('detach') } })

test('idVariants：两种拼写都给，原样在前', () => {
  assert.deepEqual(idVariants('session-abc'), ['session-abc', 'abc'])
  assert.deepEqual(idVariants('abc'), ['abc', 'session-abc'])
})

test('顺序是 flush → detach → 等 retirement → 探测，探针句柄要关掉', async () => {
  const order = []
  let resolveRetirement
  const retirements = new Map([['session-abc', new Promise((resolve) => { resolveRetirement = resolve })]])
  const { ctx } = makeCtx({
    order,
    live: { 'session-abc': { id: 'session-abc' } },
    records: { 'session-abc': detacher(order) },
    retirements,
    open: async () => {
      order.push('open')
      return { close: async () => { order.push('close') } }
    },
  })
  const pending = closeSession(ctx, 'session-abc')
  await new Promise((resolve) => setTimeout(resolve, 20))
  assert.deepEqual(order, ['flush:session-abc', 'detach'], 'retirement 没结束就不该探测')
  resolveRetirement()
  const result = await pending
  assert.deepEqual(order, ['flush:session-abc', 'detach', 'open', 'close'])
  assert.equal(result.closed, true)
  assert.equal(result.flushed, true)
  assert.equal(result.detached, true)
  assert.equal(result.attempts, 1)
  assert.equal(result.retirement, 'settled')
})

test('只有带前缀的拼写在内存里，也能关掉', async () => {
  const order = []
  const { ctx } = makeCtx({
    order,
    live: { 'session-abc': { id: 'session-abc' } },
    records: { 'session-abc': detacher(order) },
  })
  const result = await closeSession(ctx, 'abc')
  assert.equal(result.closed, true)
  assert.deepEqual(result.variants, ['session-abc'])
  assert.deepEqual(order, ['flush:session-abc', 'detach'])
})

test('租约还在时按间隔重试，拿到写所有权才算成功', async () => {
  let attempts = 0
  const order = []
  const { ctx } = makeCtx({
    order,
    live: { abc: { id: 'abc' } },
    records: { abc: detacher(order) },
    open: async () => {
      attempts += 1
      if (attempts <= 2) throw new Error('session is held by another writer')
      return { close: async () => { order.push('close') } }
    },
  })
  const result = await closeSession(ctx, 'abc', { delayMs: 1 })
  assert.equal(result.closed, true)
  assert.equal(result.attempts, 3)
})

test('不是「被占用」的报错立刻失败，不白等', async () => {
  let attempts = 0
  const { ctx } = makeCtx({
    live: { abc: { id: 'abc' } },
    records: { abc: detacher([]) },
    open: async () => {
      attempts += 1
      throw new Error('ENOENT: no such file or directory')
    },
  })
  const result = await closeSession(ctx, 'abc', { delayMs: 1, retries: 5 })
  assert.equal(result.closed, false)
  assert.equal(result.attempts, 1)
  assert.equal(attempts, 2, '两种拼写各试一次')
  assert.match(result.detail, /不是占用/)
})

test('一直占着就报失败，并说清试了几次', async () => {
  const { ctx } = makeCtx({
    live: { abc: { id: 'abc' } },
    records: { abc: detacher([]) },
    open: async () => { throw new Error('session is held by another writer') },
  })
  const result = await closeSession(ctx, 'abc', { delayMs: 1, retries: 3 })
  assert.equal(result.closed, false)
  assert.equal(result.attempts, 4)
  assert.match(result.detail, /仍被占用/)
})

test('本来就不在内存里：算成功，且不碰任何服务', async () => {
  const { ctx, order } = makeCtx({})
  const result = await closeSession(ctx, 'abc')
  assert.equal(result.closed, true)
  assert.equal(result.detached, false)
  assert.match(result.detail, /本来就不在内存里/)
  assert.deepEqual(order, [])
})

test('没有 sessions 服务：明确说无法关闭，不假报成功', async () => {
  const result = await closeSession({ get: () => undefined }, 'abc')
  assert.equal(result.closed, true)
  assert.match(result.detail, /没有 sessions 服务/)
})

test('拿不到 detach 的缝就报失败', async () => {
  const { ctx } = makeCtx({ live: { abc: { id: 'abc' } } })
  const result = await closeSession(ctx, 'abc')
  assert.equal(result.closed, false)
  assert.equal(result.flushed, true)
  assert.match(result.detail, /拿不到可释放的记录/)
})

test('提示文案不赌「侧栏那行在不在」，只保证文件没动、会话还在', () => {
  assert.match(CLOSE_SESSION_HINT, /写锁/)
  assert.match(CLOSE_SESSION_HINT, /重新打开/)
  // 别再说「那一行会消失」：既自相矛盾（消失了没法点开），也没依据。
  assert.doesNotMatch(CLOSE_SESSION_HINT, /消失/)
  assert.match(CLOSE_SESSION_HINT, /文件没动/)
})

test('重启会话：关完直接整页刷新，不依赖任何前端 openSession', async () => {
  // 三次实测的教训（2026-12-13、12-16、12-28）：
  //   - uiWorkspace.openSession 只切视图，不激活 agent → 「会话不可用」；
  //   - disconnect 复位后 openSession，界面能打字但 host 0 条锁，
  //     发消息报「cannot append outside a SessionStore (agent-busy)」。
  // 所以唯一可靠路径是：关完直接刷新，走 DSH 启动时的恢复流程。
  const { readFileSync } = await import('node:fs')
  const client = readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8')
  assert.match(client, /\/api\/dsh-power-menu-mac\/close-session/, '必须先关闭（释放写锁）')
  assert.match(client, /window\.location\.reload\(\)/, '关完必须整页刷新')
  assert.doesNotMatch(client, /openSession\(sessionId\)/, '不能再调 openSession')
  assert.doesNotMatch(client, /querySelector\('textarea'\)/, '不能再靠输入框判断')
})
