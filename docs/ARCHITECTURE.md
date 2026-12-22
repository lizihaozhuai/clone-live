# 架构说明

CloneLive 把「窗口采集 → 自由选区画布 → 注入 Vidu 实时编辑 → 克隆画面预览 / 纯净画面 / RTMP」包装成一套本地优先的开源「克隆直播」工作台。
本文说明协议契约、模块划分与关键设计取舍。所有接口依据均以 Vidu 官方文档为准（2026-12 查阅）：

- 创建会话：<https://platform.vidu.cn/vidu-stream/doc/s3-editing/realtime/steps/editing-live-create>
- 控制连接：<https://platform.vidu.cn/vidu-stream/doc/s3-editing/realtime/steps/editing-live-connect>
- 接入视频 / RTC / RTMP：<https://platform.vidu.cn/vidu-stream/doc/s3-editing/realtime/steps/editing-live-rtc>
- 直播中修改效果：<https://platform.vidu.cn/vidu-stream/doc/s3-editing/realtime/editing-options/editing-live-switch>
- 结束与查询：<https://platform.vidu.cn/vidu-stream/doc/s3-editing/realtime/steps/live-query>
- 文字与图片限制：<https://platform.vidu.cn/vidu-stream/doc/s3-editing/realtime/steps/editing-inputs>
- 计费：<https://platform.vidu.cn/vidu-stream/doc/s3-pricing>

## 1. 官方协议摘要（S3-Editing 实时版）

### 1.1 创建会话

```
POST {host}/live/v1/streams
Authorization: vda_<api_key>
Content-Type: application/json
X-Request-ID: <uuid>（可选，追踪用，不保证幂等）
```

请求体（S3 与 S2 字段严格互斥）：

```json
{
  "model": "vidu-s3",
  "prompt": "将画面中的主角替换为<Image1>中的人物，保留原有动作、表情与镜头节奏……",
  "images": ["data:image/jpeg;base64,..."],
  "enhance": true,
  "resolution": "720p",
  "moderation": "strict",
  "rtmp_urls": ["rtmp://..."]
}
```

| 字段 | 约束 |
| --- | --- |
| `model` | 必填 `vidu-s3`；省略会落到 S2 |
| `prompt` | 必填，非空，≤ 8192 **字节**（UTF-8） |
| `images` | 0–2 张；http(s) URL（≤ 8192 字符）、`ssupload:?id=...`、带 MIME 前缀的 Base64；解码后 ≤ 10 MiB/张；PNG / JPEG / WebP；宽高比 1:4 ～ 4:1 |
| `resolution` | 仅 `720p`（默认）/ `1080p`；`540p` 返回 400 |
| `enhance` | 默认 `true`；S3 专用 |
| `rtmp_urls` | 可选，最多 5 个 `rtmp://` 地址，每项 ≤ 2048 字符；仅平台托管 `artc` 支持 |
| `image_url` / `editing_type` | **S3 禁止填写**（S2 专属字段） |

响应关键字段：`live.id`（字符串）、`live.model`（应为 `vidu-s3`）、`live.resolution`、`live.live_duration`、`client_secret`、`rtc`（`provider` / `app_id` / `channel_id` / `user_id` / `token` / `token_expire_at`）、`render_uid`。

> 官方文档里鉴权头存在两种写法（`Authorization: vda_<key>` 与 `Authorization: Token vda_xxx`）。
> `server/vidu.ts` 按接口偏好先试一种，遇到 401/403 自动用另一种重试。

### 1.2 控制通道 WebSocket

```
wss://{host}/live/s_editing/realtime/{live_id}/stream?conn_id={conn_id}&client_secret={client_secret}
```

由**本地服务**建立连接（`client_secret` 不出服务端）。`conn_id` 使用 UUID，避免数字版本的递增规则。

- 连接后立即发送初始化：

```json
{ "type": 1, "live_id": "...", "conn_id": "...", "seq_id": 1, "payload": { "conn_init": { "version": 1 } } }
```

- 收到 `type=2`、`payload.conn_init_ack.success === true` 才算就绪；`NOT_READY` 表示编辑服务仍在预热（本实现自动每 2.5s 重发初始化，最多 8 次，且若服务端先自动回成功则立即停止重试）；`LIVE_ENDED` / `SIP_READY_TIMEOUT` 等直接报错结束。

- 直播中切换效果（`type=19`）：

```json
{
  "type": 19, "live_id": "...", "conn_id": "...", "seq_id": 2,
  "payload": { "editing": { "prompt": "完整新提示词", "images": ["..."], "enhance": true } }
}
```

  **每次必须提交本次需要的全部 prompt 与 images**（平台不保留上次要求）。结果通过 `type=104`、`payload.msg.source=editing`、`success` / `code` / `message`、同 `seq_id` 返回。

- 平台结束（如审核不通过）：`type=6`，`payload.hangup.hangup_reason`。
- 主动挂断：`type=5`，`payload.hangup.hangup_reason = "user_hangup"`。

### 1.3 RTC 与结果流

- 使用创建响应 `rtc` 里的 `app_id` / `channel_id` / `user_id` / `token`，浏览器通过**阿里云 RTC Web SDK 7.1.9** 加入房间（`setChannelProfile('communication')`、`joinChannel`、`startPreview`、`publishLocalVideoStream` / `publishLocalAudioStream`）。
- 视频编辑结果由 `render_uid` 发布。浏览器只订阅 `render_uid` 的 camera stream（`videoSubscribeStateChanged` 的 `newState === 3`，`streamType = 1`），再 `setRemoteViewConfig(remoteVideo, render_uid, 1)`。**不能显示自己的画面当作克隆结果**。
- RTMP 转推由平台在服务端完成，客户端无需处理；推流失败会结束会话，可在查询响应的 `live.close_reason` 里看到。

### 1.4 查询与计费

```
GET {host}/live/v1/lives/{live_id}
Authorization: vda_<api_key>
```

读取 `live.status`、`live.billed_seconds`、`live.credits_cost`、`live.close_reason`、`live.live_duration`、`live.trace_id`。
常见 `close_reason`：`user_end`、`timeout`、`audit_violation`、`credit_insufficient`、`client_reconnect_timeout`、`client_disconnect_before_ready`、`render_ready_timeout`、`render_reconnect_timeout`、`render_internal_error`。

## 2. 克隆直播：窗口采集 → 自由选区 → 画布注入

这是 CloneLive 的核心链路，对应用户原来软件里的「克隆直播」功能，但改为使用自己的 Vidu API Key + 官方开放 API（不模拟登录网页、不需要账号池）。

### 2.1 窗口采集

- 浏览器端调用 `navigator.mediaDevices.getDisplayMedia({ video: { frameRate: { ideal: 30 } }, audio: false, preferCurrentTab: false, selfBrowserSurface: 'exclude', surfaceSwitching: 'include' })`；
- 浏览器原生选择器让用户选一个窗口/屏幕/标签（Chrome / Edge 支持选择任意应用窗口）；返回的 `MediaStream` 挂到 `captureVideoRef`（`<video muted playsInline>`）；
- 监听 `track.ended`（窗口关闭或浏览器停止共享）→ 停止采集，若直播中则同时结束直播；
- 浏览器版拿不到 Electron `desktopCapturer` 那样的窗口枚举列表，所以 UI 是「选择要采集的窗口…」按钮 + 系统选择器，而不是下拉列表；被选窗口的标题由 `track.label` 显示。

### 2.2 自由选区

- 选区状态 `CropRect = { x, y, w, h }`，全部是相对采集画面的归一化值（0–1），默认 `{ x: 0.25, y: 0, w: 0.5, h: 1 }`（居中 50% 宽、全高），持久化在 `localStorage('clone-live:crop')`；
- 预览：`<video>` 按 `max-height` 等比缩放，外层 `inline-block` 紧贴视频尺寸；选区框用百分比绝对定位，因此缩放/响应式下始终对齐视频坐标；
- 交互：拖动蓝框 = `moveCropRect`；拖右下角手柄 = `resizeCropRect`（最小 6%，不越界）；「重置选区」回默认；「放大选区」把卡片变成全屏 `.crop-zoom` 遮罩，按 Esc 或双击退出；
- 计算函数在 `shared/clone.ts`（`normalizeCropRect` / `moveCropRect` / `resizeCropRect` / `outputCanvasSize`），纯函数、前后端可测。

### 2.3 输出画布尺寸

`outputCanvasSize(videoWidth, videoHeight, rect, resolution, aspectMode = 'auto')`：

```
aspect = aspectMode === 'auto'
  ? (videoWidth * rect.w) / (videoHeight * rect.h)   // 跟随选区
  : { '16:9': 16/9, '9:16': 9/16, '1:1': 1 }[aspectMode]
shortSide = resolution === '1080p' ? 1080 : 720
if aspect >= 1: height = shortSide, width = shortSide * aspect
else:          width  = shortSide, height = shortSide / aspect
if max(width, height) > 1920: 等比缩到长边 1920
宽高取偶（最小 160）
```

CloneLive 的 Studio 在顶部工具条提供输出分辨率（720p / 1080p）与输出画幅（横屏 16:9 / 竖屏 9:16 / 方屏 1:1），默认 16:9。画幅与分辨率在开播前选择，创建会话后不可改。例：16:9 → 1280×720 / 1920×1080；9:16 → 720×1280 / 1080×1920；1:1 → 720×720 / 1080×1080。选区和输出画幅比例不同时，画面以 contain 方式居中适配并加黑边，选区内容不裁切。

### 2.4 画布管线与 getUserMedia 注入

`src/lib/canvasCamera.ts`：

1. `installGetUserMediaHook()` 在 Studio 挂载时（早于 SDK 首次调用）包装 `navigator.mediaDevices.getUserMedia`：
   - `window.__cloneLiveCameraProvider?.active === true` 时返回画布流克隆；
   - 否则原样透传真实摄像头（当前功能不使用，保证钩子对其它场景无副作用）；
2. 开始克隆直播时 `createClonePipeline({ video, canvas, getRect, resolution, fps: 25 })`：
   - 按当前选区比例设置隐藏 `<canvas>` 尺寸；
   - `setInterval(40ms)` 每帧按 `getRect()` 重算源矩形，`ctx.drawImage(video, sx, sy, sw, sh, ...)` 居中适配画布（选区比例与画布一致时铺满；直播中改变选区比例则自动加黑边，不改动画布尺寸以保持 RTC 轨道稳定）；
   - `canvas.captureStream(25)` 得到基础视频轨；
   - 用 `AudioContext` + 0 增益振荡器 + `MediaStreamAudioDestinationNode` 合成一条**静音音轨**（不采集麦克风；RTC 发布会同时请求音频）；
   - 构造 `provider.getStream()`：每次返回基础视频轨的 `clone()` + 静音音轨的 `clone()`（避免 SDK 在 preview/publish 之间 stop 旧轨道时把采集源停掉）；
3. 真正开播（加入 RTC）前设置 `window.__cloneLiveCameraProvider = pipeline.provider`，随后 `RtcController.join()` 触发阿里云 RTC SDK 内部 `getUserMedia`，SDK 拿到的「摄像头」就是裁剪后的窗口画面；
4. 结束直播时 `cleanupMedia()`：清掉 provider、`pipeline.stop()`（停止绘制定时器、基础轨道、AudioContext），恢复原始 `getUserMedia`；**窗口采集本身保留**，方便不重新选题直接再次开始（停止采集才停窗口流）；
5. `RtcController` 的 `setLocalViewConfig(localVideo, 1)` 仍绑定一个隐藏的本地 `<video>` 元素供 SDK 预览/采集使用，但界面不再显示「克隆输入」小窗；`render_uid` 的编辑结果仍显示在舞台主视频。

> 这与原软件 `ui/video.html` 里「拦截 getUserMedia 返回 canvas.captureStream」的注入思路一致，只是把帧直接留在当前浏览器页面，不再通过 IPC 传 JPEG 给隐藏窗口。

### 2.5 预览与输出

- **舞台主视频**：`render_uid` 发布的克隆结果（`object-contain`，非 16:9 选区自动黑边）；无结果时显示待机/启动步骤遮罩；
- **采集画面 · 自由选区卡片**：完整窗口 + 选区框（输入画面只在采集卡片里查看，舞台不再叠加输入小窗）；
- **纯净画面**：舞台 `.is-cinema` 铺满视口，只保留克隆视频（`Esc` / 双击退出），用于 OBS 窗口捕获 → OBS 虚拟摄像头；
- **RTMP 推流**：创建会话时把 `rtmp_urls` 交给 Vidu，服务端转推克隆结果（平台托管 `artc` 才支持）；
- **声音**：克隆直播只处理画面，RTC 音频是静音轨；需要在直播伴侣 / OBS 等推流端单独混音（与原软件把音画同步/变声做成独立模块一致）。

## 3. 模块划分

```
shared/
  scenes.ts      4 个场景预设（名称、提示词模板、示例图路径、主题色）
  types.ts       共享类型、限制常量、区域地址、错误/结束原因中文映射
  validate.ts    纯函数：Key 格式、参考图、RTMP 地址、直播配置校验；
                 buildLiveCreateBody / buildSwitchSignal / parseCredits / estimateCost
  clone.ts       选区规整、移动/缩放、输出画布尺寸计算

server/
  index.ts       HTTP 入口 + /ws/live 升级 + 静态资源 + 优雅退出
  api.ts         REST：bootstrap、keys、settings、live sessions、demo 记录、CSV
  vidu.ts        Vidu HTTP 客户端：verifyKey / createViduLive / queryViduLive，鉴权头自动回退
  liveProxy.ts   本地会话注册表 + WebSocket 代理（浏览器 ⇄ Vidu 控制通道）+ 悬空会话回收
  billing.ts     查询 Vidu 会话并回写计费（syncSessionBilling）
  db.ts          node:sqlite：sessions 表 + kv 设置
  secrets.ts     secrets.json CRUD（权限 0600）
  redact.ts      日志/错误脱敏
  config.ts      环境变量、路径

src/
  app/           store（bootstrap/keys/sessions/toasts）、Layout、App 路由门禁
  pages/         Welcome（引导+Key 表单）、Studio（克隆直播）、History（场记）、Keys（密钥设置）
  components/    UI 原子、KeyForm、CropCaptureCard（采集画面+自由选区）、Toaster
  lib/           api 客户端、shared 导出、图片压缩、RTC 封装、画布管线/钩子、格式化
```

## 4. 直播生命周期

```
用户点击开始
  → 前端校验（提示词字节、参考图、RTMP、必须已开始采集窗口）
  → 解析参考图（示例图 fetch 转 base64 / 上传图压缩为 base64）
  → POST /api/live/sessions
      服务端二次校验 → Vidu POST /live/v1/streams
      → 校验响应（live.id / model / client_secret / rtc / render_uid）
      → 写 sessions 表（key 与 client_secret 只在内存/密钥文件）
      → 返回 { session, rtc, renderUid, liveDurationSec }
  → 浏览器连接 /ws/live?session=<localId>
      服务端建立上游 WS（带 conn_id + client_secret），发送 conn_init
  → 收到 type=2 success：
      创建克隆画布管线（按选区尺寸 + captureStream(25) + 静音轨）
      → 设置 window.__cloneLiveCameraProvider
      → 浏览器加入 RTC、SDK 通过 getUserMedia 钩子拿到画布流并发布、订阅 render_uid
      → 进入 live，开始计时钟与预估消耗
  → 直播中切换：浏览器发送 {action:'switch', prompt, images}
      服务端校验 → 上游发送 type=19 → 回传 switch_sent / switch_result
  → 结束：浏览器发送 {action:'hangup'}（停止窗口采集 / 关闭页面也会触发）
      服务端发送 type=5 → 关闭上游与浏览器 WS → 更新 sessions 状态
      → 1.5s 后自动 syncSessionBilling；前端也会在停止后主动调用 sync
      → 清理 RTC、克隆画布管线、Video 元素；保留窗口采集（除非用户停止采集）
```

### 状态机

前端 `LiveState`：`idle → creating → connecting → (warming) → joining → live → ending → idle`。
`creating` 包含解析参考图与创建会话；`joining` 表示控制通道就绪、正在加入 RTC 并注入画布；`live && !remoteReady` 表示已开播但克隆画面尚未到达（舞台展示等待遮罩与步骤条）。

服务端 `LiveControlProxy`：

- 维护 `connId`、`seqId`、`ready`、`ending`、`closed`、`hangupSent`；
- `type=104` 通过 `seq_id` 与前端等待中的切换关联；前端还会忽略过期 `seq_id` 的迟到结果；
- 浏览器断开 → `gracefulHangup()` 发 `type=5`，500ms 后收尾；上游关闭 / `type=6` → 通知浏览器 `hangup` 并收尾；
- 创建后 120 秒内浏览器一直不连 `/ws/live` 的会话会被自动回收（`closeReason: client_connect_timeout`），避免悬空；
- 收尾时 `updateSession(status:'ended', endedAt, closeReason)` 并延迟同步账单。

## 5. 安全设计

- **BYOK & 本地优先**：无账号系统、无云端；Key 存 `secrets.json`（0600），接口返回的 `KeyInfo` 只含掩码。
- **最小暴露**：`client_secret` 完全不返回给浏览器；上游 WS 由服务端以 `client_secret` 建立；浏览器只有本次会话的 RTC 凭证与 `render_uid`。
- **日志脱敏**：`server/redact.ts` 将 `vda_` 字符串与敏感字段打码。
- **自动收尾**：点击结束、停止采集、关闭页面、SIGINT 都会触发挂断，减少无人看管时的持续扣费。
- **静态文件防穿越**：服务端对 `dist/` 路径做规范化并在越界时返回 403；HTML 设置 `Cache-Control: no-store` 避免旧页面缓存。
- **画布注入的作用域**：`getUserMedia` 钩子只在 Studio 挂载且 `provider.active === true` 时生效，结束/卸载即恢复原始实现；它不涉及权限或其它页面。

## 6. 参考图处理

- 预设示例图：前端 `fetch('/presets/*.jpg')` → `FileReader` 转 base64 data URI（缓存避免重复转换）。
- 本地上传：`Canvas` 缩放至最长边 1280 → JPEG quality 0.88 → 最大 10 MiB 校验；宽高比 1:4 ～ 4:1 校验；透明 PNG 铺白底。
- 图片链接：直接校验并发送；由 Vidu 服务端下载，因此必须是公网可达地址。
- 所有格式约束集中在 `shared/validate.ts`，前后端共用。

## 7. 计费与场记

- 预估：`ceil(秒) × 1 积分/秒`，前端每秒刷新 `¥`。
- 真实值：`syncSessionBilling()` 调用 `GET /live/v1/lives/{id}`，回写 `billed_seconds`、`credits_cost`、`close_reason`、`status`、`trace_id`、起止时间；失败时静默保留本地数据。
- 演示模式：不调用 Vidu，结束后 `POST /api/live/sessions/demo` 写入一条 `demo=1` 的记录（按 1 积分/秒模拟便于界面统计）。
- 导出：`GET /api/live/sessions/export.csv`，UTF-8 BOM。

## 8. 测试

### 单元测试（Vitest，40 个）

- `tests/validate.test.ts`：Key 规范化/校验/掩码、参考图 URL/Base64/大小/格式、RTMP、直播配置校验、请求体契约（`model=vidu-s3`、S2 字段互斥、`rtmp_urls` 去重、`type=19` 结构）、`parseCredits`、计费估算；
- `tests/clone.test.ts`：选区规整、拖动/缩放边界、输出画布尺寸（16:9 / 9:16 / 1:1 / 极端长条）；
- `tests/redact.test.ts`：日志脱敏。

### 协议测试（24 项）

`scripts/mock-upstream.mjs` + `scripts/test-protocol.mjs` 通过真实 HTTP/WS 驱动 CloneLive 后端，覆盖 Key 验证（失败不落盘）、创建 `vidu-s3` 会话、上游收到的请求体字段（模型、图片前缀、无 S2 字段、RTMP 去重、`X-Request-ID`）、响应不泄露密钥、控制通道初始化、切换校验与 `type=104` 关联、`type=5` 挂断、`type=19` 信令、账单同步回写、CSV 导出、404。

### 界面流程（无头 Chrome）

使用假窗口采集流（canvas.captureStream 提供 1280×720 动态画面）跑通：
欢迎页 → 演示模式 → 选择窗口采集 → 拖动自由选区 → 开始克隆 → 切换场景并应用 → 结束 → 场记；全程 0 控制台错误。

另用 mock 上游 + 模拟 RTC 引擎验证真实模式前端流程：控制通道 ready → 克隆画布创建（默认选区 → 720×810）→ `getUserMedia` 钩子向 RTC SDK 返回 1 条 720×810 / 25fps 视频轨 + 1 条静音音轨 → 订阅 `renderer-mock` 的 camera stream → 切换效果成功 → 结束并同步账单。

**真实 Vidu 环境验证需要你自己的 API Key**：RTC 房间由 Vidu 按会话临时签发，端到端（阿里云 RTC 入会与克隆画面回传）需要在有真实 Key、网络与可采集窗口的环境完成。项目不内置任何 Key。

## 9. 已知取舍 / 后续可做

- 浏览器窗口选择用 `getDisplayMedia` 原生选择器，列表下拉需要 Electron/Tauri 原生壳；直接虚拟摄像头驱动同理。
- 不支持直接上传本地视频文件（可在播放器窗口播放后采集那个窗口）。
- 克隆直播不采集麦克风；音画同步 / 变声不在本项目范围。
- 画布 25fps、`setInterval` 绘制受页面可见性影响；Electron 壳可关闭 `backgroundThrottling` 改善最小化场景。
- 断线重连暂未实现；断线/停止采集/关页即挂断，优先保证不计费。
