# lib/ — 宿主代码

运行在 Host 进程里的插件实现。浏览器半边 `client.js` 是例外，见下。

## 约束

- **只用 `ctx` 服务**：新增能力先找 `ctx.tools` / `ctx.skills` / `ctx.commands` / `ctx.agentPresets` / `ctx.subagents` / `ctx.userQuestions` / `ctx.webServer` / `ctx.systemPrompt` 等；不要为拿服务改 profile 或引入 `@deepseek-ai/dsh-*` 依赖。唯一的运行期 import 是惰性加载的 `@deepseek-ai/dsh-mcp-client`（optional peer）。
- **模块顶层无副作用**：只做声明与常量，读磁盘、起进程、注册一律放进函数，由 `index.js` 的 `apply` 驱动。
- **单个坏包不能拖垮整体**：失败记成 `diagnostic(code, message)` 并把该包标 `partial` / `failed`，其它包与插件本体继续工作。
- **公开导出写 JSDoc**：`@param` / `@returns` 必填，注释说明“为什么这样做”而不只是复述代码；语义变化时同步注释。
- **`client.js` 是手写预构建的浏览器模块**（`window.__ModuleLoader__.load({ id, factory })`）：改它不需要打包，但必须同步 `tests/client.test.mjs`，动到槽位/面板/样式时更新 `docs/12-panel.md`。
- 改动这里会改变登记语义（指纹、诊断码、状态机）：确认 `docs/07`（登记与信任）、`docs/09`（排错）、`docs/11`（缺口）仍然准确。
