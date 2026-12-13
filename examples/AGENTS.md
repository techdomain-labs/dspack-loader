# examples/ — 示例能力包

`acme-review/` 是“装完立刻能登记”的完整样例：skills、MCP、agents、command、hooks 五类齐全，同时充当验收夹具。

## 约束

- **必须保持可登记**：改完用真实流程验证一次——`/dspack add examples/acme-review` 后 `dspack_status` 应为 `[ok]`，或至少让 `tests/loader.test.mjs` 全绿。
- **执行面文件要谨慎**：`mcp.json`、`com.deepseek.dsh/**`、`com.deepseek.dsh/hooks/*` 都在信任指纹里，改动会让已登记的用户看到 `needs-review`，需在 `CHANGELOG.md` 写明。
- **不放真实身份**：路径、账号、token 一律用占位；示例 hook 只做无害的观察或明确拒绝。
- **改结构要同步文档**：更新 `examples/acme-review/README.md` 与 [docs/10-test-prompt.md](../docs/10-test-prompt.md) 的验收步骤，保持两边一致。
