# PM Mode 多宿主扩展方案：审核结论与修订版（v2）

> **【历史方案原稿说明（2026-12-27 补注）】** 本文是实施**之前**经 DSH PM 模式审核的 v2 方案原稿（保留原文供决策追溯）。原稿中的 `context/host-research.md`、`context/proposal-v1.md`、`context/repo/*` 是**当时审核会话里的临时输入文件**，未提交进本仓库，读者无需寻找。实施 spike 与后续 Pi / MCode / DSH 三宿主独立审核后，若干机制已按真实证据调整（例如：OpenCode 不走 `ctx.skill.transform` 而用专属 `pm_skill` 工具；MCode Hook 改为**进入模式与 `SessionStart` 恢复/压缩时注入**、普通轮零注入避免上下文累积，而非每轮注入；状态不在 `SessionEnd` 删除而由 30 天惰性 GC 跳过当前会话清理；MCode **不生成/不分发** `pm-manifest.json`）。**最终落地机制、发布链接与验证证据请以 [acceptance-report.md](./acceptance-report.md)、[README.md](../../README.md) 与各包 README 为准。**

> 交付方式：Context dump 输入 + Best guess 交付，不等待确认。  
> 事实基准：`context/host-research.md`；审核对象：`context/proposal-v1.md`；仓库材料：`context/repo/*`。  
> 标注约定：🔶 推断或假设，需要验证；🔵 待确认或待拍板；未标注的机制陈述以事实基准为准。  
> **结论先行**：保留 v1 “共享一套方法资产、各端原生接入”的方向，否定“单包 + 四端同版平推 + 表面一致”。建议改为**单仓多产物、DSH 零回归、OpenCode 先做 GA、Pi 第二、MCode 只做有门槛的 Preview**。

## 0. 本次加载的技能与判断框架

按 `pm-skills-navigator` 的生命周期定位，这件事是“方案已经不缺，缺的是取舍与发布证据”，跨 **Define → Develop/Deliver**：先用定位和投资判断回答“为谁做、先做哪端、什么不做”，再用发布门槛把“能上”变成“有证据才能上”。本次实际加载并参考了 4 个技能：

| 技能 | 贡献的判断框架 | 在本文中的落点 |
| --- | --- | --- |
| `pm-skills-navigator` | 以“最早未满足的退出条件”定位工作阶段；方案、工具名和文档都不等于用户证据 | 不把“v1 已写出四端机制”当作可发布；先补定位、投资与验证门槛 |
| `positioning-statement` | Geoffrey Moore 定位句式：目标用户、未满足需求、品类、收益、真实替代方案与差异化 | 明确 PM Mode 卖的是“岗位化工作模式”，对手不是只有上游技能库，还包括宿主默认编码助手 |
| `feature-investment-advisor` | 收入关联、成本结构、ROI、战略价值与机会成本 | 本项目无直接收入，不编造财务 ROI；用“用户价值 / 原生契合 / 交付维护成本 / 战略价值”决定投资顺序，砍掉低契合的 MCode 全量平推 |
| `launch-plan` | 发布分级、四类日期、按职能就绪检查、must-pass 门禁、证据先于乐观、失败预演 | OpenCode/Pi 首次对外按 Tier 2 标准准备；MCode 只做 Preview；门禁必须有真实宿主证据，不设对外日期承诺 |

## 1. 结论摘要

### 1.1 对 v1 的判定：方向通过，范围与分发架构需重做

- **做正确的**：承认真正可复用的是方法内容与产品规则；拒绝复制四份技能目录；拒绝向公共技能目录写文件；把 DSH 的 Office 链路留在 DSH 适配层；每端都做隔离环境验证。
- **必须修的**：把“四端同时全量可用”和“一个包叫 `dsh-pm-mode`”当成目标，导致 MCode、Pi 的入口与加载被迫用模拟层硬凑；把 DSH 的精确行为抽成“四端通用话术”，反而可能损失单端体验；没有许可边界、同名覆盖、工具差异、长技能保护与真实端到端验收。
- **审核结论**：**有条件不通过，修订后进入 Phase 0**。不是全盘否定 v1，而是把它从“跨端功能清单”收敛成“有定位、有取舍、有门禁的产品发布计划”。

### 1.2 推荐方案（一句话）

以 DSH 为参考实现和内容事实源，做**单仓多产物**：`dsh-pm-mode` 原地保留、零回归；新增中性的 `pm-mode-*` 产物，按 **OpenCode GA → Pi → MCode Preview** 推进；MCode 不承诺四端表面一致，达不到硬性门禁就不发布。

### 1.3 三条不可谈判的原则

1. **原生体验优先于四端对称**：同一条不变量，允许用不同宿主机制实现；不允许为了“看起来一样”把可用入口、隔离或加载机制降级成脆弱的模拟层。
2. **四端不是四个产品**：方法内容、24/77 分层、主流程规则、引导节奏只有一个事实源；宿主的进入方式、工具名、压缩策略、安装命令必须各自原生。
3. **发布是证据事件，不是代码合入**：每端必须有真实安装、真实会话、真实卸载与 3 个代表性 PM 任务通过；mock 单测只能做辅助证据。

## 2. 事实边界：已知、推断与冲突

- **已核实（Known）**：DSH 的 preset scope、bundled rank 600、24/77、`tool-result-pruner` 48,000 字符阈值；Pi 的 Package manifest、`input` 钩子顺序、`appendEntry` 会话重建、`systemPromptOptions.sections`、`registerCommand` 全局常驻且无按会话隐藏；OpenCode V2 的 Agent/Skill/Command transform、`autoinvoke:false` 仍可显式加载、权限规则与 hook；MCode 的本地插件扫描、严格 manifest、无 commands 字段、忽略 `user-invocable`、hooks 只能通过 `additionalContext` 注入；以上均见 `context/host-research.md`。
- **关键推断（🔶）**：PM Mode 的真实需求集中在 OpenCode/Pi 的“重度 agent 用户”；他们愿意为一个岗位模式单独安装，而不只是收集技能；单仓多产物的维护成本低于四套独立仓库。以上没有使用数据，需在 Phase 1 前后验证。
- **待确认（🔵）**：OpenCode 权限 hook 是否能把默认 allow 硬改成 deny；Pi 是否有命令参数补全、更新/卸载命令的具体形态；MCode 的 `UserPromptSubmit` 收到的是原始文本还是展开后的技能正文；npm 包名可用性；许可边界需负责人及法务确认。
- **与 v1 的冲突**：v1 称 MCode 与 Pi “保留”24/77 和 PM 角色隔离，但按已核实机制，MCode 的 24 个技能对所有会话可见、77 个只能靠 read、角色隔离是软隔离；Pi 的 24 个入口依赖未注册命令的输入拦截和未验证的补全；OpenCode 把全部 101 个技能设为 `autoinvoke:false` 后，PM 模型自己也看不到 77 的技能目录。这些是**退化**，不是保留。

## 3. 产品定位：为什么用户装 PM Mode，而不是直接用上游

### 3.1 定位陈述（Moore）

**For** 在 agentic coding harness 中工作、需要从“编码助手惯性”切到结构化产品工作的产品经理和产品型工程师，**that need** 一个不会跑去做实现、不会把产品工作变成问卷马拉松、又能在需要时调用完整方法库的岗位化工作台，**PM Mode** **is a** 宿主内的 PM 工作模式（Agent preset / role-scoped working mode），**that** 用 24 个精选入口、6 条端到端主流程和 101 个分层方法，把模糊处境推进为可评审、可交付的产物。**Unlike** 上游 `Product-Manager-Skills`（原始方法库，没有岗位外壳与流程治理）或宿主默认编码助手（没有 PM 纪律，容易直接写代码），**PM Mode provides** 经过筛选、中文化、连续编排和宿主原生隔离的 PM 操作方式。

### 3.2 核心资产与护城河

| 资产 | 是不是护城河 | 判断 |
| --- | --- | --- |
| 101 个方法技能 | 不是 | 上游公开、CC BY-NC-SA 可被 fork；数量不是差异化，质量与可用性才是 |
| 24 可见 / 77 后台的分层 | 是 | 这是产品策展与注意力设计，直接决定菜单是否可用、模型是否能按需深入 |
| 6 条 `pm-*` 主流程与 `non-interactive reference` 覆盖规则 | 是 | 把“方法库”变成“连续交付”，是用户不直接用上游的关键理由 |
| 教练人设、三种节奏、Guided 文本协议 | 是 | 体验层难以复制；决定用户是否觉得“像 PM 搭档”而不是“模板问答机” |
| 中文场景化描述、主流程产物检查点、确定性生成与校验 | 是 | 持续的本地化与质量运营，不是一次性提示词 |
| 宿主原生集成与一致性证据 | 有条件成立 | 只有真正做到“单端原生体验 + 真实验收”才是卖点，否则只是安装说明 |
| 品牌与信任（非上游官方、改动透明、版本可追溯） | 是 | CC 许可下别人能复用内容，但难以复用声誉与维护承诺 |

结论：**护城河不在技能文本，而在“策展 + 连续编排 + 教练体验 + 持续验证”**。因此任何会削弱这四点的“跨端统一”都应否决。

### 3.3 四条产品不变量（按优先级）

| # | 不变量 | 可验收的行为 | 常见伪保留 |
| --- | --- | --- | --- |
| 1 | **PM 岗位隔离** | 非 PM 会话不注入 PM 人设、不默认看到/加载 PM 技能；PM 会话内不退回编码助手惯性。注意：这是角色与上下文隔离，不是文件保密或安全沙箱 | 把 101 个技能注册到全局菜单；只在某轮追加人设、下一轮失效；靠提示词自称隔离但工具仍全开 |
| 2 | **24/77 分层** | 24 个入口可被发现并一步进入；77 个不出现在用户菜单；PM 模型能按需加载全部 101 个 | “只注册 24 个，77 个让模型自己 read 路径”；把 77 也塞进 `/` 菜单；模型根本不知道 77 的存在 |
| 3 | **主流程不被子技能打断** | `pm-*` 执行中，子技能只提供框架/模板/自检；不重新做 Step 0、连续提问、分段 confirm；最后一次性交付 | 主流程只改了一句提示词，子技能内部仍按自己的交互条款停下来提问 |
| 4 | **Guided 文本节奏** | 默认在聊天正文一次一问 + 2–4 个编号选项 + 可随时插话；阻塞式提问工具默认不用 | 在宿主里默认弹卡片、把问题打包成多题；把“文本协议”替换成宿主表单 |

**不变量与形态的边界**：24 个入口优先争取 `/` 顶层；宿主做不到时，“可发现 + 一步进入”优先于“顶层菜单数量”。但 77 不得出现在用户菜单，PM 模型必须能加载全部 101 个，这是底线。

### 3.4 Non-goals（本期明确不做）

- 不追求四端 UI、命令列表、系统提示词和工具集完全一致。
- 不把 101 个技能注册到任何宿主的全局 `/` 菜单或公共技能目录。
- 不替换宿主默认 agent，不修改用户默认模型/默认代理选择。
- 不做通用技能市场、付费版、企业版打包或付费课程交付物；不售卖技能本体。
- 不做统一安装器 `install --target all`；首版不为 MCode 写复杂状态机与多模式开关。
- 不承诺所有宿主都有原生 Office 转换、子代理、联网或弹窗提问；没有就明确回退。
- 不改 DSH 包名、现有安装路径、24/77 数量、pruner 阈值或默认工具组合。

## 4. 对 v1 的审核

### 4.1 做对的部分（应保留）

- **内容共享**：一套 `skills/`、一套上游锁定与生成脚本，不为四端各维护一份方法正文。
- **克制写入**：不污染 `~/.agents/skills` 等公共目录；这是跨宿主共存的前提。
- **原生映射意识**：DSH 保留 Office/present 链路，其他端不照搬；用宿主自身入口而非全文复制的命令。
- **验证意识**：提出隔离环境与 mock 单测；但还不足以作为发布证据（见 4.2）。

### 4.2 关键问题与修订方向

| 编号 | 级别 | 审核发现 | 影响 | 修订方向 |
| --- | --- | --- | --- | --- |
| P0-1 | 高 | v1 默认四端一次全量平推，没有“先做哪端、什么条件下停”的门禁 | 把最多时间花在最不契合的 MCode 兼容层，OpenCode/Pi 的体验与证据反而不足 | 定顺序与阶段门禁；MCode 只做 Preview，先做 OpenCode |
| P0-2 | 高 | 一个 npm 包继续叫 `dsh-pm-mode` 承载四端，版本统一 0.2.0 | 非 DSH 用户看到 `dsh-` 不敢装；任一宿主改动迫使四端同版；安装/卸载/许可/故障半径全部耦合 | 单仓多产物；DSH 包原地保留；非 DSH 用中性 `pm-mode-*` 独立版本 |
| P0-3 | 高 | MCode 名为保留、实则退化：24 个原生技能全局可见；77 个只能 read；无 commands；hook 仅注入上下文；角色隔离是软隔离 | 违反“岗位隔离 + 24/77 分层”；用户以为获得了 PM 模式，实际是“24 个技能 + 一段会重复注入的人设” | 不纳入 MVP GA；Preview 需先做可行性 spike 并明确声明限制，失败就不发 |
| P0-4 | 高 | Pi 的 24 入口依赖未注册 `/name` 的输入拦截和未验证的参数补全；`pm_skill` 替代原生技能加载 | 入口不可发现或拦截失效时，用户只能靠记忆；看起来保留了 24 个入口，实际没有可发现的菜单 | 以 `/pm` + 24 入口的二级菜单/补全为主路径；`/pm <entry>` 一步进入；直接 `/name` 只做验证后的增强，不作为验收依赖 |
| P1-1 | 中高 | “把 101 个技能正文全局中立化”是一次大范围内容改写，并用 `<!-- pm-mode-entry -->` 隐形注释做分层标记 | 改坏 DSH 精确指令的风险高；隐形注释脆弱且与已有 `tier`/curated 元数据重复；DSH 被拉低到“最低公分母” | 单一事实源 = 方法正文 + 元数据；宿主协议以 overlay 渲染；DSH 保留现有精确措辞；分层从 manifest 生成，不加注释标记 |
| P1-2 | 中高 | OpenCode 全部 101 个技能设 `autoinvoke:false`，PM 模型自己也只能靠 system 中的 24 清单和 navigator 找 77 | 77 的发现性下降，模型可能不加载或漏加载后台方法；“保留 24/77”变成“24 可发现、77 靠记忆” | 在 pm agent 的 system 中注入由 manifest 生成的 77 紧凑索引；验证按 ID 显式加载 |
| P1-3 | 中高 | v1 没有系统处理各端工具差异与长技能保护，只在 DSH 有 48,000 字符阈值 | 非 DSH 上 `prd-development` 等 40KB+ 技能在压缩时可能被截断；Office/联网/子代理不存在时模型会误调用 | 增加跨端工具契约；非 DSH 明确回退；长技能做真实压缩测试 + 重载/工作区检查点 |
| P1-4 | 中 | 没有同名技能覆盖/共存策略；OpenCode 插件注册全局技能、Pi 包内加载、MCode 原生技能，三者优先级口径不一 | 用户已有同名技能时可能被静默覆盖或随机选中；跨端行为不可预测 | 定义统一原则与各端实现；OpenCode 先验证宿主优先级，无法保证则内部命名空间；Pi/MCode 明确限制 |
| P1-5 | 中 | 没有许可架构；新增插件代码后，单包内 CC BY-NC-SA 内容与原创代码混在一起 | ShareAlike/署名/非商业边界不清，npm 单一 license 字段无法准确表达；未来复用代码有争议 | 内容 CC BY-NC-SA、适配代码建议 MIT、按产物分许可与 NOTICE；混合副本用 `SEE LICENSE` 索引；法务确认 |
| P1-6 | 中 | `install.mjs --target all` 与多宿主安装器增加维护面；验证以 mock 为主，真实端到端不足 | 安装器自己成为一个产品，容易改坏宿主配置；mock 测不出“人设是否真的进入模型”“是否真的切换 agent” | 首版不提供跨端安装器，优先宿主原生安装；发布门禁要求真实宿主进程与 E2E 任务证据 |
| P1-7 | 中 | 未处理上游同步后的宿主漂移，也未锁定已验证宿主版本 | 上游一更新或宿主一升级，四端同时回归，单人维护不可持续 | 上游锁定 + 确定性构建 + 宿主版本矩阵 + 一致性测试；不追所有版本，只承诺已验证版本 |

### 4.3 四端不变量保留度矩阵（按 v1 设计评估）

| 端 | 岗位隔离 | 24 入口 | 77 后台 | 主流程 + Guided | 结论 |
| --- | --- | --- | --- | --- | --- |
| DSH | 强：preset scope | 原生 `/name`，仅 PM 会话内 | skill 目录可见，`user-invocable:false` | 原生人设与文本规则 | **基准实现，保持不变** |
| OpenCode | 强：pm agent + 权限 hook（硬 deny 需验证） | 24 个 command + switchAgent；命令按全局注册（待验证🔶） | 已注册但 `autoinvoke:false`，模型列表不可见；需索引补偿 | 人设可覆盖，Guided 用文本；主流程需真实测试 | **最接近可 GA**，但 77 可见性与 hook 是风险 |
| Pi | 中：扩展状态 + 工具激活；`read/bash` 仍可用 | 模拟层：`/pm` + 输入拦截；非原生顶层菜单 | 自定义 `pm_skill` 加载，非宿主技能目录 | 人设可注入；Guided 用文本 | **可保留核心体验，但入口与加载是模拟层** |
| MCode | 弱：只在 `additionalContext` 注入，和默认编码人设并存 | 24 个原生 skill 全局可见；无 commands/agent | 未注册，仅 `read` 绝对路径 | 依赖 hook 每轮注入 | **不满足“保留”**，只能称 Preview |

### 4.4 投资视角：先投哪端

本项目是免费开源分发，没有直接收入，不计算虚构的财务 ROI；保留 `feature-investment-advisor` 的四个问题，用“战略价值 + 总成本 + 机会成本”排序。🔶 以下用户价值判断基于角色体验推断，尚无使用数据。

| 宿主 | 用户价值（🔶） | 原生契合 | 交付/维护成本 | 主要风险 | 结论 |
| --- | --- | --- | --- | --- | --- |
| DSH | 现有基本盘，不能丢 | 最高，已有 preset 体系 | 低增量，但必须零回归 | 源重构改坏 bundle | 第一优先，只做守成与验证 |
| OpenCode | 高：原生 Agent/Command/Skill 与产品模型最贴合 | 高 | 中高：Server Plugin、权限、压缩 | V2 API 行为与技能注册冲突 | **首个非 DSH GA 候选** |
| Pi | 高（🔶）：包管理器路径短、用户基数可能大 | 中：缺少原生命令隔离与技能可见性语义 | 中高：扩展状态、命令、工具激活 | 入口拦截与长技能保护 | 第二；先 spike 再承诺 |
| MCode | 中低（🔶）：本地分发限制大，产品形态缺失 | 低：无 commands/agent，技能全局可见 | 高：hook 状态机、77 read 补丁 | 角色泄漏、状态恢复、误导用户 | 最后，只做有门槛的 Preview |

## 5. 修订方案

### 5.1 发布结构：单仓多产物，DSH 包原地不动

```text
dsh-pm-mode/（根目录仍是 DSH 包，不改名、不改安装路径）
├── package.json / cordis.patch.yml / skills/     # DSH 产物，继续由现有方式安装
├── src/persona/core.md                           # 共享 PM 教练人设与四条不变量
├── src/persona/hosts/{dsh,opencode,pi,mcode}.md  # 宿主绑定：入口、工具名、回退
├── scripts/                                      # sync、manifest、build、validate
├── packages/opencode/                            # pm-mode-opencode（代码）
├── packages/pi/                                  # pm-mode-pi（代码）
├── packages/mcode/                               # pm-mode-mcode（Preview，代码+本地安装）
└── docs/pm/                                      # 本方案与验收记录
```

| 产物 | 许可（建议） | 内容 | 安装 | 版本策略 |
| --- | --- | --- | --- | --- |
| `dsh-pm-mode`（根） | CC BY-NC-SA 4.0 | 仅 DSH bundle、DSH 生成的 101 技能与 patch | 现有 `plugin_manager` / tarball / Git，不变 | 独立 semver，不因非 DSH 改动强制升版 |
| `pm-mode-core`（占位名🔵） | CC BY-NC-SA 4.0 | 生成的宿主中立方法包、persona core、manifest、NOTICE | 作为依赖被适配器使用，不直接安装 | 内容版本；记录上游 commit 与内容 hash |
| `pm-mode-opencode`（占位名🔵） | MIT（代码），依赖 core（CC） | OpenCode V2 插件、agent/commands/skill transforms、权限 hook | `opencode plugin add`（npm/Git/本地） | 独立 semver，声明兼容的 core 版本 |
| `pm-mode-pi`（占位名🔵） | MIT（代码），依赖 core（CC） | Pi extension、`/pm` 命令、`pm_skill` 工具、manifest | `pi install`（npm/Git/本地） | 独立 semver |
| `pm-mode-mcode`（占位名🔵） | 代码 MIT + 内容 CC，混合副本用 `SEE LICENSE` | manifest、101 个技能文件（仅列 24 个）、hooks、安装脚本、图标 | 非 symlink 复制到 `~/.minimax/plugins/pm-mode`，`mcode plugin ...` | Preview，仅声明已验证的 0.7.x |

**为什么不继续用单包 `dsh-pm-mode` 承载四端**：① 非 DSH 用户不会把 `dsh-` 当作通用 PM 工具，发现与信任成本高；② 任一宿主改动都会推动统一版本，增加无谓升级与回滚面；③ 一个包的 `exports`、`files`、`pi` 字段、DSH bundle 元数据与 npm 许可混在一起，任何一端出错都影响 DSH；④ `dsh-pm-mode` 是 DSH 硬编码解析名，继续保留最稳，但不应成为非 DSH 的品牌与安装入口。

**为什么仍是单仓**：上游同步、24/77 元数据、人设、构建和一致性测试只有一个来源；多仓会立即产生内容分叉。注意：根 `package.json` 不启用 workspaces，避免改变 DSH 从 Git 安装时的依赖/打包行为；`packages/*` 各自独立打包发布。

### 5.2 MVP 定义与推进顺序

- **MVP = DSH 零回归 + OpenCode 可 GA**。不是四端都能跑；是证明“同一事实源可以产出一个不降级的新宿主体验”，并验证维护成本可承受。
- **M1（OpenCode）**：首个非 DSH GA。原生模型映射最好，能验证不变量而非只验证“能加载”。
- **M2（Pi）**：在 1–2 天 spike 通过后开发；以 `/pm` 二级入口为产品形态，不再假设 24 个顶层斜杠命令。
- **M3（MCode Preview）**：仅在 OpenCode/Pi 稳定、且 MCode 确有使用者时启动；只承诺“有限兼容”，不承诺四端一致。
- **如果业务上必须优先 MCode**：先在 Phase 0 做 1–2 天 feasibility spike，验证 hook 能否识别入口、保持状态、不污染非 PM 会话；不通过就直接把 MCode 降级为“等待宿主能力”，不要进入开发。

### 5.3 各端原生形态

#### DSH（参考实现，保持不变）

- **进入/退出**：新任务页选择“产品经理”预设；首轮后模式锁定，换模式新建会话。  
- **隔离**：preset scope；`bundledSkillDir` rank 600 + `includeDefaultRoots:true`；项目/用户技能覆盖优先级不变。  
- **24/77**：24 个 `/` 入口；77 个 `user-invocable:false` 但模型可见可加载。  
- **主流程/Guided**：保持现有 persona 与 `ask_user_question` 的 DSH 专属边界说明；这段精确说明应留在 DSH overlay，不强行改写成通用话术。  
- **工具/长技能**：skill、read、office → document_convert、web、present、ask_user_question、subagent；`tool-result-pruner` 阈值 48000 保持。  
- **本期动作**：只加回归护栏；不把非 DSH 特性带进 DSH 包。

#### OpenCode（M1，首个 GA 候选）

- **进入/退出**：注册 `mode:"primary"` 的 `pm` agent，不修改 default agent；24 个 `/pm-*` 命令的 `execute` 先 `switchAgent` 到 pm，再 `session.prompt` 注入对应技能与用户文本。退出由用户在 agent 选择器切回；不新增 `pm-exit` 命令，除非回退语义在真机验证通过🔵。
- **角色隔离**：pm agent 的 `system` 使用完整 PM 人设；101 个技能通过 `skill.transform` 注册，全部 `autoinvoke:false`；用权限 hook 对非 pm 的显式加载做拦截。**能否硬拒绝需实测**：若 hook 只能改成 ask、不能拒绝，则不得宣称硬隔离，应回到命名空间/权限配置方案或暂停 GA。
- **24/77**：24 个 command 进入并附加对应技能（附件是否绕过 `autoinvoke:false` 需真机确认🔶）；77 个通过 `skill` 工具按 `{id}` 显式加载；在 pm 系统提示中注入 manifest 生成的 77 紧凑索引，解决“模型看不到列表就忘记用”的问题。
- **主流程/Guided**：人设覆盖与文本编号协议直接生效；默认不调用 `question`（用户全局配置已可能把它设为 deny）；验收必须覆盖“主流程不因子技能停顿”。
- **明确损失**：24 个命令是全局注册（是否有 agent 级隐藏待验证🔶）；77 不在模型技能列表；隔离依赖权限 hook；没有 DSH Office/present 链路，交付以 Markdown 为主，能运行 Python 时再生成 `.docx`，不承诺 PDF 转换。
- **开发前 5 个 spike**：agent `update` 是否带创建语义；权限 hook 能否硬 deny；command 的 switchAgent + prompt + skill 附件是否在同一轮正确生效；同名技能冲突时的注册/解析优先级；长技能附件在压缩后是否保留。

#### Pi（M2）

- **进入/退出**：注册全局 `/pm` 命令。`/pm` 进入并展示入口菜单；`/pm <24 入口名或编号> <用户需求>` 一步进入并加载技能；`/pm off|exit` 退出；`/pm status` 查看状态。24 个入口通过 `/pm` 的参数补全（需验证🔶）或菜单文本呈现；直接输入 `/pm-write-prd` 的拦截只作为增强，不能在补全/拦截未验证时把它写成主路径。
- **角色隔离**：扩展状态用 `appendEntry` 持久化，resume/fork 时从 session branch 重建；`before_agent_start` 只修改 `systemPromptOptions.sections["pm-mode"]`，不整段替换 system prompt 以保住缓存；自定义 `pm_skill` 工具 `defaultActive:false`，仅在 PM 模式用 `setActiveTools` 激活；退出时移除 section 并停用工具。`/pm` 命令全局常驻无法按会话隐藏，这是平台限制，必须写进文档。
- **24/77**：不把 101 个技能注册成 Pi 原生 skill（避免全局菜单与不可隐藏的命令）；全部通过 `pm_skill` 读取包内 `skills/<id>/SKILL.md`，返回带 `Base directory for this skill: <绝对目录>` 的标准包络；24 个入口走同一加载器；77 只在 PM 模式内通过生成的索引/工具描述发现；拒绝路径穿越。
- **主流程/Guided**：人设与文本协议由 section 注入；`questionnaire` 等交互工具存在也不默认使用。
- **明确损失**：没有 24 个顶层 `/skill:` 菜单；24 入口是 `/pm` 二级；`/pm` 命令全局可见；`read`/`bash` 仍存在，所以是软隔离；没有 DSH Office/present；联网/子代理取决于用户装了哪些扩展，不假设存在。
- **开发前 spike**：命令参数补全能力；未注册 `/<entry>` 输入拦截是否稳定；`defaultActive:false` + `setActiveTools` 的真实切换；resume/fork 的状态重建；`pm_skill` 返回的 40KB+ 内容在压缩后的保留情况。

#### MCode（M3，Preview only）

- **定位**：不进入 MVP GA。只做“有限兼容预览”，对外明确写：无硬岗位隔离、无原生 commands/agent、77 个技能不具备原生 skill 加载语义。
- **进入/退出**：manifest 的 `skills` 只列 24 个路径，使用 24 个原生技能入口；`/pm <需求>` 只是普通文本，靠 hook 识别并开启状态；退出用 `/pm-exit` 或自然语言；状态按 session_id 存 `PLUGIN_DATA`，`SessionStart` 恢复、`SessionEnd` 清理。无 `/pm` 原生命令。
- **角色隔离**：按已核实机制，只能在 `UserPromptSubmit`/`SessionStart` 通过 `additionalContext` 注入 PM 人设与入口索引；没有可依赖的改写/阻断能力来替换基础编码人设或禁止工具；**必须按软隔离宣传**。同时，24 个技能由 MCode 注册后对所有会话可见（MCode 不解析 `user-invocable`），无法做到“只在 PM 模式出现”。
- **24/77**：24 个原生技能 = 24 个入口；77 个不注册，由 hook 注入 skillsRoot，模型用 `read` 按绝对路径读取。77 失去 `skill` 工具、模型技能目录与标准加载包络；必须在注入文本中提供 77 索引，并明确“将 Location 的父目录视为 Base directory”。入口检测必须基于宿主实际传入的原始文本或技能展开包络（`<skill_content name=...>` / `# Skill: ...` 两种形式都测），**禁止依赖修改 101 份正文的隐形注释**。
- **人设与状态**：hook 超时只有 1–10 秒，必须用纯本地、快速、原子的 Node 脚本；不跑网络、不做重计算；每轮注入的上下文要控制长度；不做 PreToolUse 扩展，先减少变量。
- **明确损失**：无原生命令与默认入口发现；无硬隔离；77 非原生；长技能用 `read` 读入后是否被裁剪未知；子代理无 task 权限；官方 word/pdf 插件不假设存在；没有 DSH Office 链。
- **Go 条件**：1–2 天 spike 验证：hook 能否区分原始/展开 prompt；状态在 resume 与并发会话下不串；连续多轮后 PM 人设不漂移；24 个技能不会在非 PM 会话造成明显误导。任一失败 → 不发布，只保留“等待 MCode 原生能力”的说明。

### 5.4 跨端工具契约（没有就回退，不假装存在）

| 能力 | DSH | OpenCode | Pi | MCode（Preview） |
| --- | --- | --- | --- | --- |
| 技能加载 | 原生 `skill` / 入口注入 | `skill({id})`；命令附件 | `pm_skill(name)` 自定义工具 | 24 个原生 skill；77 个 `read` |
| 文件/终端 | 原生 | 原生 | 原生 | 原生 |
| 文档导出 | `office` → `.docx` → `document_convert`；`present` | Markdown；检测到 Python 时可选 python-docx；无 present | 同 OpenCode | 同 OpenCode；不假设 word/pdf 插件 |
| 联网 | `web_search` / `web_fetch` | 按宿主可用工具检测；无则请用户贴材料 | 按已安装扩展检测 | 按构建检测；不假设 |
| 交互提问 | `ask_user_question` 可选，默认文本 | `question` 可能被用户 deny；默认文本 | `questionnaire` 可选；默认文本 | `questionnaire` 存在；默认文本 |
| 子代理 | `subagent`/`workflow`，子代理禁问（硬拒绝） | 仅在宿主提供委派工具时使用 | 取决于已装扩展 | 插件子代理无 task；不依赖 |
| 长技能保护 | pruner 48000，已核实 | 未核实；压缩测试 + 丢失后重载 + 工作区检查点 | 未核实；同上，`pm_skill` 结果要测 | 未核实，Preview 不承诺 |

**统一规则**：核心 persona 只用“技能加载工具、当前宿主、文本编号协议”等概念名；宿主 overlay 负责映射为具体工具名。任何技能正文中出现的工具调用，都必须在宿主 overlay 中有对应映射或回退，不允许模型自行猜测。

### 5.5 单一事实源、生成与 DSH 保护

**单一事实源不是“四端共用同一份渲染结果”，而是**：

1. **内容源**：上游锁定 commit + `scripts/curated_metadata.py`（24 个入口、中文描述、6 条流程）+ 共享方法正文 + `src/persona/core.md`。
2. **宿主 overlay**：每个宿主只写差异——进入/退出、加载器映射、提问工具策略、工具回退、限制说明。DSH overlay 保留现有精确措辞（包括 `ask_user_question` 与 Office 链路的细节），非 DSH overlay 用各自真实机制。
3. **确定性生成**：`scripts/sync-skills.py` 与新增的 `build-hosts` 步骤从同一源生成 DSH 的 `skills/`、`cordis.patch.yml`、`pm-mode-core` 技能包和各端打包内容；**其他端的产物不手改、不提交第二份源**。分层列表、24/77、入口索引都从 manifest 生成，不使用隐形注释。
4. **一致性门禁**：任何一次上游同步必须同时通过内容校验、DSH 原生校验和各端一致性测试；失败即阻断发布，不允许“先合入再修”。

**如何保证不改坏 DSH 现有 bundle**：

- 根 `package.json` 的名称、`dsh.bundle.patch`、`engines.dsh`、`exports`、`files`、`cordis.patch.yml` 的插件组合、rank 600、`includeDefaultRoots`、48,000 pruner、工具清单全部保持不变；根包 `files` 白名单显式排除 `packages/`、`src/`，`npm pack --dry-run` 验证发布包不夹带适配器。
- `cordis.patch.yml` 的 `persona.prefix` 由 `core + DSH overlay` 生成，但整个 YAML 的插件 wiring 保持原样；构建后用 golden diff 检查，除人设文本外不应有变化。若生成器在 YAML 缩进/`!!js` 上不稳定，回退为“patch 手工维护 + CI 抽取比对共享段落”，不冒险改 YAML 生成。
- **发布顺序**：先发 DSH 的内容重构版本并跑完整校验（`sync-skills.py --check`、`validate.py`、`validate-dsh.mjs`、隔离 profile 安装、真实 SDK `agentPresets.mount` 的 PM 会话冒烟），再发任何非 DSH 产物；DSH 发布不得被非 DSH 适配器阻塞。
- 不用 `dsh --profile headless "..."` 作为 PM 模式验证，因为它不挂载 preset roster；必须走真实 preset 挂载或带 `agentPreset:"pm"` 的会话接口。

### 5.6 安装、升级、卸载与共存

| 端 | 安装 | 升级 | 卸载 | 必须验证 |
| --- | --- | --- | --- | --- |
| DSH | 现有 plugin manager / tarball / Git 不变 | 现有流程 | 现有流程 | 旧 profile 能装、能开 PM、能移除 |
| OpenCode | `opencode plugin add`（npm / Git / 本地路径） | `opencode plugin update` 或重装（🔵 核对确切命令） | `opencode plugin remove`；建议先切回其他 agent | agent/command/skill 全移除，无残留共享文件 |
| Pi | `pi install npm:...` / `pi install git:...` / `pi install ./local` | 按 Pi 包管理器命令升级（🔵 核对 `update`） | 按 Pi 包管理器命令移除（🔵 核对 `remove`） | 未激活时无 PM 工具、无人设、无状态串 |
| MCode | 非 symlink 复制到 `~/.minimax/plugins/pm-mode`；`mcode plugin enable pm-mode@local` | 替换目录副本后重新 enable（🔵 核对是否需要重新物化） | `mcode plugin disable/remove pm-mode@local`；只删 marker 归属目录 | 本地扫描能识别；复制不创建 symlink；状态清理 |

- **不提供 `install --target all`**：首版让用户按宿主使用原生安装命令；MCode 因为 CLI 只接受名字选择器，才提供一个带 `--dry-run`、marker、非 symlink 检查的专用复制脚本。不要手写 OpenCode JSON，不要写 `plugin-links.json` 这类内部文件。
- **安装心智**：每个端一个“进入 PM 模式的入口”和一条卸载命令；不要求用户先装 DSH，也不要求配置 API Key；README 用一张“你用的是哪个宿主 → 安装命令 → 怎么进入”选择表。
- **共存原则**：DSH 保持用户/项目技能高于 bundled（rank 600）；任何端都不向公共技能目录写入。其他端按宿主能力处理同名冲突：

| 宿主 | 默认加载 | 同名用户技能 | 冲突处理 |
| --- | --- | --- | --- |
| DSH | 包内 bundled | **用户/项目优先**（现有机制） | 保持不变 |
| OpenCode | pm agent 显式 ID | 目标：用户/项目优先；宿主注册优先级需 spike | 无法保证则内部命名空间（ID 加前缀），24 个命令名不变；绝不静默覆盖 |
| Pi | `pm_skill` 读包内 | MVP 不自动覆盖；文档写明 | 不假装支持覆盖；如需团队定制，后续加受控 override 目录 |
| MCode（Preview） | 24 个原生 + 77 个 read | 不可控 | 安装前检测同名并提示；不承诺覆盖优先级 |

**状态与退出**：OpenCode/Pi 的 PM 模式应可随时退出；卸载前提示用户先切出 PM 会话。MCode 的 `/pm-exit` 只是文本约定，不是原生命令，必须写清楚。

### 5.7 许可与品牌

> 以下是产品与工程上的建议，不构成法律意见；公开分发前由负责人/法务确认🔵。

- **内容许可**：技能正文、改编的 persona、中文描述、由上游派生并修改的文件继续采用 **CC BY-NC-SA 4.0**；保留 Dean Peters 署名、上游链接、许可证链接、上游 commit、修改说明；修改后的内容仍以同协议共享。非商业边界不变：不得把技能本体作为付费产品/课程/咨询交付物售卖；用户产出的 PRD、报告等归用户，不触发 ShareAlike。
- **代码许可**：原创适配代码（OpenCode 插件、Pi extension、MCode hook/安装脚本、生成脚本）建议用 **MIT**，但代码文件不得混入上游技能正文；适配器只加载/转换内容，不把内容复制进代码注释或常量。若法务认为单仓边界不够清晰，采用更强隔离：`pm-mode-core` 单独以 CC 发布，适配器以 MIT 发布并依赖 core。
- **混合产物**：MCode 本地插件、或任何必须把内容与代码打进同一 tarball 的产物，不用一个含糊的 SPDX 字符串覆盖全部文件；使用 `package.json` 的 `SEE LICENSE IN LICENSE.md` 索引，包内放 `LICENSE-CC-BY-NC-SA-4.0`、`LICENSE-MIT`、`THIRD_PARTY_NOTICES.md`，按目录和来源标注适用范围。不得写成“整包 MIT”，也不得对 CC 内容附加额外限制。
- **署名与透明**：每个产物都保留“非上游官方出品”的说明和改动清单；README 中写清哪些文件是上游改编、哪些是原创适配。
- **品牌**：`dsh-pm-mode` 只承担 DSH 分发；非 DSH 对外用中性产品名 **PM Mode** 与 `pm-mode-*` 包名，避免“非 DSH 用户必须先理解 DSH”的认知税。仓库是否改名（保留 GitHub 重定向）可后置，但 DSH 包名永不改。
- **商业边界**：不进入付费 marketplace，不做付费打包；MCode 公开构建本身也没有自定义 marketplace，不要围绕它设计商业模式。

## 6. 分阶段路线图与验收门槛

按 `launch-plan`：OpenCode、Pi 的首次对外发布按 **Tier 2（标准）**准备；MCode 只做 **Preview**（轻量门禁，不作为正式发布，不办发布活动）。不设对外发布日期承诺；门禁未过就不发。工期为 🔶 粗估，需维护者校准。

| 阶段 | 范围 | 退出标准（退出条件） | 真实验证 | 粗估 |
| --- | --- | --- | --- | --- |
| **Phase 0：事实源与 DSH 护栏** | 抽 `persona core + host overlays`；manifest/生成器；许可索引；一致性测试骨架；不发布新宿主 | DSH 现有行为零变化；101=24+77；根 tarball 不包含 `packages/`；core 可重复生成；DSH 校验全绿 | `sync-skills.py --check`、`validate.py`、`validate-dsh.mjs`、`npm pack --dry-run`、隔离 profile 安装、真实 SDK preset 挂载 PM 会话 | S/M，3–5 人日 |
| **Phase 1：OpenCode GA** | 插件包；pm agent；24 命令；101 技能；权限 hook；77 索引；工具回退；安装/卸载文档 | 5 个 spike 全过；角色隔离/24/77/主流程/Guided 四项通过；压缩与卸载通过；无 P0 缺陷 | 隔离 `XDG_CONFIG_HOME` + 真实 OpenCode v2.6.7 启动服务；API 检查 agent/skill/command；真实会话跑 3 个 PM 任务；卸载后复查 | M/L，5–8 人日 |
| **Phase 2：Pi** | Pi Package；`/pm` + 二级 24 入口；`pm_skill`；状态持久化；工具映射；文档 | Pi spike 全过；非 PM 无 PM 人设/工具；24 入口可发现一步进入；77 可加载；resume/fork 状态正确；卸载干净 | 隔离 HOME，`pi install ./local`（不只 `-e`）；`/pm` 会话；非 PM 会话；resume/fork；压缩后长技能；卸载 | M，5–8 人日 |
| **Phase 3：MCode Preview** | 本地插件；24 个 manifest skill；hook 注入；77 read 索引；安装脚本；明确 Beta 文档 | 1–2 天 spike 通过；状态/resume 正常；非 PM 不注入人设；24 入口可调用；77 路径可读；无 P0 | 隔离 `MINIMAX_DATA_DIR`；复制本地插件；`mcode plugin list --json` 期望 `skillCount==24`；真实会话跑入口/退出/恢复；hook stdin 单测仅辅助 | M，3–5 人日 |

**发布前必须通过的 Scorecard（must-pass；任一失败即 no-go）**：

| 门槛 | 证据要求 | 适用 |
| --- | --- | --- |
| DSH 零回归 | DSH 原生校验 + 真实 preset 会话 + 隔离安装/卸载记录 | 全部阶段 |
| 真实安装与卸载 | 目标宿主进程内完成安装、进入、退出/卸载；卸载后无残留可激活入口 | 每端 |
| 岗位隔离 | 非 PM 会话中 PM 人设、PM 工具/技能加载证据；MCode 只验它实际能承诺的部分 | OpenCode / Pi；MCode 仅评估 |
| 24/77 分层 | 24 个入口逐个打开正确技能；77 个抽样加载并解析相对路径；用户菜单/模型列表行为有截图或 API 输出 | 每端 |
| 主流程与 Guided | ① `pm-write-prd` 带已给材料时不重复问 Step 0，一次性交付；② `pm-discover` 首轮只问一个文本编号问题、无阻塞卡片；③ 子技能不触发额外 confirm | OpenCode / Pi / MCode（按其形态） |
| 长技能可用 | 用 40KB+ 技能（如 `prd-development`）跑过压缩/长会话；模板字段仍可用；丢失时可重载并留下工作区检查点 | 全部（DSH 已有阈值，其他端实测） |
| 许可与署名 | 每个产物包含许可证、改动说明、上游署名；无付费/售卖表述；包 license 字段不误导 | 全部 |
| 回滚与支持 | README 有已知限制、卸载步骤、版本兼容表；出问题可回到旧版本或移除包 | 全部 |

**验证方法纪律**：

- mock 单测只用于解析器、manifest、状态机等局部逻辑；**不能作为发布门槛的唯一证据**。
- OpenCode 用隔离 XDG 实际启动；Pi 用源码安装到隔离 HOME（`-e` 只用于开发快反）；MCode 用隔离数据目录复制并走真实插件注册；DSH 必须用真实 preset 挂载。
- 每端至少 3 个真实任务：一个 Context dump 主流程（如 PRD）、一个 Guided 单点/主流程、一个长技能或跨技能串联；记录关键命令/输出/截图，不用“看起来正常”作为证据。
- 失败即阻塞；缩小范围必须由负责人明确同意，并记录在验收单中。

**停止/收缩条件**：OpenCode 若权限 hook 无法硬拒绝或命令不能可靠切 agent，则暂停 GA 并回到方案；Pi 若状态/工具激活不稳定，则不发布；MCode 若 spike 不通过，则不发布；任一端连续两个版本无法通过一致性门禁，或 90 天内没有真实使用证据，则冻结为 Preview，不追四端平推。🔶 90 天/两个版本是可调整的运营阈值，不是事实。

## 7. 风险与缓解

| 风险 | 触发信号 | 影响 | 缓解 | 责任角色 |
| --- | --- | --- | --- | --- |
| OpenCode V2 插件 API 漂移或能力被误判 | spike 失败、升级后 agent/skill/command 不出现 | 首端 GA 延期或隔离失效 | 锁定已验证版本；加载时版本检查并告警；先 spike 后开发；不把未验证行为写进文档 | 维护者 |
| 权限 hook 无法硬拒绝、技能注册冲突 | 非 PM 仍能加载/同名技能被覆盖 | 违反岗位隔离或用户覆盖预期 | 无法硬拒绝就暂停 GA；冲突无法保证则命名空间并公告；不做“看起来拦住了” | 维护者 |
| Pi `/pm` 入口与工具模拟层过重 | 补全不可用、输入拦截失效、压缩后技能丢失 | 24 入口难发现，体验退化 | 主路径收敛为 `/pm` + 二级菜单/编号；直输 `/entry` 仅作增强；重载规则 + 真机压缩测试 | 维护者 |
| MCode hook 识别/状态不可靠 | 原始 vs 展开 prompt 检测失败、resume 串状态、人设漂移 | 角色隔离失效，误导用户 | 只做 Preview；先 spike；入口检测基于真实包络；失败即不发；发布说明写清软隔离与 77 read 限制 | 维护者 |
| 长技能在非 DSH 被压缩裁剪 | 长会话后模板/自检丢失、输出缺章节 | 交付物质量下降但用户不易察觉 | 每端做压缩验收；persona 加“丢失则重载 + 工作区检查点”；DSH 保持 48k 参考实现 | 维护者 |
| 上游更新导致四端回归 | 同步后入口/引用/数量变化 | 四端同时坏 | 锁定上游 commit；生成器 + 一致性门禁；一次同步一个 PR；不手改生成物 | 维护者 |
| 单人维护面过大 | 每个宿主每月都在修 API；无使用反馈 | 主线停摆，DSH 受影响 | 分期门禁；只支持验证过的宿主版本；先停 Preview；非 DSH 代码不进入 DSH 发布路径 | 负责人 |
| 许可边界争议 | 用户/合作方误以为可商用代码或整包可售卖 | 许可违约/品牌风险 | 目录/产物级许可与 NOTICE；不写含糊 SPDX；公开前法务确认；README 明确非商业边界 | 负责人 + 法务🔵 |
| DSH 被源重构误伤 | tarball 混入适配器、preset 不加载、24/77 变化 | 现有用户回归 | 根包不动；files 白名单；golden diff；先发 DSH；真实安装与 preset 挂载测试 | 维护者 |
| 用户预期“四端一样” | 文档暗示 MCode/Pi 与 DSH 同等形态 | 支持成本与信任受损 | README 用“支持级别矩阵”而不是“四端全支持”；MCode 标 Beta/Preview；限制写在前 | 负责人 |

## 8. 需要拍板的 3 个决策

| # | 决策 | 推荐默认值 | 备选与代价 |
| --- | --- | --- | --- |
| 1 | **发布结构与品牌**：继续单包多宿主，还是单仓多产物？ | **单仓多产物**：`dsh-pm-mode` 原地保留，非 DSH 用中性的 `pm-mode-*` 独立版本；不提供跨端安装器 | 继续单包（v1）：省一个仓库，但品牌、版本、许可、故障半径耦合；现在整体改名：认知更统一，但会伤 DSH 现有链接与安装习惯，不建议首期做 |
| 2 | **推进顺序与 MCode 定位**：四端并行，还是先 OpenCode/Pi、MCode Preview？ | **OpenCode GA → Pi → MCode Preview**；不承诺四端表面一致；每端过门禁才发 | Pi 先：若用户证据表明 Pi 人群显著更大，可把 Pi 提前，但仍先做 1–2 天 spike；MCode 必须优先：先做可行性 spike，不通过则明确“暂不支持”，不要硬做 |
| 3 | **许可边界**：整仓 CC，还是内容与代码分许可？ | **内容 CC BY-NC-SA 4.0 + 原创适配代码 MIT**；混合产物用双许可 NOTICE；公开前法务确认；坚持非商业分发 | 整仓 CC：最简单，但代码复用与 npm 许可表达含糊；代码暂不开放：许可最保守，但不利于生态与移植，需另写许可文件说明 |

## 9. Assumptions to Validate / 待确认

按对决策的影响排序：

1. **非 DSH 的真实用户优先级**（🔶/🔵）：目前没有数据证明 OpenCode 优先于 Pi。验证：找 3–5 位同时使用这些宿主的 PM/产品型工程师做问题访谈，或观察自有使用记录；若 Pi 明显优先，Phase 1/2 对调。  
2. **OpenCode 5 个关键 API 行为**（🔶）：agent `update` 创建、权限 hook 硬 deny、command 切换 + skill 附件、同名冲突、压缩行为。验证：Phase 0 期间 1 天隔离环境 spike；失败则暂停 OpenCode GA，不用 mock 代替。  
3. **Pi 入口与工具行为**（🔶）：参数补全、未注册 `/entry` 拦截、`defaultActive:false` 工具激活、resume/fork、`pm_skill` 输出压缩。验证：Phase 0 期间 1–2 天 spike；补全不通就退到 `/pm` 菜单，拦截不通就取消直输 `/entry` 承诺。  
4. **MCode hook 可用性**（🔶）：`UserPromptSubmit` 收原始还是展开文本、会话状态恢复、人设是否跨轮稳定、24 技能是否泄漏到非 PM。验证：1–2 天隔离 spike；任一失败则不发布 Preview。  
5. **许可与包名**（🔵）：内容/代码分许可是否被负责人与法务接受；`pm-mode-*` 包名是否可用；npm 发布是否与 CC 非商业分发边界一致。验证：发布前做名称检索与法务确认；未确认前不公开发布。  
6. **DSH 源重构可以保持零回归**（🔶）：`cordis.patch.yml` 生成是否稳定、根 tarball 是否干净、真实 preset 会话是否与当前一致。验证：Phase 0 golden diff + `npm pack --dry-run` + 隔离 profile 安装 + 真实 SDK preset 冒烟；失败则回退为 DSH 手工维护 patch、只生成其他端内容，不让 DSH 冒风险。  
7. **单人维护容量**（🔶）：当前方案默认一位维护者，16–26 人日的首期投入是否可接受；若只有碎片时间，进一步把 MCode 延后，先只交付 OpenCode + DSH 护栏。验证：负责人认领 Phase 0/1 的时间盒后再启动，不并行开四条适配线。

---

**本文的底线**：宁可只在一个宿主上把 PM Mode 做“像真的 PM 工作台”，也不在四个宿主上各做一个“看起来支持”的壳。单端原生体验与可验证的四条不变量，才是这个插件值得被安装、也值得被继续维护的理由。
