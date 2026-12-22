# CloneLive · 克隆直播台

**填入你自己的 Vidu API Key，采集任意应用窗口、自由框选要克隆的区域，把画面实时变成参考图里的角色、服装或场景，并输出到直播间。**

CloneLive 是一个本地运行的开源「克隆直播」工作台，基于 [Vidu S3-Editing 实时版](https://platform.vidu.cn/vidu-stream/doc/s3-editing/realtime/introduction)：

- 选择要采集的窗口（直播画面、游戏窗口、演示窗口……）；
- 在采集画面上拖动蓝框，自由框选要克隆的人物/区域；
- 选区画面按约 25fps 绘制到画布，注入阿里云 RTC 摄像头采集，送进 Vidu；
- Vidu 按提示词与参考图改写每一帧，克隆后的画面回到舞台预览，可切到「纯净画面」交给 OBS 虚拟摄像头，或填 RTMP 推流地址直接推送。

> 社区开源项目，与生数科技（Vidu）无隶属关系。API 调用费用由你自己的账号承担，CloneLive 不代充、不代收、不中转。
> 直接使用 Vidu 官方开放 API，不模拟登录网页、不共享账号、不需要账号池。

![CloneLive 克隆直播](docs/screenshot-live.png)

## 功能

- **窗口采集 + 自由选区**：点「选择要采集的窗口」在浏览器弹窗里选一个窗口；采集后可在预览里拖动蓝框、拖右下角手柄缩放、重置选区、放大精确定位；选区自动记忆（localStorage）。
- **画布注入 RTC**：把选区画面按当前比例画到隐藏画布（720p 短边 720 / 1080p 短边 1080），用 `canvas.captureStream(25)` + `getUserMedia` 钩子让阿里云 RTC SDK 把画布当作摄像头，不需要真实摄像头。
- **双预览**：传统上采集窗口与克隆结果各一处——上方「克隆画面」舞台与「克隆输入」小窗（即送入 Vidu 的选区画面），下方「采集画面 · 自由选区」显示完整窗口和选区框。
- **4 种实时克隆场景**：角色替换、虚拟换衣、背景替换、风格渲染；每个场景自带可修改的提示词与示例参考图（角色示例来自 `assets/character-sample.jpg`，其余由脚本程序化生成）。可上传本地图片（压缩为带 MIME 前缀的 Base64）、填写公网图片链接或使用内置示例。
- **直播中无缝切换**：直播中改场景 / 参考图 / 提示词，点「应用切换」即可，不中断直播；通过官方 `type=19` / `type=104` 信令确认结果。
- **RTMP 同步推流**：创建会话时最多填 5 个平台推流地址（例如直播伴侣、OBS 或直播平台的 RTMP 地址），克隆画面直接送出。
- **纯净画面 → OBS 虚拟摄像头**：直播中一键隐藏所有界面只保留克隆画面（按 `Esc` 或双击退出），在 OBS 里对 CloneLive 做窗口捕获并启动 OBS 虚拟摄像头，即可给微信 / 直播伴侣当作摄像头。
- **自己的 Key，本地保管**：多账号 Key 管理、余额与并发验证、一键切换当前账号；Key 只存在本机，由本地服务持有并脱敏。
- **积分透明**：实时显示本场时长 / 预估消耗；结束后自动或手动同步服务端账单（`billed_seconds` / `credits_cost` / `close_reason`），场记支持导出 CSV。
- **演示模式**：没有 Key 也能用「窗口采集 + 选区画布 + CSS 滤镜」体验完整流程，不调用 Vidu API、不消耗积分。

![采集画面与自由选区](docs/screenshot-studio.png)

### 界面预览

| 密钥与设置 | 场记 |
| --- | --- |
| ![密钥与设置](docs/screenshot-keys.png) | ![场记](docs/screenshot-history.png) |

## 工作原理

```
       ① 桌面上的任意窗口（直播画面 / 游戏 / 演示窗口）
                 │ 浏览器 getDisplayMedia 选择窗口
                 ▼
       ② 采集画面 ── 拖动蓝框自由选区 ──▶ 隐藏画布按选区 25fps 绘制
                 │                              │ canvas.captureStream(25)
                 │                              ▼
                 │                   getUserMedia 钩子：RTC SDK 拿到的“摄像头”= 选区画布流（含静音音轨）
                 ▼                              │
       ③ 阿里云 RTC 房间（Vidu 托管 artc） ◀──────┘
                 │ 原始选区画面推给 Vidu
                 ▼
       ④ Vidu S3-Editing 实时编辑（prompt + images 改写每一帧）
                 │ 发布者 ID = render_uid
        ┌────────┴──────────────┐
        ▼                       ▼
  ⑤ 浏览器订阅 render_uid    ⑤ RTMP 同步推流（可选，最多 5 个）
     克隆画面舞台 / 纯净画面 → OBS 虚拟摄像头
```

本地 Node 服务负责：

- 保存并校验你的 API Key（`secrets.json`，权限 0600），验证余额与并发；
- 向 `POST /live/v1/streams` 创建 `vidu-s3` 实时会话，拿回 `live.id`、`client_secret`、`rtc`、`render_uid`；
- 作为 WebSocket 代理连接 Vidu 控制通道并转发 `conn_init`、切换指令（`type=19`）、挂断（`type=5`）；
- 查询 `GET /live/v1/lives/{id}` 同步真实计费（`billed_seconds` / `credits_cost` / `close_reason`）。

浏览器只拿到本次会话的 RTC 入会凭证与 `render_uid`，**永远拿不到 API Key 与 `client_secret`**。

```
浏览器  ──REST/WS──▶  本地 Node 服务  ──HTTPS/WSS──▶  Vidu 开放 API
   │                        （持有 API Key）
   └────────── 阿里云 RTC 媒体流（画布选区画面 ⇄ 克隆画面）──────────┘
```

## 快速开始

环境要求：

- **Node.js ≥ 22.5**（后端使用内置 `node:sqlite`）
- **新版 Chrome 或 Edge**（支持 `getDisplayMedia` 窗口采集与 WebRTC）
- 能访问 `api.vidu.cn`（或 `api.vidu.com`）与阿里云 RTC SDK CDN `g.alicdn.com`
- 不需要摄像头与麦克风权限（克隆模式用画布输入 + 静音音轨）

**Windows 用户**：直接双击项目目录里的 `启动 CloneLive.bat`（或 `start.bat`）。脚本会自动检查依赖与构建、在新窗口启动服务并打开浏览器；使用期间不要关闭那个服务窗口，关闭即停止服务。

手动启动：

```bash
git clone https://github.com/lizihaozhuai/clone-live.git
cd clone-live
npm install
npm run build
npm start
```

打开 <http://127.0.0.1:8787>：

1. 在欢迎页填入你的 Vidu API Key（选择与 Key 匹配的区域：国内 `api.vidu.cn` / 海外 `api.vidu.com`），点「验证并保存」；或先点「先用演示模式体验界面」。
2. 在「克隆直播」页，点击「选择要采集的窗口」，在浏览器弹出的选择器里选一个应用窗口（建议选 16:9 的直播/视频窗口；**不要选 CloneLive 自己**，否则会递归）。
3. 在「采集画面 · 自由选区」里拖动蓝框移动、拖右下角手柄缩放，框出要克隆的区域；可点「放大选区」精确定位。
4. 在顶部工具条选择输出分辨率（720p / 1080p，均为 1 积分/秒）与输出画幅（横屏 16:9 / 竖屏 9:16 / 方屏 1:1）；采集后采集卡片会显示实际输出尺寸（如 16:9 720p → 1280×720，9:16 720p → 720×1280）。在左侧「直播配置」里选择场景（角色替换 / 虚拟换衣 / 背景替换 / 风格渲染）、参考图和提示词；需要推流时展开「RTMP 同步推流」填写地址。宽屏下页面为全宽布局：直播配置在左，采集画面与克隆舞台左右并排；较窄窗口会自动改为上下排列。
5. 点「开始克隆直播」。控制通道就绪并加入 RTC 后，选区画面会经画布注入送进 Vidu，克隆画面到达后自动显示在舞台；「克隆输入」小窗显示实际送入 Vidu 的选区画面。
6. 直播中修改场景 / 参考图 / 提示词后点「应用切换」；结束点「结束直播」，场记会自动同步账单。

### 开发模式

```bash
npm run dev
```

前端 <http://localhost:5173>（已配置 `/api` 与 `/ws` 代理到后端），后端 <http://127.0.0.1:8787>。

### Docker

```bash
docker compose up -d
# 打开 http://127.0.0.1:8787
```

数据目录挂载在 `./data`。容器内监听 `0.0.0.0:8787`，端口只映射到本机回环 `127.0.0.1:8787`。

## 获取 API Key

- 国内站：<https://platform.vidu.cn/api-keys> → 配合 `api.vidu.cn`
- 海外站：<https://platform.vidu.com/api-keys> → 配合 `api.vidu.com`

**Key 与区域必须一致**，国内 Key 无法访问 `api.vidu.com`，反之亦然。
创建实时编辑会话要求账户余额至少 **30 积分**。

## 计费参考

| 项目 | 说明 |
| --- | --- |
| 实时编辑（S3-Editing 实时版） | **1 积分/秒**，按实际直播计费秒数结算 |
| 创建门槛 | 账户余额 ≥ 30 积分 |
| 积分单价 | 1 积分 ≈ ¥0.03125（国内站） |
| 折算 | 约 **¥1.88/分钟**，¥112.5/小时 |
| RTMP 转推 / 托管 RTC | 不额外加价（以 Vidu 官方计费页为准） |

「本场预估消耗」是本机计时估算；**最终扣费以 Vidu 服务端返回的 `credits_cost` 为准**，可在「场记」里同步核对。
演示模式不产生任何真实调用与扣费。

## 密钥与数据安全

- API Key 只写入本机数据目录的 `secrets.json`（POSIX 权限 `0600`），由本地 Node 服务持有；
- 只由本地服务发往 `api.vidu.cn` / `api.vidu.com`；浏览器只直连 Vidu 分配的 RTC 房间与阿里云 RTC SDK CDN；
- 接口返回给前端的所有内容都不含明文 Key 或 `client_secret`；日志脱敏；
- 停止窗口采集、关闭页面、退出程序或进程收到 SIGINT 时会主动向上游发送挂断信令，避免无人看管继续计费；
- 克隆直播只处理画面、不采集麦克风；RTC 中的音频轨是 0 增益的静音轨；
- 删除数据目录即可彻底清除本地 Key 与场记。

默认数据目录 `~/.clone-live`（可用环境变量 `CLONE_LIVE_HOME` 修改）：

```
~/.clone-live/
├── secrets.json     # API Key（0600）
└── clone-live.db    # 场记与设置（SQLite）
```

## 配置

复制 `.env.example` 为 `.env`（或直接设置环境变量）：

| 变量 | 默认 | 说明 |
| --- | --- | --- |
| `HOST` | `127.0.0.1` | 本地服务监听地址，默认仅本机 |
| `PORT` | `8787` | HTTP 端口 |
| `CLONE_LIVE_HOME` | `~/.clone-live` | 数据目录 |
| `CLONE_LIVE_VIDU_HTTP_ORIGIN` | — | 高级 / 测试用：覆盖 Vidu HTTP 上游地址 |
| `CLONE_LIVE_VIDU_WS_ORIGIN` | — | 高级 / 测试用：覆盖 Vidu WebSocket 上游地址 |

> 两个 `OVERRIDE` 变量仅用于本地 mock 协议测试或私有代理，普通使用无需设置。

## 测试

```bash
npm test            # 单元测试：校验、请求体契约、选区/画布尺寸、脱敏、计费（40 个）
npm run typecheck   # 类型检查
npm run build       # 构建前端
```

### 不花积分验证协议链路

仓库自带模拟 Vidu 上游与协议测试脚本，覆盖：Key 验证、创建 `vidu-s3` 会话、请求体字段互斥、`X-Request-ID`、WebSocket 初始化、`type=19` 切换、`type=5` 挂断、账单同步与 CSV 导出。

```bash
# 终端 1：启动模拟上游（:9900）
npm run mock:upstream

# 终端 2：启动指向模拟上游的 CloneLive（:8792）
# bash:
CLONE_LIVE_HOME=/tmp/clone-live-test PORT=8792 \
CLONE_LIVE_VIDU_HTTP_ORIGIN=http://127.0.0.1:9900 \
CLONE_LIVE_VIDU_WS_ORIGIN=ws://127.0.0.1:9900 npm start
# PowerShell:
$env:CLONE_LIVE_HOME="$env:TEMP\clone-live-test"; $env:PORT="8792";
$env:CLONE_LIVE_VIDU_HTTP_ORIGIN="http://127.0.0.1:9900";
$env:CLONE_LIVE_VIDU_WS_ORIGIN="ws://127.0.0.1:9900"; npm start

# 终端 3：运行协议测试（24 项）
npm run test:protocol
```

模拟上游不会发起任何真实请求；测试完成后可在终端 2 结束进程并删除临时数据目录。

## 常见问题

**Q：为什么没有截图里那种「可采集窗口」下拉列表？**
浏览器版不能像 Electron 那样直接枚举桌面窗口，所以「选择要采集的窗口…」点下去会打开 Chrome / Edge 的原生窗口选择器，在里面选任意应用窗口即可；选完后按钮上会显示窗口标题，采集随即开始。想要 Electron 原生下拉列表 + 内置虚拟摄像头驱动，需要另做桌面原生壳/驱动模块，不在当前浏览器版本范围内。

**Q：克隆直播为什么没有要求摄像头 / 麦克风权限？**
这一版输入是「窗口采集 + 自由选区」，不是摄像头：选区画面通过画布注入 RTC 的 `getUserMedia` 采集，音频用 0 增益静音轨占位。声音请在直播伴侣 / OBS 等推流端单独混入（对应原软件里独立的音画同步 / 变声器模块）。

**Q：虚拟摄像头在哪里打开？**
浏览器不能直接安装 Windows 虚拟摄像头驱动，CloneLive 用 OBS 的虚拟摄像头完成输出：直播中点舞台右下角「纯净画面」，在 OBS 里添加「窗口捕获」选择 CloneLive 窗口，然后点 OBS 的「启动虚拟摄像头」；微信 / 直播伴侣里选择 OBS Virtual Camera 即可。也可以直接在左侧「直播配置」里填 RTMP 推流地址，由 Vidu 服务端转推到直播平台。

**Q：一直停在「连接控制通道 / 编辑服务预热」？**
控制通道初始化由 Vidu 完成，编辑服务预热可能需要数十秒。CloneLive 会对 `NOT_READY` 自动重试；若长时间失败，会显示具体错误原因并结束本次创建。

**Q：一直是「正在等待克隆画面…」？**
先看「克隆输入」小窗是否显示选区画面（有画面说明画布注入成功）；再按官方排查顺序检查：控制通道是否已初始化成功 → RTC 是否已加入并发布输入画面 → 是否订阅了 `render_uid` 的 camera stream → RTC 凭证是否过期 → 会话是否已结束。CloneLive 的输入小窗与克隆舞台分别对应「选区画布」与 `render_uid` 的克隆结果，不会误显示自己的画面。

**Q：画面卡顿、延迟或不动？**
1）被采集的窗口不要最小化或完全遮挡，浏览器会节流渲染；2）CloneLive 页面本身也请保持可见（不要最小化浏览器），画布绘制循环在最小化时会被浏览器降频；3）尝试切到 720p；4）窗口采集是 25fps 画布流，尽力保持稳定帧率。

**Q：提示无法采集 / 画面是黑的？**
部分受保护内容（DRM 视频、部分播放器硬件解码层）不允许窗口采集，会得到黑屏或采集失败；浏览器扩展、全屏独占游戏也可能采集不到。换一个普通窗口或改用桌面/标签采集再框选。

**Q：无法加载阿里云 RTC SDK？**
SDK 7.1.9 从 `https://g.alicdn.com/apsara-media-box/imp-web-rtc/7.1.9/aliyun-rtc-sdk.js` 加载，请确认网络或代理能访问 `g.alicdn.com`。

**Q：RTMP 推流没成功？**
填写的是直播平台提供的 **RTMP 推流地址**（以 `rtmp://` 开头），不是观众观看的 FLV/HLS 播放地址；最多 5 个。推流启动失败会结束直播，请查看场记里的结束原因；同一推流地址结束后约 10 秒内不要立即复用。

**Q：内容审核未通过？**
平台在直播中审核提示词或参考图不通过时会直接结束整场直播（`audit_violation`）。调整素材或文案后重新创建会话。

**Q：刷新页面或停止窗口采集后直播为什么结束了？**
v0.1 不实现断线重连；停止窗口采集、关闭或刷新页面时本地服务会主动挂断上游会话，避免你离开后仍在计费。重新选择窗口后再次开始即可。

**Q：页面提示「无法连接本地服务」或者显示的是旧页面？**
确认本地服务已启动（双击 `启动 CloneLive.bat`，或在本目录执行 `npm start`），且打开的是 `http://127.0.0.1:8787`。如果 8787 端口之前被其他本地页面用过，浏览器可能缓存了旧页面：关闭旧标签页，打开新标签访问，或按 `Ctrl+Shift+R` 强制刷新（无痕窗口也可以）。服务端已对 HTML 设置 `no-store`，避免再次缓存过期页面。

## 已知限制（v0.1）

- 窗口采集使用浏览器原生选择器（`getDisplayMedia`），不能像 Electron 那样在页面里列出窗口下拉框；不支持直接上传本地视频文件（可在播放器里打开视频后采集那个窗口）。
- 不内置 Windows 虚拟摄像头驱动；虚拟摄像头输出通过 OBS 窗口捕获 + OBS 虚拟摄像头完成，或使用 RTMP 推流。
- 克隆直播只处理画面，不采集麦克风；声音需在推流端单独混合。
- 画布输入固定为 25fps；输出画幅（16:9 / 9:16 / 1:1）与分辨率在开播前选择，创建会话后不可改；直播中仍可移动/缩放选区，选区画面会等比适配到当前画布（比例不同时加黑边）。
- 页面或采集窗口最小化时浏览器会降频，请保持可见；受 DRM / 硬件叠加保护的窗口可能无法采集。
- 使用阿里云 RTC Web SDK 7.1.9（CDN 加载）、平台托管 `artc` 房间；不支持自有 RTC 或其他 RTC 供应商（`rtmp_urls` 仅 `artc` 支持）。
- 不支持会话中断线重连；断线、停止采集或关页即结束。单窗口单会话。
- 界面为中文；内置示例图随项目附带，仅作演示参考。

## 项目结构

```
shared/       前后端共享：场景预设、类型、校验、积分估算、选区/画布尺寸计算（无 IO）
server/       Hono 本地服务：Key 存储、Vidu 客户端、WebSocket 代理、SQLite 场记
src/          React 前端（Tailwind v4）：欢迎页、克隆直播（窗口采集/选区/画布注入）、场记、密钥设置
scripts/      示例图生成、模拟上游、协议测试
tests/        Vitest 单元测试
docs/         架构说明与界面截图
```

更多实现细节见 [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)。

## 贡献

欢迎 Issue 与 PR，见 [CONTRIBUTING.md](CONTRIBUTING.md)。改动涉及官方接口契约时请附上文档依据并补充测试。

## 许可

[Apache License 2.0](LICENSE)。示例参考图随项目附带，仅作演示参考；角色示例见 `assets/character-sample.jpg`。
