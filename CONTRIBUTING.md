# 贡献指南

感谢关注 CloneLive。

## 开始之前

```bash
npm install
npm test           # 单元测试
npm run typecheck
npm run dev        # 前端 :5173 + 后端 :8787
```

需要 Node.js ≥ 22.5（使用内置 `node:sqlite`）。

## 提交前检查

```bash
npm test && npm run typecheck && npm run build
# 可选：跑一遍协议链路测试（不消耗积分）
npm run mock:upstream            # 终端 1
# 终端 2 启动指向 mock 的后端，见 README「不花积分验证协议链路」
npm run test:protocol            # 终端 3
```

## 目录约定

| 目录 | 职责 | 约束 |
| --- | --- | --- |
| `shared/` | 类型、场景预设、校验、请求体构建、选区/画布尺寸计算（`clone.ts`） | 纯函数，无 IO；前后端共用 |
| `server/` | 本地服务、Vidu 客户端、WebSocket 代理、SQLite | 所有凭证只在这里处理；对外响应不得含明文 Key / `client_secret` |
| `src/` | React 前端（含窗口采集、自由选区、画布注入 RTC） | 不接触 API Key；只调用 `/api` 与 `/ws/live` |
| `tests/` | Vitest 单元测试 | 改校验规则或接口契约必须补测试 |
| `scripts/` | 示例图生成、mock 上游、协议测试 | 不包含真实 Key 或第三方素材 |

## 修改接口契约时

Vidu 接口以官方文档为准。改动请求/信令结构时：

1. 更新 `shared/validate.ts` 与对应测试；
2. 如涉及切换/挂断/创建流程，同步更新 `scripts/mock-upstream.mjs` 与 `scripts/test-protocol.mjs`；
3. 在 PR 描述里贴出官方文档页面链接；
4. 不要凭猜测添加 S2 字段（`image_url` / `editing_type`）到 S3 请求里。

常见的官方协议要点：

- S3 创建必须显式传 `model: "vidu-s3"`；
- 提示词上限按 **UTF-8 字节**（8192），不是字符数；
- 参考图最多 2 张、解码后 ≤ 10 MiB、宽高比 1:4 ～ 4:1；
- 切换效果每次都要发全量 prompt 与 images，结果看 `type=104`；
- 结果流必须订阅 `render_uid` 的 camera stream，不要显示自己的画面。

## 安全红线

- 不在日志、报错、前端响应、CSV 中输出明文 Key 或 `client_secret`；
- 不把 Key 写进仓库、截图、Issue、测试夹具；
- 请求只发往 `api.vidu.cn` / `api.vidu.com` 与阿里云 RTC SDK；
- 新增会结束会话的路径时，确保向上游发送 `type=5` 挂断（或关闭 WS 触发自动挂断）；
- 不引入模拟登录官方网页、账号池、共享账号等逻辑。

## 改动克隆直播（窗口采集 / 选区 / 画布注入）时

- 选区 `CropRect` 始终是 0–1 归一化坐标，所有移动/缩放/边界规整走 `shared/clone.ts` 并补测试；
- 输出画布尺寸由 `outputCanvasSize` 计算，开播后不再改动画布宽高，避免 RTC 视频轨尺寸突然变化；
- `getUserMedia` 钩子（`src/lib/canvasCamera.ts`）只应影响当前页面；结束直播/卸载页面必须恢复原始实现并停止画布流、静音音轨与定时器；
- RTC 发布的视频轨来自 `canvas.captureStream(25)`，音频轨是 0 增益静音轨，不要改成采集麦克风；
- 停止窗口采集、关闭页面时必须触发挂断（后台 WS 代理也会在浏览器断开时挂断），保证不继续计费；
- 窗口采集流（`captureStreamRef`）与克隆画布管线（`pipelineRef`）生命周期是分开的：结束直播只停画布管线，保留窗口采集以便再次开播。

## 提交信息

使用 Conventional Commits：

```
feat: 直播中切换效果支持自定义提示词
fix: NOT_READY 自动重试时避免重复发送切换指令
docs: 补充 RTC 排查顺序
test: 覆盖参考图解码大小上限
```

## 报告问题

请附上：

- CloneLive 版本（侧栏底部）、操作系统、浏览器与 Node 版本；
- 复现步骤；
- 直播台「运行日志」中的脱敏记录；
- 若为接口错误，附上错误码与 `trace_id`。

**不要贴出真实 API Key 或完整 `client_secret`。**

## 许可

提交贡献即表示同意以 Apache License 2.0 许可发布。
