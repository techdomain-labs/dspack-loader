# 13 · 把加载器分发给别人

本文回答一件事：**怎么把 `@techdomain-ai/dspack-loader` 交给另一台机器上的另一个人，让
他装进自己的 DeepSeek Harness 并正常使用。** 分发包本身的形态、DSH 认什么、
GitHub / 本地目录 / tarball / npm 四条投递路线、对方的验收步骤，以及最容易
踩的坑。

## 0. 先分清两样东西

| | 加载器（本包） | dspack 能力包 |
|---|---|---|
| 是什么 | 一个 DSH **Bundle**：`package.json` 里有 `dsh.bundle.patch` | 一个目录：`plugin.json` + `skills/` / `mcp.json` / `com.deepseek.dsh/` |
| 装在哪 | profile 的依赖与 `dsh.profile.bundles` | 磁盘上任意位置，由加载器登记 |
| 状态 | profile 的 `package.json` + `node_modules` | `$DSH_HOME/dspack/registry.json`（**本机**） |
| 谁授权 | DSH 的插件安装（装 Host 代码） | 人在信任弹窗里逐项勾选 |

**发给对方的是加载器，不是能力，也不是信任。** 对方装好加载器后 `/dspack list`
是空表——这是正常的，他还要自己 `/dspack add <包目录>` 登记并重新授权。本机的
`registry.json`、profile 的 `package.json` / `cordis.patch.yml` 都**不要**发，
里面全是只有本机才成立的绝对路径与授权记录。

## 1. 这个包已经是可分发的形态

不需要额外构建：

- `package.json` 声明了 `dsh.bundle.patch: ./cordis.patch.yml`，DSH 才认它是
  Bundle；patch 里那一行 `name: '@techdomain-ai/dspack-loader'` 就是加载器模块名。
- 浏览器半边 `lib/client.js` 是**预构建**的 `window.__ModuleLoader__.load({...})`
  模块，`exports['./client']` + `dsh.client.platform: 'web'` 直接可用，没有
  打包/编译步骤。
- 运行期只 `import` 一个 Harness 包 `@deepseek-ai/dsh-mcp-client`（在
  `peerDependencies` 里，惰性加载），其余全走 `ctx` 服务，没有 `dependencies`。
- `files` 已经覆盖运行所需：`index.js`、`gate.js`、`lib/*.js`、
  `cordis.patch.yml`、`locale/*.json`、`icon.svg`、README、docs、`LICENSE`、
  `SPEC.md`、`GLOSSARY.md`。

所以 `npm pack` 出来的 tgz 就是完整安装包（约 120 KiB）。
`examples/`、`tests/` 不在 `files` 里：示例包要单独给（见 §5），测试随仓库走。

### 版本号里的 DSH 标记

`package.json` 的 `version` 采用 `<项目版本>+dsh<DSH 版本>`，例如
`0.4.4+dsh0.3.0-rc.3`。`+` 之后是 SemVer 的 **build metadata**，不参与排序，
所以 `0.4.4+dsh0.3.0-rc.3` 与 `0.4.4` 是同一个版本号；它只回答“这一版是对着
哪个 DSH 验过的”。

**真正强制**兼容性的是同文件的 `engines.dsh`：DSH 激活前只认这个范围，装到不满足
的版本会整包跳过。tag 仍然保持 `vX.Y.Z`（不带 `+dsh` 后缀），安装地址 pin 的也是它
——`#v0.4.4` 与 `#v0.4.4+dsh0.3.0-rc.3` 都能用来指同一提交，但前者更短、排序更稳。

### 历史对照表

每个 tag 里的 `package.json` 就是当时的原始记录，`git show <tag>:package.json`
随时可查；下表只是索引，**以 tag 里的文件为准**，每次发版在表尾追加一行。

| tag | 发布日 | `version` | `engines.dsh`（强制范围） | 备注 |
|---|---|---|---|---|
| `v0.3.0` | 2026-11-08 | `0.3.0` | `^0.2.1-rc.5` | 标记方案之前 |
| `v0.4.0` | 2026-12-13 | `0.4.0` | `^0.3.0-rc.1` | 兼容范围抬到 0.3 线 |
| `v0.4.1` | 2026-12-13 | `0.4.1` | `^0.3.0-rc.1` | 文档与贡献约定 |
| `v0.4.2` | 2026-12-13 | `0.4.2+dsh0.3.0-rc.1` | `^0.3.0-rc.1` | 首个带 `+dsh` 标记的版本 |
| `v0.4.3` | 2026-12-16 | `0.4.3+dsh0.3.0-rc.1` | `^0.3.0-rc.1` | 续聊已有子会话与冷恢复注入 |
| `v0.4.4` | 2026-12-16 | `0.4.4+dsh0.3.0-rc.3` | `^0.3.0-rc.1` | 移除无效的 skill 元数据字段并整理 skills 文档 |

## 2. 四条投递路线

DSH 的插件安装入口（Web 侧栏 **插件 → 添加插件**）和 `dsh plugin add`
接受同一种 **spec**：注册表包名（可带版本）、Git 地址、压缩包、**绝对**本地
路径。相对路径会被拒绝（`a local path must be absolute`）。

| 路线 | 你给对方 | 对方怎么装 | 适合 | 代价 |
|---|---|---|---|---|
| 本地目录 | 整个 `dspack-loader/` 文件夹（zip 即可） | 插件页填目录**绝对路径**；或 `dsh plugin add E:\path\dspack-loader` | 同一台机器、内网、要边改边用 | pnpm 记 `link:`，**源目录不能移动/删除**；升级 = 改源目录 + 重启/开关插件行 |
| 压缩包 | `npm pack` 生成的 `*.tgz` | 插件页填 tgz **绝对路径**；或 `dsh plugin add E:\path\xxx.tgz` | 单文件、版本固定、最省心 | 装的是**副本**；升级 = 卸载后重装；兼容性检查在安装**之后**，失败会回滚 |
| Git | 仓库地址 + tag | `dsh plugin add github:techdomain-labs/dspack-loader#v0.4.4` 或插件页填同一 spec | 公开/内网 Git，想留版本历史 | 需要 Git 与 Git 主机连通；仓库若有 `prepare` 构建脚本会被 pnpm 拦（**本包不需要构建**） |
| npm | 发布后的 `包名@版本` | `dsh plugin add <包名>@0.4.4` 或插件页 | 多人、长期、要 semver | 先按 §3 确认 scope 归你 |

### 在 GitHub 上开源

推荐直接把这个目录作为仓库根上传。DSH 认的是包，不是仓库结构：

- 仓库根必须有 `package.json`、`cordis.patch.yml`；`lib/client.js` 也要提交
  （浏览器半边是预构建产物，不是构建生成物）。
- `.gitignore` 不要忽略 `tests/`——测试要跟着仓库走，CI 才有东西可跑。
- 打 tag（例如 `v0.4.4`），让别人 pin：`github:techdomain-labs/dspack-loader#v0.4.4`。
  不打 tag 装的是默认分支 HEAD，不可复现。
- `package.json` 补 `license` / `repository` / `homepage`，仓库里放 `LICENSE`。
  公开仓库没有许可证 = 保留所有权利，**不是开源**。
- 建议加 `.github/workflows/test.yml`：Node 22/24 × Ubuntu/Windows 跑 `npm test`。

发版流程：改版本 → `npm test` → `npm pack` → 提交 → `git tag vX.Y.Z` →
`git push --tags` → 把 tgz 传到 GitHub Release，作为连不上 GitHub 时的离线安装源。

### 让插件出现在插件市场

两个市场都是**登记制**，不会自动抓 GitHub 仓库：

| 市场 | 数据来源 | 怎么收录 |
|---|---|---|
| `dshmarket`（第三方，本机已装） | [`awesome-dsh-plugin`](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin) 生成的 `plugins.json`（<https://awesome-dsh-plugin.com/plugins.json>） | 向该仓库提 PR：在 `data/plugins/` 下加**一个 YAML** 文件，站点与 README 自动重建；再给插件仓库加 `dsh-plugin` topic |
| DSH 官方 **Discover**（`dsh-plugin-market`，实验包） | 索引 JSON（format 1）：每个条目带 `source`，为 npm 的 `name@version` 或钉死 commit 的 `git+https` | 发布到 npm 后由某个索引收录；或在 **Plugins → Discover → Index sources** 里填索引地址（例如 `cdn.jsdelivr.net/npm/dsh-plugin-catalog/index.json`） |

只发 GitHub、不发 npm、也不提交收录时，**两个市场都搜不到**——用户只能像 README 那样
用 `github:techdomain-labs/dspack-loader#vX.Y.Z` 直装。想被搜到就走上面任一条：
提 PR 到 `awesome-dsh-plugin`（成本最低），或发布 npm 并把条目写进某个索引。

### Desktop 和 CLI 的区别

- **Desktop**：用侧栏**插件**页的「添加插件」。`desktop` profile 由 Desktop
  shell 持有，npm 版的 `dsh plugin --profile desktop` 会被拒绝；Desktop 自带的
  命令运行时才能管理它。
- **非 desktop profile（web / headless / sdk …）**：`dsh plugin add <spec>`。
  它把参数转发给 profile 目录里的 pnpm，并在成功后把新包**自动追加**进
  `dsh.profile.bundles`（`dsh.bundle` 缺失时只装成普通依赖并告警）。

装完组合包默认被选中；没有 HMR 的 profile 需要重启进程才加载 Host 代码。装完
**重启一次 DSH** 最稳（或确认插件页里这一行已启用），再刷新浏览器页面。

## 3. 想发 npm：先确认 scope 和仓库地址

包名是 `@techdomain-ai/dspack-loader`。scope `@techdomain-ai` 必须是你在 npm 上
**拥有**的 scope（组织或个人 scope），否则 `npm publish` 会被拒（403）。scope 不是
自己的时候，GitHub / 目录 / tarball 三条路线照常可用，只是 npm 这条走不通。
`private` 已经去掉；如果担心误发，可以加回来。

`repository` / `homepage` / `bugs` 已指向 `github.com/techdomain-labs/dspack-loader`；
仓库换了地址时这三处要一起改。

以后再改名会牵动模块身份，**必须一起改**，否则插件装上了也加载不起来：

| 位置 | 改什么 | 不改的后果 |
|---|---|---|
| `package.json` | `name` → 你的 scope，`repository` / `homepage` / `bugs` 换成新地址 | 发布被拒 |
| `cordis.patch.yml` | 那一行 `name` | Loader 按这个名字 `import`，找不到模块 → 整行加载失败 |
| `lib/agents.js` | `LOADER_PACKAGE = '@techdomain-ai/dspack-loader/gate'` | `expose: session` 的 preset 末尾会插入不存在的 gate 行 |
| `lib/client.js` | `id`、`STYLE_ID`、`tag.dataset.plugin`、`NS` | 浏览器模块身份与包名不一致，面板可能挂不上/样式无法回收 |
| 文档 | README / docs 里的包名与安装 spec | 只是误导 |

一个更省事的替代：**不改名，用别名安装**。对方 profile 里写
`"@techdomain-ai/dspack-loader": "npm:<你的包名>@0.4.4"`（`dsh plugin add` 的 spec 解析
按注册表包名走，别名需要手工改 profile 的 `package.json` 再 `pnpm install`），
安装名仍是 `@techdomain-ai/dspack-loader`，patch 行天然对得上；`./gate` 子路径导出也随
别名解析，所以 preset 里的 gate 行同样有效。多人长期用还是建议正经改名。

## 4. 对方需要什么

- **DSH 版本**：满足 `engines.dsh: ^0.3.0-rc.1`。不满足时安装被拒
  （`incompatible-version`），可以：

  ```text
  dsh plugin --profile <name> allow-version @techdomain-ai/dspack-loader@0.4.4 \
      --dsh-version <对方精确版本> --accept-risk
  ```

  这是**精确版本**的风险豁免，升级 DSH 或插件后要重新授权。Desktop 的 npm 版
  CLI 不能管理 `desktop` profile：优先升级 DSH；确实要用不兼容版本，就用
  Desktop 内置的命令运行时或 `plugin_manager` 工具做同样的授权。
- **Node 22.8+**：运行期用的是 DSH 自带的 Node；22.8 是本包测试脚本的要求。
- **Windows 要 `pwsh`**（hooks 走 `pwsh -NoProfile -NonInteractive -Command`）；
  POSIX 走 `bash -c`。
- 安装本身不要求全局 pnpm：Desktop 自带运行时；CLI profile 需要 PATH 上有
  pnpm（否则报 `dsh: pnpm was not found`）。
- profile 的 `pnpm-workspace.yaml` 保持 DSH 默认的 `autoInstallPeers: false`
  最稳；`@deepseek-ai/dsh-mcp-client` 已声明为 **optional** peer，不会被 pnpm
  从公共注册表自动装一份。

## 5. 发什么、不发什么

**建议的发送清单：**

```text
dspack-loader-0.4.4.tgz          ← npm pack 产物（或整个目录）
安装说明.md                       ← 接收者视角的一页说明
acme-review/                     ← 可选：让对面第一次就有包可登记
```

**不要发：**

- `$DSH_HOME/dspack/registry.json`（信任与路径都是本机的）；
- profile 的 `package.json` / `cordis.patch.yml` / `pnpm-lock.yaml`（含本机
  `link:` 绝对路径）；
- `.plugin-manager/` 日志、`.dsh-module-fallback/`、`node_modules/`。

**示例包**：`examples/acme-review` 不在 `files` 里，要单独拷（仓库里有）。它自带
stdio MCP server 与 hooks，登记后能一次验证六类能力；README 里的示例路径是通用
占位，按对方机器上的实际位置替换。

## 6. 对方装完后的验收

```text
1. 重启 DSH（或确认插件页里加载器已启用），刷新页面。
2. /dspack help                  → 有输出；侧栏出现 dspack-loader
3. /dspack list                  → 空表，正常
4. /dspack add <示例包绝对路径>   → 信任弹窗 → 勾选能力 → 登记
5. /dspack status acme-review    → status ok、指纹一致、能力计数正确
6. 让模型加载 acme-triage、调用 mcp__acme-review__echo__echo、
   /review README.md、让 acme-review/fixer 回一句话
```

更完整的端到端提示词见 [10-test-prompt.md](10-test-prompt.md)。

## 7. 升级与卸载

| 安装方式 | 升级 | 卸载 |
|---|---|---|
| 目录 / `link:` | 改源目录内容 → 重启或开关插件行 | 插件页卸载；源目录不动 |
| tgz / npm | 先卸载，再装新版（第三方插件没有「更新」按钮） | 插件页卸载 |
| Git | 卸载后装新 tag | 同上 |

升级加载器本身**不会**清空 `registry.json`：已登记包还在，指纹没变的照常
`ok`；加载器行为变化导致指纹重算的包会显示 `needs-review`，重新 `/dspack add`
授权即可，记录不会丢。

## 8. 常见失败

| 现象 | 原因 | 处理 |
|---|---|---|
| `not-a-bundle` | 装到的包没有 `dsh.bundle.patch`，或 tgz 打漏了 `cordis.patch.yml` | 用本包根目录 `npm pack`，检查 `files` |
| `incompatible-version` | DSH 版本不满足 `engines.dsh` | 升级 DSH，或按 §4 做精确版本豁免 |
| `a local path must be absolute` | 填了相对路径 | 填绝对路径 |
| Git 安装报连接失败/超时 | DSH 先用 `git ls-remote` 预检；本机到 GitHub 不可达 | 换网络，或改用 Release 里的 tgz |
| 装完没有 dspack-loader 入口 | Host 代码要重启才加载；或浏览器没刷新 | 重启 DSH，刷新页面 |
| 面板报 404 | 宿主半边没执行，`/dspack/packs` 未注册 | 重启或开关插件行 |
| 插件页显示加载失败 | link 的源目录被移动/删除，或改名后 patch 行没跟着改 | 恢复路径/重装；对照 §3 |
| 装完 `/dspack list` 还是空 | 正常：加载器不等于包 | `/dspack add` 登记 |
| 技能看不到 | 包没登记、没授权 skills，或包内 SKILL.md 不合规 | `/dspack status` 看诊断 |
| hook 不执行（Windows） | PATH 里没有 `pwsh` | 装 PowerShell 7，或用 `pwsh`/`powershell` 的绝对路径 |

## 9. 一键打包与发布

在本包目录执行：

```powershell
npm test
npm pack --pack-destination ..\dist
```

产物：`dist/techdomain-ai-dspack-loader-0.4.4+dsh0.3.0-rc.3.tgz`（scoped 包会把 `@scope/` 换成 `scope-`；文件名包含完整的 `version`，所以带有 `+dsh…` 构建标记）。
把 tgz、示例包和一份接收者说明压成一个 zip，就是可以直接发出去的分发包。

GitHub 开源时，tag 之后再把 tgz 传上去，作为离线安装源（也能兜住连不上
GitHub 的网络）：

```powershell
git tag v0.4.4
git push --tags
gh release create v0.4.4 "..\dist\techdomain-ai-dspack-loader-0.4.4+dsh0.3.0-rc.3.tgz" --title v0.4.4
```

没有 `gh` 也行：在 GitHub 页面新建 Release，把 tgz 拖进去。

## 10. 相关文档

- [01-architecture.md](01-architecture.md) —— Bundle / 插件行 / 生命周期；
- [07-trust-and-registry.md](07-trust-and-registry.md) —— 指纹与本机登记表；
- [09-troubleshooting.md](09-troubleshooting.md) —— 运行期排错；
- [12-panel.md](12-panel.md) —— 面板与两条宿主路由。
