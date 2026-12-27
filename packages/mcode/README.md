# pm-mode-mcode（MiniMax Code Preview）

MiniMax Code（MCode）的「产品经理模式（PM Mode）」插件 **Preview** 版：通过 `SessionStart` / `UserPromptSubmit` Hook 在会话中注入 PM 教练人设与 101 个技能索引，24 个用户入口注册为 MCode 原生技能，77 个后台方法由模型按 Hook 注入的绝对路径用 `read` 读取。

> **Preview 定位与如实边界（先读这一段）**
>
> - 本包在 **MCode 0.7.4** 上实测通过：本地插件注册与 `skillCount: 24`、Hook 物化为只读快照（含 101 个 `SKILL.md`）、`plugin disable/enable`、`plugin list` 反映卸载、以及从真实物化快照目录按 MCode 的 env/stdin 协议执行 Hook。支持级别**低于 DSH 与 OpenCode**：MCode 的 Hook 无法拦截或改写系统提示，本包是**角色与上下文软隔离**，不是 preset / agent 硬隔离。
> - MCode 没有插件级 `agent` preset 或 `commands` 清单能力；24 个用户入口是 MCode 插件技能，**插件启用期间对 MCode 所有会话的 `/` 菜单可见**（MCode 不解析 `user-invocable: false`）。这是平台机制，Preview 不掩饰。
> - 24 个原生技能通过 `/名称` 或 composer 的 Skill 入口调用（宿主 `skill` 工具参数为 `name`）；77 个后台方法**没有注册成 MCode 技能**，模型按 Hook 注入的绝对路径用 `read` 读取，失去原生 skill 工具的加载包络，但 `persona.md` 已给出完整 77 索引和精确路径规则。
> - Hook 仅在**进入模式当轮**（`UserPromptSubmit` 识别到 `/pm`、24 个入口 `/名称` 或自然语言进入信号）与**已开启会话的 `SessionStart`**（启动、`mcode --continue` / `mcode --session <id>` 恢复会话（hook `source: "resume"`），以及上下文压缩后 `source: "compact"`）注入完整人设；已开启状态下的普通 `UserPromptSubmit` **不再重复注入**（stdout 空输出），只原子刷新状态文件时间戳，因此不会逐轮把约 **1.5 万字符（UTF-8 约 30 KB）** 的人设拼进持久化用户消息造成 O(N²) 上下文累积，也避免 `SessionStart` 与同轮 `UserPromptSubmit` 双份注入。替换 `{{SKILLS_ROOT}}` 后远低于 MCode 原生 `additionalContext` 65,536 字符上限（具体字符数随安装路径长度略有变化）。
> - `/pm` 与 `/pm-exit` **不是 MCode 宿主原生命令**，而是由 Hook 识别文本实现。TUI 可能对未知斜杠命令给出提示，但文本仍会进入 prompt 被 Hook 捕获；如果某个 MCode 客户端在本地拦截未知斜杠命令、不发给模型，请改用自然语言「退出产品经理模式」（一定有效）。开启同样可用自然语言「进入产品经理模式」，或优先使用 24 个已注册的原生 Skill `/名称`。
> - 真实 LLM 对话轮次尚未在 CI 自动化：MCode 0.7.4 的 `mcode exec` 强制要求登录 MiniMax 托管账号（即使自定义 provider），详见下文「自动化验证与未验证项」。

## 关键限制与设计取舍

- **角色与上下文软隔离，不是 preset/agent 硬隔离**：PM 人设由 Hook 注入，与默认编码助手并存；工具仍可用，需模型自觉遵守职责边界（不主动改业务代码、不主动跑测试构建，除非用户明确要求）。
- **24 / 77 分层**：24 个用户入口写入 `.minimax-plugin/plugin.json` 的 `skills` 数组并注册为 MCode 技能；77 个后台方法保留在磁盘 `skills/` 中但不注册，避免污染用户 `/` 菜单与触发自动开启。Hook 只把 24 个入口名（以及 `/pm`、自然语言进入信号）当作进入信号；77 个后台技能名的斜杠命令或展开包络**不会**开启 PM 模式。
- **状态按 session 持久化与恢复**：状态文件位于 `PLUGIN_DATA`（MCode 传入的插件专属数据目录；缺失时回退 `~/.minimax/v2/plugin-data/pm-mode-sessions`），文件名为 `sha256(session_id)` 前 40 位十六进制 + `.json`，天然防路径穿越；原子写入（临时文件 + rename），权限 0600。
- **为什么不用 `SessionEnd` 清理状态**：`hooks/hooks.json` 只声明了 `SessionStart` 与 `UserPromptSubmit`（MCode 不会为未声明事件调用 Hook）。保留状态使 `SessionStart` 能在会话恢复后自动恢复 PM 模式；过期状态由 30 天惰性 GC 清理（每会话目录 `.last-gc` 最多每小时触发一次，仅处理真实普通文件且以 40 位十六进制命名的 `.json` 文件；GC 会跳过当前会话状态文件，`.last-gc` 采用临时文件 + rename 原子写入且不跟随 symlink；`SessionStart` 恢复时会刷新状态文件 mtime，避免刚恢复的旧状态立刻被 GC 删除）。这与 PM v2 方案中“SessionEnd 清理”的表述不同，取舍是**恢复能力优先**。
- **CLI 会话恢复参数名**：MCode CLI 用 `mcode --continue`（继续最近会话）或 `mcode --session <id>` 恢复会话，**没有 `--resume` 旗标**；Hook 收到的 `SessionStart` 字段 `source: "resume"` 是 hook 协议值，与 CLI 旗标无关。
- **同名技能冲突**：MCode 对重名技能只收首个并给出 `SKILL` 冲突诊断跳过。若本机其他插件或用户技能已有同名技能，可能导致 24 个入口未全部显示——请用 `mcode plugin list` 与诊断信息排查，或在独立环境使用；Preview 不承诺覆盖优先级。77 个后台方法因为始终按包内绝对路径 `read`，不受其他插件同名影响。
- **不假设存在额外宿主工具**：不假设用户安装官方 `word` / `pdf` 插件；默认交付工作区 Markdown，HTML 画布写入工作区后给出路径。

## 安装

MCode 公开版 CLI 不支持 `mcode plugin add <路径>`，自定义 marketplace 命令也被禁用（会报 `Plugin marketplaces are not available in this build`）。MCode 原生的本地插件机制是扫描 `<dataDir>/plugins/` 下的**真实直接子目录**（跳过 symlink），因此本包通过安全的本地目录复制安装到 `<dataDir>/plugins/pm-mode`。MCode 的 Plugin UI 也支持从本地文件夹导入（内部同样是复制到 `plugins` 目录），本脚本更透明可审计：只复制白名单、拒绝符号链接、带归属校验与原子替换、不自动调用 `mcode`。

数据目录优先级：`--data-dir <路径>` > 环境变量 `MINIMAX_DATA_DIR` > `~/.minimax`。

### 从源码仓库安装

```bash
# 1) 生成 mcode 包的 skills、persona.md、icon.png、.pm-mode-package.json 等构建产物（.minimax-plugin/plugin.json 为版本控制内的源文件）
npm run build:hosts

# 2) 试跑预览（零写入，不创建任何目录）
node packages/mcode/scripts/install.mjs --install --dry-run

# 3) 安装 / 升级到默认数据目录 ${MINIMAX_DATA_DIR:-~/.minimax}/plugins/pm-mode
node packages/mcode/scripts/install.mjs --install

# 自定义数据目录
node packages/mcode/scripts/install.mjs --install --data-dir /path/to/mcode-data
```

### 从发布包安装（npm tarball / Release tarball）

发布 tarball 已包含预构建的 `skills/`、`persona.md`、`icon.png`、`hooks/` 与 `scripts/install.mjs`，**自包含、无需再 build**。可直接从 GitHub Release 下载（也可下载 `release/` 本地打包同名文件，或在包目录执行 `npm pack` 自行打包；SHA-256 校验和见 [`SHA256SUMS.txt`](https://github.com/KevinZhangNothing/dsh-pm-mode/releases/download/v0.1.0/SHA256SUMS.txt)）：

```bash
# 从 GitHub Release 直接下载并安装（在任意临时目录执行均可）
curl -fLO https://github.com/KevinZhangNothing/dsh-pm-mode/releases/download/v0.1.0/pm-mode-mcode-0.1.0.tgz
tar -xzf pm-mode-mcode-0.1.0.tgz
node package/scripts/install.mjs --dry-run   # 先零写入预览（可选）
node package/scripts/install.mjs --install
node package/scripts/install.mjs --install --data-dir /path/to/mcode-data --dry-run
```

安装脚本只使用 Node 内置模块；`--source` 默认指向脚本所在包的根目录，因此在仓库内和解包后的 `package/` 目录内都能找到自己的源文件。

### 安装脚本行为与安全边界

- 源预检（`--dry-run` 也会执行）：源目录必须是真实目录且非 symlink；必须包含 `.minimax-plugin/plugin.json`（`name === "pm-mode"`）、`hooks/hooks.json`、`hooks/pm-hook.mjs`、`icon.png`、`persona.md`、`.pm-mode-package.json` 及 `skills/` 下**恰好 101 个** `<name>/SKILL.md`；待复制白名单树内任何符号链接都会被拒绝（退出码 1），缺项时提示先运行 `npm run build:hosts`。
- `<dataDir>/plugins` 父目录若是 symlink，`--install`（含 `--dry-run`）与 `--uninstall` 都会拒绝并退出 1；复制阶段不跟随符号链接（`dereference: false`），遇到 symlink 直接报错并清理本次 staging 目录。
- 只复制显式白名单：`.minimax-plugin`、`hooks`、`skills`、`icon.png`、`persona.md`、`.pm-mode-package.json`、`README.md`、`LICENSE.md`、`LICENSE-MIT`、`LICENSE-CC-BY-NC-SA-4.0`、`THIRD_PARTY_NOTICES.md`，并过滤 `__pycache__`、`*.pyc`、`.DS_Store`。
- 归属保护：目标目录已存在时必须是真实目录（拒绝 symlink），且 **同时**满足 `.pm-mode-package.json` 的 `package === "pm-mode-mcode"` 与 `.minimax-plugin/plugin.json` 的 `name === "pm-mode"`；否则拒绝覆盖/删除并退出 1，不改动目标任何字节。
- 原子落盘：在 `<dataDir>/plugins/` 下创建 `.pm-mode.staging-<pid>-<rand>`，复制并统一权限（目录 0755、文件 0644），再与旧目录（`.pm-mode.backup-<pid>-<rand>`）原子切换，失败自动恢复；本次失败回滚只清理本次自己创建的临时路径（历史遗留见下条）。
- 遗留清理：进程被强杀可能留下 `.pm-mode.staging-<pid>-<16hex>` / `.pm-mode.backup-<pid>-<16hex>`；下次非 `--dry-run` 安装或卸载（卸载若遇未通过归属校验的他人目录仍拒绝改动）会清理严格匹配名称、超过 5 分钟且为真实目录（不跟随 symlink）的残留（无论目标已安装或未安装均清理）。**仅安装流程**在目标目录缺失且备份通过完整归属校验（同时含合法 `.pm-mode-package.json` 与 `.minimax-plugin/plugin.json`）时，优先通过 rename 将备份恢复回 `pm-mode`，不会静默删除唯一可用副本；**卸载流程只清理不恢复**，不会把备份重新放回正在卸载的位置；`--dry-run` 绝不清理任何残留。
- 卸载只删除 `<dataDir>/plugins/pm-mode`，绝不触碰 `<dataDir>/v2/plugin-hook-cache` 或 MCode 其他内部目录；脚本不修改 `config.yaml` / sqlite，也从不自动执行 `mcode`。
- 退出码：`0` 成功（含未安装时卸载的幂等返回、`--help`）；`1` 预检或归属校验失败（不做任何修改）；`2` 参数错误。完整用法见 `node packages/mcode/scripts/install.mjs --help`。

### 验证安装

```bash
mcode plugin list --available --json
# 或
mcode plugin list --json
```

应看到 `pluginId: "pm-mode@local"`、`installed: true`、`enabled: true`、`capabilities.skillCount: 24`、`appCount: 0`、`mcpServerCount: 0`。若 MCode 正在运行，新开一个会话或重启 MCode 让它重新扫描 local 插件；MCode 会把插件复制到只读快照 `<dataDir>/v2/plugin-hook-cache/sha256-tree-v1-<hash>/` 并物化 Hook。

启停命令（离线可用）：

```bash
mcode plugin disable pm-mode@local
mcode plugin enable pm-mode@local
```

### 升级与卸载

- **升级**：拉取新版本或解开新发布包后重新运行 `--install`。若目标目录已存在且归属校验为本包，会自动原子替换；用脚本安装过的目录天然带 `.pm-mode-package.json` 与 `.minimax-plugin/plugin.json`，可平滑接管；非本包的同名目录会被拒绝覆盖以保护数据。
- **卸载（脚本）**：源码仓库内运行 `node packages/mcode/scripts/install.mjs --uninstall`；Release / npm tarball 解包后运行 `node package/scripts/install.mjs --uninstall`（已 `cd` 进解包目录 `package/` 时为 `node scripts/install.mjs --uninstall`，通用写法 `node <解包目录>/scripts/install.mjs --uninstall`），均可加 `--data-dir`。建议先 `mcode plugin disable pm-mode@local`，或卸载后 MCode 会自动清理 disabled 记录。
- **卸载（MCode CLI）**：也可使用 `mcode plugin remove pm-mode@local`。脚本卸载直接删除本地插件目录，不碰 MCode 自己缓存的只读物化快照——这些快照由 MCode 在下次扫描时自行 GC/失效。

## 使用与退出

开启/退出有三种方式（均按 session 生效）：

1. **直接使用 24 个原生入口**：例如 `/pm-discover 需求`、`/pm-write-prd 客服收件箱重构`，或在 `/` 菜单 / composer 里选择 Skill。Hook 会检测到入口名斜杠命令，或宿主把 `/name` 展开成 Skill 文本后的包络（`<skill_content name="...">`、`# Skill: <name>` + `Location: .../skills/<name>/SKILL.md`），自动开启该会话的 PM 状态。
2. **自然语言或 `/pm` 开启**：发送「进入产品经理模式」（或「开启产品经理模式」「start PM mode」等）或 `/pm <需求>`（文本约定）。
3. **退出**：最可靠的是自然语言「退出产品经理模式」（或「关闭PM模式」）；也可发送文本 `/pm-exit`、`/pm off`、`/pm exit`、`/exit-pm`。若客户端把未知斜杠拦截在本地，请用自然语言。否定表达（如「不要退出产品经理模式」「先别关闭PM模式」「我不想退出产品经理模式」「不要再退出产品经理模式」「别再关闭PM模式」「不用关闭PM模式」）不会触发退出；同一句里若后文还有未被否定的退出短语（如「不要退出产品经理模式，现在退出产品经理模式」）仍会退出。

进入/退出的自然语言识别**不会**响应疑问句（如「怎样退出产品经理模式？」「怎么进入产品经理模式？」「如何关闭PM模式」）与否定句（如「我不想进入产品经理模式」「不要用产品经理模式」），避免用户只是询问用法就被切出/切入模式；同一句里若前文否定/疑问、后文有肯定表达（如「我不想进入产品经理模式，请进入产品经理模式」）仍按后文生效。显式命令 `/pm`、`/pm-exit`、`/pm off`、`/pm exit`、`/exit-pm` 与 24 个入口 `/名称` 仍按命令直接处理，不做疑问/否定拦截。

退出当轮 Hook 只返回一段简短的中文退出说明（不注入完整人设），并删除该会话状态；之后同一会话不再注入。已开启会话在 `SessionStart`（启动、`mcode --continue` / `mcode --session <id>` 恢复、上下文压缩 `source: "compact"` 后）会重新注入完整人设（首行注明「会话恢复：PM 模式已恢复」），输出事件的 `hookEventName` 与事件严格一致；已开启状态下的普通 `UserPromptSubmit` 零输出，不重复注入也不累积。

### 24 个原生入口

`competitive-research-snapshot`、`discovery-interview-prep`、`incoming-request-advisor`、`lifecycle-play-advisor`、`now-next-later-roadmap`、`opportunity-solution-tree`、`pm-discover`、`pm-leadership-transition`、`pm-plan-roadmap`、`pm-prioritize`、`pm-skills-navigator`、`pm-strategy`、`pm-write-prd`、`positioning-workshop`、`prd-development`、`prioritization-advisor`、`problem-framing-canvas`、`research-synthesis`、`roadmap-planning`、`stakeholder-engagement-advisor`、`swot-analysis`、`tam-sam-som-calculator`、`user-story`、`user-story-mapping-workshop`。

### 77 个后台方法

77 个后台方法不注册为 MCode 技能、不响应斜杠命令，也不出现在 `/` 菜单。模型按注入人设中的规则，用 `read` 工具读取 `<skillsRoot>/<技能名>/SKILL.md` 的完整正文（去掉 YAML frontmatter 后执行），并以该文件所在目录为 Base directory 解析 `./template.md`、兄弟技能 `../<技能名>/SKILL.md` 与脚本中的 `<BASE_DIR>`。完整 101 个技能 ID 与描述索引已内嵌在 [persona.md](./persona.md) 中。

## 自动化验证与未验证项

**本机已自动化验证（MCode 0.7.4，离线、临时 `MINIMAX_DATA_DIR`、不写真实 `~/.minimax`）：**

- `mcode plugin list --available --json` 识别 `pm-mode@local`：`installed: true`、`enabled: true`、`capabilities.skillCount: 24`、`appCount: 0`、`mcpServerCount: 0`；
- MCode 将插件物化为只读 `plugin-hook-cache` 快照，快照里 `hooks/pm-hook.mjs`、`hooks/hooks.json`、`persona.md` 就绪，`skills/*/SKILL.md` 恰好 101 个；
- 扫描 MCode 数据目录日志（`.log` / `.jsonl`）未出现与本插件相关的 `HOOK_SCHEMA_INVALID` / `HOOK_EVENT_UNSUPPORTED` / `HOOK_HANDLER_UNSUPPORTED` 错误；
- `mcode plugin disable pm-mode@local` / `enable` 改变 `plugin list` 的 `enabled` 布尔值；`--uninstall` 后 `plugin list` 不再列出 `pm-mode@local`；
- 从 **MCode 物化出来的真实快照目录** 以精简白名单环境执行 `node <snapshot>/hooks/pm-hook.mjs`：未激活零输出 → `/pm-write-prd 客服收件箱` 开启并注入指向快照内 `<snapshot>/skills` 的人设 → 后续连续多轮普通消息零输出不累积、状态保持开启 → `SessionStart`（`resume` 与 `compact`）各恢复 1 份完整人设且同轮普通消息零输出不双注入 → 疑问句「怎样退出产品经理模式？」不退出、否定句「我不想进入产品经理模式」不进入 → `/pm-exit` 退出清空 → 下轮零输出；并验证 `problem-statement/SKILL.md`、`template.md` 等后台文件在快照中真实可读；
- npm tarball 自包含验证：`npm pack` 后脱离仓库根目录解包安装，`mcode plugin list` 仍为 `skillCount: 24`，从安装目录直接执行 Hook 能正确找到旁边的 `persona.md` 与 `skills/`（不依赖未打包的 `pm-manifest.json` 或仓库其他文件）。

**尚未在本仓库 CI 自动化真实 MCode LLM 对话轮次**：MCode 0.7.4 的 `mcode exec` 即使配置自定义模型 provider 也会强制要求登录 MiniMax 托管账号（`Sign in to MiniMax to use Agent features. Run mcode login`），且 MCode 未在 Hook 中暴露改写或拦截系统提示的能力。本仓库不会复制用户凭证或绕过登录。请在**已登录的 MCode** 中按下面清单做约 2 分钟手动验收：

1. 新开一个工作区会话，发送「进入产品经理模式」，再贴一段 PRD 材料并要求用 `pm-write-prd` 直接出草稿；观察模型是否用 `read` 读取技能目录下 `problem-statement` / `proto-persona` 等后台文件，并在材料足够时一次交付产物、不反复问卷；
2. 再问「你现在处于什么模式」或继续给一个产品问题，确认模型持续遵守 PM 教练与主流程规则（而非切回编码助手惯性）；
3. 发送「退出产品经理模式」，确认下一轮恢复普通助手行为；
4. 用 `mcode --continue`（或 `mcode --session <id>`）恢复该会话，确认 `SessionStart` 自动恢复 PM 模式注入。

## 开发与测试

```bash
# 生成各包的 skills、persona.md 等构建产物（icon.png 与 .pm-mode-package.json 为 mcode 专属生成物；.minimax-plugin/plugin.json 为版本控制内的源文件）
npm run build:hosts

# 仅本包的离线单元测试（fixture 自包含，不调用 mcode，不依赖生成目录顺序）
node --test packages/mcode/test/*.test.mjs

# 真实 MCode CLI 离线端到端验证（无需登录；临时 MINIMAX_DATA_DIR；会先运行 build-hosts）
node packages/mcode/e2e/e2e.mjs

# 全仓宿主机校验与打包（根目录）
npm run test:hosts
npm run validate:hosts
npm run pack:release
```

## 包内文件

- `.minimax-plugin/plugin.json`：MCode 插件清单（`name: "pm-mode"`，24 个入口技能，`hooks: ["hooks/hooks.json"]`）；
- `hooks/hooks.json`：声明 `SessionStart` 与 `UserPromptSubmit`，命令为 `node "${PLUGIN_ROOT}/hooks/pm-hook.mjs"`（超时 3 秒）；
- `hooks/pm-hook.mjs`：状态机与上下文注入 Hook（单文件 ESM、零第三方依赖、无网络、无子进程）；
- `scripts/install.mjs`：安全本地复制安装/升级/卸载与干跑脚本；
- `skills/`：101 个技能目录（24 个入口 + 77 个后台方法）；完整索引与路径规则见 [persona.md](./persona.md)；
- `persona.md`：PM 教练人设、宿主适配规则（含 `{{SKILLS_ROOT}}` 占位符）与 101 技能索引；
- `icon.png`、`.pm-mode-package.json`（归属 marker）、许可与第三方声明文件。

## 许可

本包采用分许可，完整索引见 [LICENSE.md](./LICENSE.md)（`LICENSE: SEE LICENSE IN LICENSE.md`）：

- 代码部分（`hooks/pm-hook.mjs`、`hooks/hooks.json`、`scripts/install.mjs`、`.minimax-plugin/plugin.json` 等原创适配）按 [LICENSE-MIT](./LICENSE-MIT)（MIT）授权；
- 技能内容（`skills/` 全部内容）与 `persona.md`、中文描述等改编内容按 [LICENSE-CC-BY-NC-SA-4.0](./LICENSE-CC-BY-NC-SA-4.0)（CC BY-NC-SA 4.0）授权，保留署名、非商业与 ShareAlike 义务；
- 上游技能改编自 Dean Peters 的 [Product-Manager-Skills](https://github.com/deanpeters/Product-Manager-Skills)，本包非上游官方出品；完整署名、许可边界与变更说明见 [THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md)。
