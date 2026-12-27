# pm-mode-pi

Pi agent 的「产品经理模式（PM Mode）」原生扩展包：通过 `/pm` 进入 PM 岗位模式，内嵌 **101 个**改编自 [Product-Manager-Skills](https://github.com/deanpeters/Product-Manager-Skills) 的产品方法技能——**24 个用户入口 + 77 个后台方法**，全部经专属 `pm_skill` 工具加载，不注册为 Pi 原生技能。

## 兼容基线与包形态

- 适配 **Pi agent 1.11.0**（已在本机用真实 Pi 二进制与本地 mock 模型完成端到端验证）。
- 这是一个原生 **Pi Package**：`package.json` 的 `pi` 字段显式声明 `extensions: ["./src/extension.ts"]`、`skills: []`、`prompts: []`。
  - 扩展提供：`/pm` 命令、`pm_skill` 工具、`input` 钩子（24 个入口的 `/name` 直达）、`before_agent_start` 人设注入、基于会话条目的 PM 状态持久化。
  - `skills: []` / `prompts: []` 确保包内 `skills/` 的 101 个目录**不会**被 Pi 当作原生 `/skill:` 技能扫描；101 个技能只由 `pm_skill` 工具按白名单加载。
- 运行时零第三方依赖（只用 Node 内置模块 + Pi 宿主提供的 `typebox`），无需 `npm install`。
- 本包**不注册** 24 个顶层原生 `/skill:` 命令，也**不新增模型或修改会话名**。

## 安装

### 从 npm 安装（发布后）

> 若 npm 尚未首次发布，请直接用下方「从 GitHub Release tarball 安装」（已上传，免 build）。

```bash
pi install npm:pm-mode-pi
# 固定精确版本：
pi install npm:pm-mode-pi@0.1.0
```

- 查看已安装：`pi list`
- 升级扩展：`pi update --extensions`（或只更新本包：`pi update npm:pm-mode-pi`）
- 卸载：`pi remove npm:pm-mode-pi`（`pi uninstall npm:pm-mode-pi` 等价）

### 从 GitHub Release tarball 安装（已预构建，免 build）

下载已包含 `skills/`、`persona.md` 与 `pm-manifest.json` 的 Release 包并解压到独立目录（无需克隆仓库或运行构建）：

```bash
curl -fLO https://github.com/KevinZhangNothing/dsh-pm-mode/releases/download/v0.1.0/pm-mode-pi-0.1.0.tgz
mkdir -p pm-mode-pi-pkg && tar -xzf pm-mode-pi-0.1.0.tgz -C pm-mode-pi-pkg

# 安装其中 package/ 目录（绝对路径）：
pi install /绝对路径/pm-mode-pi-pkg/package
```

- 包根目录是解压出来的 `package/`（内含 `pi` manifest、`src/extension.ts`、`skills/` 等），不要误指向外层目录。
- Pi 对**本地路径包**是原地加载：请保留 `pm-mode-pi-pkg/` 目录位置，移动或删除后需重新 `pi install`。
- 卸载用相同 source 字符串：`pi remove /绝对路径/pm-mode-pi-pkg/package`。
- 完整性校验：下载 [`SHA256SUMS.txt`](https://github.com/KevinZhangNothing/dsh-pm-mode/releases/download/v0.1.0/SHA256SUMS.txt) 后执行 `grep "pm-mode-pi-0.1.0.tgz" SHA256SUMS.txt | shasum -a 256 -c -`（输出 `pm-mode-pi-0.1.0.tgz: OK` 即通过；也可直接对比 `shasum -a 256 pm-mode-pi-0.1.0.tgz` 与文件内同名行的哈希）。

### 从源码 / 本地包安装

`packages/pi/` 下的 `skills/`、`persona.md`、`pm-manifest.json` 由仓库根 `scripts/build-hosts.mjs` 确定性生成，**不提交到 git**，安装前必须先构建：

```bash
git clone https://github.com/KevinZhangNothing/dsh-pm-mode.git
cd dsh-pm-mode
npm run build:hosts

# 在任意目录执行（路径写绝对路径）：
pi install /abs/path/to/dsh-pm-mode/packages/pi
```

注意：

- 安装目标必须是 `packages/pi`（里面已生成 `skills/`、`persona.md`、`pm-manifest.json`），不是仓库根目录。
- Pi 对**本地路径包**是原地加载（不复制、不安装依赖）；移动或删除该克隆目录会导致扩展加载失败，需要重新 `pi install`。
- 卸载同样用相同 source 字符串：`pi remove /abs/path/to/dsh-pm-mode/packages/pi`。
- 单次免安装试用（不写 `settings.json`，只加载扩展）：

  ```bash
  pi -e /abs/path/to/dsh-pm-mode/packages/pi/src/extension.ts
  ```

  `-e` 只加载扩展文件本身，仍要求 `packages/pi` 里已有构建产物；它不会把包写入设置，也不会注册原生技能资源。

### 常见误区：不要对仓库根执行 `pi install git:...`

**不要**执行 `pi install git:github.com/KevinZhangNothing/dsh-pm-mode` 或任何指向**仓库根目录**的安装源。仓库根的 `package.json` 是 DSH bundle 清单，不含 Pi 的 `pi` manifest；Pi 找不到 `pi` 字段时会回退扫描根目录的 `skills/`，把 101 个 PM 技能错误地注册成普通 Pi 原生技能（污染 `/` 菜单与 skill 列表）。

正确做法是：

- 从 npm 安装 `npm:pm-mode-pi`（npm 发布后，发布包根即 `packages/pi` 内容，含正确的 `pi` 清单）；或
- 下载 GitHub Release 的 `pm-mode-pi-0.1.0.tgz` 解包后安装其中的 `package/` 目录（已预构建，见上方对应小节）；或
- 克隆仓库、`npm run build:hosts` 后，本地安装 `packages/pi` 目录。

## 使用

### 命令与入口

| 输入 | 行为 |
| --- | --- |
| `/pm` 或 `/pm on` | 开启 PM 模式（会话内持久化）。不触发模型轮次，直接继续发需求即可；重复开启不会覆盖进入前的工具快照。 |
| `/pm off` 或 `/pm exit` | 退出 PM 模式，恢复进入 PM 前的工具快照（若快照不可用则仅移除 `pm_skill`）；如果 PM 开启期间通过其他命令临时增删了工具，退出时的快照恢复会覆盖这些临时变化。同时更新 footer 状态并持久化。 |
| `/pm status` | 报告当前是否开启、24 个用户入口与 101 个内嵌技能（24 + 77）。无 UI 模式也安全返回。 |
| `/pm <入口名或 1-24 序号> <需求>` | 一步开启 PM 并加载执行对应入口技能。例：`/pm pm-write-prd 客服共享收件箱材料`、`/pm 1 快速验证想法`。`/pm` 参数补全（Tab）会列出 `on`/`off`/`status` 与 24 个入口。 |
| `/pm <自然语言处境>` | 开启 PM 模式并把整段文字作为 PM 需求交给模型按人设路由；拿不准时模型会用 `pm_skill` 加载 `pm-skills-navigator` 分流。 |
| `/<24 入口名> <需求>` | 直接输入也是支持的（扩展的 `input` 钩子拦截）：自动开启并持久化 PM 模式，把请求改写为「加载并执行该入口」的提示。例：`/pm-discover 我们只有两周验证一个想法`、`/prd-development 直接出草稿，假设标出来`。 |
| `/<77 后台技能名> ...` | **不会**被拦截、也**不会**自动开启 PM 模式；原文按普通用户消息发送（例如 `/problem-statement ...`）。77 个后台方法只在 PM 模式内由模型按需 `pm_skill` 加载。 |

补充约定：

- `/pm` 后的首 token 只有在正好是 `on` / `off` / `exit` / `status`、24 个入口名之一、或 `1..24` 序号时才会被当作命令/入口；其他情况（包括 `0`、`25` 这类越界序号、77 个后台技能名如 `/pm problem-statement ...`、任意自然语言句子）一律按自然语言需求处理并开启 PM 模式。
- `/pm` 命令本身在 `input` 钩子之前由 Pi 扩展命令处理器接管；其余全部 24 个用户入口名（包括 `pm-discover` 等 `pm-` 前缀与 `prd-development` 等非 `pm-` 前缀入口）统一由 `input` 钩子识别处理，两者不会冲突。
- `/pm` 在 Pi 中全局可见，这是平台限制（扩展命令无法按会话隐藏）；但非 PM 会话里不会注入 PM 人设、`pm_skill` 不激活、101 个技能也不会出现在原生技能列表。

### 24 个用户入口一览

| 分类 | 入口技能（可用 `/pm <名>` 或直接 `/<名>` 调用） |
| --- | --- |
| 场景主流程（6） | `pm-discover` / `pm-write-prd` / `pm-prioritize` / `pm-plan-roadmap` / `pm-strategy` / `pm-leadership-transition` |
| 总导航（1） | `pm-skills-navigator` |
| 需求与探索（4） | `incoming-request-advisor`、`problem-framing-canvas`、`opportunity-solution-tree`、`discovery-interview-prep` |
| 洞察与定义（5） | `research-synthesis`、`positioning-workshop`、`prd-development`、`user-story`、`user-story-mapping-workshop` |
| 战略、竞品与生命周期（8） | `competitive-research-snapshot`、`prioritization-advisor`、`roadmap-planning`、`now-next-later-roadmap`、`swot-analysis`、`tam-sam-som-calculator`、`stakeholder-engagement-advisor`、`lifecycle-play-advisor` |

6 + 1 + 4 + 5 + 8 = 24。完整 101 个技能名单与中文描述见包内 `pm-manifest.json` 以及 `persona.md` 末尾的内嵌技能索引；其余 77 个后台方法（如 `problem-statement`、`epic-hypothesis`、`workshop-facilitation`）不提供 `/` 入口，由模型在 PM 模式下用 `pm_skill` 自动加载。

### 角色与状态隔离

- PM 开启时 footer 显示 `📋 PM 模式`（有 UI 时）。
- 状态按 **Pi 会话**持久化：通过自定义 session entry（`customType: "pm-mode-pi"`）记录 `{ enabled, toolsBefore }`。`session_start`（含跨进程 `--session` / `-r` 恢复、RPC `fork`、`switch_session`）与 `session_tree`（TUI `/tree` 树导航事件）都会从当前分支的持久化 `pm-mode-pi` 条目恢复 PM 开关与工具集（仅对齐 `pm_skill`，不强行重置用户其他工具）。真实 E2E 已覆盖跨进程恢复、`/new` 隔离、RPC `fork` 到开启 PM 前的历史分支（恢复关闭态）与 `switch_session` 切回原分支（恢复开启态）；`session_tree` 分支恢复逻辑另有单元测试覆盖。
- `/new` 或 `new_session` 建立的新会话**不会**继承旧会话状态；扩展在每次 `session_start` 先无条件重置内存状态，再从当前会话 branch 恢复。
- 普通非 PM 会话：system prompt 不含 PM 人设段落、`pm_skill` 不在 active tools 中、101 个技能不出现在 Pi 原生技能列表（唯一全局痕迹是 `/pm` 扩展命令）。

## 同名技能覆盖与定制

在 101 个内嵌名字范围内，`pm_skill` 解析 `SKILL.md` 的优先级为：

1. `<项目>/.pi/skills/<name>/SKILL.md`
2. `<项目>/.agents/skills/<name>/SKILL.md`
3. 包内默认 `<包根>/skills/<name>/SKILL.md`

把团队定制版放到项目覆盖目录即可（例如 `your-project/.pi/skills/prd-development/SKILL.md`）。覆盖候选必须是常规文件，且 `realpath` 后仍位于对应的覆盖根目录内；符号链接逃逸或损坏的覆盖会被跳过并回退到下一候选。只有 `pm-manifest.json` 白名单内的 101 个名字可以被覆盖/加载（不存在的名字或路径穿越一律返回 `PM_SKILL_ERROR:`）。MVP 不提供用户主目录全局覆盖，避免隐式读取家目录文件。

`pm_skill` 返回标准 `<skill_content name="<name>">` 包络：去 YAML frontmatter 后的正文、`Base directory for this skill: <绝对目录>`、以及最多 10 个支持文件列表（`template.md` 优先，忽略隐藏文件、`__pycache__`、`.pyc` 与符号链接）。

## 已知限制

- **软角色隔离**：`read` / `bash` / `edit` / `write` 等基础工具仍然可用，PM 模式通过人设约束不主动修改业务代码、不主动跑测试或构建，不是硬性工具沙箱。
- **无 DSH `office` / `present` 链路**：默认交付工作区 Markdown；HTML 画布写入文件后在回复中给出路径；`.docx` 仅当用户明确要求且本机有 Python `python-docx` 时用脚本生成；不承诺无工具的 PDF 转换或弹窗。
- **联网 / `subagent` / `questionnaire` 视用户安装的扩展而定**：默认用纯文本编号在对话正文提问，不默认弹阻塞式卡片；没有联网工具时请用户贴材料或标 🔶 假设；没有子代理工具时不承诺并行委派。
- **长技能保护**：包内最大 `SKILL.md` 约 45KB；Pi 工具结果默认完整返回，但长会话压缩后若技能细节丢失，模型按 `persona.md` 约定用 `pm_skill` 重读，并把多步主流程的中间结论写入工作区 `docs/pm/` 检查点文件。
- **`/pm` 全局常驻**：Pi 不支持按会话隐藏扩展命令；24 个入口通过 `/pm` 补全或直接 `/<入口名>` 输入拦截提供，不注册 24 个顶层原生 `/skill:` 命令。
- **`/pm <首 token>` 约定**：首 token 不是控制词、24 入口名或 `1..24` 序号时按自然语言需求处理并开启 PM（包括 77 个后台技能名）；后台技能请依靠模型在 PM 模式内用 `pm_skill` 加载。

## 开发与验证

以下命令均在仓库根目录执行：

```bash
node scripts/build-hosts.mjs                  # 重新生成 packages/{opencode,pi,mcode}（含 skills/、persona.md、pm-manifest.json）
node --test packages/pi/test/*.test.mjs       # 离线单测（纯函数 + 状态机 + 覆盖/符号链接防护 + 101 技能包络）
npm run test:hosts                            # 全仓库离线测试
npm run validate:hosts                        # 清单/许可/边界校验
node packages/pi/e2e/e2e.mjs                  # 真实 Pi 1.11.0 端到端（约 8 秒）
```

E2E 说明：

- 使用真实的 `pi` 二进制 + 本地 mock OpenAI SSE 服务器，**不消耗任何 API Key、不访问外网**。
- 每次运行创建隔离临时目录，`PI_CODING_AGENT_DIR` / `--agent-dir` 指向临时 agent 目录，cwd 为临时工作区；测试结束自动清理临时目录并断言用户真实的 `~/.pi/agent/settings.json` 未被修改。
- 覆盖场景：包安装与零原生技能污染；`/pm` 开关 + 自然语言 + `pm_skill` + `/pm status` + `/pm off` 工具恢复；24 入口 `/name` 直达与 77 后台放行；`/pm <入口|序号>`；跨进程会话恢复与 `/new` 隔离；真实 RPC `fork` 到开启前分支与 `switch_session` 切回的分支状态恢复；`pi remove` 卸载。
- 可选参数：`--package-dir <dir>`（对解包后的 npm tarball 做完整验证）、`--skip-build`（跳过开头的构建步骤）。

## 许可

本包采用分许可，完整索引见 [`LICENSE.md`](./LICENSE.md)：

- **MIT**（[`LICENSE-MIT`](./LICENSE-MIT)）：原创 Pi 适配代码（`src/extension.ts`、`src/core.mjs` 等）与测试/构建代码。
- **CC BY-NC-SA 4.0**（[`LICENSE-CC-BY-NC-SA-4.0`](./LICENSE-CC-BY-NC-SA-4.0)）：`skills/` 全部内容、`persona.md`、`pm-manifest.json` 中的中文描述等改编内容。改编自 Dean Peters 的 [Product-Manager-Skills](https://github.com/deanpeters/Product-Manager-Skills)，保留署名、非商业与 ShareAlike 义务；本包非上游官方出品。详见 [`THIRD_PARTY_NOTICES.md`](./THIRD_PARTY_NOTICES.md)。

非商业边界提示：允许个人与公司内部日常使用、修改与再分发；未经作者书面许可，不得把技能本体打包出售或作为付费产品/课程/训练营交付物售卖。使用技能产出的 PRD、路线图等文档归用户所有，不触发 ShareAlike。
