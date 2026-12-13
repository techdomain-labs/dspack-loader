# docs/ — 技术文档

面向使用者与维护者的中文文档，一篇讲一类能力；索引在 [README.md](README.md)。

## 约束

- **一篇一主题**：只有出现新的能力或机制才加文件，文件名沿用 `NN-topic.md`，并在 `docs/README.md` 的表里登记一行。
- **写完对照代码**：命令名、字段名、默认值、路径必须与 `lib/` 当前实现一致；示例路径一律用 `E:/packs/...`、`C:/Users/me/.dsh` 这类占位。
- **写“为什么”**：设计取舍写进对应篇；已知偏差进 `11-gaps.md`；端到端验收步骤进 `10-test-prompt.md`。
- **改一篇要检查链接**：`docs/README.md`、根 `README.md` / `README.zh.md` 指向该篇的链接与锚点仍然有效。
- 面板、命令输出、安装步骤这类会出现在用户界面的文案，改行为时同步 `12-panel.md` / `08-surface.md` / `13-distribution.md`。
