# dsh-pm-mode（产品经理模式 / PM Mode）

[![test](https://github.com/KevinZhangNothing/dsh-pm-mode/actions/workflows/test.yml/badge.svg)](https://github.com/KevinZhangNothing/dsh-pm-mode/actions/workflows/test.yml)
[![License: CC BY-NC-SA 4.0](https://img.shields.io/badge/License-CC%20BY--NC--SA%204.0-lightgrey.svg)](https://creativecommons.org/licenses/by-nc-sa/4.0/)

**English**: [README.en.md](./README.en.md)

为 DeepSeek Harness（DSH）提供一个 **「产品经理」Agent 预设**：外层是产品教练人设与干净的工具组合，内嵌 **101 个**改编自 [deanpeters/Product-Manager-Skills](https://github.com/deanpeters/Product-Manager-Skills) 的产品方法技能。你不需要背英文框架名：直接说出自己的处境，或用 `/pm-` 系列命令进入端到端流程即可。

> **来源与许可说明**：本包内嵌的 95 个方法技能与 6 条场景流程（由上游 `commands/` 改编）来自 Dean Peters 的 [Product-Manager-Skills](https://github.com/deanpeters/Product-Manager-Skills)（锁定上游 commit `222e27f4`，完整清单见 [upstream.lock.json](./upstream.lock.json)），依 [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/) 使用并做了针对 DSH 的适配修改。本包非上游官方出品。授权与修改明细见 [THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md)。

## 多宿主支持：DSH · OpenCode · Pi agent · MiniMax Code

除了 DSH 原生 bundle（`dsh-pm-mode`），仓库现在还提供独立的多宿主 PM Mode 产物：共享同一份 101 个技能源与 PM 教练规则，但**在各端用各自的原生机制做岗位模式外壳与 24/77 技能分层**，而不是把 101 个技能平铺到公共目录。

> **为什么不直接复制到 `~/.agents/skills` 等公共目录**：公共目录会被多个宿主的所有会话同时扫描，101 个技能会立刻挤占普通编码会话的技能列表和斜杠菜单；而且 Pi 不解析 `user-invocable: false`、OpenCode 用另一套字段与 `skill` 工具参数、MiniMax Code 只加载清单里列出的技能。各端独立原生外壳才能保住「PM 岗位隔离 + 24 入口可见 / 77 后台模型按需加载」。

| 宿主 | 支持级别 | 原生形态与 PM 模式入口 | 技能分层与隔离 | 实测基线 |
| --- | --- | --- | --- | --- |
| **DSH** | 正式版（参考实现） | 原生 Agent Preset「产品经理」（`pm`），模式选择器进入 | preset scope 内嵌技能（24 个 `/` 可见 / 77 个 `user-invocable: false`），48k 防裁剪阈值 | `0.3.0-rc.4` / `0.3.0-rc.5` |
| **OpenCode** | 正式版（GA） | OpenCode V2 插件 `pm-mode-opencode`：注册 `pm` 主代理（出现在 agent 选择器）+ 24 个 `/入口名` 命令 | 101 个技能不进入全局 skill 表，仅通过专属 `pm_skill` 工具加载；非 `pm` 代理请求里移除 `pm_skill` 声明且执行时校验 agent；24 个命令自动切到 `pm` 并以用户消息注入技能正文 | `v2.6.7` |
| **Pi agent** | 正式版（GA） | 原生 Pi Package `pm-mode-pi`：`/pm` 开启/退出、24 个入口支持 `/pm <入口> <需求>` 或直接 `/入口名` | 包 `pi` manifest 显式 `skills: []`，不注册 101 个原生 Pi skill；101 个统一由 `pm_skill` 工具读取；状态按会话持久化，`resume` / `/tree` 恢复，`/new` 不串 | `1.11.0` |
| **MiniMax Code (MCode)** | **Preview（预览）** | 本地插件 `pm-mode`：24 个原生 Skill `/名称` 入口 + Hook 注入 PM 人设 | **软隔离**：24 个入口在插件启用期间对 MCode 所有会话 `/` 菜单可见；77 个后台技能不注册，由模型按绝对路径 `read`；进入、会话恢复与上下文压缩后由 Hook 注入人设（普通轮零注入、不累积上下文） | `0.7.4`（插件注册/物化/启停/hook 协议已实测；真实 LLM 轮需在已登录 MCode 手动验收） |

### 各端快速开始

**源码/发布包通用准备**：从 GitHub 源码克隆使用时，先在仓库根运行一次 `npm run build:hosts` 生成各包内嵌的 `skills/`、`persona.md` 等产物（生成物不提交 git，全部是普通文件）。下载 GitHub Release / npm 发布 tarball 使用时则**已预构建**，解包即可，无需再运行构建。

#### OpenCode（`pm-mode-opencode`）

- **npm 安装（包发布后）**：`opencode plugin add pm-mode-opencode`；卸载 `opencode plugin remove pm-mode-opencode`。
- **源码安装**：克隆并运行 `npm run build:hosts` 后，在你的 `opencode.json(c)`（用户级或项目 `.opencode/opencode.json`）的 `"plugins"` 数组里加 `packages/opencode` 的**绝对路径**（注意：`opencode plugin add` 不接受本地路径参数）。
- **Release tarball（已上传，直接下载无需构建）**：下载 [`pm-mode-opencode-0.1.0.tgz`](https://github.com/KevinZhangNothing/dsh-pm-mode/releases/download/v0.1.0/pm-mode-opencode-0.1.0.tgz)（SHA-256 见 [`SHA256SUMS.txt`](https://github.com/KevinZhangNothing/dsh-pm-mode/releases/download/v0.1.0/SHA256SUMS.txt)）。`tar -xzf` 默认解出 `package/` 目录（多个包请分别建目录解压），把其中 `package/`（含 `src/index.mjs` 与 `skills/`）的**绝对路径**写进 `opencode.json` 的 `"plugins"`。
- **进入 / 退出**：在 agent 选择器选 `pm`（产品经理），或在任意会话运行 24 个入口命令之一（如 `/pm-write-prd`、`/pm-discover`）自动切入 `pm`。退出在 agent 选择器切回 `build`/`plan`（卸载插件前也请先把会话切回其他 agent）。
- 完整说明见仓库 `packages/opencode/README.md`（GitHub 上浏览：`https://github.com/KevinZhangNothing/dsh-pm-mode/blob/main/packages/opencode/README.md`）。

#### Pi agent（`pm-mode-pi`）

- **npm 安装（包发布后）**：`pi install npm:pm-mode-pi`；卸载 `pi remove npm:pm-mode-pi`。
- **源码安装**：先 `npm run build:hosts`，再 `pi install /绝对路径/dsh-pm-mode/packages/pi`（Pi 本地包原地加载，卸载用同一 source 字符串 `pi remove ...`）。
- **Release tarball（已上传，直接下载无需构建）**：下载 [`pm-mode-pi-0.1.0.tgz`](https://github.com/KevinZhangNothing/dsh-pm-mode/releases/download/v0.1.0/pm-mode-pi-0.1.0.tgz)（SHA-256 见 [`SHA256SUMS.txt`](https://github.com/KevinZhangNothing/dsh-pm-mode/releases/download/v0.1.0/SHA256SUMS.txt)），解压到独立目录后执行 `pi install /绝对路径/package`（`package/` 即 tar 解出的包根目录；本地路径包原地加载，请保留该目录位置）。
- **重要误区**：不要直接对**本仓库根目录**运行 `pi install git:...` 或 `pi install <根目录>`——根 `package.json` 是 DSH bundle、没有 `pi` manifest，Pi 会回退扫描根 `skills/` 把 101 个技能注册成普通 Pi 技能。请安装 npm 包 `pm-mode-pi` 或子目录 `packages/pi`。
- **进入 / 退出**：输入 `/pm` 进入；`/pm pm-write-prd 你的材料` 或 `/pm <1-24序号> <需求>` 一步运行入口；也可直接输入 `/<24个入口名>`（如 `/prd-development 直接出草稿`）。退出输入 `/pm off`。
- 完整说明见仓库 `packages/pi/README.md`。

#### MiniMax Code / MCode（`pm-mode-mcode` · Preview）

- **Release tarball 直接安装（无需源码和构建）**：下载 [`pm-mode-mcode-0.1.0.tgz`](https://github.com/KevinZhangNothing/dsh-pm-mode/releases/download/v0.1.0/pm-mode-mcode-0.1.0.tgz)，执行 `tar -xzf pm-mode-mcode-0.1.0.tgz && node package/scripts/install.mjs --install`（先加 `--dry-run` 可零写入预览）。
- **安装（源码方式，本地插件目录复制）**：
  ```bash
  # 源码方式（Release tarball 方式则直接在解包目录里运行 scripts/install.mjs --install）
  npm run build:hosts
  # 先干跑预览零写入，再正式安装（可加 --data-dir 指定隔离 MCode 数据目录测试）
  node packages/mcode/scripts/install.mjs --dry-run
  node packages/mcode/scripts/install.mjs --install
  ```
  脚本把真实文件目录复制到 `${MINIMAX_DATA_DIR:-~/.minimax}/plugins/pm-mode`（不使用软链，不改 `config.yaml` 或数据库，带归属校验防误覆盖他人目录）。安装后在已运行 MCode 中**新开一个会话**（或重启 MCode）让它重新扫描本地插件。
- **验证安装**：`mcode plugin list --available --json` 应出现 `pm-mode@local`，`enabled: true` 且 `capabilities.skillCount` 为 **24**。管理启停可用 `mcode plugin disable pm-mode@local` / `enable`。
- **进入 / 退出**：用 24 个原生 Skill 入口（`/pm-write-prd`、`/pm-discover` 等）或自然语言「进入产品经理模式」开启；退出优先说「退出产品经理模式」（或文本 `/pm-exit`，若客户端拦截未知斜杠命令就用自然语言）。
- **卸载**：源码仓库内 `node packages/mcode/scripts/install.mjs --uninstall`；Release tarball 解包后 `node package/scripts/install.mjs --uninstall`（只删除经归属校验的本包目录）。
- **Preview 限制与手动验收**：MCode 0.7.4 的 `mcode exec` 强制要求登录 MiniMax 账号，所以仓库自动化验证了插件注册、物化、启停与 Hook 协议，未在无凭证环境跑真实对话轮；请在已登录的 MCode 中按 `packages/mcode/README.md` 的 2 分钟手动验收清单确认效果。MCode 已知限制较多，若只需要原生 PM 工作台体验，优先推荐 DSH 或 OpenCode。

> **GitHub Release 多宿主 tarball 已上传**：[`v0.1.0` Release 页面](https://github.com/KevinZhangNothing/dsh-pm-mode/releases/tag/v0.1.0)已附带全部 4 个版本化自包含 tarball（`dsh-pm-mode-0.1.0.tgz`、`pm-mode-opencode-0.1.0.tgz`、`pm-mode-pi-0.1.0.tgz`、`pm-mode-mcode-0.1.0.tgz`）和 [`SHA256SUMS.txt`](https://github.com/KevinZhangNothing/dsh-pm-mode/releases/download/v0.1.0/SHA256SUMS.txt)，均**已预构建、下载解包即用**。npm 三个包尚未首次发布到 registry 前，可直接用这些 Release tarball 安装。
> 本地重新生成：运行 `npm run pack:release` 会在 `release/` 生成同样的 4 个 tarball 与 `SHA256SUMS.txt`。

## 形态设计：为什么是「Agent 预设 + 内嵌 Skill」（DSH 原生形态）

- **Agent 预设做外壳（岗位工作台）**：在「新任务」页或输入框的模式选择器「自定义」分组里出现 **「产品经理」** 卡片。进入该模式的会话整场保持产品教练状态（默认一问一答给编号选项，可随时切换“直接贴材料”或“先出草稿”），不会在写方案时跑回“编码助手”惯性。预设只对自己的会话生效，不污染你原来的标准/PTC 等模式，也不修改你的默认预设。
- **精选 Skill 内嵌（分层菜单，不占斜杠面板）**：技能随包携带、作用域限定在 PM 预设内部（不会出现在其他模式里，也不需要手动拷贝到 `~/.dsh/skills`）。**内嵌的 101 个技能中**：
  - **24 个**对用户可见，支持 `/技能名` 直接调用；
  - 其余 **77 个**设置了 `user-invocable: false`（`disable-model-invocation` 未开启），**不会混进你的 `/` 菜单**，但模型能在技能目录中看到它们并通过 `skill` 工具自动加载串联。

## 安装

> 本节与下方「用户怎么用」「同名技能覆盖优先级与长正文保护」描述 **DSH 原生插件** 的安装与使用；OpenCode / Pi / MCode 请见上方「多宿主支持」章节及各包 README。

要求 DSH 版本：**`^0.3.0-rc.4`**（在 0.3.0-rc.4 实测通过）。本包是纯声明式 bundle（无安装生命周期脚本、无第三方 npm 运行时依赖、Host 侧只注册一条预设声明），无需编译、无需配置 API Key（沿用你在 DSH 里已有的模型配置；联网竞品类技能使用 DSH 自带的 `web_search` / `web_fetch`）。

### 方式 1：从 GitHub Release 预打包 tarball 安装（推荐，最快且版本固定）

在 DSH 对话里让助手执行（或直接调用工具）：

```text
plugin_manager({ action: "install_bundle", target: "https://github.com/KevinZhangNothing/dsh-pm-mode/releases/download/v0.1.0/dsh-pm-mode.tgz" })
```

### 方式 2：从 GitHub 仓库源码安装（跟踪指定 tag 或 main 最新代码）

```text
# 固定到 v0.1.0：
plugin_manager({ action: "install_bundle", target: "https://github.com/KevinZhangNothing/dsh-pm-mode.git#v0.1.0" })
# 或跟踪 main 最新版：
plugin_manager({ action: "install_bundle", target: "github:KevinZhangNothing/dsh-pm-mode" })
```

### 方式 3：本地克隆安装（适合开发者二次修改）

```bash
git clone https://github.com/KevinZhangNothing/dsh-pm-mode.git
```

然后执行 `plugin_manager({ action: "install_bundle", target: "<克隆目录绝对路径>" })`。

> **命令行方式（非桌面 profile 可用）**：也可以在终端执行 `dsh plugin --profile <profile-name> add https://github.com/KevinZhangNothing/dsh-pm-mode/releases/download/v0.1.0/dsh-pm-mode.tgz`（已在隔离 profile 实测会自动把包加入 `dsh.profile.bundles`）。**桌面版（`desktop` profile）不要用 `dsh plugin --profile desktop ...`**——DSH 该 CLI 对桌面 profile 做了拦截限制，桌面版请用上面的 `plugin_manager` 或在插件管理面板安装。

### 安装后在哪里打开

打开 **新任务页 → 模式选择器 →「自定义」分组 →「产品经理」**（卡片标题为中文「产品经理」），发送第一条消息即可。

- **第一轮发出后模式锁定**：DSH 规定首轮开始后不能切换当前会话的预设，想换模式请新建会话。
- **不要用 `dsh --profile headless "..."` 验证 PM 模式**：官方 `@deepseek-ai/dsh-headless` runner 源码明确写着 *"This bundle composes no preset roster"*——它不挂载 `agentPresets`（即使你在 profile 里配了 `default: pm`），仍会按编码助手人设运行。这是官方 runner 的机制限制，与本包无关。要在代码里非交互调用 PM 模式，请通过带 `agentPreset: "pm"` 的会话接口创建，或在 `runProfile` 内调用 `ctx.agentPresets.mount(agentCtx, "pm")`。
- **卸载 / 停用**：在插件管理面板关闭或移除 `dsh-pm-mode`，或调用 `plugin_manager` 的 `remove_bundle`（按返回提示确认精确标识）。已生成的 Markdown / Word 文档不受影响。

## 用户怎么用

### 姿势 1：直接说人话（最自然）

打开「产品经理」会话，直接说你的处境：
- “老板刚在群里丢了一句话让我们下周做个客户标签功能，帮我理清楚该不该做、怎么回他。”
- “这是上周 8 个用户访谈的记录（贴上来），帮我归纳共性痛点和机会点。”
- “我们产品增长停滞半年了，帮我判断是该延展、换方向还是退市。”

### 姿势 2：用 `/pm-` 进入 6 条端到端主流程 + 1 个总导航

- `/pm-discover`：用户洞察与问题验证流程（从想法到探索计划与验证实验）
- `/pm-write-prd`：PRD 撰写全流程（问题、画像、PRD、用户故事与验收标准）
- `/pm-prioritize`：优先级与投资决策流程（**产出按分数从高到低排好的候选清单主表**，而不是只推荐打分框架）
- `/pm-plan-roadmap`：产品路线图规划流程（先打分排序，再切 Now / Next / Later）
- `/pm-strategy`：产品战略制定流程
- `/pm-leadership-transition`：产品领导力跃迁辅导流程（自动区分 Director 与 VP/CPO 目标）
- `/pm-skills-navigator`：方法总导航（不知道选哪个时帮你分流：想跑全套流程优先指 `pm-*`，只想解单点就指单个方法）

### 姿势 3：一句话切换工作节奏

- **一步步想清楚（默认 Guided）**：AI 首轮一句话告知默认模式与问题量后，直接在**聊天正文**显示 `Context Qx/Y` 进度、一个问题和编号选项。你回复 `1` 或 `1,3` 即可，也可以随时在聊天里插话问“还剩几个”“回到 Q2”——普通对话文本不会被弹窗卡住。
- **弹窗卡片点选（按需指定）**：只有你说“给我弹窗/卡片点选”时才会调用 `ask_user_question` 卡片。注意 DSH 机制：卡片打开期间会暂时占用输入框，新消息要等卡片关闭后才被模型看到；点“跳过”表示主动跳过本题（AI 记为假设继续，不会重问）。
- **直接贴材料（Context dump）**：把会议纪要/聊天记录/反馈表格贴进来（`incoming-request-advisor` 默认就是这种方式，空参调用时它会先请你贴消息原文，而不是先问抽象问题）。AI 先整理 **已知 / 假设 / 缺失 / 冲突**，只补最改变结论的缺口。
- **先出草稿（Best guess）**：说“直接出草稿，假设标出来”。AI 内联标注 🔶 **假设** 与 🔵 **待确认**，末尾给出按影响排序的 `Assumptions to Validate`。

### 主流程不会变成“问卷马拉松”

执行 `pm-*` 等主流程时，子技能仅作为**方法参考（non-interactive reference）**提供框架、模板字段、评分维度与自检清单。预设明确覆盖子技能自身的 `If there is a conflict, follow this file's workflow logic` 条款：子技能内部不会再让你选模式、填 `Step 0` 表单、逐题做 `Question 1–4` 或每步 `confirm`。主流程最多在开场集中问 **1–2 轮**关键缺口，其余标 🔶/🔵，最后**一次性交付全部约定产物**（除非你明确要求每一步都停下来确认）。

## 24 个用户可见入口一览（内嵌 101 个中的可见子集）

> 口径说明：下表 24 个是**本包内嵌技能**中开放给 `/` 调用的入口。预设保留 `includeDefaultRoots: true`（与官方 `standard` 一致），因此你的 `/` 菜单里还会看到官方运行时技能（如 `office`、`computer-use`）以及你自己的项目/用户级技能——但本包的 77 个隐藏内嵌技能不会混进来。

| 分类 | 技能名（输入 `/技能名` 调用） | 用途 |
| --- | --- | --- |
| 场景主流程（6） | `pm-discover` / `pm-write-prd` / `pm-prioritize` / `pm-plan-roadmap` / `pm-strategy` / `pm-leadership-transition` | 串起多步方法的端到端工作流，连续推进不重复问背景 |
| 总导航（1） | `pm-skills-navigator` | 描述处境，优先推荐合适的 `pm-*` 主流程或 1–3 个原子方法，给出第一条提示词 |
| 需求与探索（4） | `incoming-request-advisor`、`problem-framing-canvas`、`opportunity-solution-tree`、`discovery-interview-prep` | 拆解突然派来的需求、问题框定画布、机会解决方案树（OST）、用户访谈准备 |
| 洞察与定义（5） | `research-synthesis`、`positioning-workshop`、`prd-development`、`user-story`、`user-story-mapping-workshop` | 访谈/反馈洞察归纳、定位工作坊、完整 PRD、用户故事与验收标准、故事地图工作坊 |
| 战略、竞品与生命周期（8） | `competitive-research-snapshot`、`prioritization-advisor`、`roadmap-planning`、`now-next-later-roadmap`、`swot-analysis`、`tam-sam-som-calculator`、`stakeholder-engagement-advisor`、`lifecycle-play-advisor` | 竞品快照与矩阵、优先级框架选型、路线图规划、Now/Next/Later 路线图、SWOT、TAM/SAM/SOM 规模测算、关键干系人沟通、生命周期策略 |

6 + 1 + 4 + 5 + 8 = **24**。其余 **77 个**内嵌技能（`workshop-facilitation`、`autonomous-investigation`、`problem-statement`、`epic-hypothesis`、`eol-*` 细分子件等）仅由模型在后台调用。

## 同名技能覆盖优先级与长正文保护

- **覆盖优先级**：内嵌技能以 `bundled` 挂载（rank `600`）。项目级 `.dsh/skills`（rank 100）、项目级 `.agents/skills`（rank 200）、`customSkillDirs`（rank 300）、用户级 `~/.dsh/skills`（rank 400）、用户级 `~/.agents/skills`（rank 500）优先级都更高——你在项目或全局放同名技能（比如你们团队定制版的 `prd-development`），会优先使用你的版本。预设层只在 `pm` 会话内生效。
- **长技能防中段裁剪**：上游长技能正文最大约 44 KB，而官方 `standard` 的 `tool-result-pruner` 默认阈值是 8192 字符，长会话压缩时会把技能正文中间的模板/示例裁掉。本预设将阈值调为 `thresholdChars: 48000`（`headChars: 24000`、`tailChars: 16000`），保护长方法论完整保留。用户 `/技能名` 注入的正文走用户消息通道，本就不受该裁剪器影响。

## 仓库结构与维护

```text
dsh-pm-mode/
├── package.json              # bundle 清单、exports、files、engines.dsh、dsh.bundle.patch
├── cordis.patch.yml          # 插入 preset-pm 声明（@deepseek-ai/dsh-agent-preset）与内嵌技能路径
├── .npmignore                # 忽略 __pycache__ / *.pyc
├── locale/                   # 中/英文插件详情 meta.title & meta.description
├── icon.svg                  # 36×36 矢量图标（DSH 插件详情展示）
├── assets/icon-180.png       # 180×180 PNG 位图图标（插件市场卡片展示）
├── skills/                   # 生成的 101 个技能目录（随仓库与包分发，勿手改）
├── skills.manifest.json      # 技能清单、分层标记与可见性列表
├── upstream.lock.json        # 同步时的上游 commit 与统计
├── src/persona/              # 共享 PM 教练人设 core.md 与各宿主 overlay（多宿主 persona 事实源）
├── packages/                 # 单仓多产物：opencode / pi / mcode（Preview）各自独立版本与发布
│   ├── opencode/             # pm-mode-opencode（OpenCode V2 插件；构建时生成 skills/ 与 persona.md）
│   ├── pi/                   # pm-mode-pi（Pi Package；构建时生成 skills/ 与 persona.md）
│   └── mcode/                # pm-mode-mcode（MCode 本地插件 Preview；含 hooks 与安装脚本）
├── scripts/
│   ├── curated_metadata.py   # 分层名单（可见/隐藏/排除）、中文描述、6 个 pm-* 流程步骤与文案
│   ├── sync-skills.py        # 两阶段确定性生成 DSH skills/（先全量落盘，再统一改写路径与协议）
│   ├── validate.py           # Python 全面校验 + 自动调用真实 DSH 原生校验（validate-dsh.mjs）
│   ├── validate-dsh.mjs      # 用真实 DSH Config schema / interpolate / EntryTree / SkillRegistry 校验
│   ├── build-hosts.mjs       # 从同一事实源确定性生成各非 DSH 包的 skills/persona/manifest/许可文件
│   ├── validate-hosts.mjs    # 离线校验多宿主清单、24/77 一致性、链接与分许可文件
│   └── pack-release.mjs      # 构建+校验后打包 4 个自包含 tarball 与 SHA256SUMS.txt 到 release/
├── LICENSE                   # CC BY-NC-SA 4.0 完整文本（与上游逐字节一致）
├── LICENSE-MIT               # 原创适配与构建代码的 MIT 许可（位于源码仓库根目录）
└── THIRD_PARTY_NOTICES.md    # 署名、改动说明与许可链接
```

### 同步上游最新版本

只需要 Python 3.10+ 与 `PyYAML`（`pip install pyyaml`）。构建不依赖任何 npm 第三方包：

```bash
git clone https://github.com/KevinZhangNothing/dsh-pm-mode.git
cd dsh-pm-mode

# 从 GitHub 上游最新 main 生成（也可传 --source /本地/上游克隆路径 或 --ref vX.Y.Z）
PYTHONDONTWRITEBYTECODE=1 python3 -B scripts/sync-skills.py

# 全面校验：结构/链接/脚本冒烟检查；若本机安装了 DeepSeek Harness，还会自动调用真实 DSH 原生校验
PYTHONDONTWRITEBYTECODE=1 python3 -B scripts/validate.py

# 不写文件的幂等一致性检查：
PYTHONDONTWRITEBYTECODE=1 python3 -B scripts/sync-skills.py --source /path/to/Product-Manager-Skills --check
```

### 调整哪些技能在 `/` 菜单可见

编辑 `scripts/curated_metadata.py` 中的 `USER_VISIBLE_UPSTREAM`，重跑 `sync-skills.py` 与 `validate.py`。若改变了总数（不再恰好 24 个），需同步更新 `cordis.patch.yml` 人设中的可见清单文案与 `validate.py` 的数量断言。

### 构建、验证与发布多宿主产物

`packages/*/` 下的 `skills/`、`persona.md` 与许可副本（以及 OpenCode/Pi 的 `pm-manifest.json`）都是**确定性生成物（gitignored，不提交第二份技能源）**。同步上游或修改 `src/persona/` 后，统一执行：

```bash
npm run build:hosts                # 生成 OpenCode / Pi / MCode 三包内容
npm run build:hosts -- --check     # 不写文件检查产物是否最新
npm run validate:hosts             # 离线校验清单、技能分层、链接、许可与 DSH 根包护栏
npm run test:hosts                 # Node 内置 node:test 离线单元与契约测试
npm run pack:release               # 打包 4 个自包含 tarball 到 release/ 并生成 SHA256SUMS.txt
PYTHONDONTWRITEBYTECODE=1 python3 -B scripts/validate.py   # DSH 原生校验（含真实 DSH EntryTree）
```

本机已装 OpenCode / Pi / MCode 时，还可以运行**不消耗 API Key**（本地 mock 模型或离线 CLI）的真实宿主端到端验证：

```bash
node packages/opencode/e2e/e2e.mjs   # 真实 opencode serve（需已生成 packages/opencode 产物）
node packages/pi/e2e/e2e.mjs         # 真实 pi install/exec 隔离环境 + mock 模型
node packages/mcode/e2e/e2e.mjs      # 真实 mcode plugin CLI 隔离 MINIMAX_DATA_DIR + hook 协议
```

**维护者发布流程（本仓库脚本不自动执行任何外部发布）**：
1. `npm run build:hosts && npm run validate:hosts && npm run test:hosts && npm run pack:release`，并确认 `cd release && shasum -a 256 -c SHA256SUMS.txt` 全 OK。
2. 若发布 npm（三个 `pm-mode-*` 包当前版本各自独立为 `0.1.0`）：**必须先运行过 `npm run build:hosts`**（包内无 `prepack` 生命周期脚本），然后在**仓库根目录**执行 **`npm publish ./packages/<host>`**（**`./` 不能省**——实测省略 `./` 写 `npm publish packages/opencode` 会被 npm 当成 GitHub `<user>/<repo>` 简写去请求 `packages/opencode.git` 报仓库不存在），或 `cd` 到**各自包目录**内执行 `npm publish`。不要对根目录执行非 DSH 发布。`pm-mode-*` 三个包名在首次发布前请先用 `npm view <name>` 确认仍可用。
3. 发布 GitHub Release 时把 `release/` 下对应的 tarball 上传为附件；DSH 若继续沿用 README 中的固定资产名 `dsh-pm-mode.tgz` 下载链接，请把 `dsh-pm-mode-<版本>.tgz` 重命名/同时上传一份为 `dsh-pm-mode.tgz` 并同步更新 `README.md` 里的 Release 链接版本号。
4. 单仓根目录**没有**启用 npm workspaces，`packages/*` 各自独立 `package.json` 与 `files`，互不捆绑版本号。

## 已知边界

- **不包含上游的非运行时目录**：`app/`（独立 Streamlit 网页）、`testbed/`（评测工具）、`dist/`（面向其他平台的 zip）以及根目录面向原仓库贡献者的 `AGENTS.md` / `CLAUDE.md`（防止干扰你的项目规则）。
- **不包含技能创作元工具**：上游的 `pm-skill-creator` 与 `skill-authoring-workflow` 依赖原仓库维护脚本，已排除且全包 0 残留引用。
- **子代理后台安全**：在 DSH `0.3.0-rc.4` 中，`dsh-tool-subagent` 已禁止配置 `toolFilter` 或 `persona` 字段（写入会导致加载报错），子代理默认继承父预设。本包采用「人设中的子代理自检与委派方约束规则 + 平台原生 `DELEGATED_CALLER` 硬拦截」双保险：子代理知道不能向人提问、缺失标 🔶 假设并把待确认问题写进最终结果交回主代理。

## 许可证与商业使用限制（重要）

上游 `skills/` 的许可为 **[Creative Commons Attribution-NonCommercial-ShareAlike 4.0 International (CC BY-NC-SA 4.0)](https://creativecommons.org/licenses/by-nc-sa/4.0/)**（白话权限说明见随包附带的 [LICENSING.md](./LICENSING.md)，可直接给法务/主管查看）：
- ✅ **允许**：个人使用、公司内部日常使用、拷给同事、自己修改、把改编后的技能集对外分享（须署名 Dean Peters、说明改动、链接许可证并以 CC BY-NC-SA 4.0 同协议共享）。
- ❌ **未获作者书面许可前禁止**：把技能本身打包出售，或作为付费产品、付费课程、付费训练营/付费咨询交付物售卖。
- **使用这些技能产出的工作成果**（PRD、分析、路线图等）归你和你的雇主所有，不触发 ShareAlike。
- 本包外层预设人设与适配配置同样按 `CC BY-NC-SA 4.0` 分发，与上游 `skills/` 保持一致，避免组合使用时产生许可冲突。
- 仓库内面向其他宿主的包（`packages/opencode/`、`packages/pi/`、`packages/mcode/`）采用分许可：其中的 `skills/`、`persona.md` 与中文描述等改编内容仍按 `CC BY-NC-SA 4.0`；原创适配代码（如 `packages/opencode/src/`、`packages/pi/src/`、`packages/mcode/hooks/pm-hook.mjs`、`packages/mcode/scripts/install.mjs`）与构建/打包脚本按源码仓库根目录的 `LICENSE-MIT`（MIT）授权（根 DSH bundle 仍按 `LICENSE` 的 CC BY-NC-SA 4.0 分发，根 DSH npm tarball 只含 CC 内容与 `LICENSE`，不含适配器代码），详见 [LICENSING.md](./LICENSING.md) 与各包内 `LICENSE.md`。

---

[![](https://img.shields.io/badge/powered_by-dsh-4D6BFE?style=flat-square&logo=deepseek&logoColor=white)](https://github.com/deepseek-ai/deepseek-harness)
