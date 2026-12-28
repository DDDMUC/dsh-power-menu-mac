# dsh-power-menu-mac

<p align="center">
  <a href="https://www.npmjs.com/package/dsh-power-menu-mac"><img alt="npm version" src="https://img.shields.io/npm/v/dsh-power-menu-mac?color=4d6bfe"></a>
  <a href="https://www.npmjs.com/package/dsh-power-menu-mac"><img alt="npm downloads" src="https://img.shields.io/npm/dw/dsh-power-menu-mac"></a>
  <a href="https://github.com/DDDMUC/dsh-power-menu-mac/stargazers"><img alt="GitHub stars" src="https://img.shields.io/github/stars/DDDMUC/dsh-power-menu-mac?color=eac54f"></a>
  <a href="LICENSE"><img alt="license" src="https://img.shields.io/npm/l/dsh-power-menu-mac"></a>
</p>

> ⭐ **如果这个项目对你有帮助，欢迎点个 Star 支持一下。**
>
> ⭐ **If you find this project useful, a star is appreciated.**

给 DeepSeek Harness 桌面版（**macOS**）加一个右上角电源按钮：悬停即展开，里面有 **刷新**、**重启**、**定时**、**关闭** 四项。**每次关闭或重启前，它自动把旧的登录 cookie 清到只剩最近三条**——DSH 每次启动都会下发一个新名字的 `dsh-auth-*` 却从不清旧的，攒到 71 条时 `Cookie` 请求头就超过 Node 默认的 16 KB 上限，宿主回 431、桌面壳报 `Web authentication failed`。电源菜单让重启变得随手可点，这个问题反而来得更快，所以清理是电源菜单不可或缺的职责。

> macOS 专用 · 只支持 DSH Desktop · **重启前自动清理登录 cookie** · 纯本地 · 无外部依赖 · MIT
>
> 这是 [xichen-62/dsh-power-menu](https://github.com/xichen-62/dsh-power-menu)（Windows 版）的 **macOS 移植**，按 MIT 许可独立发布。原版的版权与思路保留在 [LICENSE](LICENSE) 和 [致谢](#致谢) 里。

![电源菜单截图](docs/screenshot.png)

## 为什么做这个

DSH Desktop 关窗口只是收进 Dock，真正退出或重启要走菜单栏；而改插件、改配置之后又经常需要重启一次。这个插件把这两步搬到会话标题栏右上角：一个电源键，两项操作，点完就走。

原版只支持 Windows —— 它靠 `taskkill` 结束进程、靠 PowerShell 读进程表和窗口句柄。macOS 上这些都没有，所以这里把它们换成了 POSIX 的做法，并且补上了原版在 Mac 上做不到的两件事：**重启会验证新进程真的注册到了窗口服务器**，以及**每次重启前自动修剪登录 cookie**。

后一件事是电源菜单自己带来的：以前重启要走菜单栏，一天做不了几次；现在右上角随手就能重启，重启次数上去了，cookie 累积也就快了。这个失败不是「偶发的登录问题」——它是可复现的、会随重启次数必然出现的问题（实测 71 条触发），而且一旦触发，桌面壳只会报一句 `Web authentication failed`，看不出跟 cookie 有任何关系。所以插件在应用退出后、新实例拉起前直接把 `dsh-auth-*` 修剪到最近三条，不让它攒起来。

## 功能

- **右上角电源按钮**：会话页里位于标题栏图标行最右侧（顺序为「布局 / 侧栏 / 电源」）；插件、自动化任务这类**没有会话标题栏的页面**，按钮改为固定在窗口右上角，换页不消失。
- **重启前自动清理登录 cookie，不会越用越登不上**：宿主每次启动都会下发一个**新名字**的 `dsh-auth-*` cookie，旧的一个都不清；cookie 不区分端口，所有端口上的宿主共用同一批。攒到 71 条时 `Cookie` 请求头达 16.1 KB，越过 Node 默认的 16 KB 上限，宿主回 431、桌面壳报 `Web authentication failed`（实测，重启越频繁越快）。插件在应用退出后、新实例拉起前把旧的删到只剩最近三条，同步完成，约 30ms。
- **悬停即展开，无需点击**：鼠标移到电源按钮上面板就出现，移开自动收起（按钮和菜单之间留 220ms 过渡，不会一离开就闪没）；点击仍可把焦点交给按钮，接着用 `↑` / `↓` / `Enter` 操作。弹窗或执行遮罩期间不会误展开。
- **空会话也显示**：欢迎页和对话内使用同一个挂载位置，透明无底色，不会破坏主题，也不会出现两个按钮。
- **四项 + 一个二级菜单**：刷新 / 重启 / 定时 / 关闭；「重启」和「关闭」各带二级菜单：「重启」展开「重启会话 / 重启 DSH」，「关闭」展开「关闭会话 / 关闭 DSH」（悬浮、点击、→、回车均可展开），白色圆角卡片、悬浮阴影、左侧线性图标 + 右侧文本，按破坏性从小到大排，误触最多落到「刷新」。
- **菜单不会跑出窗口**：它是渲染层里的 DOM 卡片，Electron 不会让它溢出到窗口外（能溢出的是系统级原生菜单，插件够不到主进程）。所以主菜单贴着按钮右缘、二级菜单**往左长**——贴着主菜单左缘再往左一格弹出，竖直方向跟「关闭」那一项对齐；左边实在放不下才退到与主菜单重叠。宽高都按实测尺寸夹在窗口内。
- **刷新**：只重载这一层页面，应用和 Host 都不动。**点之前会先比对插件文件**：如果某个 `client.js` 在你打开页面之后被改过，刷新会让它（及同组的条目）加载失败，这时会弹框列出改动的插件，建议改走重启。
- **关闭 → 关闭会话**：只让宿主放开这条会话的写租约（`session.lock` 是单写者的，宿主开着就一直持有），**不删文件、不动对话内容**，别的会话和应用都不受影响。关掉之后宿主会把这条会话从内存里摘掉，它变成一条**冷会话**：列表是磁盘投影（`sessionQuery.listSessions` 先读落盘的 header，再用内存里的实时状态覆盖），而冷会话本来就会照常列出来——重启后侧栏能看到昨天所有会话就是证据，所以这一行**不会因为 detach 被删掉**。变的是当前那个标签页：它跟会话的实时连接断了，重新打开（重新 attach、从磁盘读）就接着能用。四步：`sessions.flush` 落盘 → `sessions.store.get(id).detach()` 摘掉 entered 记录（派发 `session/disposed`）→ 等 `sessionPersistence.retirements` 收完尾 → 用 `open(id,'write')` 探一次，拿到写所有权才算成功（200ms × 12 次）。少了第三步，持久层的收尾 drain 会把会话目录按旧 header 挂回去。**正在回答的会话不让关**（返回 409：等它跑完，或用「重启」打断）——detach 会打断那一轮，agent 还可能往已经关掉的写句柄里写。
- **关闭 → 重启会话**：先执行上面「关闭会话」的四步（落盘、释放写锁、从内存摘除），然后**直接刷新页面**。刷新会重建全部前端状态，走 DSH 启动时的恢复流程（`dsh.sessions.current` 指针 → `session/follow` 带 activation → 宿主 `promote`），和重启 DSH 打开会话同一条路径，只是不重启宿主本身。**对话内容不丢**（文件没动），宿主里那条会话对象是新建的，内存膨胀随之清掉。
  - 为什么不做「关完立刻 `openSession`、不刷新」：实测三次都出问题——`openSession` 只切视图不激活 agent（界面「会话不可用」）；复位后再开则出现「界面能打字、一发消息就报 `cannot append outside a SessionStore`」。前端那套接口的状态和宿主侧关闭不同步，只有刷新是确定的。
- **重启**：结束整个应用，等旧端口释放后用原可执行文件重新拉起，窗口自动回来。
- **定时**：点开一个居中的弹窗，先填分钟数，再从三种里选一种 ——「N 分钟后关闭」（到点才关，期间照常用）、「N 分钟后重启」（到点关掉再开）、「现在关闭，N 分钟后启动」（立刻关，过一会儿自己回来）。弹窗会显示换算出的执行时刻，打开时焦点已在输入框里、直接打字就能改；有定时在等的时候，弹窗里多一行「取消已设定的定时」。Esc 或点背景关闭。排定之后**按钮正下方出现一个倒计时胶囊**（「3:43 后关闭」，右侧一个 × 直接取消），每秒跳；电源按钮右上角另有一个小圆点，菜单打开时胶囊让位、圆点还在。页面刷新后靠 `/config` 恢复，不用重新设。
- **关闭 → DSH**：结束整个 DeepSeek Harness 桌面应用（Electron 主进程 + Host），不重新启动。
- **重启会验证真的回来了**：新进程必须**注册到 macOS 窗口服务器**（`lsappinfo`）并活过启动宽限期，才算成功；只是「进程还在」不算。
- **键盘可用**：`↑` / `↓` / `Home` / `End` 在主菜单四项间移动，`Enter` / 空格执行；在「关闭」上按 `→` 或回车展开二级菜单并聚焦第一项，`←` 退回，`Esc` 先收二级、再收主菜单，点菜单外部也能关。
- **执行反馈**：点击后整页盖一层半透明遮罩，显示「正在关闭DSH…」/「正在重启DSH…」。
- **有配置页**：插件管理页里这一行带一个配置控件，打开就是自己的页面（`#/panel/plugins/dsh-power-menu-mac/dsh-power-menu-mac`）。分钟数、提示词开关、自定义文本都在里面，改完点保存才写入。
- **顺带管住模型的嘴**：插件会向系统提示词注入一句「DSH 的重启与关闭由用户自己通过电源菜单完成，不要询问也不要主动提议」。装了电源菜单的人自己两下就点完了，模型再问一轮只是废话。**只在桌面宿主生效**——`dsh web` 上没有这个按钮，那段话会整段丢弃，不会给出错误指引。
- **纯本地**：没有外部依赖、没有遥测；插件自己不 listen 端口，而是在宿主自带的 web 服务器上注册 `/api/dsh-power-menu-mac` 前缀路由，只在本机回环地址上应答（校验 `remoteAddress`、`Host`、`Origin`、`sec-fetch-site`）。
- **非 macOS 不加载**：宿主半只说 POSIX，所以在别的系统上按钮**根本不会画出来**，而不是画出来点了没反应。

## 安装

> **关于 `enable.sh`**：从插件面板或商店一键安装时，宿主会自己把声明了 `dsh.bundle` 的依赖写进 `dsh.profile.bundles` 并启用——应用内走 `selectBundle(name, true)`，CLI 的 `dsh plugin install` 走 `reconcile()`（0.2.1-rc.5 与 0.2.2-rc.1 实测都如此），**不需要**再跑 `enable.sh`。只有更早的宿主、或者手动 `pnpm add` 之后才需要它补这一步；脚本是幂等的，多跑一次也无害。

### 方式 A：一键脚本（推荐）

```bash
git clone https://github.com/DDDMUC/dsh-power-menu-mac.git
cd dsh-power-menu-mac
./install.sh
```

脚本会：找到 DSH 自带的 `dsh` CLI → 安装插件（有 `git` 用 `github:` 依赖，没有就下载 Release 里的 `.tgz`）→ 补齐 `dsh.profile.bundles` → 提示重启。

GitHub 直连慢或不通时：

```bash
./install.sh --mirror
```

完全离线：

```bash
./install.sh --tgz ./dsh-power-menu-mac-0.1.0.tgz
```

> `dsh` 不在 `PATH` 上也没关系 —— 脚本会去 `.app` 包里找：
> `/Applications/DeepSeek Harness.app/Contents/Resources/runtime/cli/bin/dsh`。

### 方式 B：通过 DSH 插件管理器

1. 打开 DSH Desktop 的 **插件 / 插件市场**。
2. 选择 **添加插件**，输入：

   ```text
   github:DDDMUC/dsh-power-menu-mac
   ```

3. 安装完成后，补一次 bundles（这一步不能省）：

   ```bash
   ./enable.sh
   ```

4. 重启 DSH，并在 **插件市场 → 已安装** 里确认 `dsh-power-menu-mac` 处于「启用中」。

### 方式 C：命令行安装

```bash
"/Applications/DeepSeek Harness.app/Contents/Resources/runtime/cli/bin/dsh" \
  plugin --profile desktop add github:DDDMUC/dsh-power-menu-mac
./enable.sh
```

### 方式 D：本地开发安装

```bash
git clone https://github.com/DDDMUC/dsh-power-menu-mac.git
ln -s "$PWD/dsh-power-menu-mac" ~/.dsh/profiles/desktop/node_modules/dsh-power-menu-mac
```

然后在 `~/.dsh/profiles/desktop/package.json` 里：

- `dependencies` 增加 `"dsh-power-menu-mac": "link:<你 clone 下来的目录>"`
- `dsh.profile.bundles` 增加 `"dsh-power-menu-mac"`

（或者直接跑 `./enable.sh desktop` 帮你改 bundles。）

重启 DSH 生效。这个插件没有构建步骤，改完 `lib/` 里的文件重启即可。

## 使用

1. 在会话标题栏右上角点电源图标。
2. 选择 **刷新**、**重启**、**定时** 或 **关闭**。
3. 刷新会立刻重载界面；关闭会退出应用；重启会在几秒后把窗口拉回来（后两者才有遮罩）。

| 动作 | 结果 | 需要手动重开？ |
| --- | --- | --- |
| 刷新 | 只重载渲染层，应用与 Host 继续运行 | 否，界面自己回来 |
| 重启 | 结束应用 → 等端口释放 → 重新拉起 → 验证窗口 | 否，窗口自动回来 |
| N 分钟后关闭 | 什么都不做 → 到点优雅关闭 → 清 cookie | 是 |
| N 分钟后重启 | 什么都不做 → 到点关闭 → 清 cookie → 重新拉起 | 否，到点自己回来 |
| 现在关闭，N 分钟后启动 | 立刻关闭 → 清 cookie → 等 N 分钟 → 重新拉起 | 否，到点自己回来 |
| 关闭 | 结束整个桌面应用，不重新启动 | 是 |

> **注意**：点击即执行，没有二次确认。重启和关闭都会中断正在生成的回答、运行中的工具和后台任务，请在点之前保存手头的事情；**刷新不会中断任务**，它只重载界面，后台照常跑。

> **改完插件代码要重启，别用刷新。** 刷新只重载页面，不会重新加载插件的客户端 bundle。而 DSH 的 bundle 是按 revision 发布的——磁盘上的文件一变，宿主算出的 revision 就跟页面手里那个对不上，请求会被**直接拒绝**（`dsh-client-modules` 的原话：*Versioned code is immutable; mismatched revisions are rejected instead of serving newer bytes*），表现为整组插件一起 `bundle script … failed to load`。刷新按钮是给「没改代码、只想重载界面」用的。

> **报 `bundle script … failed to load` 但你没改过本插件？** 先看崩溃日志里的 `renderer console` 段。整组插件是拼成**一个 `<script>`** 加载的，任何一个插件的 `client.js` 有语法错误都会让全组一起挂，报错会落在**别人的**文件上（例如 `dsh-url-router/client.js:3217 Uncaught SyntaxError`），本插件只是被连坐。核对办法：对 `~/.dsh/profiles/desktop/node_modules` 下每个 `lib/client.js` 跑一遍 `node --check`，坏的那个会直接报行号。常见成因是文件正被写入时恰好启动/刷新。

## 刷新的保险

DSH 的客户端 bundle 是「版本化且不可变」的：revision 由文件元数据（mtime / ctime / size）算出，页面手里那个旧 revision 在文件被改写之后会被宿主**直接拒绝**。表现就是 `bundle script … failed to load`，整页变成「如果应用文件缺失或损坏，请关闭应用并重新安装」。

所以「刷新」现在会先做一次判断：

```
点刷新
  ├─ 插件文件没变  → 正常重载
  └─ 有文件改过    → 弹框，列出是哪些插件，给三个选择：
                      · 重启DSH（推荐）
                      · 仍然刷新（这些插件会挂）
                      · 取消
```

判断依据是宿主新增的 `GET /api/dsh-power-menu-mac/bundles`：它扫一遍 profile 的 `node_modules`，给出每个插件 `exports["./client"]` 对应文件的 `mtime:size`。页面挂载时取一次快照，点刷新时再取一次做比对——**不重建 revision，只回答"有没有变过"**。

两个刻意的降级：

- 宿主拿不到 profile 目录（`process.cwd()` 下没有 `node_modules`）→ 返回 `supported: false`，前端**不拦**。判断不了的时候拦下来，比不拦更烦人。
- 请求失败、超时、字段缺失 → 同样不拦，直接刷新。

## 在 `dsh web` 上用

同一个包也支持 `dsh web` 部署（不是桌面版）。差别只有"目标是谁"：

| | 桌面版 | `dsh web` |
| --- | --- | --- |
| 目标进程 | Electron 主进程 | host 自己 |
| 关闭 | 结束主进程，Host 优雅退出 | 有 launchd 作业 → `bootout`（真关）；没有 → 结束进程 |
| 重启 | 杀掉 → 等端口 → 拉起 → 等窗口 | 有 launchd → `kickstart -k`；没有 → 杀掉 → 用原 argv 拉起 |
| 就绪判据 | 主窗口出现 | 端口在听 + 输出里有 `dsh web:` 行 |
| cookie 修剪 | 需要 | 用不上（cookie 在用户浏览器里） |

**重启后链接会变**：`dsh web` 每次启动都生成新 token，所以插件会从新进程的输出里抓那条 `dsh web: http://…?token=…`，然后 `open` 到默认浏览器。无头部署可以设 `DSH_POWER_MENU_NO_OPEN=1` 关掉自动打开。

web 上的 helper 状态和日志在**那个部署自己的 HOME** 下：`$HOME/.dsh/dsh-power-menu-mac/`。

## 配置

**在插件管理页里改**：插件列表 → `dsh-power-menu-mac` → 组件行右侧的**配置**控件 → `#/panel/plugins/dsh-power-menu-mac/dsh-power-menu-mac`。里面有分钟数、提示词开关和自定义文本框，点「保存」才写入。

也可以直接改文件 `~/.dsh/dsh-power-menu-mac/config.json`，第一次读取时会自动生成：

```json
{
  "delayedRestartMinutes": 10,
  "restartGuidance": true,
  "restartGuidanceText": ""
}
```

| 字段 | 作用 | 合法值 |
| --- | --- | --- |
| `delayedRestartMinutes` | 定时弹窗输入框的**默认**分钟数 | 1–1440 的整数；小数、0、负数、超过 1440、字符串一律回落 10 |
| `restartGuidance` | 是否注入下面那段系统提示词 | 只有显式 `false` 才关；缺省或写错类型都当开 |
| `restartGuidanceText` | 提示词正文 | 界面里预填默认那句；与默认一字不差时存为空串（＝继续跟随默认，以后默认改了能跟上）；超过 2000 字截断 |

改完**打开一次菜单**就生效（提示词是下一个请求生效），都不用重启应用。弹窗里每次都能临时改数字，`delayedRestartMinutes` 只决定默认值。

老版本的配置文件只有 `delayedRestartMinutes`，缺的两个字段会走默认行为，不需要迁移。

## 注入的系统提示词

本插件声明了 `systemPrompt` 依赖，并在 `apply` 里注册一段全局提示词：

```
DSH 桌面应用的重启与关闭由用户自己通过界面右上角的电源菜单完成。
不要询问用户是否需要重启或关闭 DSH，也不要主动提议这样做。
```

三点说明：

- **只在桌面宿主渲染**。`text` 是个函数，非桌面宿主（`dsh web`）返回空串，空段落会被整段丢掉——那里没有电源菜单，说"用户自己点"是错误指引。
- **范围刻意写窄**。没有写成「不要问用户」，那样会连带压住改文件、跑命令之类的正常询问。
- **它是全局的**。所有会话、所有 preset 都会看到。哪天你想让模型帮你重启，这句会压住它——用 `dsh plugin` 停用本插件即可恢复。
- **可以关，也可以换掉**。`config.json` 里 `restartGuidance: false` 就不注入；`restartGuidanceText` 填一段自己的话就替换掉默认文本（上限 2000 字，超了截断并在日志里记一笔）。改完下一个请求就生效。

## 工作原理

桌面版的进程树大致是：

```text
Electron 主进程
└── Host 子进程（dsh-desktop-host，ELECTRON_RUN_AS_NODE=1）
    └── 本插件
```

插件跑在 Host 里，不能直接调用 Electron 的 `app.quit()` / `app.relaunch()`。所以 Host 只负责"交接"，真正的进程切换交给一个分离的 helper：

```mermaid
flowchart LR
  UI[电源菜单] -->|POST| Host[Host 插件]
  Host -->|写 handoff + spawn| Helper[detached helper]
  Helper -->|SIGTERM → SIGKILL<br/>只对 Electron 主进程| Main[Electron 主进程]
  Main -.->|IPC 断开| Host
  Host -->|application.shutdown| Disk[(会话日志落盘)]
  Helper -->|等端口释放 + 重新拉起| NewMain[新的 Electron 主进程]
```

具体步骤：

1. Host 把交接信息写到 `~/.dsh/dsh-power-menu-mac/`，用 `process.execPath` + `ELECTRON_RUN_AS_NODE=1` 启动 `lib/helper.cjs`。
2. helper 等约 0.3 秒，让 HTTP 应答先到浏览器、遮罩画出来；孤儿进程快照与它并行跑，谁慢等谁。
3. helper 对 Electron 主进程发 `SIGTERM`（让它有机会收尾），必要时 `SIGKILL`。**只对主进程**，不碰它的子树。
4. Host 检测到断开后走自己的 `application.shutdown`，尽量把会话日志正常落盘。
5. 重启模式下，helper 等旧监听端口释放，清掉 `ELECTRON_RUN_AS_NODE` / `DSH_DESKTOP_NODE_EXECUTABLE`，用原可执行文件重新拉起，**并验证新进程真的注册到了窗口服务器**；失败会重试，仍失败就弹窗提示手动打开。
6. 关闭模式下不拉起，等 Host 自己退出。

**为什么不更快**：一次重启里能压缩的只有 helper 自己的等待，现已改成条件等待与更细的轮询——等浏览器应答约 0.3 秒（孤儿快照并行）、端口确认释放后再留 0.15 秒、新进程注册窗口后观察 1 秒。cookie 修剪同步完成，约 30ms，不在关键路径上。优化前 151 次重启的中位数是 7.3 秒，其中三段写死的等待就占约 4 秒；改完后实测 4.4 秒。剩下的是主进程优雅退出（宿主 `application.shutdown` 刷会话日志，实测 1.5-2.9 秒）和新进程启动到注册窗口，这两段不属于插件；`SIGKILL` 能省掉前者，但会丢日志，这里刻意不做。窗口观察期也不能砍到 0，否则白屏和秒退会被报成重启成功。

### 重启是怎么验证成功的

这是 macOS 版和原版行为差别最大的地方。

原版在 Windows 上用 `Get-Process` 读 `MainWindowHandle` / `MainWindowTitle`，能真的看到窗口，还能认出「应用无法启动」这类崩溃对话框。macOS 上作者没有对应手段，只能退化成**"进程还活着就算成功"** —— 白屏、卡在启动、崩溃循环都会被误判成成功。

这里的做法是查窗口服务器：

```bash
lsappinfo find pid=<新进程>
```

- 有输出 → 这个进程**已经作为 GUI 应用注册到窗口服务器**，有界面了。
- 空输出 → 进程在跑，但从来没连上窗口服务器（崩溃循环、headless 重启）。
- 之后再要求它活过 1 秒的启动宽限期（单实例锁意味着第二个实例会立刻退出，活下来就说明是它）。轮询间隔 250ms，总上限 20 秒。

`lsappinfo` 是 macOS 自带、**不需要任何权限**。另一条路（`osascript` + System Events 查窗口）需要辅助功能授权，会在用户面前弹一个同意框 —— 而这个框恰好出现在"应用刚重启失败"的时候，非常糟糕，所以没用。

### 接口

Host 半注册的接口都只在本机回环地址上应答：

```text
POST /api/dsh-power-menu-mac/shutdown
POST /api/dsh-power-menu-mac/restart
POST /api/dsh-power-menu-mac/close-session   {"sessionId":"…"} 放开这条会话的写租约，不动文件
GET  /api/dsh-power-menu-mac/health
GET  /api/dsh-power-menu-mac/plan
GET  /api/dsh-power-menu-mac/bundles
GET  /api/dsh-power-menu-mac/config
```

## 安全

- 所有接口只接受回环地址（`127.0.0.1` / `::1`），校验 `Host` 必须是本机，拒绝 `sec-fetch-site: cross-site`，带 `Origin` 时必须与本机同源。
- 没有鉴权令牌的第三方网页无法跨站触发关机/重启。
- 只支持桌面版；`dsh web` 下接口返回 409，不会去杀别的进程。
- 关机/重启时只清理**本应用自己的进程**（Electron 主进程的渲染/GPU/工具子进程）。宿主（`dsh` host）在 DSH 终端里被启动的其它子进程——第二个 `dsh web` 实例、dev server、构建任务——**默认不碰**；需要旧行为时设 `DSH_POWER_MENU_KILL_HOST_CHILDREN=1`。
- 重启会沿用当前实例的启动参数（按 home 读取 `<DSH_HOME>/power-menu-relaunch-args.json`），所以用 `--user-data-dir` 启动的隔离 home 不会在重启后掉回默认 Electron profile。
- 不收集任何数据，不联网；日志只写在本地 `~/.dsh/dsh-power-menu-mac/`。

## 兼容性

- **系统**：macOS。插件依赖 `ps` / `kill` / `lsappinfo`，Windows 和 Linux 未实现（`package.json` 里 `os: ["darwin"]`，装到别的系统上会直接拒绝）。
- **DSH**：在 **DSH Desktop 0.2.1-rc.3** 上实测通过（2026-10-26）。
- **Node**：跟随 DSH 自带的 Node（22+），无需单独安装。

## 开发

```text
dsh-power-menu-mac/
├── lib/
│   ├── index.js        Host 半：四个回环接口 + 交接调度
│   ├── client.js       浏览器半：window.__ModuleLoader__ bundle
│   └── helper.cjs      分离的交接 helper
├── install.sh          一键安装
├── enable.sh           补 dsh.profile.bundles
├── cordis.patch.yml    bundle 插入层
├── package.json
├── docs/screenshot.png
└── README.md
```

- 客户端 bundle 不是普通 ESM，必须用 `window.__ModuleLoader__.load({ id, factory })` 格式；`dsh.client.inject` 声明 `@deepseek-ai/dsh-client-ui-slots`。
- 没有构建步骤，也没有运行时 npm 依赖。
- 提交前跑一次静态检查：

  ```bash
  npm run check
  ```

- 本地调试日志：`~/.dsh/dsh-power-menu-mac/power-menu.log` 和 `helper-*.log`。

## 常见问题

**按钮没出现？**
确认插件处于「启用中」，并重启过一次 DSH。会话页里按钮在标题栏图标行最右侧；其它页面（插件、自动化任务等）没有会话标题栏，按钮固定在窗口右上角。如果是在 Windows 上，按钮**本来就不该出现** —— 请用原版 [dsh-power-menu](https://github.com/xichen-62/dsh-power-menu)。

**点了没反应 / 报 409？**
`dsh web`（浏览器里的 Web 版）不支持，只支持桌面版。看 `~/.dsh/dsh-power-menu-mac/` 下的日志。

**重启后端口变了？**
正常。DSH Desktop 每次启动用随机端口（`--port 0`），插件只负责拉起新实例，不假设端口不变。

**DSH 装在中文路径 / 用户名含中文能用吗？**
可以。插件不拼 shell 字符串：启动用 `spawn(exe, [], { cwd })`，路径作为单个 argv 交给 Node 的 Unicode API；交接 JSON 和日志按 UTF-8 读写。helper 自带 `--pathtest`，会在「中文 + 空格」的临时目录里实测 UTF-8 读写和从中文路径启动脚本。

**装完点按钮报 `HTTP 404`？**
说明宿主半没加载：插件只在 `dependencies` 里，不在 `dsh.profile.bundles` 里。正常安装时宿主会自己补上（见上面「关于 `enable.sh`」），所以先确认 profile 的 `dsh.profile.bundles` 里到底有没有 `dsh-power-menu-mac`；没有就跑 `./enable.sh`，或手动加进去，再重启 DSH。

**为什么按钮不挂真实 slot？**
DSH 的 `conversation.session.header.corner` 是单占用槽，已经被侧栏开关占用；`conversation.session.header.utilities` 会排在侧栏左侧；`sidebar.footer.action` 在左下角。要在不修改 DSH 的前提下保持右上角，只能把按钮挂进 `headerCorner` 的 DOM。代价是上游改头部结构时可能失效；插件用 `MutationObserver` 跟随，不轮询。

**关闭/重启会跳过 profile 收尾吗？**
会有一点：插件只结束 Electron 主进程，Host 会走 `application.shutdown`，但主进程的 `before-quit` 可能被跳过，Chromium 的 Cookie / Local Storage 不保证落盘。追求最干净的退出请用菜单栏的「退出」。真正的 `app.quit()` 需要 DSH 提供协作退出 IPC，插件单方面做不到。

## 卸载

- 插件管理器里移除 `dsh-power-menu-mac`，或者从 profile 的 `dependencies` / `dsh.profile.bundles` 里删掉，再删掉 `node_modules` 里的链接。
- 可选：删除 `~/.dsh/dsh-power-menu-mac/` 下的日志与交接文件。
- 重启 DSH 生效。

## 更新日志

见 [CHANGELOG.md](CHANGELOG.md)。

## 许可证

[MIT](LICENSE) © 2026 DDDMUC（macOS 移植）· © 2026 xichen-62（原版 dsh-power-menu）

## 致谢

- 原版 [xichen-62/dsh-power-menu](https://github.com/xichen-62/dsh-power-menu)（MIT）：整体结构、客户端界面、菜单交互、安全边界都来自它，本项目只是把宿主侧的进程操作换成了 POSIX 的做法。截图也沿用原版。
- 分离 helper 做进程交接、只结束主进程让 Host 优雅退出的思路，原版参考了 [dsh-desktop-restart](https://github.com/luoshuizhiwei/dsh-desktop-restart)（MIT）。
- 菜单样式参考 Windows 电源菜单；图标为内联 SVG，无第三方图标库。

---

## English

A macOS port of [dsh-power-menu](https://github.com/xichen-62/dsh-power-menu) (MIT). Adds a power button to the top-right of the DSH Desktop session header — and **before every shutdown or restart, prunes stale `dsh-auth-*` cookies down to the latest three**. DSH issues a new cookie name on every launch and never clears the old ones; at 71 cookies the request header crosses Node's 16 KB limit, the host answers 431 and the desktop shell reports `Web authentication failed`. A power button makes restarts cheap, so that failure arrives sooner; pruning those cookies is therefore an indispensable duty of the power menu. Hovering the power button opens the menu — no click needed; it closes when the pointer leaves. Four actions, least destructive first:

- **刷新** — reload the renderer only; the app and its Host keep running, so this replaces the usual "restart just to refresh" habit.
- **重启** — quit and relaunch the app, so the window comes back automatically.
- **定时** — a modal: pick minutes, then 关闭 after N / 重启 after N / quit now and come back after N. A waiting schedule can be cancelled from the same panel.
- **关闭 → DSH** — quit the whole desktop app (no relaunch).

The Windows build drove `taskkill` and PowerShell; this one drives POSIX `ps` / `kill` / `lsappinfo`. The meaningful difference: a restart is only reported as successful once the new process has **registered with the macOS window server** (`lsappinfo find pid=…`) and survived a 1-second startup grace — "the process is still alive" is not accepted as proof, which is all the original could check on macOS. The helper's own waits are conditional and short; the remaining time is the host flushing session logs on the way out, which is deliberately not skipped with `SIGKILL`.

macOS only (`os: ["darwin"]`), DSH Desktop only. No telemetry, no external dependencies; the four HTTP routes are loopback-only and same-origin fenced.

```bash
git clone https://github.com/DDDMUC/dsh-power-menu-mac.git
cd dsh-power-menu-mac
./install.sh
```

Or add `github:DDDMUC/dsh-power-menu-mac` in the DSH plugin manager and restart DSH. The host adds any dependency that declares `dsh.bundle` to `dsh.profile.bundles` on install (0.2.1-rc.5 and 0.2.2-rc.1), so `./enable.sh` is only needed on older hosts or after a manual `pnpm add`.

MIT licensed, retaining the original copyright.
