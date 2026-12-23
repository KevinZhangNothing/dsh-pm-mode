---
name: pm-discover
description: 从产品想法到证据：完整的需求探索与问题验证流程，覆盖问题框定、访谈规划、机会树与 PoL 验证探针，适合有一个新想法或模糊方向、想系统判断值不值得做时。 Run a structured discovery flow from problem framing through opportunity mapping and validation planning.
metadata:
  source: deanpeters/Product-Manager-Skills
  license: CC-BY-NC-SA-4.0
  tier: user-entry
  type: orchestrated-workflow
  sourceCommand: commands/discover.md
  uses:
  - problem-framing-canvas
  - discovery-interview-prep
  - opportunity-solution-tree
  - pol-probe-advisor
  - discovery-process
  outputs:
  - 探索与验证计划（Discovery plan）
  - 按风险排序的关键假设清单
  - 验证实验待办列表（实验 backlog）
---

# 用户洞察与问题验证流程（原 /discover）

帮你把“有个想法/方向”推进成“有证据支撑的验证计划”，不用你自己去手动拼接访谈、机会树和实验方法。

## 适用场景与调用示例

- 斜杠调用：`/pm-discover <问题、机会或功能方向，例如：降低中小企业新用户引导流失>`
- 自然语言示例：“我想做一个帮跨境电商客服自动归类差评原因的功能，但还不确定是不是真痛点，帮我系统走一遍验证思路”

## 输入与开场方式

- **建议输入：** "<问题、机会或功能方向，例如：降低中小企业新用户引导流失>"。
- **Default entry mode:** Guided（默认文本对话推进；首轮一句话告知本流程将问最多 1–2 轮关键缺口后连续交付，用户可随时说“直接出草稿”跳过提问，或说“每步等我确认”改为分步确认）。
- 参数与上下文获取：DSH 在用户输入 /pm-discover 某段要求 时，把这条原始用户消息完整保留，并在其后追加 <skill_content> 技能正文（中间可能夹一条技能目录系统消息）。因此本流程的参数就在**该条用户消息里 /pm-discover 后面的文字**以及你紧邻收到的其他用户消息/粘贴材料中，**不存在额外的参数变量行**。先消化这些已给信息，绝不重问主题。
- 缺口收集：若信息不足以推进且用户没有要求直接出草稿，**最多用 1–2 轮**在聊天正文用编号选项集中问清最影响方向的关键边界（支持回复 1、1,3，默认**不调用** ask_user_question 阻塞卡片），随后进入无停顿连续执行。

## 执行工作流

> **串联与覆盖规则（优先级高于子技能的一切交互/确认条款，包括其 If there is a conflict, follow this file's workflow logic 条款）**：你是一个连续编排的主流程，而不是依次开 4–5 场独立工作坊。执行下面各步骤时，子技能仅以**方法参考（non-interactive reference）**身份提供框架结构、模板字段、维度口径与自检标准：
> - **不执行**子技能的 Step 0 背景收集表单、Question 1..N / up to N adaptive questions 追问序列、Decision Point 分支停顿、Before moving on 对外确认、workshop-facilitation 的成稿前确认，也不重新询问开场模式或重问已知背景。
> - **不替子技能重跑其内嵌子技能编排**：若子技能内部 Phase 又要求加载本流程其他步骤已经做过的技能，直接复用本流程已产出的成果（本会话上下文里已有某技能的完整 <skill_content> 时，绝不重复调用 skill 工具加载同名技能）。
> - 每一步产出的结论直接作为下一步输入。全部步骤完成后，**一次性交付下方全部交付物**，并在末尾统一附上检查点核对结果与待确认的 🔵 清单（仅当用户明确要求“每一步都停下来让我确认”时才分步停顿）。

1. 用 skill 工具加载 `problem-framing-canvas`（仅取其问题框定结构），结合用户已给背景框定核心问题：谁在什么场景下遇到了什么阻碍、影响有多大。
2. 用 skill 工具加载 `discovery-interview-prep`（仅取其访谈提纲结构与样本规划框架），规划用户访谈与证据收集方式（目标用户细分、核心访谈问题、样本与渠道）。
3. 用 skill 工具加载 `opportunity-solution-tree`（仅取其树状结构与机会分类标准），围绕期望业务成果梳理机会分支与候选方案，避免一上来只押注单一功能。
4. 用 skill 工具加载 `pol-probe-advisor`（仅取其探针选型矩阵与适用条件），为最危险的假设挑选低成本、见效快的验证探针（PoL probe）。
5. 用 skill 工具加载 `discovery-process`（仅取其阶段产出模板与推进标准，不重跑其内部探索工作坊），把上述框定、访谈计划、机会树和验证探针汇总成一份完整可执行的探索验证计划。

## 检查点（交付前逐项核对）

- 进入方案设计前，先明确并校验目标用户（target user）和业务成果指标（business outcome）（若为用户未明说的推断，标 🔶 假设）。
- 按风险高低挑出 2–3 个最关键的假设优先验证。
- 优先选择最快、成本最低的实验，在承诺大规模研发投入前先拿到证据。

## 交付物

- 探索与验证计划（Discovery plan）
- 按风险排序的关键假设清单
- 验证实验待办列表（实验 backlog）

## 后续建议

- 对已验证的最优方案，运行 `/pm-write-prd` 进入 PRD 撰写。
- 当验证后仍有多条方案路线并存时，运行 `/pm-prioritize` 做取舍排序。

---

> 改编自 Product-Manager-Skills 的 discover 流程（Dean Peters，CC BY-NC-SA 4.0），针对 DeepSeek Harness 的技能加载与连续编排方式做了适配。
