# pm-mode-opencode

OpenCode V2 的「产品经理模式（PM Mode）」插件：为 OpenCode 注册一个 `pm` 主代理（`mode: primary`，不替换用户默认 agent）、24 个 `/入口名` 斜杠命令和专属 `pm_skill` 工具，并内嵌 101 个改编自 [Product-Manager-Skills](https://github.com/deanpeters/Product-Manager-Skills) 的产品经理方法技能（**24 个用户可见入口 + 77 个后台方法**）。

- 适配基线：**OpenCode v2.6.7**（已在本机真实 `opencode serve` + 本地 mock 模型上完成全部场景端到端实测）。
- 零第三方运行时依赖：`src/index.mjs` 只使用 Node 内置模块（`node:fs`、`node:path`、`node:os`、`node:url`、`node:process`）。
- 默认不修改用户默认 agent、默认模型；除配置的 PM agent id（默认 `pm`）外不修改任何其他 agent，也不修改默认 agent 选择。

## 安装前构建（源码安装需要）

本包中的 `skills/`（101 个技能目录）、`persona.md`、`pm-manifest.json` 与许可文件由仓库根 `scripts/build-hosts.mjs` 从单一事实源确定性生成，**不在 git 中提交**。

- **源码克隆**：先在仓库根目录运行 `npm run build:hosts`（生成 `packages/opencode/` 下的 `skills/`、`persona.md`、`pm-manifest.json` 等），再加载 `packages/opencode` 目录。
- **GitHub Release tarball**：[pm-mode-opencode-0.1.0.tgz](https://github.com/KevinZhangNothing/dsh-pm-mode/releases/download/v0.1.0/pm-mode-opencode-0.1.0.tgz) 已包含预构建的 `skills/` 与 `persona.md`，解压即用，无需再运行构建（SHA-256 见 [`SHA256SUMS.txt`](https://github.com/KevinZhangNothing/dsh-pm-mode/releases/download/v0.1.0/SHA256SUMS.txt)）。

## 为什么不用 OpenCode 全局 skill 注册表（重要设计决策）

插件**完全不调用 `ctx.skill.transform`**，本包 101 个技能不会进入 OpenCode 全局 skill 注册表。原因是在 OpenCode v2.6.7 上实测确认：

- 即使给非 PM agent 追加 `{"action":"skill","resource":"<技能名>","effect":"deny"}` 权限规则或使用 `ctx.permission.hook("evaluate")`，通过 `POST /api/experimental/session/{id}/skill` 与 `POST /api/session/{id}/prompt` 的 `skills: [{ id }]` 附件通道仍能直接加载全局技能正文；
- `ctx.permission.hook("evaluate")` 只在工具执行权限评估路径触发，不能作为技能注入通道的隔离边界。

因此本插件改用四层硬隔离：

1. `pm` 主代理的 system 提示词（`persona.md`）携带 101 个技能索引与加载规则；
2. 专属 `pm_skill` 工具（`namespace: "pm"` + `name: "skill"`，模型侧工具名为 `pm_skill`，参数 `{ "name": "<技能名>" }`）负责加载技能正文并返回原生风格的 `<skill_content>` 包络；
3. `ctx.session.hook("context", ...)` 在每次模型请求前，对 `ev.agent !== "<配置的 agentId>"`（默认 `pm`）的请求删除 `ev.tools["pm_skill"]` 声明；
4. `pm_skill.execute` 内再次校验 `context.agent === "<配置的 agentId>"`（默认 `pm`），非 PM 调用直接返回 `PM_SKILL_ERROR` 拒绝文本，不泄露任何技能正文。

配套效果：

- 非 PM 会话的工具列表、system 提示词零污染；
- 本包技能与用户项目/全局同名原生技能不冲突；
- **原生 `@` 技能菜单不会出现本包的 101 个技能**（这是刻意设计，不是缺陷）；非 PM 用户在 OpenCode 里也无法通过原生技能附件引用到本包技能；
- `pm_skill` 支持「项目/用户优先于内置」的同名覆盖：按以下顺序查找首个常规文件 `<name>/SKILL.md`，并用 `realpathSync` 拦截符号链接逃逸：
  1. `<工作区>/.opencode/skills/<name>/SKILL.md`（项目覆盖）
  2. `<工作区>/.agents/skills/<name>/SKILL.md`（跨宿主项目覆盖）
  3. `$XDG_CONFIG_HOME/opencode/skills/<name>/SKILL.md`（OpenCode 用户级覆盖；未设 `XDG_CONFIG_HOME` 时默认 `~/.config/opencode/skills/<name>/SKILL.md`）
  4. 包内 `<pkgRoot>/skills/<name>/SKILL.md`（内置兜底）

## 安装

### 1. 已发布到 npm 后

> 若 npm 尚未首次发布，请直接用下方「3. 从 GitHub Release tarball」（已上传，免构建）。

```bash
opencode plugin add pm-mode-opencode
```

或在 OpenCode 配置（项目 `.opencode/opencode.json` 或用户 `~/.config/opencode/opencode.json(c)`）中写：

```json
{
  "plugins": ["pm-mode-opencode"]
}
```

卸载：

```bash
opencode plugin remove pm-mode-opencode
```

### 2. 从源码克隆（本地目录）

```bash
git clone https://github.com/KevinZhangNothing/dsh-pm-mode.git
cd dsh-pm-mode
npm run build:hosts
```

然后在用户 `opencode.json(c)`（或项目 `.opencode/opencode.json`）的 `"plugins"` 数组里加入 `packages/opencode` 的**绝对路径**：

```json
{
  "plugins": ["/absolute/path/to/dsh-pm-mode/packages/opencode"]
}
```

> 说明：OpenCode 的 `opencode plugin add` 不接受本地目录路径；本地目录插件必须写进 `plugins` 配置，**不要**把 `/abs/path` 传给 `opencode plugin add`。

### 3. 从 GitHub Release tarball

下载已预构建的 Release 包并解压到独立目录（`tar -xzf` 默认在目标目录下生成 `package/` 子目录）：

```bash
curl -fLO https://github.com/KevinZhangNothing/dsh-pm-mode/releases/download/v0.1.0/pm-mode-opencode-0.1.0.tgz
mkdir -p pm-mode-opencode-pkg && tar -xzf pm-mode-opencode-0.1.0.tgz -C pm-mode-opencode-pkg
# 包根目录即 ./pm-mode-opencode-pkg/package（含 src/index.mjs、persona.md 与 skills/）
```

把该 `package/` 目录的**绝对路径**写进 `opencode.json(c)` 的 `"plugins"`（也可把 `package/` 重命名为你习惯的目录名，再写重命名后的绝对路径）：

```json
{
  "plugins": ["/absolute/path/to/pm-mode-opencode-pkg/package"]
}
```

tarball 已包含预构建的 `skills/`、`persona.md`、`pm-manifest.json` 和许可文件，无需再运行构建。

### 热加载与重新构建

- OpenCode 的插件配置会即时热加载；若长驻服务没有刷新，可用 `/reload` 或按 OpenCode 官方说明重载。
- 从源码目录使用并修改了源码/技能后，需要重新在仓库根运行 `npm run build:hosts`，再按需重载 OpenCode。

## 插件选项 `options`

通过 OpenCode 插件配置对象传入 `options`（npm 包名或本地目录路径都使用 `{ "package": "...", "options": { ... } }` 形式）：

```json
{
  "plugins": [
    {
      "package": "pm-mode-opencode",
      "options": { "agentId": "pm" }
    }
  ]
}
```

本地目录插件同理，把 `package` 写成目录绝对路径：

```json
{
  "plugins": [
    {
      "package": "/absolute/path/to/dsh-pm-mode/packages/opencode",
      "options": { "agentId": "pm-coach" }
    }
  ]
}
```

若配置仍使用简写字符串形式（如 `"plugins": ["pm-mode-opencode"]`），默认 `agentId` 为 `"pm"`。

- `agentId`（可选，默认 `"pm"`）：PM 主代理的 agent id，必须匹配 `/^[a-z][a-z0-9-]{0,63}$/`，且**不能设为 OpenCode 内置保留 id**：`build`、`plan`、`general`、`explore`、`compaction`、`title`、`summary`。显式传入保留 id、非字符串、空字符串或其他非法值会在插件加载时抛出明确的配置错误，避免误覆盖宿主内置 agent。
- 插件内部所有内部校验、`context` hook 与 24 个 `/` 命令的 agent 切换都使用同一个 `agentId`。
- PM 系统提示（persona）中提到的当前 PM 代理名称会自动同步为所配置的 `agentId`。
- 若你的 `opencode.json` 中自己已经定义了名为 `pm` 的自定义 agent：本插件会通过 `editor.update("pm", ...)` 更新该 agent 的 `description`、`mode`、`system`、`hidden`、`color`，把它作为 PM 模式外壳；**不设置 `model`、不修改 `permissions`、不修改其他任何 agent、也不修改默认 agent 选择**。若想完全避开同名覆盖，可把 `options.agentId` 设为其他名字（如 `"pm-coach"`），24 个 `/` 命令也会切换到该 agent。

## 使用与退出

- **进入**：新建会话后在 agent 选择器选择「产品经理 / `pm`」（agent id 为 `pm`）；或直接输入下表中任意一个 `/入口名` 命令，命令会把当前会话切换到 `pm` 并注入对应技能正文。
- **保持**：OpenCode 会在会话里记录当前 agent，之后继续对话即保持在 `pm` 代理。
- **退出**：在 agent 选择器切回 `build`、`plan` 等其他主代理。插件不修改用户默认 agent。
- **77 个后台技能**由模型在 `pm` 代理中按需调用 `pm_skill` 自动加载，**不要**手动输入它们的 `/` 命令（本包只注册了下面 24 个命令）。

### 24 个用户入口命令

主流程与导航（7 个）：

| 命令 | 说明 |
| --- | --- |
| `/pm-discover` | 从产品想法到证据：完整的需求探索与问题验证流程，覆盖问题框定、访谈规划、机会树与 PoL 验证探针，适合有一个新想法或模糊方向、想系统判断值不值得做时。 |
| `/pm-strategy` | 从市场定位到路线图选择的完整产品战略流程：明确目标客户与定位、核心问题、机会取舍与战略方向。 |
| `/pm-plan-roadmap` | 把战略和已验证的机会转成排好节奏的产品路线图：明确战略取舍、Epic 假设、候选项打分排序与发布切片。 |
| `/pm-prioritize` | 结合商业回报与战略约束排定需求优先级：选定评分框架、逐项打分排序，给出带明确取舍的排序主表。 |
| `/pm-write-prd` | 从问题到研发就绪：串联问题定义、用户画像、完整 PRD、用户故事与验收标准拆分，直接产出可评审的 PRD 文档。 |
| `/pm-leadership-transition` | PM 晋升总监或 VP/CPO 的角色转型辅导：高度与视野诊断、岗位胜任差距与 30-60-90 天落地计划。 |
| `/pm-skills-navigator` | 产品经理方法总导航：不知道当前问题该用哪个技能、从哪个阶段入手，或想理出下一步路线时使用。 |

上游方法入口（17 个）：

| 命令 | 说明 |
| --- | --- |
| `/competitive-research-snapshot` | 竞品调研快照与对比矩阵：带来源引用的竞品格局扫描、优劣势对比和对当前产品决策的“所以呢”启示。 |
| `/discovery-interview-prep` | 准备用户探索访谈（discovery interview）提纲与计划：明确访谈目标、用户细分、约束和方法，适合问题验证或流失访谈。 |
| `/incoming-request-advisor` | 解读老板、客户或合作方突然发来的消息/需求（Slack、邮件、临时指派、升级投诉），拆解字面要求与真实 JTBD 并起草得体回复。 |
| `/lifecycle-play-advisor` | 判断产品当前处于生命周期的哪个阶段，并选择延展、替代还是退市（extend/replace/retire）的应对策略。 |
| `/now-next-later-roadmap` | 制定 Now / Next / Later（现在/接下来/以后）战略路线图，强调成果与学习目标而非按日期堆功能，并附战术发布切片。 |
| `/opportunity-solution-tree` | 绘制机会解决方案树（OST, Opportunity Solution Tree），从业务成果到机会、方案和实验，把功能需求还原成问题。 |
| `/positioning-workshop` | 主持产品定位工作坊（positioning workshop）：当产品卖点模糊、同质化严重或团队各说各话时，梳理目标客户、未满足需求、品类与差异化。 |
| `/prd-development` | 撰写结构完整、连接问题-用户-方案-成功标准的 PRD（产品需求文档），把探索笔记转成研发可执行、可评审的需求文档。 |
| `/prioritization-advisor` | 根据产品阶段、团队处境和干系人诉求选择合适的优先级框架（RICE、ICE、价值/工作量等），解决需求排期吵架。 |
| `/problem-framing-canvas` | 用 MITRE 问题框定画布（Problem Framing Canvas）理清问题定义，在急着跳到解决方案之前先达成共识。 |
| `/research-synthesis` | 将原始访谈记录和用户反馈归纳为研究主题、洞察与机会陈述（research synthesis / 用户反馈聚类），在拍板前先读懂用户声音。 |
| `/roadmap-planning` | 制定战略产品路线图（roadmap planning），串联优先级排序、Epic 定义、干系人对齐与节奏排序，把战略变成团队可执行计划。 |
| `/stakeholder-engagement-advisor` | 为某个关键干系人制定针对性沟通策略，适合争取资源、化解阻力或在关键里程碑前搞定关键关系人。 |
| `/swot-analysis` | 基于公开来源为一家公司（自家或竞品）做带来源引用的 SWOT 分析，并推导 SO/WO/ST/WT 交叉策略，适合战略复盘与竞品深研。 |
| `/tam-sam-som-calculator` | 测算市场规模 TAM / SAM / SOM（可获取市场容量），显式列出假设、测算方法和注意事项，用于商业论证、立项或高管汇报。 |
| `/user-story` | 撰写标准用户故事（user story）与 Gherkin 格式验收标准（Given/When/Then），把用户需求转成研发可直接开发、测试可验收的工作项。 |
| `/user-story-mapping-workshop` | 主持用户故事地图工作坊（story mapping workshop），从问题框定一路共创出按 Now/Next/Later 切分优先级的故事地图。 |

完整名单与中文/英文描述见 `pm-manifest.json` 的 `userVisibleNames` 与 `skills`。

## 卸载

- **npm 插件**：运行 `opencode plugin remove pm-mode-opencode`，或从 `opencode.json(c)` 的 `"plugins"` 数组删除 `"pm-mode-opencode"`。
- **本地路径插件**：从 `opencode.json(c)` 的 `"plugins"` 数组移除对应目录路径，然后重载（`/reload` 或重启 OpenCode）。
- **重要**：卸载/停用前，若当前会话还停留在本插件注册的 PM 代理（默认 `pm`，或你自定义的 `options.agentId`），**先切回 `build` / `plan` 等其他主代理**。原因是 OpenCode 会话会保存当前 agent id；插件停用后该 PM 代理不再存在，已停留在其中的会话继续发消息会失败（实测 OpenCode v2.6.7 的 `POST /api/session/{id}/agent` 对未知 agent id 仍返回 204 并保存该字符串，但下一次 prompt 会以 `Agent not found: "pm"` 失败，且不会调用模型）。先切回可用代理即可恢复。
- 删除本地解压目录前，请先移除配置中的引用，避免 OpenCode 下次启动找不到插件目录。

## 已知限制与非目标

- 不修改默认 agent、默认模型；除配置的 PM agent id（默认 `pm`）外不修改任何其他 agent（包括 `build`/`plan` 等内置 agent）的配置或权限，也不修改默认 agent 选择。
- 无 DSH 的 `office` / `present` 链路：默认以 Markdown 交付；HTML 写入工作区后在回复中给出文件路径；`.docx` 仅当用户明确要求且本机 Python 有 `python-docx` 时由脚本生成；PDF 依赖本机转换工具（如 LibreOffice），没有则优雅回退 Markdown。
- 交互提问默认纯文本编号，不默认使用 `question` 卡片工具（用户配置可能将其设为 deny）。
- 子代理仅在用户明确要求且当前宿主提供可用委派/子代理工具时使用。
- 长会话依赖人设的重读规则与工作区检查点。包内最大技能正文约 45KB，位于 OpenCode 默认 `tool_output.max_bytes`（51,200）以内；若用户自定义了更小的 `tool_output.max_bytes`，`pm_skill` 工具结果可能被截断，建议保持默认 `>= 51200`，或在压缩/截断后重新加载或分段 `read`。
- 同名覆盖只对 101 个内嵌技能名称生效；本包技能不进入 OpenCode 全局 skill 注册表，原生 `@` 技能菜单不显示它们（刻意设计，避免全局污染与同名冲突）。
- `POST /api/session/{id}/agent` 在 OpenCode v2.6.7 不校验 agent 是否存在（返回 204）；真正可用性由下一次 prompt 决定（未知 agent 报 `Agent not found`）。
- 入口命令在 OpenCode 中全局注册；77 个后台技能不注册为命令，只由模型通过 `pm_skill` 加载。
- 入口命令执行失败（技能读取失败、`switchAgent` 或 `session.prompt` 报错）时会记录 warn 诊断日志并向上抛出，由 OpenCode 命令接口向前端返回失败，不静默吞掉；若失败发生在 `switchAgent` 之后，会话可能已切到 `pm` 代理，属于可安全重试的状态。

## 开发与测试

在仓库根目录执行：

```bash
npm run build:hosts     # 重新生成 packages/opencode 的 skills/、persona.md、pm-manifest.json、许可文件
node --test packages/opencode/test/*.test.mjs     # 离线单元测试（node:test，零外部依赖，不依赖 opencode 二进制）
npm run test:hosts      # 仓库全部宿主测试（含 contract 与多宿主构建/打包测试）
node packages/opencode/e2e/e2e.mjs                # 真实 OpenCode 端到端测试
```

真实端到端脚本说明：

- 使用本机真实 `opencode` 二进制（本机验证版本 v2.6.7）与真实插件目录 `packages/opencode`，启动 `opencode serve`；
- 使用临时目录隔离 `XDG_CONFIG_HOME` / `XDG_DATA_HOME` / `XDG_CACHE_HOME` / `XDG_STATE_HOME` 与 `HOME`，并显式移除继承的 `OPENCODE_CONFIG*` 环境变量，**不读取也不修改用户真实 `~/.config/opencode`**；
- 使用本地 mock OpenAI-compatible HTTP 服务（支持 SSE 流式），**不消耗 API Key、零费用**；
- 覆盖 24/24 斜杠命令、后台技能按需加载机制、最长技能（约 43KB）不截断、非 PM 隔离与强call拦截、项目同名覆盖、命令执行失败错误传播（mock 模型返回非 2xx 时在会话上下文记录明确 failed 错误、不产出 CMD_OK）与卸载后无残留（101 个技能全量加载由离线单元测试逐个覆盖）；
- 结束时清理临时目录并校验不遗留自己启动的 `opencode serve` 进程；
- 默认 `npm test` / `npm run test:hosts` 只运行 `test/*.test.mjs`，不包含真实 E2E，保证离线测试快速且不依赖外部二进制。

## 许可

本包采用分许可，完整索引见 [LICENSE.md](./LICENSE.md)：

- 原创适配代码（`src/` 等）按 [LICENSE-MIT](./LICENSE-MIT)（MIT）授权；
- `skills/` 全部内容、`persona.md` 与中文描述等改编内容按 [LICENSE-CC-BY-NC-SA-4.0](./LICENSE-CC-BY-NC-SA-4.0)（[CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/)）授权，遵循署名、非商业（NonCommercial）与 ShareAlike 义务；
- 上游为 Dean Peters 的 [Product-Manager-Skills](https://github.com/deanpeters/Product-Manager-Skills)，本包非上游官方出品；完整署名与非商业边界见 [LICENSE.md](./LICENSE.md) 与 [THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md)。
