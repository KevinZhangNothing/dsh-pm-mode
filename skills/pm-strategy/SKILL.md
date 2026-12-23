---
name: pm-strategy
description: 从市场定位到路线图选择的完整产品战略流程：明确目标客户与定位、核心问题、机会取舍与战略方向，适合产品定位模糊、进入新市场、战略复盘或需要向管理层讲清做什么与不做什么时。 Build product strategy from positioning through opportunity and roadmap decisions.
metadata:
  source: deanpeters/Product-Manager-Skills
  license: CC-BY-NC-SA-4.0
  tier: user-entry
  type: orchestrated-workflow
  sourceCommand: commands/strategy.md
  uses:
  - positioning-workshop
  - problem-statement
  - opportunity-solution-tree
  - product-strategy-session
  - roadmap-planning
  outputs:
  - 产品战略叙事（Strategy narrative）
  - 核心战略选择与非目标
  - 排好节奏的路线图方向
---

# 产品战略制定流程（原 /strategy）

带你跑完一次端到端产品战略推演，产出能指导取舍的战略叙事，而不是一页漂亮的口号。

## 适用场景与调用示例

- 斜杠调用：`/pm-strategy <产品、市场背景与核心战略问题，例如：面向中型电商品牌的 B2B 数据分析增值模块>`
- 自然语言示例：“我们要给中型电商品牌推一个 B2B 数据分析增值模块，帮我理清产品战略、定位和接下来半年的方向”

## 输入与开场方式

- **建议输入：** "<产品、市场背景与核心战略问题，例如：面向中型电商品牌的 B2B 数据分析增值模块>"。
- **Default entry mode:** Guided（默认文本对话推进；首轮一句话告知本流程将问最多 1–2 轮关键缺口后连续交付，用户可随时说“直接出草稿”跳过提问，或说“每步等我确认”改为分步确认）。
- 参数与上下文获取：DSH 在用户输入 /pm-strategy 某段要求 时，把这条原始用户消息完整保留，并在其后追加 <skill_content> 技能正文（中间可能夹一条技能目录系统消息）。因此本流程的参数就在**该条用户消息里 /pm-strategy 后面的文字**以及你紧邻收到的其他用户消息/粘贴材料中，**不存在额外的参数变量行**。先消化这些已给信息，绝不重问主题。
- 缺口收集：若信息不足以推进且用户没有要求直接出草稿，**最多用 1–2 轮**在聊天正文用编号选项集中问清最影响方向的关键边界（支持回复 1、1,3，默认**不调用** ask_user_question 阻塞卡片），随后进入无停顿连续执行。

## 执行工作流

> **串联与覆盖规则（优先级高于子技能的一切交互/确认条款，包括其 If there is a conflict, follow this file's workflow logic 条款）**：你是一个连续编排的主流程，而不是依次开 4–5 场独立工作坊。执行下面各步骤时，子技能仅以**方法参考（non-interactive reference）**身份提供框架结构、模板字段、维度口径与自检标准：
> - **不执行**子技能的 Step 0 背景收集表单、Question 1..N / up to N adaptive questions 追问序列、Decision Point 分支停顿、Before moving on 对外确认、workshop-facilitation 的成稿前确认，也不重新询问开场模式或重问已知背景。
> - **不替子技能重跑其内嵌子技能编排**：若子技能内部 Phase 又要求加载本流程其他步骤已经做过的技能，直接复用本流程已产出的成果（本会话上下文里已有某技能的完整 <skill_content> 时，绝不重复调用 skill 工具加载同名技能）。
> - 每一步产出的结论直接作为下一步输入。全部步骤完成后，**一次性交付下方全部交付物**，并在末尾统一附上检查点核对结果与待确认的 🔵 清单（仅当用户明确要求“每一步都停下来让我确认”时才分步停顿）。

1. 用 skill 工具加载 `positioning-workshop`（仅取其定位框架与 Moore 定位句式维度，不执行工作坊的逐轮提问），基于用户材料厘清目标客户、核心痛点、所属品类、收益与差异化定位草稿。
2. 用 skill 工具加载 `problem-statement`（仅取其问题陈述句式与要素），锁定最值得解决的核心问题陈述。
3. 用 skill 工具加载 `opportunity-solution-tree`（仅取其树状结构），围绕目标成果展开机会空间与备选战略方向。
4. 用 skill 工具加载 `product-strategy-session`（**只取其战略整合结构、战略选项评估维度与取舍表达框架**），把前 3 步已经产出的定位、问题陈述与机会空间结论整合为产品战略叙事和核心战略选择；**不要重跑其中的客户上下文采集或 Problem Framing 前置工作坊 Phase**（已有结论直接复用，缺项标 🔶 假设）。
5. 用 skill 工具加载 `roadmap-planning`（仅取其 Now / Next / Later 方向节奏结构），把选定战略方向转化为分阶段的战略承诺与探索/交付节奏。

## 检查点（交付前逐项核对）

- 严格区分“战略（选择与取舍）”与“执行待办清单（backlog）”，不要把战略写成 20 条功能列表。
- 写清明确的非目标（non-goals）、主动放弃的方向，以及关键选项之间的显性 trade-offs（选择 A 意味着在哪些条件下放弃了 B）。
- 为每个战略押注（strategic bet）设定衡量成功的结果指标和先行指标（leading indicators）。

## 交付物

- 产品战略叙事（Strategy narrative）
- 核心战略选择与非目标
- 排好节奏的路线图方向

## 后续建议

- 用 `/pm-plan-roadmap` 细化到版本级交付顺序。
- 对最优先的战略切入点运行 `/pm-write-prd`。

---

> 改编自 Product-Manager-Skills 的 strategy 流程（Dean Peters，CC BY-NC-SA 4.0），针对 DeepSeek Harness 的技能加载与连续编排方式做了适配。
