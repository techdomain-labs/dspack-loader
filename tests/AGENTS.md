# tests/ — 测试

纯 `node --test`，无依赖、无网络、不启动 DSH。用 `helpers.mjs` 的 `createFakeCtx()` 记录注册行为，用 `makePack()` 在临时目录造能力包。

## 约束

- **一个用例一个行为**，标题用英文陈述句（`renderStatus lists skills, commands and hooks`），失败时能直接读成一句 bug 描述。
- **不依赖平台**：用 `process.platform` 分支，不假设路径分隔符、盘符或 `pwsh`；CI 跑 Ubuntu + Windows × Node 22/24。
- **不碰真实环境**：不写 `$DSH_HOME`、不起真实子进程、不连真实 MCP server；需要时用 `createFakeCtx({ overrides })` 替换。
- **改动与用例同一次提交**：`lib/*.js` 的行为变了就补/改用例；覆盖范围变了就更新 `tests/README.md` 的对照表。
- **不要为了让测试通过而放宽断言**：先判断是实现错还是期望错；证据写在用例注释里。
- 新增测试文件必须匹配 `tests/*.test.mjs`，否则 `npm test` 不会跑到它。
