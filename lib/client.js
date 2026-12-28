// dsh-power-menu-mac — browser half.
// Registers a power button in the session header utilities list (the
// top-right row, left of the native sidebar corner toggle) and a small
// pull-down menu, least destructive first:
//
//   刷新 — reload the renderer only; the app and its Host keep running
//   重启 — end it and relaunch the same executable
//   定时 — a modal: pick minutes, then 关闭 / 重启 / 现在关闭稍后启动
//   关闭 — end the whole desktop app (graceful host shutdown)
//
// The last three POST to the host half, which hands the process transition to a
// detached helper. The page then dims with a "shutting down / restarting"
// overlay until the window goes away (shutdown) or the app comes back.
//
// macOS only: the host half drives `ps`, `kill` and `lsappinfo`, so on any other
// platform the button is not drawn at all rather than drawn and dead.
//
// Bundle format required by DSH's client module loader.
window.__ModuleLoader__.load({
  id: 'dsh-power-menu-mac',
  factory: (require) => {
    var module = { exports: {} }
    var exports = module.exports

    const react = require('react')
    const h = react.createElement

    let createPortal = null
    try {
      createPortal = require('react-dom').createPortal
    } catch {
      createPortal = null
    }

    const inject = ['slots']

    const CSS_ID = 'dsh-power-menu-mac-css'
    const CSS = [
      '.dshpm-root{display:inline-flex;align-items:center;justify-content:center;-webkit-app-region:no-drag}',
      '.dshpm-root-floating{position:fixed;top:10px;right:16px;z-index:2147481000}',
      '.dshpm-floating{position:fixed;z-index:2147481000;pointer-events:auto}',
      '.dshpm-trigger{position:relative;display:flex;align-items:center;justify-content:center;width:28px;height:28px;padding:0;border:none;border-radius:50%;background:transparent;color:var(--dsw-alias-label-secondary,#5f5f66);cursor:pointer;-webkit-app-region:no-drag;transition:background .14s ease,color .14s ease}',
      '.dshpm-trigger:hover,.dshpm-trigger[aria-expanded="true"]{background:var(--dsw-alias-interactive-bg-hover,rgba(0,0,0,.06));color:var(--dsw-alias-label-primary,#1b1b20)}',
      '.dshpm-trigger:focus-visible{outline:2px solid var(--dsw-alias-state-focus,#4d6bfe);outline-offset:1px}',
      '.dshpm-chip{position:fixed;z-index:2147481000;display:inline-flex;align-items:center;gap:8px;height:28px;padding:0 6px 0 10px;border-radius:14px;background:var(--dsw-alias-bg-layer-1,#fff);border:1px solid var(--dsw-alias-border-l1,rgba(0,0,0,.08));box-shadow:0 6px 18px rgba(0,0,0,.14);color:var(--dsw-alias-label-primary,#1b1b20);font-size:12px;line-height:1;white-space:nowrap}',
      '.dshpm-chip-cancel{display:inline-flex;align-items:center;justify-content:center;width:18px;height:18px;padding:0;border:none;border-radius:50%;background:transparent;color:var(--dsw-alias-label-secondary,#5f5f66);font-family:inherit;font-size:14px;line-height:1;cursor:pointer}',
      '.dshpm-chip-cancel:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(0,0,0,.06));color:var(--dsw-alias-label-primary,#1b1b20)}',
      '.dshpm-dot{position:absolute;top:2px;right:2px;width:6px;height:6px;border-radius:50%;background:var(--dsw-alias-state-focus,#4d6bfe);pointer-events:none}',
      '.dshpm-menu{position:fixed;z-index:2147482000;box-sizing:border-box;min-width:104px;padding:5px;border-radius:12px;background:var(--dsw-alias-bg-layer-1,#fff);border:1px solid var(--dsw-alias-border-l1,rgba(0,0,0,.08));box-shadow:0 14px 36px rgba(0,0,0,.18),0 3px 10px rgba(0,0,0,.08);-webkit-app-region:no-drag;animation:dshpm-pop .12s ease-out}',
      '.dshpm-item{display:flex;align-items:center;gap:10px;width:100%;height:44px;padding:0 10px;border:none;border-radius:8px;background:transparent;color:var(--dsw-alias-label-primary,#1b1b20);font-family:inherit;font-size:15px;line-height:1;text-align:left;cursor:pointer;outline:none}',
      '.dshpm-item:hover,.dshpm-item:focus-visible{background:var(--dsw-alias-interactive-bg-hover,rgba(0,0,0,.06))}',
      '.dshpm-item:active{background:var(--dsw-alias-interactive-bg-active,rgba(0,0,0,.1))}',
      '.dshpm-icon{display:inline-flex;align-items:center;justify-content:center;width:22px;height:22px;flex:none;color:var(--dsw-alias-label-secondary,#5f5f66)}',
      '.dshpm-item:hover .dshpm-icon,.dshpm-item:focus-visible .dshpm-icon{color:var(--dsw-alias-label-primary,#1b1b20)}',
      '.dshpm-label{flex:1;white-space:nowrap}',
      '.dshpm-submenu{min-width:118px}',
      '.dshpm-overlay{position:fixed;inset:0;z-index:2147483000;display:flex;align-items:center;justify-content:center;background:rgba(10,10,14,.22);backdrop-filter:blur(1.5px);-webkit-backdrop-filter:blur(1.5px);animation:dshpm-fade .16s ease-out}',
      '.dshpm-toast{display:flex;align-items:center;gap:12px;padding:16px 22px;border-radius:13px;background:var(--dsw-alias-bg-layer-1,#fff);color:var(--dsw-alias-label-primary,#1b1b20);font-size:14px;box-shadow:0 16px 44px rgba(0,0,0,.24)}',
      '.dshpm-spinner{width:16px;height:16px;flex:none;border:2px solid currentColor;border-right-color:transparent;border-radius:50%;animation:dshpm-spin .8s linear infinite}',
      '.dshpm-error{position:fixed;top:14px;left:50%;transform:translateX(-50%);z-index:2147483001;max-width:min(520px,calc(100vw - 32px));box-sizing:border-box;padding:10px 14px;border-radius:10px;background:var(--dsw-alias-state-error-primary,#c62828);color:#fff;font-size:13px;line-height:1.45;box-shadow:0 10px 28px rgba(0,0,0,.24)}',
      '.dshpm-notice{position:fixed;top:14px;left:50%;transform:translateX(-50%);z-index:2147483001;max-width:min(520px,calc(100vw - 32px));box-sizing:border-box;padding:10px 14px;border-radius:10px;background:var(--dsw-alias-bg-layer-1,#fff);border:1px solid var(--dsw-alias-border-l1,rgba(0,0,0,.08));color:var(--dsw-alias-label-primary,#1b1b20);font-size:13px;line-height:1.45;box-shadow:0 10px 28px rgba(0,0,0,.18)}',
      '.dshpm-field{display:flex;align-items:center;gap:8px;padding:0 0 4px}',
      '.dshpm-input{width:76px;height:30px;box-sizing:border-box;padding:0 6px;border:1px solid var(--dsw-alias-border-l1,rgba(0,0,0,.12));border-radius:7px;background:transparent;color:var(--dsw-alias-label-primary,#1b1b20);font-family:inherit;font-size:14px;text-align:center;outline:none}',
      '.dshpm-input:focus-visible{border-color:var(--dsw-alias-state-focus,#4d6bfe)}',
      '.dshpm-field-label{font-size:13px;color:var(--dsw-alias-label-secondary,#5f5f66)}',
      '.dshpm-hint{padding:0 0 10px;font-size:12px;line-height:1.4;color:var(--dsw-alias-label-secondary,#5f5f66)}',
      '.dshpm-cfg{display:flex;flex-direction:column;gap:16px;max-width:520px}',
      '.dshpm-cfg-field{display:flex;flex-direction:column;gap:6px}',
      '.dshpm-cfg-label{font-size:14px;font-weight:500;color:var(--dsw-alias-label-primary,#1b1b20)}',
      '.dshpm-cfg-hint{margin:0;font-size:12px;line-height:1.5;color:var(--dsw-alias-label-secondary,#5f5f66)}',
      '.dshpm-cfg-input{width:96px;height:32px;box-sizing:border-box;padding:0 8px;border:1px solid var(--dsw-alias-border-l1,rgba(0,0,0,.12));border-radius:7px;background:transparent;color:var(--dsw-alias-label-primary,#1b1b20);font-family:inherit;font-size:14px;text-align:center;outline:none}',
      '.dshpm-cfg-input:focus-visible{border-color:var(--dsw-alias-state-focus,#4d6bfe)}',
      '.dshpm-cfg-textarea{width:100%;min-height:96px;box-sizing:border-box;padding:8px 10px;border:1px solid var(--dsw-alias-border-l1,rgba(0,0,0,.12));border-radius:7px;background:transparent;color:var(--dsw-alias-label-primary,#1b1b20);font-family:inherit;font-size:13px;line-height:1.5;resize:vertical;outline:none}',
      '.dshpm-cfg-textarea:focus-visible{border-color:var(--dsw-alias-state-focus,#4d6bfe)}',
      '.dshpm-cfg-textarea:disabled{opacity:.55}',
      '.dshpm-cfg-check{display:flex;align-items:center;gap:8px;font-size:14px;color:var(--dsw-alias-label-primary,#1b1b20);cursor:pointer}',
      '.dshpm-cfg-actions{display:flex;align-items:center;gap:12px}',
      '.dshpm-cfg-button{height:32px;padding:0 16px;border:none;border-radius:7px;background:var(--dsw-alias-state-focus,#4d6bfe);color:#fff;font-family:inherit;font-size:14px;cursor:pointer}',
      '.dshpm-cfg-button:disabled{opacity:.5;cursor:default}',
      '.dshpm-cfg-status{margin:0;font-size:12px;color:var(--dsw-alias-label-secondary,#5f5f66)}',
      '.dshpm-backdrop{position:fixed;inset:0;z-index:2147482500;display:flex;align-items:center;justify-content:center;padding:16px;background:rgba(10,10,14,.28);backdrop-filter:blur(1.5px);-webkit-backdrop-filter:blur(1.5px);animation:dshpm-fade .16s ease-out}',
      '.dshpm-dialog{width:min(360px,100%);box-sizing:border-box;padding:16px;border-radius:14px;background:var(--dsw-alias-bg-layer-1,#fff);border:1px solid var(--dsw-alias-border-l1,rgba(0,0,0,.08));box-shadow:0 18px 48px rgba(0,0,0,.24);animation:dshpm-pop .14s ease-out}',
      '.dshpm-dialog-title{margin:0 0 10px;font-size:15px;font-weight:500;color:var(--dsw-alias-label-primary,#1b1b20)}',
      '.dshpm-dialog-action{display:flex;align-items:center;gap:12px;width:100%;height:44px;padding:0 12px;border:none;border-radius:9px;background:transparent;color:var(--dsw-alias-label-primary,#1b1b20);font-family:inherit;font-size:14px;text-align:left;cursor:pointer}',
      '.dshpm-dialog-action:hover,.dshpm-dialog-action:focus-visible{background:var(--dsw-alias-interactive-bg-hover,rgba(0,0,0,.06))}',
      '.dshpm-dialog-footer{display:flex;justify-content:flex-end;margin-top:10px}',
      '.dshpm-dialog-text{margin:0 0 10px;font-size:13px;line-height:1.6;color:var(--dsw-alias-label-secondary,#5f5f66)}',
      '.dshpm-dialog-list{margin:0 0 4px;padding-left:18px;font-size:13px;line-height:1.7;color:var(--dsw-alias-label-primary,#1b1b20);word-break:break-all}',
      '.dshpm-dialog-cancel{height:32px;padding:0 14px;border:1px solid var(--dsw-alias-border-l1,rgba(0,0,0,.12));border-radius:8px;background:transparent;color:var(--dsw-alias-label-primary,#1b1b20);font-family:inherit;font-size:14px;cursor:pointer}',
      '@keyframes dshpm-pop{from{opacity:0;transform:translateY(-4px) scale(.985)}to{opacity:1;transform:none}}',
      '@keyframes dshpm-fade{from{opacity:0}to{opacity:1}}',
      '@keyframes dshpm-spin{to{transform:rotate(360deg)}}',
    ].join('')

    function ensureCss() {
      if (typeof document === 'undefined') return
      let tag = document.querySelector(`style[data-plugin-css="${CSS_ID}"]`)
      if (tag === null) {
        tag = document.createElement('style')
        tag.dataset.pluginCss = CSS_ID
        document.head.append(tag)
      }
      if (tag.textContent !== CSS) tag.textContent = CSS
    }

    function PowerIcon({ size = 20 }) {
      return h('svg', {
        width: size,
        height: size,
        viewBox: '0 0 24 24',
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.8,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': 'true',
      },
      h('path', { d: 'M12 3.2v8.4' }),
      h('path', { d: 'M6.15 6.55a8 8 0 1 0 11.7 0' }))
    }

    // 关会话：一块对话面板 + 一个叉。跟「关掉整个应用」的电源图标刻意不同形，
    // 免得手滑把应用关了。
    function CloseSessionIcon({ size = 20 }) {
      return h('svg', {
        width: size,
        height: size,
        viewBox: '0 0 24 24',
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.8,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': 'true',
      },
      h('rect', { x: 2.8, y: 4.6, width: 18.4, height: 13.2, rx: 2.6 }),
      h('path', { d: 'M2.8 8.4h18.4' }),
      h('path', { d: 'M9.6 12.1l4.8 4.2M14.4 12.1l-4.8 4.2' }))
    }

    function RestartIcon({ size = 20 }) {
      return h('svg', {
        width: size,
        height: size,
        viewBox: '0 0 24 24',
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.8,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': 'true',
      },
      h('path', { d: 'M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8' }),
      h('path', { d: 'M3 3v5h5' }))
    }

    // 两段弧 + 两个箭头，跟上面那个单弧的 RestartIcon 明显不同：重启换进程，
    // 刷新只重载这一层页面，别让人认错。
    function RefreshIcon({ size = 20 }) {
      return h('svg', {
        width: size,
        height: size,
        viewBox: '0 0 24 24',
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.8,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': 'true',
      },
      h('path', { d: 'M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8' }),
      h('path', { d: 'M21 3v5h-5' }),
      h('path', { d: 'M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16' }),
      h('path', { d: 'M3 21v-5h5' }))
    }

    // 表盘：延迟重启的"等一会儿再回来"，跟立刻回来的 RestartIcon 分开。
    function ClockIcon({ size = 20 }) {
      return h('svg', {
        width: size,
        height: size,
        viewBox: '0 0 24 24',
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.8,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': 'true',
      },
      h('circle', { cx: 12, cy: 12, r: 8.6 }),
      h('path', { d: 'M12 7.2V12l3.3 2' }))
    }

    function CancelIcon({ size = 20 }) {
      return h('svg', {
        width: size,
        height: size,
        viewBox: '0 0 24 24',
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.8,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': 'true',
      },
      h('path', { d: 'M7 7l10 10' }),
      h('path', { d: 'M17 7L7 17' }))
    }

    // 多余的 props 原样透传给 button：契约属性（如 data-dsh-power-action）挂在真正的
    // 那个按钮上，选择器才抓得到。
    function MenuItem({ icon, label, onSelect, itemRef, ...rest }) {
      return h('button', {
        ...rest,
        type: 'button',
        role: 'menuitem',
        tabIndex: -1,
        ref: itemRef,
        className: 'dshpm-item',
        onClick: onSelect,
      },
      h('span', { className: 'dshpm-icon' }, icon),
      h('span', { className: 'dshpm-label' }, label))
    }

    // 宿主「卡死」和宿主「退出」是两种故障，处理方式相反：退出时窗口马上就没了，
    // 卡死时窗口会一直停在遮罩上，等一个永远不会来的回答。fetch 没有超时的话，
    // 一次卡死就是一次永远 pending —— 而 setInterval 还会接着叠请求，每条都挂着，
    // 连接越积越多（实测一次卡死能堆到两百多条）。所以 /health 统一带超时，并把
    // 结果分成三类：ok（有回答）、timeout（连得上但不回话）、gone（连不上）。
    const HEALTH_TIMEOUT_MS = 2000
    // 连续几次「连得上但不回话」才认定宿主卡死。2 秒一次，三次 6 秒，足够排除
    // 启动瞬间的忙等，也不会让用户对着遮罩干等。
    const HEALTH_STUCK_POLLS = 3

    async function readHealth(timeoutMs = HEALTH_TIMEOUT_MS) {
      const controller = typeof AbortController === 'function' ? new AbortController() : null
      const timer = controller === null ? null : window.setTimeout(() => controller.abort(), timeoutMs)
      try {
        const response = await fetch('/api/dsh-power-menu-mac/health', {
          credentials: 'same-origin',
          cache: 'no-store',
          signal: controller === null ? undefined : controller.signal,
        })
        if (!response.ok) return { kind: 'http', status: response.status }
        const payload = await response.json()
        if (payload === null || typeof payload !== 'object') return { kind: 'http', status: response.status }
        return { kind: 'ok', payload }
      } catch (error) {
        const aborted = error !== null && typeof error === 'object' && error.name === 'AbortError'
        return { kind: aborted ? 'timeout' : 'gone' }
      } finally {
        if (timer !== null) window.clearTimeout(timer)
      }
    }

    function PowerMenuButton({ placement = 'footer' } = {}) {
      const [open, setOpen] = react.useState(false)
      const [anchor, setAnchor] = react.useState(null)
      // 「关闭」的二级菜单：会话 / DSH。鼠标悬浮主菜单那一项就弹出来，往左展开。
      // 当前展开的是哪个二级菜单：null 不展开，'restart' 重启组，'shutdown' 关闭组
      const [submenu, setSubmenu] = react.useState(null)
      const [subAnchor, setSubAnchor] = react.useState(null)
      const [phase, setPhase] = react.useState(null)
      const [error, setError] = react.useState(null)
      const [dialog, setDialog] = react.useState(false)
      // 打开页面那一刻各插件 client bundle 的版本快照；null = 还没拿到 / 宿主不支持。
      const [bootBundles, setBootBundles] = react.useState(null)
      // 非 null 时弹「插件文件已改动」的确认框，值是改动过的插件名。
      const [refreshWarn, setRefreshWarn] = react.useState(null)
      // 本次会话里被改过的插件 client bundle。刷新会让它们加载失败，所以漂移了就要
      // 提前喊人去重启，而不是等用户按下 Cmd+R 才后悔。
      const [drift, setDrift] = react.useState(null)
      const driftDismissed = react.useRef(false)
      // 宿主是桌面版还是 dsh web，以及 web 上有没有 launchd 管着。
      // null = 还没问出来，按"两者都不限制"处理，别因为一次请求失败就少给功能。
      const [host, setHost] = react.useState(null)
      const [minutesText, setMinutesText] = react.useState('10')
      const [notice, setNotice] = react.useState(null)
      const [scheduled, setScheduled] = react.useState(null)
      const [remainingMs, setRemainingMs] = react.useState(null)
      const [runningAgents, setRunningAgents] = react.useState(null)
      const [chipAnchor, setChipAnchor] = react.useState(null)
      const triggerRef = react.useRef(null)
      const menuRef = react.useRef(null)
      const subRef = react.useRef(null)
      const hoverCloseRef = react.useRef(null)
      const subCloseRef = react.useRef(null)
      const itemRefs = react.useRef([])
      const phaseRef = react.useRef(null)
      const watchRef = react.useRef(null)
      const minutesRef = react.useRef(null)

      ensureCss()

      // 悬停即展开：菜单整块落在按钮左边、上边留 8px，鼠标从按钮斜着移进去时按钮已经
      // 触发 mouseleave，所以不立刻收起——留 300ms 给菜单的 onMouseEnter 取消它。
      // 弹窗/遮罩期间不展开，免得鼠标掠过按钮就把菜单盖在弹窗上。
      const cancelHoverClose = () => {
        if (hoverCloseRef.current !== null) {
          window.clearTimeout(hoverCloseRef.current)
          hoverCloseRef.current = null
        }
      }
      const scheduleHoverClose = () => {
        cancelHoverClose()
        hoverCloseRef.current = window.setTimeout(() => {
          hoverCloseRef.current = null
          setOpen(false)
        }, 300)
      }
      const openOnHover = () => {
        if (dialog || refreshWarn !== null || phaseRef.current !== null) return
        cancelHoverClose()
        setError(null)
        setOpen(true)
      }

      // 二级菜单的开合。和主菜单一样留一点宽限：从「关闭」那一项移到左边弹出的
      // 小卡片要跨过几像素空隙，立刻收起就没法点了。
      const cancelSubClose = () => {
        if (subCloseRef.current !== null) {
          window.clearTimeout(subCloseRef.current)
          subCloseRef.current = null
        }
      }
      const scheduleSubClose = () => {
        cancelSubClose()
        subCloseRef.current = window.setTimeout(() => {
          subCloseRef.current = null
          setSubmenu(null)
        }, 260)
      }
      const subItemRefs = react.useRef([])
      const wantSubFocus = react.useRef(false)
      const openSubmenu = (group, focusFirst = false) => {
        cancelSubClose()
        cancelHoverClose()
        wantSubFocus.current = focusFirst === true
        setSubmenu(group)
      }
      const closeSubmenu = () => {
        cancelSubClose()
        setSubmenu(null)
        setSubAnchor(null)
      }
      react.useEffect(() => () => {
        cancelHoverClose()
        cancelSubClose()
      }, [])

      // 菜单尺寸**实测**，不再写死常量。
      //
      // 以前这里是 `menuWidth = 130` / `menuHeight = 190` 这种写死的估值，卡片一变宽
      // （比如标签变长）判断就偏，卡片会被窗口右边缘切掉。Electron 的 renderer 不会让
      // DOM 溢出到窗口外（能溢出的是系统级原生菜单，插件够不到主进程），所以唯一正确的
      // 做法是：量真实尺寸、始终夹在窗口内。
      const MENU_FALLBACK_WIDTH = 200
      const MENU_FALLBACK_HEIGHT = 250
      const MENU_MARGIN = 8

      const place = react.useCallback(() => {
        const el = triggerRef.current
        if (el === null) return
        const rect = el.getBoundingClientRect()
        const menu = menuRef.current
        const width = menu !== null && menu.offsetWidth > 0 ? menu.offsetWidth : MENU_FALLBACK_WIDTH
        const height = menu !== null && menu.offsetHeight > 0 ? menu.offsetHeight : MENU_FALLBACK_HEIGHT
        const vw = window.innerWidth
        const vh = window.innerHeight

        // 横向：主菜单右缘对齐按钮右缘（再夹进窗口 8px）。往左长的是**二级菜单**——
        // 「关闭」弹出来的那张卡片贴着主菜单左缘再往左一格，主菜单本身不动。
        const rawLeft = rect.right - width
        // 兜底夹取：窗口比菜单还窄时（极端窄窗）至少保证左边不被切掉。
        const left = Math.min(Math.max(MENU_MARGIN, rawLeft), Math.max(MENU_MARGIN, vw - width - MENU_MARGIN))

        // 纵向：优先贴在按钮下面，下面放不下就翻到上面，最后统一夹在窗口内。
        const below = rect.bottom + MENU_MARGIN
        const above = rect.top - height - MENU_MARGIN
        const rawTop = below + height > vh - MENU_MARGIN && above >= MENU_MARGIN ? above : below
        const top = Math.min(Math.max(MENU_MARGIN, rawTop), Math.max(MENU_MARGIN, vh - height - MENU_MARGIN))

        setAnchor({ left: Math.round(left), top: Math.round(top) })
      }, [])

      /**
       * 二级菜单的位置：贴着「关闭」那一项的**左边**弹出，竖直方向跟那一项对齐。
       *
       * 为什么不往右：主菜单已经贴着窗口右边，往右一定会被裁。左边实在放不下（窗口比
       * 两张卡片还窄）时退到主菜单左缘对齐、与主菜单重叠一点——至少整块都在窗口内。
       */
      const placeSub = react.useCallback(() => {
        const item = itemRefs.current[submenu === 'restart' ? 1 : 3]
        if (item === null || item === undefined) return
        const rect = item.getBoundingClientRect()
        const card = subRef.current
        const width = card !== null && card.offsetWidth > 0 ? card.offsetWidth : 132
        const height = card !== null && card.offsetHeight > 0 ? card.offsetHeight : 104
        const vw = window.innerWidth
        const vh = window.innerHeight
        const menuRect = menuRef.current !== null ? menuRef.current.getBoundingClientRect() : null
        const baseLeft = menuRect !== null ? menuRect.left : rect.left
        const toLeft = baseLeft - width - 6
        const left = toLeft >= 8 ? toLeft : baseLeft
        const top = Math.min(Math.max(8, rect.top - 4), Math.max(8, vh - height - 8))
        setSubAnchor({ left: Math.round(Math.max(8, left)), top: Math.round(top) })
      }, [])

      react.useEffect(() => {
        if (!submenu) {
          setSubAnchor(null)
          return undefined
        }
        placeSub()
        if (wantSubFocus.current === true) {
          wantSubFocus.current = false
          subItemRefs.current[0]?.focus?.()
        }
        const onResize = () => placeSub()
        window.addEventListener('resize', onResize)
        window.addEventListener('scroll', onResize, true)
        return () => {
          window.removeEventListener('resize', onResize)
          window.removeEventListener('scroll', onResize, true)
        }
      }, [submenu, placeSub])

      react.useEffect(() => {
        if (!open) {
          // 下次打开要重新量：卡片高度会随「定时（3:43 后关闭）」这类动态标签变。
          setAnchor(null)
          closeSubmenu()
          return undefined
        }
        place()
        const onResize = () => place()
        window.addEventListener('resize', onResize)
        window.addEventListener('scroll', onResize, true)
        return () => {
          window.removeEventListener('resize', onResize)
          window.removeEventListener('scroll', onResize, true)
        }
      }, [open, place])

      // 倒计时胶囊贴在电源按钮正下方，只在有定时的时候存在；菜单或弹窗打开时让位。
      const placeChip = react.useCallback(() => {
        const el = triggerRef.current
        if (el === null) return
        const rect = el.getBoundingClientRect()
        setChipAnchor({
          top: Math.round(rect.bottom + 6),
          right: Math.max(8, Math.round(window.innerWidth - rect.right)),
        })
      }, [])

      react.useEffect(() => {
        if (scheduled === null) {
          setChipAnchor(null)
          return undefined
        }
        placeChip()
        const onMove = () => placeChip()
        window.addEventListener('resize', onMove)
        window.addEventListener('scroll', onMove, true)
        return () => {
          window.removeEventListener('resize', onMove)
          window.removeEventListener('scroll', onMove, true)
        }
      }, [scheduled, placeChip])

      react.useEffect(() => {
        if (!open) return undefined
        const onPointerDown = (event) => {
          if (menuRef.current?.contains(event.target)) return
          // 二级菜单是**兄弟节点**，不算 menuRef 里面；漏了这行，点「会话」会先关菜单。
          if (subRef.current?.contains(event.target)) return
          if (triggerRef.current?.contains(event.target)) return
          setOpen(false)
        }
        const onKeyDown = (event) => {
          if (event.key !== 'Escape') return
          event.preventDefault()
          // 二级菜单开着就先收二级，再按一次才收主菜单。
          if (submenu) {
            const back = submenu === 'restart' ? 1 : 3
            closeSubmenu()
            itemRefs.current[back]?.focus?.()
            return
          }
          setOpen(false)
          triggerRef.current?.focus()
        }
        document.addEventListener('pointerdown', onPointerDown, true)
        document.addEventListener('keydown', onKeyDown, true)
        return () => {
          document.removeEventListener('pointerdown', onPointerDown, true)
          document.removeEventListener('keydown', onKeyDown, true)
        }
      }, [open, submenu])

      // 每次打开菜单都读一遍配置：改了 config.json 不用重启应用，菜单文案立刻跟着变。
      react.useEffect(() => {
        let alive = true
        fetch('/api/dsh-power-menu-mac/config', { credentials: 'same-origin' })
          .then((response) => (response.ok ? response.json() : null))
          .then((payload) => {
            if (!alive || payload === null || payload.ok !== true) return
            const minutes = Number(payload.delayedRestartMinutes)
            if (Number.isInteger(minutes) && minutes > 0) {
              setMinutesText(String(minutes))
            }
            setScheduled(payload.scheduled ?? null)
          })
          .catch(() => {})
        return () => { alive = false }
      }, [open])

      // 宿主是什么形态：桌面版 / dsh web / web+launchd。决定「现在关闭，N 分钟后
      // 启动」能不能给 —— web 上有 launchd 时，杀掉的进程会被立刻拉回来，那条路
      // 走不通（helper 再 spawn 一个还会和 launchd 抢端口）。
      react.useEffect(() => {
        let alive = true
        fetch('/api/dsh-power-menu-mac/health', { credentials: 'same-origin' })
          .then((response) => (response.ok ? response.json() : null))
          .then((payload) => {
            if (!alive || payload === null || payload.ok !== true) return
            setHost({ web: payload.web === true, supervised: payload.supervised === true })
          })
          .catch(() => {})
        return () => { alive = false }
      }, [])

      // 挂载时取一次各插件 bundle 的版本快照。之后点刷新时再取一次做比对：
      // 只要某个 client.js 在这之间被写过，刷新就会让那一组条目加载失败。
      react.useEffect(() => {
        let alive = true
        fetch('/api/dsh-power-menu-mac/bundles', { credentials: 'same-origin' })
          .then((response) => (response.ok ? response.json() : null))
          .then((payload) => {
            if (!alive || payload === null || payload.ok !== true) return
            if (payload.supported !== true || !Array.isArray(payload.bundles)) return
            const map = {}
            for (const item of payload.bundles) {
              if (item !== null && typeof item === 'object' && typeof item.name === 'string') {
                map[item.name] = String(item.rev)
              }
            }
            setBootBundles(map)
          })
          .catch(() => {})
        return () => { alive = false }
      }, [])

      // 弹窗：Esc 关闭，打开时把焦点送进分钟数输入框并全选，直接打字就能改。
      react.useEffect(() => {
        if (!dialog) return undefined
        const onKeyDown = (event) => {
          if (event.key !== 'Escape') return
          event.preventDefault()
          setDialog(false)
        }
        document.addEventListener('keydown', onKeyDown, true)
        const frame = window.requestAnimationFrame(() => {
          const el = minutesRef.current
          if (el !== null && el !== undefined) {
            el.focus()
            el.select()
          }
        })
        return () => {
          document.removeEventListener('keydown', onKeyDown, true)
          window.cancelAnimationFrame(frame)
        }
      }, [dialog])

      // 拦截框也用 Esc 关。
      react.useEffect(() => {
        if (refreshWarn === null) return undefined
        const onKeyDown = (event) => {
          if (event.key !== 'Escape') return
          event.preventDefault()
          setRefreshWarn(null)
        }
        document.addEventListener('keydown', onKeyDown, true)
        return () => document.removeEventListener('keydown', onKeyDown, true)
      }, [refreshWarn])

      // 有定时在等时每秒重算剩余时间；没有定时就不开定时器空转。
      react.useEffect(() => {
        if (scheduled === null || typeof scheduled.at !== 'number') {
          setRemainingMs(null)
          return undefined
        }
        const update = () => setRemainingMs(Math.max(0, scheduled.at - Date.now()))
        update()
        const id = window.setInterval(update, 1000)
        return () => window.clearInterval(id)
      }, [scheduled])

      // 带「等 AI 空闲」的动作，胶囊要显示还有几个在跑；每 2 秒问一次 host。
      react.useEffect(() => {
        if (scheduled === null || scheduled.waitForIdle !== true) {
          setRunningAgents(null)
          return undefined
        }
        let alive = true
        const check = async () => {
          const health = await readHealth()
          if (health.kind !== 'ok') return
          if (alive && Number.isInteger(health.payload.runningAgents)) {
            setRunningAgents(health.payload.runningAgents)
          }
        }
        void check()
        const id = window.setInterval(check, 2000)
        return () => {
          alive = false
          window.clearInterval(id)
        }
      }, [scheduled])

      // 打开时不把焦点丢进菜单：焦点落上去之后一个回车就会执行第一项。焦点留在
      // 触发按钮上，方向键进菜单（见触发按钮的 onKeyDown）。菜单项按破坏性从小到大
      // 排列，所以误触最多落到「刷新」。

      const onMenuKeyDown = (event) => {
        const items = itemRefs.current.filter(Boolean)
        if (items.length === 0) return
        const index = items.indexOf(document.activeElement)
        if (event.key === 'ArrowDown') {
          event.preventDefault()
          items[(index + 1 + items.length) % items.length].focus()
        } else if (event.key === 'ArrowUp') {
          event.preventDefault()
          items[(index - 1 + items.length) % items.length].focus()
        } else if (event.key === 'Home') {
          event.preventDefault()
          items[0].focus()
        } else if (event.key === 'End') {
          event.preventDefault()
          items[items.length - 1].focus()
        } else if (event.key === 'ArrowRight') {
          // 「重启」(1) 和「关闭」(3) 有二级菜单
          const idx = items.indexOf(document.activeElement)
          if (idx === 1 || idx === 3) {
            event.preventDefault()
            openSubmenu(idx === 1 ? 'restart' : 'shutdown', true)
          }
        } else if (event.key === 'ArrowLeft') {
          if (submenu) {
            event.preventDefault()
            closeSubmenu()
          }
        } else if (event.key === 'Tab') {
          setOpen(false)
        }
      }

      const stopTransitionWatch = () => {
        if (watchRef.current === null) return
        window.clearInterval(watchRef.current)
        watchRef.current = null
      }

      // 遮罩不能只靠"窗口消失"退出：helper 可能还没动手，也可能已经失败退出。
      // 每 2 秒问一次 /health；pending 变回 null 就说明这次切换没成，立刻复位。
      const watchTransition = (endpoint) => {
        stopTransitionWatch()
        const startedAt = Date.now()
        const label = endpoint === 'shutdown' ? '关闭' : '重启'
        let stuck = 0
        watchRef.current = window.setInterval(async () => {
          if (phaseRef.current !== endpoint) {
            stopTransitionWatch()
            return
          }
          if (Date.now() - startedAt > 5 * 60 * 1000) {
            stopTransitionWatch()
            phaseRef.current = null
            setPhase(null)
            setError(`${label}在 5 分钟内没有完成，后台可能仍在进行；如果窗口没有关闭，可以再试一次。`)
            window.setTimeout(() => setError(null), 8000)
            return
          }
          const health = await readHealth()
          // 等回答的这两秒里遮罩可能已经被别处撤掉了，别再往上写状态。
          if (phaseRef.current !== endpoint) {
            stopTransitionWatch()
            return
          }
          // 连不上：宿主正在退出，窗口马上也会消失，不要再改状态。
          if (health.kind === 'gone') return
          if (health.kind === 'timeout') {
            stuck += 1
            // 连得上却不回话，连续几次就是宿主进程卡住（窗口还在、请求全挂）。
            // 这种情况下遮罩等多久都不会有结果，收掉并直接给出下一步。
            if (stuck >= HEALTH_STUCK_POLLS) {
              stopTransitionWatch()
              phaseRef.current = null
              setPhase(null)
              setError(`${label}没有完成：宿主进程还在，但一直没有应答。请退出 DSH 后重新打开。`)
              window.setTimeout(() => setError(null), 15000)
            }
            return
          }
          if (health.kind !== 'ok') return
          stuck = 0
          const payload = health.payload
          // helper 明确写了成功：即使窗口还没关，也先把遮罩撤掉。
          if (payload.lastResult !== null && typeof payload.lastResult === 'object' && payload.lastResult.ok === true) {
            stopTransitionWatch()
            phaseRef.current = null
            setPhase(null)
            return
          }
          if (payload.pending === null) {
            stopTransitionWatch()
            phaseRef.current = null
            setPhase(null)
            const reason = payload.lastResult !== null && typeof payload.lastResult === 'object'
              && typeof payload.lastResult.error === 'string' && payload.lastResult.error !== ''
              ? payload.lastResult.error
              : '后台已经退出'
            setError(`${label}没有执行：${reason}。可以再试一次。`)
            window.setTimeout(() => setError(null), 8000)
          }
        }, 2000)
      }

      react.useEffect(() => () => stopTransitionWatch(), [])

      // blocking=true：应用马上就没，盖一层遮罩直到窗口消失。
      // blocking=false：只是排了个定时（或取消），用一条几秒后自动消失的提示就够了。
      const run = async (endpoint, body, options = {}) => {
        if (phaseRef.current !== null) return
        const blocking = options.blocking !== false
        closeSubmenu()
        setOpen(false)
        setError(null)
        if (blocking) {
          phaseRef.current = endpoint
          setPhase(endpoint)
        }
        try {
          const response = await fetch(`/api/dsh-power-menu-mac/${endpoint}`, {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(body ?? {}),
          })
          let payload = {}
          try {
            payload = await response.json()
          } catch {
            payload = {}
          }
          if (!response.ok || payload.ok === false) {
            throw new Error(payload.error || `HTTP ${response.status}`)
          }
          if (payload.scheduled !== undefined) setScheduled(payload.scheduled ?? null)
          if (!blocking) {
            setNotice(options.notice ?? '已设定')
            window.setTimeout(() => setNotice(null), 6000)
          } else {
            // 202 只说明 helper 已经接手，不代表切换会发生。盯住 pending，
            // 别让遮罩一直挂到用户以为界面坏了。
            watchTransition(endpoint)
          }
        } catch (err) {
          stopTransitionWatch()
          phaseRef.current = null
          setPhase(null)
          const message = err instanceof Error ? err.message : String(err)
          setError(`操作未执行：${message}`)
          window.setTimeout(() => setError(null), 7000)
        }
      }

      // 刷新只重载渲染层：应用、Host、会话和正在跑的轮次都不受影响。
      // DSH 自己没有可见的刷新入口（官方那项藏在 `development` 分支后面，打包版
      // 恒被丢弃），而重启一次就会多一条 dsh-auth cookie —— 攒够 71 条请求头就
      // 越过 Node 的 16 KB 上限，桌面版起不来。所以"为了刷新去重启"是最亏的用法，
      // 这个菜单项就是替掉它的。
      const refresh = async () => {
        setOpen(false)
        setError(null)
        const changed = await changedBundles()
        if (changed === null || changed.length === 0) {
          window.location.reload()
          return
        }
        setRefreshWarn(changed)
      }

      /**
       * 关闭当前会话：只让宿主放开这条会话的写租约（`session.lock` 是单写者的，宿主
       * 开着就一直持有），不删文件、不动对话内容。
       *
       * 关掉之后宿主把这条会话从内存里摘掉，它在侧栏里变成一条**冷会话**——但**那一行
       * 不会消失**：侧栏的列表是从磁盘投影扫出来的（`sessionQuery.listSessions` 先读
       * 落盘的 header，再用内存里的实时状态覆盖），本来所有没打开的会话都是冷的，冷≠
       * 不显示。变的是当前那个标签页：它跟会话的实时连接断了，点侧栏那一行重新打开
       * （重新 attach、从磁盘读）就接着能用——这正是它和「关闭 DSH」的区别：应用和别的
       * 会话都不受影响。正在跑的轮次会被打断，所以只在用户点这一项时做。
       */
      const closeCurrentSession = () => {
        const sessionId = currentSessionId()
        if (sessionId === '') {
          setOpen(false)
          setError('这里没有打开的会话可关')
          window.setTimeout(() => setError(null), 6000)
          return
        }
        void run('close-session', { sessionId }, {
          blocking: false,
          notice: '已关闭这条会话：写锁已放开，文件没动。会话还在，重新打开就能接着用',
        })
      }

      /**
       * 重启当前会话：关闭（flush → detach → 等 retirement → 探锁）之后直接刷新页面。
       *
       * 为什么不「关完立刻 openSession」：前端那套打开会话的接口（uiWorkspace.openSession、
       * Session.disconnect 等）都依赖前端 Session 对象的内部状态，而关闭是宿主侧做的，
       * 两边状态不同步时会出现「界面能打字、一发消息就报 cannot append outside a
       * SessionStore」或「会话不可用」——这两种现象都实测踩过（2026-12-13、2026-12-28）。
       *
       * 刷新页面 = 重建全部前端状态，走 DSH 启动时的恢复流程（dsh.sessions.current 指针
       * → session/follow 带 activation → 宿主 promote），和重启 DSH 打开会话同一条路径，
       * 只是不重启宿主本身。对话文件全程没动，内存里的旧对象随宿主释放。
       */
      const restartCurrentSession = () => {
        const sessionId = currentSessionId()
        if (sessionId === '') {
          setOpen(false)
          setError('这里没有打开的会话可重启')
          window.setTimeout(() => setError(null), 6000)
          return
        }
        void (async () => {
          if (phaseRef.current !== null) return
          closeSubmenu()
          setOpen(false)
          setError(null)
          phaseRef.current = 'restart-session'
          setPhase('restart-session')
          try {
            const response = await fetch('/api/dsh-power-menu-mac/close-session', {
              method: 'POST',
              credentials: 'same-origin',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({ sessionId }),
            })
            let payload = {}
            try {
              payload = await response.json()
            } catch {
              payload = {}
            }
            if (!response.ok || payload.ok === false) {
              throw new Error(payload.error || `HTTP ${response.status}`)
            }
            // 关完直接刷新，不做任何"看起来恢复了"的判断。
            // 2026-12-28 的教训：前端界面能打字（composerDisabled=false）≠ 会话已 attach。
            // 这次 close 之后宿主 0 条会话锁，前端却是缓存里的旧 Session 对象，
            // 用户发消息时报「cannot append outside a SessionStore (agent-busy)」。
            // 所有「智能判断」都不可靠，唯一确定的是整页刷新，让 DSH 按启动流程重新加载。
            setNotice('已重启这条会话：正在重新加载…')
            window.setTimeout(() => {
              try { window.location.reload() } catch { /* 手动刷新也行 */ }
            }, 300)
          } catch (err) {
            const message = err instanceof Error ? err.message : String(err)
            setError(message)
            window.setTimeout(() => setError(null), 8000)
          } finally {
            phaseRef.current = null
            setPhase(null)
          }
        })()
      }

      /**
       * 和挂载时的快照比，哪些插件的 client bundle 在这之后被改过。
       * 返回 null 表示"没法判断"（宿主不支持 / 请求失败）——那种情况下不拦，
       * 因为拦错了比不拦更烦人。
       */
      const changedBundles = async () => {
        if (bootBundles === null) return null
        let payload = null
        try {
          const response = await fetch('/api/dsh-power-menu-mac/bundles', { credentials: 'same-origin' })
          if (!response.ok) return null
          payload = await response.json()
        } catch {
          return null
        }
        if (payload === null || payload.ok !== true || payload.supported !== true || !Array.isArray(payload.bundles)) return null
        const changed = []
        for (const item of payload.bundles) {
          if (item === null || typeof item !== 'object' || typeof item.name !== 'string') continue
          if (bootBundles[item.name] !== String(item.rev)) changed.push(item.name)
        }
        return changed
      }

      /**
       * 盯住 client bundle 的漂移。
       *
       * 这次会话里只要有插件的 `client.js` 被写过，刷新就会让它加载失败：宿主在
       * **启动时**生成 manifest，每个 bundle 的 revision 记在里面，而刷新只重载渲染
       * 层、不重算 manifest。所以重点不是"拦住刷新"，而是**提前发现、喊人去重启**：
       * 每 30 秒查一次，窗口重新获得焦点时再查一次，漂移了就挂一条常驻横幅。
       */
      react.useEffect(() => {
        if (bootBundles === null) return undefined
        let alive = true
        const check = async () => {
          const changed = await changedBundles()
          if (!alive || changed === null || driftDismissed.current) return
          setDrift(changed.length === 0 ? null : changed)
        }
        void check()
        const timer = window.setInterval(() => {
          void check()
        }, 30000)
        const onWake = () => {
          void check()
        }
        window.addEventListener('focus', onWake)
        document.addEventListener('visibilitychange', onWake)
        return () => {
          alive = false
          window.clearInterval(timer)
          window.removeEventListener('focus', onWake)
          document.removeEventListener('visibilitychange', onWake)
        }
      }, [bootBundles])

      /**
       * Cmd/Ctrl+R、F5：先比一次 bundle 版本再决定刷不刷。
       *
       * 这里不再依赖轮询的结果——按下快捷键的那一刻就查，所以没有"最多 30 秒"的
       * 空窗。捕获阶段拦，免得被宿主自己的快捷键先吃掉；查不出来（宿主不支持 / 请求
       * 失败）就和原来一样放行，拦错了比不拦更烦人。
       */
      react.useEffect(() => {
        const onKeyDown = (event) => {
          const key = typeof event.key === 'string' ? event.key.toLowerCase() : ''
          const reload = key === 'f5' || (key === 'r' && (event.metaKey || event.ctrlKey))
          if (!reload) return
          event.preventDefault()
          event.stopPropagation()
          void (async () => {
            const changed = await changedBundles()
            if (changed !== null && changed.length > 0) {
              setRefreshWarn(changed)
              return
            }
            window.location.reload()
          })()
        }
        window.addEventListener('keydown', onKeyDown, true)
        return () => window.removeEventListener('keydown', onKeyDown, true)
      }, [bootBundles])

      /**
       * 兜底二：菜单栏 / 地址栏 / 右键菜单触发的刷新接不到 keydown，用 beforeunload
       * 留一道。浏览器会用它自己的通用文案；桌面壳里由宿主决定，最差是静默拦下。
       */
      react.useEffect(() => {
        if (drift === null) return undefined
        const onBeforeUnload = (event) => {
          event.preventDefault()
          event.returnValue = ''
        }
        window.addEventListener('beforeunload', onBeforeUnload)
        return () => window.removeEventListener('beforeunload', onBeforeUnload)
      }, [drift])

      const minutes = Number.parseInt(minutesText, 10)
      const minutesValid = Number.isInteger(minutes) && minutes >= 1 && minutes <= 1440
      const clockOf = (timestamp) => {
        const date = new Date(timestamp)
        return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
      }
      const actionText = (action) => (
        action === 'shutdown' || action === 'wait-shutdown' ? '关闭'
          : action === 'restart' || action === 'wait-restart' ? '重启'
            : '先关后启'
      )
      const remainingLabel = remainingMs === null
        ? ''
        : (() => {
            const total = Math.ceil(remainingMs / 1000)
            const mins = Math.floor(total / 60)
            const secs = total % 60
            return mins > 0 ? `${String(mins)}:${String(secs).padStart(2, '0')}` : `${String(secs)} 秒`
          })()
      const waitingText = runningAgents === null
        ? '等待 AI 空闲'
        : runningAgents === 0 ? '即将执行' : `等待 ${runningAgents} 个 AI 空闲`
      const countdownText = scheduled === null
        ? ''
        : remainingMs === 0
          ? (scheduled.waitForIdle === true ? waitingText : '即将执行')
          : `${remainingLabel} 后${actionText(scheduled.action)}`
      const scheduleLabel = scheduled === null
        ? '定时'
        : scheduled.waitForIdle === true && scheduled.minutes === 0
          ? countdownText
          : `定时（${countdownText}）`
      const minutesLabel = minutesValid ? String(minutes) : 'N'

      const openDialog = () => {
        setOpen(false)
        setError(null)
        setDialog(true)
      }

      const scheduleAction = (action, notice, waitForIdle = false) => {
        const waitOnly = action === 'wait-shutdown' || action === 'wait-restart'
        if (!waitOnly && !minutesValid) return
        setDialog(false)
        run('schedule', waitOnly ? { action } : { action, minutes, waitForIdle }, {
          blocking: action === 'restart-delayed',
          notice,
        })
      }

      const menuBody = [
        h(MenuItem, {
          icon: h(RefreshIcon, { size: 21 }),
          label: '刷新',
          'data-dsh-power-action': 'refresh',
          itemRef: (el) => { itemRefs.current[0] = el },
          onSelect: refresh,
        }),
        // 「重启」和「关闭」各带一个二级菜单，往左弹出，两个组互不混。
        h(MenuItem, {
          icon: h(RestartIcon, { size: 21 }),
          label: '重启',
          'data-dsh-power-action': 'restart-menu',
          'aria-haspopup': 'menu',
          'aria-expanded': submenu === 'restart' ? 'true' : 'false',
          itemRef: (el) => { itemRefs.current[1] = el },
          onMouseEnter: () => openSubmenu('restart', false),
          onMouseLeave: scheduleSubClose,
          onSelect: () => openSubmenu('restart', true),
        }),
        h(MenuItem, {
          icon: h(ClockIcon, { size: 21 }),
          label: scheduleLabel,
          'data-dsh-power-action': 'schedule',
          itemRef: (el) => { itemRefs.current[2] = el },
          onMouseEnter: scheduleSubClose,
          onSelect: openDialog,
        }),
        h(MenuItem, {
          icon: h(PowerIcon, { size: 21 }),
          label: '关闭',
          'data-dsh-power-action': 'shutdown-menu',
          'aria-haspopup': 'menu',
          'aria-expanded': submenu === 'shutdown' ? 'true' : 'false',
          itemRef: (el) => { itemRefs.current[3] = el },
          onMouseEnter: () => openSubmenu('shutdown', false),
          onMouseLeave: scheduleSubClose,
          onSelect: () => openSubmenu('shutdown', true),
        }),
      ]

      const menu = open && h('div', {
        ref: menuRef,
        className: 'dshpm-menu',
        role: 'menu',
        'data-dshpm-menu': '',
        'aria-label': '电源菜单',
        // 先挂上去、量完真实尺寸再显示：anchor 还没算出来时用 visibility 藏起来，
        // 免得卡片先在窗口边缘闪一帧再跳位。
        style: anchor === null ? { top: 0, left: 0, visibility: 'hidden' } : { ...anchor, visibility: 'visible' },
        onMouseEnter: cancelHoverClose,
        onMouseLeave: scheduleHoverClose,
        onKeyDown: onMenuKeyDown,
      }, menuBody)

      // 两组二级菜单内容不同：「重启」→ 重启会话 / 重启 DSH；「关闭」→ 关闭会话 / 关闭 DSH。
      const triggerIndex = submenu === 'restart' ? 1 : 3
      const subChildren = submenu === 'restart'
        ? [
          h(MenuItem, {
            icon: h(CloseSessionIcon, { size: 19 }),
            label: '重启会话',
            itemRef: (el) => { subItemRefs.current[0] = el },
            'data-dsh-power-action': 'restart-session',
            title: '重启当前这条会话（对话不丢）；卡住的会话单独重启，不用重启整个 DSH',
            onSelect: () => {
              closeSubmenu()
              restartCurrentSession()
            },
          }),
          h(MenuItem, {
            icon: h(RestartIcon, { size: 19 }),
            label: '重启 DSH',
            itemRef: (el) => { subItemRefs.current[1] = el },
            'data-dsh-power-action': 'restart',
            title: '结束整个 DeepSeek Harness 桌面应用并重新拉起',
            onSelect: () => {
              closeSubmenu()
              void run('restart')
            },
          }),
        ]
        : [
          h(MenuItem, {
            icon: h(CloseSessionIcon, { size: 19 }),
            label: '关闭会话',
            itemRef: (el) => { subItemRefs.current[0] = el },
            'data-dsh-power-action': 'close-session',
            title: '让宿主放开这条会话的写锁（不删文件、不动内容）',
            onSelect: () => {
              closeSubmenu()
              closeCurrentSession()
            },
          }),
          h(MenuItem, {
            icon: h(PowerIcon, { size: 19 }),
            label: '关闭 DSH',
            itemRef: (el) => { subItemRefs.current[1] = el },
            'data-dsh-power-action': 'shutdown',
            title: '关闭整个 DSH 桌面应用',
            onSelect: () => {
              closeSubmenu()
              void run('shutdown')
            },
          }),
        ]

      const submenuCard = open && submenu && h('div', {
        ref: subRef,
        className: 'dshpm-menu dshpm-submenu',
        role: 'menu',
        'data-dshpm-submenu': submenu,
        'aria-label': submenu === 'restart' ? '重启' : '关闭',
        style: subAnchor === null ? { top: 0, left: 0, visibility: 'hidden' } : { ...subAnchor, visibility: 'visible' },
        onMouseEnter: () => {
          cancelSubClose()
          cancelHoverClose()
        },
        onMouseLeave: scheduleSubClose,
        onKeyDown: (event) => {
          const items = subItemRefs.current.filter(Boolean)
          if (items.length === 0) return
          const index = items.indexOf(document.activeElement)
          if (event.key === 'ArrowDown') {
            event.preventDefault()
            items[(index + 1 + items.length) % items.length].focus()
          } else if (event.key === 'ArrowUp') {
            event.preventDefault()
            items[(index - 1 + items.length) % items.length].focus()
          } else if (event.key === 'ArrowLeft' || event.key === 'Tab') {
            event.preventDefault()
            closeSubmenu()
            itemRefs.current[triggerIndex]?.focus?.()
          }
        },
      }, ...subChildren)

      const chip = scheduled !== null && chipAnchor !== null && !open && !dialog && h('div', {
        className: 'dshpm-chip',
        style: chipAnchor,
        'data-dshpm-chip': '',
      },
      h('span', null, countdownText),
      h('button', {
        type: 'button',
        className: 'dshpm-chip-cancel',
        title: '取消定时',
        'aria-label': '取消定时',
        onClick: () => run('cancel', {}, { blocking: false, notice: '已取消定时' }),
      }, '×'))

      const dialogAction = (icon, label, action, onSelect) => h('button', {
        type: 'button',
        className: 'dshpm-dialog-action',
        'data-dsh-power-action': action,
        onClick: onSelect,
      },
      h('span', { className: 'dshpm-icon' }, icon),
      h('span', { className: 'dshpm-label' }, label))

      // 居中的模态弹窗：菜单里点「定时」打开，Esc 或点背景关闭。
      const dialogLayer = dialog && h('div', {
        className: 'dshpm-backdrop',
        'data-dshpm-backdrop': '',
        onMouseDown: (event) => {
          if (event.target === event.currentTarget) setDialog(false)
        },
      },
      h('div', {
        className: 'dshpm-dialog',
        role: 'dialog',
        'aria-modal': 'true',
        'aria-label': '定时',
      },
      h('h2', { className: 'dshpm-dialog-title' }, '定时'),
      h('div', { className: 'dshpm-field' },
        h('input', {
          ref: minutesRef,
          className: 'dshpm-input',
          type: 'number',
          min: 1,
          max: 1440,
          step: 1,
          value: minutesText,
          'aria-label': '分钟数',
          'data-dshpm-minutes': '',
          onChange: (event) => setMinutesText(event.target.value),
        }),
        h('span', { className: 'dshpm-field-label' }, '分钟后')),
      h('p', { className: 'dshpm-hint' },
        minutesValid ? `将在 ${clockOf(Date.now() + minutes * 60000)} 执行` : '请输入 1–1440 的整数'),
      dialogAction(h(ClockIcon, { size: 21 }), `${minutesLabel} 分钟后关闭`, 'schedule-shutdown',
        () => scheduleAction('shutdown', `已设定：${minutesLabel} 分钟后关闭`)),
      dialogAction(h(RestartIcon, { size: 21 }), `${minutesLabel} 分钟后重启`, 'schedule-restart',
        () => scheduleAction('restart', `已设定：${minutesLabel} 分钟后重启`)),
      !(host !== null && host.web && host.supervised) && dialogAction(h(PowerIcon, { size: 21 }), `现在关闭，${minutesLabel} 分钟后启动`, 'schedule-restart-delayed',
        () => scheduleAction('restart-delayed', '')),
      dialogAction(h(ClockIcon, { size: 21 }), '等 AI 空闲后关闭', 'wait-shutdown',
        () => scheduleAction('wait-shutdown', '已设定：等 AI 空闲后关闭')),
      dialogAction(h(RestartIcon, { size: 21 }), '等 AI 空闲后重启', 'wait-restart',
        () => scheduleAction('wait-restart', '已设定：等 AI 空闲后重启')),
      scheduled !== null && dialogAction(h(CancelIcon, { size: 21 }), '取消已设定的定时', 'cancel-schedule',
        () => { setDialog(false); run('cancel', {}, { blocking: false, notice: '已取消定时' }) }),
      h('div', { className: 'dshpm-dialog-footer' },
        h('button', {
          type: 'button',
          className: 'dshpm-dialog-cancel',
          onClick: () => setDialog(false),
        }, '取消'))))

      // 刷新前的拦截：插件文件在本次会话期间被改过，刷新会让那些条目加载失败。
      const refreshLayer = refreshWarn !== null && h('div', {
        className: 'dshpm-backdrop',
        'data-dshpm-refresh-warn': '',
        onMouseDown: (event) => {
          if (event.target === event.currentTarget) setRefreshWarn(null)
        },
      },
      h('div', {
        className: 'dshpm-dialog',
        role: 'dialog',
        'aria-modal': 'true',
        'aria-label': '插件文件已改动',
      },
      h('h2', { className: 'dshpm-dialog-title' }, '插件文件已改动'),
      h('p', { className: 'dshpm-dialog-text' },
        '这些插件的代码在你打开页面之后被改过，刷新会让它们加载失败——DSH 的 bundle 按版本发布，旧版本会被直接拒绝，页面会变成「请关闭应用并重新安装」。'),
      h('ul', { className: 'dshpm-dialog-list' },
        refreshWarn.slice(0, 6).map((item) => h('li', { key: item }, item)),
        refreshWarn.length > 6 && h('li', { key: 'more' }, `…还有 ${String(refreshWarn.length - 6)} 个`)),
      h('p', { className: 'dshpm-dialog-text' }, '重启才会重新扫描磁盘，拿到新的版本号。'),
      dialogAction(h(RestartIcon, { size: 21 }), '重启DSH（推荐）', 'refresh-warn-restart',
        () => { setRefreshWarn(null); run('restart') }),
      dialogAction(h(RefreshIcon, { size: 21 }), '仍然刷新（这些插件会挂）', 'refresh-warn-force',
        () => { setRefreshWarn(null); window.location.reload() }),
      h('div', { className: 'dshpm-dialog-footer' },
        h('button', {
          type: 'button',
          className: 'dshpm-dialog-cancel',
          onClick: () => setRefreshWarn(null),
        }, '取消'))))

      // 每个阶段说自己的话。以前是三元链，只有 shutdown / restart-delayed 有专属
      // 文案，其余全落到「正在重启DSH…」——于是点「重启会话」也会说在重启 DSH，
      // 让人以为整个应用要重启（2026-12-09 截图确认）。
      const PHASE_TEXT = {
        shutdown: '正在关闭DSH…',
        'restart-delayed': '正在关闭，稍后自动重启…',
        restart: '正在重启DSH…',
        'restart-session': '正在重启这条会话…',
        'close-session': '正在关闭这条会话…',
      }
      const overlay = phase !== null && h('div', { className: 'dshpm-overlay' },
        h('div', { className: 'dshpm-toast', role: 'status', 'aria-live': 'assertive' },
          h('span', { className: 'dshpm-spinner' }),
          h('span', null, PHASE_TEXT[phase] ?? '正在处理…')))

      const errorToast = error !== null && h('div', { className: 'dshpm-error', role: 'alert' }, error)
      const noticeToast = notice !== null && h('div', { className: 'dshpm-notice', role: 'status' }, notice)


      const trigger = h('div', {
        className: placement === 'floating' ? 'dshpm-root dshpm-root-floating' : 'dshpm-root',
      },
        h('button', {
          ref: triggerRef,
          type: 'button',
          className: 'dshpm-trigger',
          title: '电源',
          'aria-label': '电源菜单',
          'aria-haspopup': 'menu',
          'aria-expanded': open ? 'true' : 'false',
          'data-dshpm-slot': placement,
          // 焦点留在按钮上，所以方向键要在这里接住：ArrowDown 进第一项、ArrowUp 进
          // 最后一项（`onMenuKeyDown` 用 activeElement 定位，按钮不在菜单里时下标是 -1）。
          onKeyDown: open ? onMenuKeyDown : undefined,
          // 悬停即展开，无需点击。点击仍保留：把焦点交给按钮，方向键才接得住
          // （有的 WebKit 里点按钮不会自动聚焦）。它不再 toggle —— 悬停已经展开时
          // 再点一下不该把菜单关掉，关闭交给移开鼠标 / Esc / 点外部 / 选中某项。
          onMouseEnter: openOnHover,
          onMouseLeave: scheduleHoverClose,
          onClick: () => {
            cancelHoverClose()
            setError(null)
            setOpen(true)
            triggerRef.current?.focus()
          },
        }, h(PowerIcon, { size: 16 }), scheduled !== null && h('span', { className: 'dshpm-dot' })))

      const layers = h(react.Fragment, null, chip, menu, submenuCard, dialogLayer, refreshLayer, overlay, noticeToast, errorToast)
      const canPortal = createPortal !== null && typeof document !== 'undefined'
      return h(react.Fragment, null,
        trigger,
        canPortal ? createPortal(layers, document.body) : layers)
    }

    function PowerMenuSlot() {
      const [mount, setMount] = react.useState(null)
      // 会话页之外没有会话头，按钮改为固定在窗口右上角（见 .dshpm-root-floating）。
      const [floating, setFloating] = react.useState(false)

      react.useLayoutEffect(() => {
        let node = null
        let observer = null

        const detach = () => {
          if (node === null) return
          node.remove()
          node = null
          setMount(null)
        }

        // force：连"锚点是否可见"也重新判定一次。只在换页/改尺寸时用，
        // 因为读 getClientRects() 会强制一次布局，而流式输出时 mutation 很密。
        // topbar 槽是例外：它随时可能被 topbar 关掉，必须每次判一次可见。
        const ensure = (force) => {
          // dsh-topbar 的条内挂载位优先；它不可见（topbar 关掉）时退回会话头 corner。
          // 槽还在 DOM 里、只是被 topbar 藏起来时也要能退回，所以这里每次都要读一次 rects。
          const topbar = document.querySelector('[data-dsh-topbar-slot]')
          const slot = topbar !== null && topbar.getClientRects().length > 0
            ? topbar
            : document.querySelector('[data-conversation-header-corner]')
          if (slot === null) {
            detach()
            setFloating(true)
            return
          }
          if (node === null || force === true) {
            // 切面板时列容器不一定卸载，锚点可能留在 DOM 里但不可见；
            // 这时候把按钮塞进去等于藏起来，所以退回浮层。
            if (slot.getClientRects().length === 0) {
              detach()
              setFloating(true)
              return
            }
          }
          setFloating(false)
          let appended = false
          if (node === null) {
            node = document.createElement('span')
            node.setAttribute('data-dshpm-mount', '')
            node.style.cssText = 'display:inline-flex;align-items:center;margin-left:4px;'
            setMount(node)
            appended = true
          }
          if (node.parentElement !== slot || slot.lastElementChild !== node) {
            slot.appendChild(node)
            appended = true
          }
          if (appended) {
            // 0.1.16 also forced a header reflow after appending. Without it,
            // the welcome screen's native left panel icon only appears after
            // the user manually resizes the window.
            void slot.offsetHeight
            window.requestAnimationFrame(() => window.dispatchEvent(new Event('resize')))
          }
        }

        const onRouteChange = () => ensure(true)

        ensure(true)
        // 0.1.16 caught the welcome header's delayed corner with a 500ms
        // interval. Observe the document instead: the corner can appear after
        // the first layout (the welcome screen does this), and a resize alone
        // is not guaranteed to fire.
        observer = new MutationObserver(() => ensure(false))
        observer.observe(document.body, { childList: true, subtree: true })
        window.addEventListener('resize', onRouteChange)
        window.addEventListener('hashchange', onRouteChange)
        return () => {
          observer.disconnect()
          window.removeEventListener('resize', onRouteChange)
          window.removeEventListener('hashchange', onRouteChange)
          detach()
        }
      }, [])

      if (floating) {
        // 挂到 body 上：fixed 才真正相对视口，也不会被 frame 的层叠或裁剪影响。
        const button = h(PowerMenuButton, { placement: 'floating' })
        return createPortal !== null ? createPortal(button, document.body) : button
      }
      if (mount === null || createPortal === null) return null
      return createPortal(h(PowerMenuButton, { placement: 'header' }), mount)
    }

    /**
     * Whether this window is on macOS.
     *
     * The shell marks `<html data-platform="darwin">`; a plain browser carries no
     * such marker, so the user agent decides there. Anything else keeps the
     * button off screen: the host half speaks POSIX (`ps`, `kill`, `lsappinfo`),
     * and a button that cannot work is worse than no button.
     */
    function onMac() {
      try {
        const marked = document.documentElement?.getAttribute?.('data-platform')
        if (typeof marked === 'string' && marked !== '') return marked === 'darwin'
        return /Mac OS X|Macintosh/u.test(String(navigator.userAgent ?? ''))
      } catch {
        return false
      }
    }

    /**
     * 当前会话的 id。
     *
     * 电源按钮挂在 `shell.overlay` 上（那是个 root 级插槽，欢迎页也在），拿不到会话
     * 的 props，所以从 DOM 上读：宿主把会话 id 写在对话区根节点上
     * （`data-conversation-session`）。开了多个标签页时可能同时有几个对话区，取可见的
     * 那一个——不可见的那些 `getClientRects()` 是空的。
     *
     * 读不到就返回空串，调用方据此告诉用户「这里没有打开的会话」，而不是瞎关一个。
     */
    function currentSessionId() {
      try {
        const nodes = document.querySelectorAll('[data-conversation-session]')
        for (const node of nodes) {
          if (typeof node.getClientRects === 'function' && node.getClientRects().length === 0) continue
          const id = node.getAttribute('data-conversation-session')
          if (typeof id === 'string' && id !== '') return id
        }
      } catch {
        // DOM 不在预期形状：当作没有会话
      }
      return ''
    }

    /**
     * 插件管理页里属于这个插件自己的配置页（slot: `plugins.row.config`）。
     *
     * 注册之后「包含的组件」那一行会多出一个配置控件，点开就是
     * `#/panel/plugins/dsh-power-menu-mac/dsh-power-menu-mac`。
     *
     * `view: 'summary'` 只用在一句话摘要里；`view: 'page'` 才是完整表单。
     * 页面契约要求「只有保存才写入」，所以这里的输入只是本地暂存，点保存才 POST。
     */
    function PowerMenuConfigPage({ view }) {
      const [minutes, setMinutes] = react.useState('10')
      const [guidance, setGuidance] = react.useState(true)
      const [text, setText] = react.useState('')
      const [defaultText, setDefaultText] = react.useState('')
      const [ready, setReady] = react.useState(false)
      const [busy, setBusy] = react.useState(false)
      const [status, setStatus] = react.useState(null)

      react.useEffect(() => {
        let alive = true
        fetch('/api/dsh-power-menu-mac/config', { credentials: 'same-origin' })
          .then((response) => (response.ok ? response.json() : null))
          .then((payload) => {
            if (!alive) return
            if (payload === null || payload.ok !== true) {
              setStatus('读取配置失败')
              return
            }
            const fallback = typeof payload.defaultGuidanceText === 'string' ? payload.defaultGuidanceText : ''
            const stored = typeof payload.restartGuidanceText === 'string' ? payload.restartGuidanceText : ''
            setDefaultText(fallback)
            setMinutes(String(payload.delayedRestartMinutes))
            setGuidance(payload.restartGuidance !== false)
            // 输入框里永远是能直接看、直接改的具体文字；"跟随内置默认"用空串表示，
            // 所以在界面上把它展开成默认那句。
            setText(stored === '' ? fallback : stored)
            setReady(true)
          })
          .catch(() => { if (alive) setStatus('读取配置失败') })
        return () => { alive = false }
      }, [])

      if (view === 'summary') {
        return `定时默认 ${minutes} 分钟 · 提示词${guidance ? '开' : '关'}`
      }

      const save = async () => {
        const parsed = Number.parseInt(minutes, 10)
        if (!Number.isInteger(parsed) || parsed < 1 || parsed > 1440) {
          setStatus('分钟数需要是 1–1440 的整数')
          return
        }
        setBusy(true)
        setStatus(null)
        try {
          const response = await fetch('/api/dsh-power-menu-mac/config', {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({
              delayedRestartMinutes: parsed,
              restartGuidance: guidance,
              // 与默认那句相同就由宿主收敛成空串（"继续跟随默认"），这里原样提交。
              restartGuidanceText: text,
            }),
          })
          const payload = await response.json().catch(() => ({}))
          if (!response.ok || payload.ok === false) {
            throw new Error(payload.error || `HTTP ${response.status}`)
          }
          setStatus('已保存，下一个请求生效')
        } catch (error) {
          setStatus(`保存失败：${error instanceof Error ? error.message : String(error)}`)
        } finally {
          setBusy(false)
        }
      }

      return h('div', { className: 'dshpm-cfg' },
        h('div', { className: 'dshpm-cfg-field' },
          h('label', { className: 'dshpm-cfg-label', htmlFor: 'dshpm-cfg-minutes' }, '定时弹窗的默认分钟数'),
          h('input', {
            id: 'dshpm-cfg-minutes',
            className: 'dshpm-cfg-input',
            type: 'number',
            min: 1,
            max: 1440,
            step: 1,
            value: minutes,
            disabled: !ready,
            onChange: (event) => { setMinutes(event.target.value); setStatus(null) },
          }),
          h('p', { className: 'dshpm-cfg-hint' },
            '1–1440。弹窗里每次都能临时改数字，这里只决定打开弹窗时的默认值。')),
        h('div', { className: 'dshpm-cfg-field' },
          h('label', { className: 'dshpm-cfg-check' },
            h('input', {
              type: 'checkbox',
              checked: guidance,
              disabled: !ready,
              onChange: (event) => { setGuidance(event.target.checked); setStatus(null) },
            }),
            '注入提示词')),
        h('div', { className: 'dshpm-cfg-field' },
          h('label', { className: 'dshpm-cfg-label', htmlFor: 'dshpm-cfg-text' }, '提示词内容'),
          h('textarea', {
            id: 'dshpm-cfg-text',
            className: 'dshpm-cfg-textarea',
            value: text,
            disabled: !ready || !guidance,
            maxLength: 2000,
            placeholder: defaultText,
            onChange: (event) => { setText(event.target.value); setStatus(null) },
          }),
          h('p', { className: 'dshpm-cfg-hint' }, `${String(text.length)}/2000`)),
        h('div', { className: 'dshpm-cfg-actions' },
          h('button', {
            type: 'button',
            className: 'dshpm-cfg-button',
            disabled: !ready || busy,
            onClick: save,
          }, busy ? '保存中…' : '保存'),
          status !== null && h('p', { className: 'dshpm-cfg-status' }, status)))
    }

    function apply(ctx) {
      if (!onMac()) return
      ensureCss()
      // 0.1.16 mounted this through `shell.overlay`, which is root-scoped and
      // therefore present on the no-session welcome screen too. The component
      // itself waits for `[data-conversation-header-corner]` and appends the
      // power button inside it, after the native sidebar toggle.
      ctx.slots.inject('shell.overlay', () => ctx.slots.register({
        name: 'shell.overlay',
        id: 'dsh-power-menu-mac',
        order: 100,
        registrant: 'dsh-power-menu-mac',
      }, PowerMenuSlot))

      // 插件管理页里这一行的配置页。key 的格式是 `<包名>#<行 id>`，行 id 来自
      // cordis.patch.yml 里那一行的 `id`，两个都是 dsh-power-menu-mac。
      // 注册成功后「包含的组件」那一行会多出一个配置控件。
      ctx.slots.inject('plugins.row.config', () => ctx.slots.register({
        name: 'plugins.row.config',
        key: 'dsh-power-menu-mac#dsh-power-menu-mac',
        registrant: 'dsh-power-menu-mac',
      }, PowerMenuConfigPage))
    }

    exports.apply = apply
    exports.inject = inject
    return module.exports
  },
})
