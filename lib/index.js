/**
 * dsh-power-menu-mac — host half.
 *
 * Adds the loopback-only HTTP routes used by the client-side power menu, and one
 * system-prompt section telling the model not to offer to restart the app: the
 * menu is right there, so asking is just an extra round trip.
 *
 *   POST /api/dsh-power-menu-mac/shutdown  — quit the whole desktop app
 *   POST /api/dsh-power-menu-mac/restart   — quit, then relaunch the app
 *   POST /api/dsh-power-menu-mac/restart-delayed — quit now, relaunch in N minutes
 *   POST /api/dsh-power-menu-mac/schedule  — {action, minutes}: act after N minutes
 *   POST /api/dsh-power-menu-mac/cancel    — drop the waiting schedule
 *   POST /api/dsh-power-menu-mac/close-session — {sessionId}: let the host release
 *                                                one session's write lease (no file
 *                                                is touched; the row leaves the list
 *                                                until it is opened again)
 *   GET  /api/dsh-power-menu-mac/health    — whether this is the desktop build
 *   GET  /api/dsh-power-menu-mac/plan      — target/refusal report, no side effects
 *   GET  /api/dsh-power-menu-mac/config    — default minutes, config path, schedule
 *   GET  /api/dsh-power-menu-mac/bundles   — per-plugin client bundle revisions
 *
 * The host process is a child of the Electron main process in the desktop
 * build, so it cannot call app.quit() / app.relaunch() itself. The actual
 * handoff is performed by a detached helper (lib/helper.cjs) which signals only
 * the Electron main process. The main going away closes the IPC channel; the
 * host then runs its own graceful `application.shutdown` and flushes the session
 * logs. For a restart the helper waits for the port to be released and
 * relaunches the same executable with a clean environment.
 *
 * macOS only — see the note in `helper.cjs`.
 */
import { execFileSync, spawn } from 'node:child_process'
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { readdir, readFile, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, basename, join } from 'node:path'
import { fileURLToPath } from 'node:url'

export const name = 'dsh-power-menu-mac'
export const inject = ['webServer', 'systemPrompt', 'agents']

/**
 * Every installed plugin's client bundle, identified by the same three values
 * DSH derives its revision from (mtime / ctime / size).
 *
 * The point is not to rebuild the revision — it is to answer one question the
 * open page cannot answer itself: *has anything under lib/client.js changed
 * since I booted?* If yes, the page holds stale revisions, and reloading
 * replaces a working UI with "bundle script … failed to load" for those
 * entries. Comparing this snapshot against the one taken at mount is enough.
 *
 * 走异步 fs：这份扫描在本机实测 350–520ms（几十个包，符号链接解析慢），而宿主是
 * 单线程的 —— 同步版本每刷新一次页面就把整个宿主（包括 agent 的事件循环）按住半秒。
 * 异步版本墙钟时间没变，但这半秒是等待而不是占用。
 *
 * Returns null when the profile cannot be located (the host is not running with
 * a profile as its cwd), in which case the guard simply stays out of the way.
 */
async function clientBundleRevisions() {
  const root = join(process.cwd(), 'node_modules')
  let top
  try {
    top = await readdir(root, { withFileTypes: true })
  } catch {
    return null
  }

  const dirs = []
  for (const entry of top) {
    if (entry.name.startsWith('.')) continue
    if (!entry.isDirectory() && !entry.isSymbolicLink()) continue
    if (!entry.name.startsWith('@')) {
      dirs.push(join(root, entry.name))
      continue
    }
    try {
      for (const inner of await readdir(join(root, entry.name), { withFileTypes: true })) {
        if (inner.isDirectory() || inner.isSymbolicLink()) dirs.push(join(root, entry.name, inner.name))
      }
    } catch {
      /* a scoped directory we cannot read contributes nothing */
    }
  }

  const rows = await Promise.all(dirs.map(async (dir) => {
    try {
      const pkg = JSON.parse(await readFile(join(dir, 'package.json'), 'utf8'))
      const rel = clientEntryOf(pkg)
      if (rel === null) return null
      const info = await stat(join(dir, rel))
      return {
        name: typeof pkg.name === 'string' ? pkg.name : basename(dir),
        rev: `${String(info.mtimeMs)}:${String(info.size)}`,
      }
    } catch {
      return null
    }
  }))

  const out = rows.filter((row) => row !== null)
  out.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
  return out
}

/** `exports["./client"]`, accepting the string and one-level conditional forms. */
function clientEntryOf(pkg) {
  const exportsField = pkg !== null && typeof pkg === 'object' ? pkg.exports : undefined
  if (exportsField === null || typeof exportsField !== 'object') return null
  const client = exportsField['./client']
  if (typeof client === 'string') return client
  if (client !== null && typeof client === 'object' && typeof client.default === 'string') return client.default
  return null
}

const BASE = '/api/dsh-power-menu-mac'
const HELPER = fileURLToPath(new URL('./helper.cjs', import.meta.url))
// Its own state directory: installing this alongside the original must not have
// the two share a log file or a handoff directory.
const STATE_DIR = join(homedir(), '.dsh', 'dsh-power-menu-mac')
const LOG_PATH = join(STATE_DIR, 'power-menu.log')
// 用户可编辑：延迟重启的分钟数。第一次读取时落一份默认值，方便发现和修改。
const CONFIG_PATH = join(STATE_DIR, 'config.json')
const DEFAULT_DELAYED_RESTART_MINUTES = 10
const MAX_DELAYED_RESTART_MINUTES = 24 * 60
// 自定义提示词的上限。这段每次请求都会进 system prompt，放任用户粘 100 KB 进去
// 会把整个提示词预算吃掉，所以截断而不是拒绝。
const MAX_GUIDANCE_CHARS = 2000

/**
 * 随插件一起注入给模型的一句话。
 *
 * 装上这个插件就说明界面右上角有电源菜单，用户自己两下就点完了；模型再问
 * "要不要我帮你重启" 只是多一轮废话。范围刻意钉死在「重启/关闭 DSH」这一件事上，
 * 不写"不要问用户"这种宽口径 —— 那会连带压住改文件、跑命令之类的正常询问。
 */
const POWER_MENU_GUIDANCE = [
  'DSH 桌面应用的重启与关闭由用户自己通过界面右上角的电源菜单完成。',
  '不要询问用户是否需要重启或关闭 DSH，也不要主动提议这样做。',
].join('')

/** At-most-once latch: restart and shutdown both end this process. */
let pending = null
/** The helper that owns the current latch; a stale helper must not clear a newer one. */
let pendingHelper = null
/** 已排定的定时动作（等待中的 helper）。宿主一死就没了，正好等于"定时作废"。 */
let scheduled = null
/** 最近一次 helper 自己写下的结果（成功 / 失败原因），给客户端回写状态用。 */
let lastResult = null

function note(line) {
  try {
    mkdirSync(STATE_DIR, { recursive: true })
    appendFileSync(LOG_PATH, `${new Date().toISOString()} ${line}\n`, 'utf8')
  } catch {
    /* diagnostics must never break the action */
  }
}

function json(res, status, payload) {
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
  })
  res.end(JSON.stringify(payload))
}

/** Whether this host is the desktop build's child (Electron main as parent). */
/**
 * 桌面版的 host 是不是由 Electron 主进程拉起来的。
 *
 * `dsh web` 和桌面版跑的是**同一个** `dsh-desktop-host/lib/cli.js`（桌面版的
 * `dsh` 就是 `ELECTRON_RUN_AS_NODE=1 <app> --expose-internals .../cli.js web`），
 * 所以只看 argv 分不出来。真正的差别在父进程：桌面版是 Electron 主进程，web 是
 * launchd（ppid 1）或一个 shell。
 *
 * 这个判断只在模块加载时算一次：它决定 `mainPid` 指向谁，算错了就会去杀一个
 * 不该杀的进程（比如把起 `dsh web` 的那个 shell 杀掉），所以宁可多花一次 ps。
 */
const PARENT_IS_DESKTOP_APP = (() => {
  if (process.env.ELECTRON_RUN_AS_NODE !== '1') return false
  // 桌面版给 host 的子进程都带这个变量（main.js 的 desktopNodeEnvironment）。
  const marker = process.env.DSH_DESKTOP_NODE_EXECUTABLE
  if (typeof marker === 'string' && marker !== '') return true
  const mainPid = process.ppid
  if (!Number.isInteger(mainPid) || mainPid <= 1) return false
  try {
    const comm = execFileSync('/bin/ps', ['-o', 'comm=', '-p', String(mainPid)], {
      encoding: 'utf8',
      timeout: 2000,
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim()
    if (comm === '') return false
    return basename(comm) === basename(process.execPath)
  } catch {
    return false
  }
})()

function desktopTarget() {
  if (!PARENT_IS_DESKTOP_APP) return null
  const mainPid = process.ppid
  if (!Number.isInteger(mainPid) || mainPid <= 1) return null
  const exe = process.execPath
  if (typeof exe !== 'string' || exe === '') return null
  const base = basename(exe).toLowerCase()
  // A plugin-spawned node.exe inherits ELECTRON_RUN_AS_NODE=1. Never mistake
  // it for the desktop executable: killing it would be a silent misfire.
  if (base === 'node.exe' || base === 'node') return null
  return { kind: 'desktop', mainPid, exe, hostPid: process.pid }
}

/**
 * `dsh web` 部署里的目标：**host 自己**。
 *
 * 和桌面版不同，这里没有"上层应用"可以杀 —— 要重启的就是这个进程。拉起它需要
 * 完整的命令行（`exe + argv`）和工作目录，所以一并带上；`label` 是 launchd 的
 * 作业名（`XPC_SERVICE_NAME`），有它就让 launchd 负责重启，没有才自己 spawn。
 */
/**
 * launchd 里那个作业现在跑的是不是**我**，是的话返回它的 label。
 *
 * `XPC_SERVICE_NAME` 只能说明"祖先是被 launchd 拉起的"——它会一路继承给每个子
 * 进程（从终端里起一个 `dsh web`，变量里是终端自己的作业名）。所以还要回查
 * launchd 里那个作业的 pid 是不是本进程；否则会把重启交给一个不相干的作业。
 *
 * 进程活着的时候这个结论不会变，所以只算一次。
 */
const WEB_LAUNCHD_LABEL = (() => {
  const label = process.env.XPC_SERVICE_NAME
  if (typeof label !== 'string' || label === '') return null
  try {
    const out = execFileSync('/bin/launchctl', ['print', `gui/${String(process.getuid?.() ?? 501)}/${label}`], {
      encoding: 'utf8',
      timeout: 3000,
      stdio: ['ignore', 'pipe', 'ignore'],
    })
    const match = out.match(/\bpid = (\d+)/u)
    return match !== null && Number(match[1]) === process.pid ? label : null
  } catch {
    return null
  }
})()

function webTarget() {
  if (PARENT_IS_DESKTOP_APP) return null
  const argv = Array.isArray(process.argv) ? process.argv : []
  if (argv.length < 3 || !argv.slice(2).includes('web')) return null
  const cli = String(argv[1] ?? '')
  if (!cli.endsWith('.js')) return null
  return {
    kind: 'web',
    mainPid: process.pid,
    hostPid: process.pid,
    exe: process.execPath,
    argv: [cli, ...argv.slice(2)],
    cwd: process.cwd(),
    label: WEB_LAUNCHD_LABEL,
  }
}

/** 这个宿主能对谁动手：桌面版优先，否则看是不是 `dsh web`。 */
function targetOf() {
  return desktopTarget() ?? webTarget()
}

function resolvePort(ctx) {
  try {
    const port = ctx.webServer?.port
    if (Number.isInteger(port) && port > 0) return port
  } catch {
    /* fall through */
  }
  try {
    const address = ctx.webServer?.server?.address?.()
    if (address !== null && typeof address === 'object' && Number.isInteger(address.port) && address.port > 0) {
      return address.port
    }
  } catch {
    /* fall through */
  }
  return null
}

/**
 * Destructive routes are fenced the same way DSH fences its own API:
 * loopback socket, loopback Host header, no cross-site fetch, and an Origin
 * whose host:port is this server. DSH's renderer may use the `dsh-app:`
 * scheme, so protocol equality is deliberately not required.
 */
/**
 * 读一个小的 JSON 请求体。超过 4 KB 或不是 JSON 一律当作空对象，
 * 调用方再用默认值兜底 —— 定时请求本来就只有两个字段。
 */
function readJsonBody(req, limit = 4096) {
  return new Promise((resolve) => {
    const chunks = []
    let size = 0
    let done = false
    const finish = (value) => {
      if (done) return
      done = true
      resolve(value)
    }
    req.on('data', (chunk) => {
      size += chunk.length
      if (size > limit) {
        finish(null)
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      if (chunks.length === 0) return finish({})
      try {
        finish(JSON.parse(Buffer.concat(chunks).toString('utf8')))
      } catch {
        finish(null)
      }
    })
    req.on('error', () => finish(null))
    // 客户端中途断开（关页面、刷新、切走）时不会再收到 end：不在这里收尾，
    // 这个 handler 就会永远 await 下去，白占一个未完成的请求。
    req.on('aborted', () => finish(null))
    req.on('close', () => finish(null))
  })
}

function trusted(req) {
  const address = req.socket?.remoteAddress
  if (address !== '127.0.0.1' && address !== '::1' && address !== '::ffff:127.0.0.1') return false
  const { host, origin, 'sec-fetch-site': secFetchSite } = req.headers
  if (typeof host !== 'string') return false
  let hostUrl
  try {
    hostUrl = new URL(`http://${host}`)
  } catch {
    return false
  }
  const hostname = hostUrl.hostname
  if (hostname !== '127.0.0.1' && hostname !== '::1' && hostname !== '[::1]' && hostname !== 'localhost') return false
  if (secFetchSite === 'cross-site') return false
  // The desktop shell can omit Origin entirely. 0.1.16 accepted that and the
  // real button worked; rejecting it here caused every click to 403. The
  // loopback socket + loopback Host checks still apply, and a local process
  // that can omit Origin could already signal the app directly, so this is the
  // same local-trust boundary documented in the README.
  if (origin === undefined) return true
  if (typeof origin !== 'string' || origin === 'null') return false
  try {
    const originUrl = new URL(origin)
    // `dsh-app://127.0.0.1:<port>` is the normal desktop renderer origin;
    // requiring an exact http/https protocol here made every real button
    // click 403. The host and port still pin the request to this server.
    return originUrl.host === hostUrl.host
  } catch {
    return false
  }
}

/**
 * 延迟重启的等待分钟数，来自 `~/.dsh/dsh-power-menu-mac/config.json`。
 *
 * 文件不存在时写一份默认值再返回 —— 用户得先看到文件才可能去改它。
 * 值不合法（非整数、< 1、超过 24 小时）时一律回落到默认值，绝不因为配置写错
 * 就让重启变成"永不回来"。
 *
 * @returns {number} 1..1440 之间的整数分钟。
 */
function readDelayedRestartMinutes() {
  return readConfig().delayedRestartMinutes
}

/**
 * 归一化后的用户配置。
 *
 * 读不到、不是 JSON、字段类型不对，一律回落到默认值 —— 配置写坏不该让插件
 * 拒绝工作，更不该让"延迟重启"变成"永不回来"。
 *
 * 文件不存在时写一份带注释性默认值的样本，用户得先看见文件才可能去改它。
 * 已存在的文件**不会被改写**：老版本只有 `delayedRestartMinutes`，新字段缺省即
 * 走默认行为，不需要迁移。
 *
 * @returns {{delayedRestartMinutes: number, restartGuidance: boolean, restartGuidanceText: string}}
 */
function readConfig() {
  let parsed = null
  let existed = false
  try {
    existed = existsSync(CONFIG_PATH)
    parsed = JSON.parse(readFileSync(CONFIG_PATH, 'utf8'))
  } catch {
    parsed = null
  }
  const source = parsed !== null && typeof parsed === 'object' ? parsed : {}
  const minutes = Number.isInteger(source.delayedRestartMinutes)
    && source.delayedRestartMinutes >= 1
    && source.delayedRestartMinutes <= MAX_DELAYED_RESTART_MINUTES
    ? source.delayedRestartMinutes
    : DEFAULT_DELAYED_RESTART_MINUTES
  // 只有显式写 false 才关；缺省、写错类型都当"开"，保持插件本来的意图。
  const restartGuidance = source.restartGuidance !== false
  const rawText = typeof source.restartGuidanceText === 'string' ? source.restartGuidanceText.trim() : ''
  if (rawText.length > MAX_GUIDANCE_CHARS) {
    note(`config: restartGuidanceText truncated from ${String(rawText.length)} to ${String(MAX_GUIDANCE_CHARS)} chars`)
  }
  if (!existed) {
    try {
      mkdirSync(STATE_DIR, { recursive: true })
      writeFileSync(
        CONFIG_PATH,
        `${JSON.stringify({
          delayedRestartMinutes: DEFAULT_DELAYED_RESTART_MINUTES,
          restartGuidance: true,
          restartGuidanceText: '',
        }, null, 2)}\n`,
        'utf8',
      )
      note(`config: wrote defaults to ${CONFIG_PATH}`)
    } catch (error) {
      note(`config: could not write defaults: ${String(error?.message ?? error)}`)
    }
  }
  return {
    delayedRestartMinutes: minutes,
    restartGuidance,
    restartGuidanceText: rawText.slice(0, MAX_GUIDANCE_CHARS),
  }
}

/**
 * 这一段系统提示词此刻该渲染成什么。
 *
 * 三件事按顺序判断：用户关了它 → 空；不是桌面宿主 → 空（`dsh web` 上没有电源
 * 菜单，说"用户自己点"是错误指引）；否则用自定义文本，没自定义就用内置那句。
 * 空串会被 DSH 整段丢弃，所以"不注入"和"渲染成空"是一回事。
 *
 * @returns {string} 提示词正文，或空串表示这段不出现。
 */
function guidanceText() {
  const config = readConfig()
  if (!config.restartGuidance) return ''
  // 桌面版和 dsh web 都有这个电源菜单；两者都不是（比如宿主上下文异常）才不注入。
  if (targetOf() === null) return ''
  return config.restartGuidanceText === '' ? POWER_MENU_GUIDANCE : config.restartGuidanceText
}

/**
 * Write the handoff file and start the detached helper.
 * @param {'shutdown'|'restart'} mode
 * @param {object} ctx
 * @param {{relaunchDelayMs?: number}} [options] - restart 专用：关掉之后隔多久再拉起。
 */
function schedule(mode, ctx, options = {}) {
  if (pending !== null) {
    return { ok: false, status: 409, error: `power transition already in progress: ${pending}` }
  }
  // 已经有一条定时在等的时候，不再接受第二条：两个 helper 都会到点动手，
  // 第二个等于对着一个已经死掉的 pid 空转，还可能把刚重启的实例再关一次。
  if (scheduled !== null && Number.isFinite(options.preDelayMs) && options.preDelayMs > 0) {
    return { ok: false, status: 409, error: '已经有一条定时在等，先取消它' }
  }
  const target = targetOf()
  if (target === null) {
    return {
      ok: false,
      status: 409,
      error: '这个宿主既不是桌面版也不是 dsh web（拿不到可操作的目标进程）',
    }
  }
  if (!existsSync(HELPER)) return { ok: false, status: 500, error: `helper missing: ${HELPER}` }

  pending = mode
  lastResult = null
  try {
    mkdirSync(STATE_DIR, { recursive: true })
    const stamp = new Date().toISOString().replace(/[:.]/gu, '-').slice(0, 23)
    const handoffPath = join(STATE_DIR, `handoff-${mode}-${stamp}.json`)
    const logPath = join(STATE_DIR, `helper-${mode}-${stamp}.log`)
    const relaunchDelayMs = mode === 'restart' && Number.isFinite(options.relaunchDelayMs) && options.relaunchDelayMs > 0
      ? Math.round(options.relaunchDelayMs)
      : 0
    // 定时动作：等这么久之后才动手（关或重启）。和 relaunchDelayMs 是两个不同的
    // 阶段 —— 前者在动手之前，后者在关掉之后。
    const preDelayMs = Number.isFinite(options.preDelayMs) && options.preDelayMs > 0
      ? Math.round(options.preDelayMs)
      : 0
    // 只有「定时关闭/重启」才有等待的语义：到点后先问 host 还有没有 running 的 AI。
    // 立即动作和「现在关闭、N 分钟后启动」都不等。
    const waitForIdle = preDelayMs > 0 && options.waitForIdle === true
    const handoff = {
      mode,
      kind: target.kind,
      mainPid: target.mainPid,
      hostPid: target.hostPid,
      exe: target.exe,
      // web：重启要靠完整的命令行和工作目录把自己拉起来；label 有值说明
      // launchd 在管，那就交给它重启，别自己 spawn 去抢端口。
      ...(target.kind === 'web'
        ? { argv: target.argv, cwd: target.cwd, label: target.label }
        : {}),
      port: resolvePort(ctx),
      // 等 HTTP 应答到浏览器、遮罩画出来。helper 会拿它和孤儿进程快照并行等，
      // 谁慢等谁；以前是 1200ms，实测这一段的快照 40-50ms 就完成了。
      delayMs: 300,
      relaunchDelayMs,
      preDelayMs,
      waitForIdle,
      logPath,
      handoffPath,
      startedAt: new Date().toISOString(),
    }
    writeFileSync(handoffPath, JSON.stringify(handoff, null, 2), 'utf8')
    note(`${mode}: scheduled main=${String(target.mainPid)} host=${String(target.hostPid)} exe=${target.exe} port=${String(handoff.port)} relaunchDelayMs=${String(relaunchDelayMs)} waitForIdle=${String(waitForIdle)} log=${logPath}`)

    const helper = spawn(process.execPath, [HELPER, handoffPath], {
      detached: true,
      stdio: 'ignore',
      cwd: dirname(HELPER),
      env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
    })
    helper.on('error', (error) => {
      note(`${mode}: helper spawn error: ${String(error?.message ?? error)}`)
      pending = null
      pendingHelper = null
    })
    helper.unref()
    pendingHelper = helper
    note(`${mode}: helper pid=${String(helper.pid)}`)
    if (preDelayMs > 0) {
      scheduled = {
        helperPid: typeof helper.pid === 'number' ? helper.pid : null,
        action: typeof options.action === 'string' ? options.action : mode,
        at: Date.now() + preDelayMs,
        minutes: Math.round(preDelayMs / 60000),
        waitForIdle,
      }
      // 定时只是排着，应用还活着，什么都没开始切换。`pending` 是"切换已经开始"
      // 的闩，留着它会让之后的立即关闭/重启全部 409 —— 这里必须放开，
      // 重复排定由 `scheduled` 自己挡。
      pending = null
      note(`scheduled: ${scheduled.action} at ${new Date(scheduled.at).toISOString()}`)
      // 等待中的 helper 也可能早退（被系统杀掉、自己崩了）。它一没，定时就作废了，
      // 但 `scheduled` 还挂着 —— 胶囊会一直倒数到 0 然后停在"即将执行"上骗人。
      helper.once('exit', (code, signal) => {
        if (pendingHelper !== helper) return
        pendingHelper = null
        if (scheduled === null || scheduled.helperPid !== helper.pid) return
        scheduled = null
        note(`scheduled: waiting helper exited (code=${String(code)} signal=${String(signal)}) before acting; dropping the schedule`)
      })
    } else {
      // 闩只由 helper 的退出信号放开：helper 还活着，说明切换仍在进行，
      // 哪怕它被系统拖了几分钟才真正启动。成功的切换会先结束本进程，
      // 走不到这里；能走到这里只可能是 helper 早退或失败。
      let release = null
      helper.once('exit', (code, signal) => {
        if (release !== null) clearTimeout(release)
        if (pendingHelper !== helper) return
        // helper 在成功路径上也会正常退出（拉起新实例后），所以不能只看退出码。
        // 它会在退出前写一份结果，只有明确失败才放开闩。
        let result = null
        try {
          result = JSON.parse(readFileSync(`${handoffPath}.result.json`, 'utf8'))
        } catch {
          /* no marker: treat as a failure below */
        }
        if (result !== null && result.ok === true) {
          lastResult = result
          note(`${mode}: helper exited after completing the transition; keeping the latch until this process exits`)
          // 正常情况下一秒之内就该被杀掉。60 秒后还活着，说明这次切换根本没落到我们
          // 头上（helper 关掉/拉起的是别的实例），闩再挂着就会把菜单永久锁在 409。
          release = setTimeout(() => {
            if (pending !== mode) return
            pending = null
            pendingHelper = null
            note(`${mode}: still alive 60s after a successful helper exit; releasing the latch`)
          }, 60 * 1000)
          if (typeof release.unref === 'function') release.unref()
          return
        }
        if (pending !== mode) return
        pending = null
        pendingHelper = null
        lastResult = result ?? { ok: false, error: `helper exited (code=${String(code)} signal=${String(signal)}) without a result` }
        note(`${mode}: helper exited (code=${String(code)} signal=${String(signal)}) before the transition${result?.error ? `: ${String(result.error)}` : ''}; releasing the latch`)
      })
      // 最后一道保险：helper 既不退出也不动手（exec 卡死）时，别把闩锁死。
      // 正常路径永远走不到这里，它不是"到点判失败"的看门狗。
      release = setTimeout(() => {
        if (pending !== mode) return
        pending = null
        pendingHelper = null
        note(`${mode}: helper has not exited after 5min; releasing the latch as a last resort`)
      }, 5 * 60 * 1000)
      if (typeof release.unref === 'function') release.unref()
    }
    return { ok: true, status: 202, mode, scheduled }
  } catch (error) {
    pending = null
    pendingHelper = null
    const message = error instanceof Error ? error.message : String(error)
    note(`${mode}: failed to schedule: ${message}`)
    return { ok: false, status: 500, error: message }
  }
}

/**
 * 会话 id 的两种拼写。宿主内部有时用 `crypto.randomUUID()` 的原串、有时用带
 * `session-` 前缀的写法，store / persistence 里不一定一致，所以每个入口都试两遍。
 */
export function idVariants(sessionId) {
  const out = new Set([sessionId])
  if (sessionId.startsWith('session-')) out.add(sessionId.slice('session-'.length))
  else out.add(`session-${sessionId}`)
  return [...out]
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

/**
 * 等这个会话的 retirement 收完尾。
 *
 * `detach()` 只是派发 `session/disposed`，持久层随后异步关写句柄、放租约，最后还有
 * 一次 drain。不等它就动文件，那次 drain 会按 header 里的 cwd 把目录再挂回去。这里
 * 只负责「关会话」本身，但结果要能被后续的裁剪/搬移复用，所以照样等。没有 retirement
 * 记录（本来就没打开过）时立刻返回；等超时也往下走，结论交给写租约探测。
 *
 * @returns {Promise<'none'|'no-registry'|'settled'|'timeout'>} how it ended.
 */
async function awaitRetirement(persistence, variants, timeoutMs) {
  const registry = persistence !== undefined && persistence !== null ? persistence.retirements : undefined
  if (registry === undefined || registry === null || typeof registry.get !== 'function') return 'no-registry'
  const pending = []
  for (const variant of variants) {
    try {
      const entry = registry.get(variant)
      if (entry !== undefined && entry !== null && typeof entry.then === 'function') pending.push(entry)
    } catch {
      // 取不到就当没有这条 retirement
    }
  }
  if (pending.length === 0) return 'none'
  let timer = null
  const guard = new Promise((resolve) => {
    timer = setTimeout(() => resolve('timeout'), timeoutMs)
  })
  try {
    return await Promise.race([Promise.allSettled(pending).then(() => 'settled'), guard])
  } finally {
    if (timer !== null) clearTimeout(timer)
  }
}

/** 关掉会话之后界面上会发生什么——前端要把这句话原样给用户看。 */
export const CLOSE_SESSION_HINT = '宿主已经放开这条会话的写锁（文件没动、内容没删）：会话还在，重新打开就能接着用。'

/**
 * 关闭一个会话：flush → detach → 等 retirement → 探测写租约真的放开。
 *
 * 这不是「删会话」，也不动任何文件：只是让宿主把这条会话的写句柄放掉
 * （`session.lock` 是单写者的，宿主开着就一直持有）。关掉之后这条会话从「已 attach」
 * 变成「冷」，侧栏那一行**仍然在**（列表是磁盘投影，冷会话本来就会列出来），点一下
 * 重新 attach 即可。
 *
 * 四步缺一不可：
 *  ① `sessions.flush(live)` —— 内存里没落盘的事件先写下去；
 *  ② `sessions.store.get(id).detach()` —— 宿主自己的缝，派发 `session/disposed`；
 *  ③ 等 `sessionPersistence.retirements` —— 少了它，收尾 drain 会把目录挂回来；
 *  ④ `open(id,'write')` 探测 —— detach 是异步生效的，拿到写所有权才算真放开
 *     （200ms × 12 次）。
 *
 * @param {object} ctx - plugin context.
 * @param {string} sessionId - the session to close.
 * @param {{ retries?: number, delayMs?: number, retirementTimeoutMs?: number }} [options] - budgets.
 * @returns {Promise<{ closed: boolean, flushed: boolean, detached: boolean, attempts: number,
 *   retirement: string, variants: string[], detail: string }>} what happened.
 */
export async function closeSession(ctx, sessionId, options = {}) {
  const retries = Number.isSafeInteger(options.retries) ? options.retries : 12
  const delayMs = Number.isFinite(options.delayMs) ? options.delayMs : 200
  const retirementTimeoutMs = Number.isFinite(options.retirementTimeoutMs) ? options.retirementTimeoutMs : 10000
  const variants = idVariants(sessionId)
  const report = { closed: true, flushed: false, detached: false, attempts: 0, retirement: 'none', variants: [], detail: '' }

  const service = (name) => (typeof ctx.get === 'function' ? ctx.get(name) : ctx[name])
  const sessions = service('sessions')
  if (sessions === undefined || sessions === null || typeof sessions.get !== 'function') {
    return { ...report, detail: '这个宿主没有 sessions 服务，无法关闭会话' }
  }

  const live = []
  for (const variant of variants) {
    const session = sessions.get(variant)
    if (session === undefined || session === null) continue
    live.push({ variant, session })
  }
  if (live.length === 0) return { ...report, detail: '这条会话本来就不在内存里（已经关着了）' }
  report.variants = live.map((entry) => entry.variant)

  // ① 落盘
  if (typeof sessions.flush === 'function') {
    for (const entry of live) {
      try {
        await sessions.flush(entry.session)
        report.flushed = true
      } catch (error) {
        report.detail = `flush 失败（继续关闭）：${String(error && error.message !== undefined ? error.message : error)}`
      }
    }
  }

  // ② 摘掉 entered 记录 → 关写句柄 → 放 flock
  const store = sessions.store
  for (const entry of live) {
    const entered = store !== undefined && typeof store.get === 'function' ? store.get(entry.variant) : undefined
    if (entered === undefined || typeof entered.detach !== 'function') continue
    try {
      entered.detach()
      report.detached = true
    } catch (error) {
      report.detail = `detach 失败：${String(error && error.message !== undefined ? error.message : error)}`
    }
  }
  if (report.detached !== true) {
    return { ...report, closed: false, detail: report.detail || '拿不到可释放的记录（宿主版本可能变了）' }
  }

  const persistence = service('sessionPersistence')
  if (persistence === undefined || persistence === null) {
    return { ...report, detail: report.detail || '已从内存摘除（没有持久层可探测）' }
  }

  // ③ 等收尾 drain
  report.retirement = await awaitRetirement(persistence, variants, retirementTimeoutMs)

  // ④ 探测写所有权
  if (typeof persistence.open !== 'function') {
    return { ...report, detail: report.detail || '已从内存摘除（没有 open 可探测）' }
  }
  let last = 'unknown'
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    let handle = null
    let opened = false
    let busy = false
    for (const variant of variants) {
      try {
        handle = await persistence.open(variant, 'write')
        opened = true
        break
      } catch (error) {
        const message = String(error && error.message !== undefined ? error.message : error)
        last = message
        if (/own|busy|lock|hold|writer|EBUSY|EAGAIN/i.test(message)) {
          busy = true
          break
        }
      }
    }
    if (opened === true) {
      try {
        await handle.close()
      } catch {
        // 探针句柄关不掉不影响结论
      }
      return { ...report, attempts: attempt + 1, detail: `已关闭（第 ${attempt + 1} 次探测拿到写所有权）` }
    }
    if (busy !== true) {
      return { ...report, closed: false, attempts: attempt + 1, detail: `探测写租约失败（不是占用）：${last}` }
    }
    if (attempt < retries && delayMs > 0) await sleep(delayMs)
  }
  return {
    ...report,
    closed: false,
    attempts: retries + 1,
    detail: `写租约仍被占用（试了 ${retries + 1} 次，约 ${((retries + 1) * delayMs / 1000).toFixed(1)}s）：${last}`,
  }
}

export function apply(ctx) {
  // 这个包只服务 macOS。同一个 profile 里通常还装着另一个平台的版本，
  // 两个包都注入同一段提示词会让模型看到两遍；路由也只会多出一份没人点的入口。
  if (process.platform !== 'darwin') {
    note(`skipped: platform ${process.platform} is not darwin`)
    return
  }
  // 只有真正的桌面版才谈得上"用电源菜单自己点"。dsh web 上没有这个按钮，
  // 那段话会变成错误指引，所以非桌面宿主渲染成空串（空段落会被整段丢掉）。
  // 文本每次渲染都重新读配置：改 config.json 不用重启，下一个请求就生效。
  ctx.effect(() => ctx.systemPrompt.section({
    name: 'plugin:dsh-power-menu-mac',
    order: 150,
    text: () => guidanceText(),
  }), 'dsh-power-menu-mac: system prompt section')

  ctx.effect(() => ctx.webServer.register({
    kind: 'prefix',
    path: BASE,
    handler: async (req, res) => {
      let sub = '/'
      try {
        sub = new URL(req.url ?? '/', 'http://x').pathname.slice(BASE.length).replace(/\/+$/u, '') || '/'
      } catch {
        /* keep '/' */
      }

      if (sub === '/health') {
        if (req.method !== 'GET') return json(res, 405, { ok: false, error: 'method not allowed' })
        const target = targetOf()
        let runningAgents = null
        try {
          const list = ctx.agents.list()
          runningAgents = Array.isArray(list)
            ? list.filter((agent) => agent !== null && typeof agent === 'object' && agent.status === 'running').length
            : null
        } catch {
          runningAgents = null
        }
        json(res, 200, {
          ok: true,
          desktop: target !== null && target.kind === 'desktop',
          web: target !== null && target.kind === 'web',
          // web 上有没有 launchd 管着：有的话「关闭」要 bootout 才不会立刻复活。
          supervised: target !== null && target.kind === 'web' && target.label !== null,
          pending,
          lastResult,
          runningAgents,
        })
        return
      }

      if (sub === '/plan') {
        if (req.method !== 'GET') return json(res, 405, { ok: false, error: 'method not allowed' })
        const target = targetOf()
        const reasons = []
        if (target === null) reasons.push('not a desktop host and not a dsh web host')
        if (!existsSync(HELPER)) reasons.push(`helper missing: ${HELPER}`)
        if (target !== null && !existsSync(target.exe)) reasons.push(`executable missing: ${target.exe}`)
        if (target !== null && target.kind === 'web' && Array.isArray(target.argv) && target.argv.length === 0) {
          reasons.push('web host without argv; cannot relaunch')
        }
        json(res, 200, {
          ok: reasons.length === 0,
          desktop: target !== null && target.kind === 'desktop',
          target,
          helper: HELPER,
          logPath: LOG_PATH,
          pending,
          reasons,
        })
        return
      }

      if (sub === '/close-session') {
        if (req.method !== 'POST') return json(res, 405, { ok: false, error: 'method not allowed' })
        if (!trusted(req)) {
          note(`forbidden: close-session origin=${JSON.stringify(req.headers.origin ?? null)}`)
          return json(res, 403, { ok: false, error: 'forbidden: untrusted power request' })
        }
        const body = await readJsonBody(req)
        if (body === null) return json(res, 400, { ok: false, error: 'body must be JSON' })
        const sessionId = typeof body.sessionId === 'string' ? body.sessionId.trim() : ''
        if (sessionId === '') return json(res, 400, { ok: false, error: 'sessionId required' })
        // 正在回答的会话不关：detach 会打断那一轮，agent 还可能往已经关掉的写句柄里写。
        // 真想打断就用「重启」——那条路径本来就会等空闲，也会先落盘。
        const running = idVariants(sessionId).some((variant) => {
          try {
            const agent = ctx.agents.get(variant)
            return agent !== null && agent !== undefined && agent.status === 'running'
          } catch {
            return false
          }
        })
        if (running) {
          return json(res, 409, { ok: false, error: '这个会话正在回答（AI 还在跑）。等它跑完再关，或者用「重启」打断它' })
        }
        const result = await closeSession(ctx, sessionId)
        if (result.closed !== true) {
          note(`close-session ${sessionId}: failed (${result.detail})`)
          return json(res, 409, { ok: false, error: result.detail, ...result })
        }
        note(`close-session ${sessionId}: ${result.detail}`)
        return json(res, 200, { ok: true, hint: CLOSE_SESSION_HINT, ...result })
      }

      if (sub === '/bundles') {
        if (req.method !== 'GET') return json(res, 405, { ok: false, error: 'method not allowed' })
        const bundles = await clientBundleRevisions()
        // supported:false 表示宿主没跑在 profile 目录里，前端据此不做刷新拦截。
        json(res, 200, { ok: true, supported: bundles !== null, bundles: bundles ?? [] })
        return
      }

      if (sub === '/config') {
        if (req.method === 'GET') {
          const config = readConfig()
          json(res, 200, {
            ok: true,
            delayedRestartMinutes: config.delayedRestartMinutes,
            restartGuidance: config.restartGuidance,
            restartGuidanceText: config.restartGuidanceText,
            // 配置页要把它填进输入框，所以默认那句由宿主给出，前端不另存一份。
            defaultGuidanceText: POWER_MENU_GUIDANCE,
            configPath: CONFIG_PATH,
            scheduled,
          })
          return
        }
        if (req.method !== 'POST') return json(res, 405, { ok: false, error: 'method not allowed' })
        if (!trusted(req)) {
          note(`forbidden: config save origin=${JSON.stringify(req.headers.origin ?? null)}`)
          return json(res, 403, { ok: false, error: 'forbidden: untrusted power request' })
        }
        const body = await readJsonBody(req)
        if (body === null) return json(res, 400, { ok: false, error: 'body must be JSON' })
        const minutes = Number(body.delayedRestartMinutes)
        if (!Number.isInteger(minutes) || minutes < 1 || minutes > MAX_DELAYED_RESTART_MINUTES) {
          return json(res, 400, {
            ok: false,
            error: `分钟数需要是 1–${String(MAX_DELAYED_RESTART_MINUTES)} 的整数`,
          })
        }
        const guidance = body.restartGuidance !== false
        const rawText = typeof body.restartGuidanceText === 'string' ? body.restartGuidanceText.trim() : ''
        const clipped = rawText.slice(0, MAX_GUIDANCE_CHARS)
        const next = {
          delayedRestartMinutes: minutes,
          restartGuidance: guidance,
          // 与内置默认一字不差就存空串：空串的语义是"继续跟随默认"，这样以后默认
          // 那句改进了，保存过但没真正改字的用户也能跟上。规则只放在这里一份。
          restartGuidanceText: clipped === POWER_MENU_GUIDANCE ? '' : clipped,
        }
        try {
          mkdirSync(STATE_DIR, { recursive: true })
          writeFileSync(CONFIG_PATH, `${JSON.stringify(next, null, 2)}\n`, 'utf8')
          note(`config: saved minutes=${String(minutes)} guidance=${String(guidance)} textLen=${String(next.restartGuidanceText.length)}`)
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error)
          note(`config: save failed: ${message}`)
          return json(res, 500, { ok: false, error: `无法写入 ${CONFIG_PATH}: ${message}` })
        }
        return json(res, 200, { ok: true, ...next, configPath: CONFIG_PATH })
      }

      if (sub === '/schedule') {
        if (req.method !== 'POST') return json(res, 405, { ok: false, error: 'method not allowed' })
        if (!trusted(req)) {
          note(`forbidden: schedule origin=${JSON.stringify(req.headers.origin ?? null)}`)
          return json(res, 403, { ok: false, error: 'forbidden: untrusted power request' })
        }
        const body = await readJsonBody(req)
        if (body === null) return json(res, 400, { ok: false, error: 'body must be JSON' })
        const action = typeof body.action === 'string' ? body.action : ''
        // 无定时的等待动作：不读分钟数，立刻 spawn helper，让它先等 AI 空闲。
        // 用 1ms 的 preDelay 走现有的「已排定」分支，这样胶囊/取消/日志都复用同一套。
        if (action === 'wait-shutdown' || action === 'wait-restart') {
          const mode = action === 'wait-shutdown' ? 'shutdown' : 'restart'
          const result = schedule(mode, ctx, { preDelayMs: 1, waitForIdle: true, action })
          return json(res, result.status ?? 202, result)
        }
        const minutes = Number(body.minutes)
        if (!Number.isInteger(minutes) || minutes < 1 || minutes > MAX_DELAYED_RESTART_MINUTES) {
          return json(res, 400, {
            ok: false,
            error: `minutes must be an integer between 1 and ${String(MAX_DELAYED_RESTART_MINUTES)}`,
          })
        }
        const delayMs = minutes * 60000
        const waitForIdle = body.waitForIdle === true
        let result
        if (action === 'shutdown') result = schedule('shutdown', ctx, { preDelayMs: delayMs, action, waitForIdle })
        else if (action === 'restart') result = schedule('restart', ctx, { preDelayMs: delayMs, action, waitForIdle })
        else if (action === 'restart-delayed') result = schedule('restart', ctx, { relaunchDelayMs: delayMs, action })
        else return json(res, 400, { ok: false, error: `unknown action ${JSON.stringify(action)}` })
        return json(res, result.status ?? 202, result)
      }

      if (sub === '/cancel') {
        if (req.method !== 'POST') return json(res, 405, { ok: false, error: 'method not allowed' })
        if (!trusted(req)) {
          note(`forbidden: cancel origin=${JSON.stringify(req.headers.origin ?? null)}`)
          return json(res, 403, { ok: false, error: 'forbidden: untrusted power request' })
        }
        if (scheduled === null) return json(res, 409, { ok: false, error: 'nothing is scheduled' })
        const helperPid = scheduled.helperPid
        scheduled = null
        if (typeof helperPid === 'number' && helperPid > 1) {
          try {
            process.kill(helperPid, 'SIGKILL')
            note(`cancel: killed waiting helper ${String(helperPid)}`)
          } catch (error) {
            note(`cancel: helper ${String(helperPid)} was already gone: ${String(error?.message ?? error)}`)
          }
        }
        return json(res, 200, { ok: true, scheduled: null })
      }

      if (sub !== '/shutdown' && sub !== '/restart' && sub !== '/restart-delayed') {
        return json(res, 404, { ok: false, error: `no dsh-power-menu-mac endpoint ${sub}` })
      }
      if (req.method !== 'POST') return json(res, 405, { ok: false, error: 'method not allowed' })
      if (!trusted(req)) {
        note(`forbidden: origin=${JSON.stringify(req.headers.origin ?? null)} host=${JSON.stringify(req.headers.host ?? null)} sec=${JSON.stringify(req.headers['sec-fetch-site'] ?? null)}`)
        return json(res, 403, { ok: false, error: 'forbidden: untrusted power request' })
      }

      const result = sub === '/restart-delayed'
        ? schedule('restart', ctx, { relaunchDelayMs: readDelayedRestartMinutes() * 60000 })
        : schedule(sub === '/restart' ? 'restart' : 'shutdown', ctx)
      if (!result.ok) return json(res, result.status ?? 500, result)
      json(res, result.status ?? 202, result)
    },
  }), 'dsh-power-menu-mac: /api/dsh-power-menu-mac routes')
}

// Some installers/loaders unwrap ESM imports through `default`; keep both
// shapes so a Git install behaves like the locally linked package. The
// default must be the full plugin object, not the bare `apply` function:
// Cordis reads `inject` from the unwrapped plugin, and losing it throws
// `cannot get property "webServer" without inject`.
export default { name, inject, apply }
