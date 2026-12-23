---
name: pm-plan-roadmap
description: 把战略和已验证的机会转成排好节奏的产品路线图：明确战略取舍、Epic 假设、候选项打分排序与发布切片，适合需要制定季度或半年路线图、向上汇报路线图或把 backlog 组织成可执行节奏时。 Turn strategy and validated opportunities into a sequenced roadmap with clear tradeoffs.
metadata:
  source: deanpeters/Product-Manager-Skills
  license: CC-BY-NC-SA-4.0
  tier: user-entry
  type: orchestrated-workflow
  sourceCommand: commands/plan-roadmap.md
  uses:
  - roadmap-planning
  - epic-hypothesis
  - prioritization-advisor
  - user-story-mapping
  - epic-breakdown-advisor
  outputs:
  - 优先级明确的产品路线图
  - 核心 Epic 假设清单
  - 版本切片方案与排序理由
---

# 产品路线图规划流程（原 /plan-roadmap）

产出一份既体现战略意图、又考虑交付风险与现实节奏的路线图，避免变成按日期堆砌功能的愿望清单。

## 适用场景与调用示例

- 斜杠调用：`/pm-plan-roadmap <时间跨度、目标与候选项目，例如：Q3–Q4 企业报表与权限体系建设>`
- 自然语言示例：“帮我排一份 Q3–Q4 的路线图，方向是企业报表体系和权限体系升级，团队 6 个研发，得先出汇报版”

## 输入与开场方式

- **建议输入：** "<时间跨度、目标与候选项目，例如：Q3–Q4 企业报表与权限体系建设>"。
- **Default entry mode:** Guided（默认文本对话推进；首轮一句话告知本流程将问最多 1–2 轮关键缺口后连续交付，用户可随时说“直接出草稿”跳过提问，或说“每步等我确认”改为分步确认）。
- 参数与上下文获取：DSH 在用户输入 /pm-plan-roadmap 某段要求 时，把这条原始用户消息完整保留，并在其后追加 <skill_content> 技能正文（中间可能夹一条技能目录系统消息）。因此本流程的参数就在**该条用户消息里 /pm-plan-roadmap 后面的文字**以及你紧邻收到的其他用户消息/粘贴材料中，**不存在额外的参数变量行**。先消化这些已给信息，绝不重问主题。
- 缺口收集：若信息不足以推进且用户没有要求直接出草稿，**最多用 1–2 轮**在聊天正文用编号选项集中问清最影响方向的关键边界（支持回复 1、1,3，默认**不调用** ask_user_question 阻塞卡片），随后进入无停顿连续执行。

## 执行工作流

> **串联与覆盖规则（优先级高于子技能的一切交互/确认条款，包括其 If there is a conflict, follow this file's workflow logic 条款）**：你是一个连续编排的主流程，而不是依次开 4–5 场独立工作坊。执行下面各步骤时，子技能仅以**方法参考（non-interactive reference）**身份提供框架结构、模板字段、维度口径与自检标准：
> - **不执行**子技能的 Step 0 背景收集表单、Question 1..N / up to N adaptive questions 追问序列、Decision Point 分支停顿、Before moving on 对外确认、workshop-facilitation 的成稿前确认，也不重新询问开场模式或重问已知背景。
> - **不替子技能重跑其内嵌子技能编排**：若子技能内部 Phase 又要求加载本流程其他步骤已经做过的技能，直接复用本流程已产出的成果（本会话上下文里已有某技能的完整 <skill_content> 时，绝不重复调用 skill 工具加载同名技能）。
> - 每一步产出的结论直接作为下一步输入。全部步骤完成后，**一次性交付下方全部交付物**，并在末尾统一附上检查点核对结果与待确认的 🔵 清单（仅当用户明确要求“每一步都停下来让我确认”时才分步停顿）。

1. 用 skill 工具加载 `roadmap-planning`（仅取其路线图分层结构、成果导向原则与对齐维度，不运行其内部交互提问流程），搭建路线图整体上下文、业务成果指标与对齐逻辑。
2. 用 skill 工具加载 `epic-hypothesis`（仅取其 Epic 假设句式与要素），把路线图上的关键项目转化为“目标用户 + 预期成果 + 验证方式”的 Epic 假设清单。
3. 用 skill 工具加载 `prioritization-advisor` **仅用于选定匹配的优先级评分框架与维度口径**（不输出框架建议书、不执行其提问序列），随后**立即用该框架对本批路线候选项逐项打分排序**，给出按综合得分从高到低排列的排序表（含置信度与估计口径），作为下一步切片的先后依据。
4. 用 skill 工具加载 `user-story-mapping`（仅取其用户活动主干与 Now/Next/Later 切片结构），结合上一步的排序表和用户故事流划分 Now / Next / Later 成果切片与发布节奏（保证高优先级且有前置依赖关系的事项排在合适位置，并解释差异）。
5. 对体量过大、跨越多个版本的 Epic，用 skill 工具加载 `epic-breakdown-advisor`（仅取其拆分模式与粒度标准）做拆分，确保每个 Now 切片都有可独立交付的用户价值，并更新最终版本切片表。

## 检查点（交付前逐项核对）

- 路线图上的每一项都必须能追溯到明确的业务或用户成果指标，而不是孤立的 feature。
- 公开说清楚“为什么不优先做某些需求”（非目标与延后理由）。
- 标出跨团队依赖关系与排序风险（例如基础设施前置项、合规窗口期）。

## 交付物

- 优先级明确的产品路线图
- 核心 Epic 假设清单
- 版本切片方案与排序理由

## 后续建议

- 为排最前的版本切片运行 `/pm-write-prd`。
- 对不确定性仍很高的战略方向，先运行 `/pm-discover` 补探索。

---

> 改编自 Product-Manager-Skills 的 plan-roadmap 流程（Dean Peters，CC BY-NC-SA 4.0），针对 DeepSeek Harness 的技能加载与连续编排方式做了适配。
