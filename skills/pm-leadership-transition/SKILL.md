---
name: pm-leadership-transition
description: PM 晋升总监或 VP/CPO 的角色转型辅导：高度与视野诊断、岗位胜任差距与 30-60-90 天落地计划，适合准备晋升答辩、刚升管理岗或想从执行型 PM 转向产品战略与组织管理时。 Guide PM to Director to VP/CPO transition planning with role-fit diagnostics and onboarding guidance.
metadata:
  source: deanpeters/Product-Manager-Skills
  license: CC-BY-NC-SA-4.0
  tier: user-entry
  type: orchestrated-workflow
  sourceCommand: commands/leadership-transition.md
  uses:
  - altitude-horizon-framework
  - director-readiness-advisor
  - vp-cpo-readiness-advisor
  - executive-onboarding-playbook
  outputs:
  - 转型处境诊断报告
  - 岗位胜任准备计划（Role-readiness plan）
  - 前 30-60-90 天领导力行动清单
---

# 产品领导力跃迁辅导流程（原 /leadership-transition）

帮你完成从“把需求做好”到“定方向、带团队、对业务结果负责”的视角切换，既有诊断也有上任后的实战动作。

## 适用场景与调用示例

- 斜杠调用：`/pm-leadership-transition <当前岗位、目标岗位与转型处境>`
- 自然语言示例：“我刚从高级 PM 被提拔为产品总监，团队 8 个人，有点不知道该怎么从亲自写方案切换到带团队，帮我做个转型准备计划”

## 输入与开场方式

- **建议输入：** "<当前岗位、目标岗位与转型处境>"。
- **Default entry mode:** Guided（默认文本对话推进；首轮一句话告知本流程将问最多 1–2 轮关键缺口后连续交付，用户可随时说“直接出草稿”跳过提问，或说“每步等我确认”改为分步确认）。
- 参数与上下文获取：DSH 在用户输入 /pm-leadership-transition 某段要求 时，把这条原始用户消息完整保留，并在其后追加 <skill_content> 技能正文（中间可能夹一条技能目录系统消息）。因此本流程的参数就在**该条用户消息里 /pm-leadership-transition 后面的文字**以及你紧邻收到的其他用户消息/粘贴材料中，**不存在额外的参数变量行**。先消化这些已给信息，绝不重问主题。
- 缺口收集：若信息不足以推进且用户没有要求直接出草稿，**最多用 1–2 轮**在聊天正文用编号选项集中问清最影响方向的关键边界（支持回复 1、1,3，默认**不调用** ask_user_question 阻塞卡片），随后进入无停顿连续执行。

## 执行工作流

> **串联与覆盖规则（优先级高于子技能的一切交互/确认条款，包括其 If there is a conflict, follow this file's workflow logic 条款）**：你是一个连续编排的主流程，而不是依次开 4–5 场独立工作坊。执行下面各步骤时，子技能仅以**方法参考（non-interactive reference）**身份提供框架结构、模板字段、维度口径与自检标准：
> - **不执行**子技能的 Step 0 背景收集表单、Question 1..N / up to N adaptive questions 追问序列、Decision Point 分支停顿、Before moving on 对外确认、workshop-facilitation 的成稿前确认，也不重新询问开场模式或重问已知背景。
> - **不替子技能重跑其内嵌子技能编排**：若子技能内部 Phase 又要求加载本流程其他步骤已经做过的技能，直接复用本流程已产出的成果（本会话上下文里已有某技能的完整 <skill_content> 时，绝不重复调用 skill 工具加载同名技能）。
> - 每一步产出的结论直接作为下一步输入。全部步骤完成后，**一次性交付下方全部交付物**，并在末尾统一附上检查点核对结果与待确认的 🔵 清单（仅当用户明确要求“每一步都停下来让我确认”时才分步停顿）。

1. 用 skill 工具加载 `altitude-horizon-framework`（仅取其高度与视野分级模型），锚定用户当前岗位与目标管理层级在职责范围（scope）与时间视野（horizon）上的差异。
2. 用 skill 工具加载 `director-readiness-advisor`（仅取其总监胜任力维度、差距诊断项与落地建议结构，不执行其自适应问答序列），诊断当前向总监（Director）转型的准备度与具体差距。
3. 若目标岗位是 VP / CPO 级高管（或用户明确目标在此），用 skill 工具加载 `vp-cpo-readiness-advisor` 并提取其高管准备度补充维度；若目标是 Director 及以下，一句话说明已按 Director 层级诊断、跳过本步高管专项。
4. 制定上任后前 30–60–90 天行动计划：**若目标为 Director（或 VP 以下）**，直接复用第 2 步已加载的 `director-readiness-advisor` 落地框架与第 1 步 `altitude-horizon-framework` 模型制定 30-60-90 天行动与观察里程碑（本分支不再加载新技能）；**仅当目标岗位为 VP / CPO（或用户明确要求高管级入职诊断）** 时，才用 skill 工具加载 `executive-onboarding-playbook` 并按其模板制定高管 30-60-90 天计划。

## 检查点（交付前逐项核对）

- 先找准转型摩擦真正发生在哪里：职责范围（scope）、时间视野（horizon）、组织系统（systems）还是个人叙事（narrative）。
- 与上级及关键干系人澄清决策权（decision rights）与绩效期望（未知项标 🔵 待确认，建议列入上任首周对齐动作）。
- 为前 30-60-90 天定义基于证据的里程碑（看到什么信号算站稳了），而不只是排满的会议和文档。

## 交付物

- 转型处境诊断报告
- 岗位胜任准备计划（Role-readiness plan）
- 前 30-60-90 天领导力行动清单

## 后续建议

- 建议每季度复跑一次本流程或 `/pm-skills-navigator` 做角色再校准（recalibration）。
- 如果上任后还需要同时重塑产品方向，搭配 `/pm-strategy` 使用。

---

> 改编自 Product-Manager-Skills 的 leadership-transition 流程（Dean Peters，CC BY-NC-SA 4.0），针对 DeepSeek Harness 的技能加载与连续编排方式做了适配。
