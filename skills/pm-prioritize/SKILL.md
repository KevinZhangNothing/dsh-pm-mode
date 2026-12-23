---
name: pm-prioritize
description: 结合商业回报与战略约束排定需求优先级：选定评分框架、对候选清单逐项打分排序，并按适用情况纳入功能 ROI、获客渠道与定价维度，给出带明确取舍的排序主表，适合候选需求太多、多方抢资源、不知道先做哪个时。 Select what to work on next using the right prioritization method for your context.
metadata:
  source: deanpeters/Product-Manager-Skills
  license: CC-BY-NC-SA-4.0
  tier: user-entry
  type: orchestrated-workflow
  sourceCommand: commands/prioritize.md
  uses:
  - prioritization-advisor
  - feature-investment-advisor
  - acquisition-channel-advisor
  - finance-based-pricing-advisor
  - recommendation-canvas
  outputs:
  - 排好序的优先级清单
  - 决策依据与打分逻辑
  - 显式取舍（trade-offs）与后续行动项
---

# 优先级与投资决策流程（原 /prioritize）

用结合你当前处境的优先级框架与商业回报测算来决定“接下来做什么、不做什么”，而不是用感觉吵架。

## 适用场景与调用示例

- 斜杠调用：`/pm-prioritize <候选需求清单、约束条件和决策背景>`
- 自然语言示例：“我们有 8 个候选需求（客户分级标签、工单自动分派、移动端离线打卡等），研发只有 4 个人，帮我排一下下个季度先做哪三个”

## 输入与开场方式

- **建议输入：** "<候选需求清单、约束条件和决策背景>"。
- **Default entry mode:** Guided（默认文本对话推进；首轮一句话告知本流程将问最多 1–2 轮关键缺口后连续交付，用户可随时说“直接出草稿”跳过提问，或说“每步等我确认”改为分步确认）。
- 参数与上下文获取：DSH 在用户输入 /pm-prioritize 某段要求 时，把这条原始用户消息完整保留，并在其后追加 <skill_content> 技能正文（中间可能夹一条技能目录系统消息）。因此本流程的参数就在**该条用户消息里 /pm-prioritize 后面的文字**以及你紧邻收到的其他用户消息/粘贴材料中，**不存在额外的参数变量行**。先消化这些已给信息，绝不重问主题。
- 缺口收集：若信息不足以推进且用户没有要求直接出草稿，**最多用 1–2 轮**在聊天正文用编号选项集中问清最影响方向的关键边界（支持回复 1、1,3，默认**不调用** ask_user_question 阻塞卡片），随后进入无停顿连续执行。

## 执行工作流

> **串联与覆盖规则（优先级高于子技能的一切交互/确认条款，包括其 If there is a conflict, follow this file's workflow logic 条款）**：你是一个连续编排的主流程，而不是依次开 4–5 场独立工作坊。执行下面各步骤时，子技能仅以**方法参考（non-interactive reference）**身份提供框架结构、模板字段、维度口径与自检标准：
> - **不执行**子技能的 Step 0 背景收集表单、Question 1..N / up to N adaptive questions 追问序列、Decision Point 分支停顿、Before moving on 对外确认、workshop-facilitation 的成稿前确认，也不重新询问开场模式或重问已知背景。
> - **不替子技能重跑其内嵌子技能编排**：若子技能内部 Phase 又要求加载本流程其他步骤已经做过的技能，直接复用本流程已产出的成果（本会话上下文里已有某技能的完整 <skill_content> 时，绝不重复调用 skill 工具加载同名技能）。
> - 每一步产出的结论直接作为下一步输入。全部步骤完成后，**一次性交付下方全部交付物**，并在末尾统一附上检查点核对结果与待确认的 🔵 清单（仅当用户明确要求“每一步都停下来让我确认”时才分步停顿）。

1. 用 skill 工具加载 `prioritization-advisor` **仅用于选定合适的优先级框架与评分维度权重**（如 RICE、ICE、价值/工作量矩阵，采用其维度口径而不输出它的“框架推荐报告”，也不执行其 Question 1–4 提问）。紧接着**由你直接把选定的框架应用到用户给出的候选清单上**，逐项估算各维度得分与综合得分，形成按分数从高到低排列的初版排序（缺数据的维度给出合理估计值并标注 🔶 估计口径）。
2. 用 skill 工具加载 `feature-investment-advisor` **仅提取收入影响、成本结构、ROI 与战略契合度的评估维度**（不执行其 Step 0 收集表单），校准候选清单中涉及功能投入项的得分与排序理由。
3. 若候选事项涉及增长获客或渠道投入，用 skill 工具加载 `acquisition-channel-advisor` 提取获客渠道单位经济与客户质量维度并纳入相关项的评分；若候选清单与获客渠道无关，用一句话说明后跳过本步。
4. 若候选事项涉及定价或商业化调整，用 skill 工具加载 `finance-based-pricing-advisor` 提取 ARPU、转化、流失与回收期影响维度并纳入评分；若不涉及定价，用一句话说明后跳过本步。
5. 汇总并生成**核心交付主表「排好序的优先级清单」**（Markdown 表格，列：排名、候选项、各维度得分、综合/加权总分、置信度、一句话排序理由），紧接主表给出决策依据与打分逻辑说明、未排前项的显式取舍原因和后续行动项。另外，**仅当排名第 1（或争议最大的头部项）属于需要向决策者汇报 go/no-go 的 AI 产品创意时**，才用 skill 工具加载 `recommendation-canvas` 在主表之后附一张针对该单项的决策画布论证；不属于该情形时**不加载 `recommendation-canvas`**，直接交付排序主表。

## 检查点（交付前逐项核对）

- 区分可逆决策（reversible，小步快跑试）与不可逆决策（irreversible，需充分论证再押注）。
- 找出一旦证伪就会颠覆当前排序的关键假设（标 🔶 假设）。
- 为每一项优先级结论标注置信度（高/中/低）及理由，并保证最终交付里一定有一张从第 1 名排到末尾的完整排序表。

## 交付物

- 排好序的优先级清单
- 决策依据与打分逻辑
- 显式取舍（trade-offs）与后续行动项

## 后续建议

- 对排名第一但风险很高的投入，先运行 `/pm-discover` 做低成本验证。
- 对已确认批准的优先事项，运行 `/pm-plan-roadmap` 排入路线图。

---

> 改编自 Product-Manager-Skills 的 prioritize 流程（Dean Peters，CC BY-NC-SA 4.0），针对 DeepSeek Harness 的技能加载与连续编排方式做了适配。
