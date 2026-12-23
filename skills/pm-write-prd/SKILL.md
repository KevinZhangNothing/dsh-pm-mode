---
name: pm-write-prd
description: 从问题到研发就绪：串联问题定义、用户画像、完整 PRD、用户故事与验收标准拆分，直接产出结构完整、可评审的 PRD 文档，适合需求方向已初步明确、需要写需求规格文档或准备研发评审时。 Create a decision-ready PRD by chaining problem framing, requirements definition, and story scaffolding.
metadata:
  source: deanpeters/Product-Manager-Skills
  license: CC-BY-NC-SA-4.0
  tier: user-entry
  type: orchestrated-workflow
  sourceCommand: commands/write-prd.md
  uses:
  - problem-statement
  - proto-persona
  - prd-development
  - user-story
  - user-story-splitting
  outputs:
  - 结构化 PRD 文档
  - 核心用户画像与需求边界
  - 可直接进入研发排期的用户故事与验收标准初稿
---

# PRD 撰写全流程（原 /write-prd）

把问题陈述、用户画像、正式 PRD 和用户故事串成一条流水线，产出一份从战略逻辑到研发执行都不脱节的需求文档。

## 适用场景与调用示例

- 斜杠调用：`/pm-write-prd <功能、项目或产品变更，例如：客服团队共享收件箱重构以提升分拣效率>`
- 自然语言示例：“帮我写一份客服团队共享收件箱重构的 PRD，核心目标是提升工单分拣效率”

## 输入与开场方式

- **建议输入：** "<功能、项目或产品变更，例如：客服团队共享收件箱重构以提升分拣效率>"。
- **Default entry mode:** Guided（默认文本对话推进；首轮一句话告知本流程将问最多 1–2 轮关键缺口后连续交付，用户可随时说“直接出草稿”跳过提问，或说“每步等我确认”改为分步确认）。
- 参数与上下文获取：DSH 在用户输入 /pm-write-prd 某段要求 时，把这条原始用户消息完整保留，并在其后追加 <skill_content> 技能正文（中间可能夹一条技能目录系统消息）。因此本流程的参数就在**该条用户消息里 /pm-write-prd 后面的文字**以及你紧邻收到的其他用户消息/粘贴材料中，**不存在额外的参数变量行**。先消化这些已给信息，绝不重问主题。
- 缺口收集：若信息不足以推进且用户没有要求直接出草稿，**最多用 1–2 轮**在聊天正文用编号选项集中问清最影响方向的关键边界（支持回复 1、1,3，默认**不调用** ask_user_question 阻塞卡片），随后进入无停顿连续执行。

## 执行工作流

> **串联与覆盖规则（优先级高于子技能的一切交互/确认条款，包括其 If there is a conflict, follow this file's workflow logic 条款）**：你是一个连续编排的主流程，而不是依次开 4–5 场独立工作坊。执行下面各步骤时，子技能仅以**方法参考（non-interactive reference）**身份提供框架结构、模板字段、维度口径与自检标准：
> - **不执行**子技能的 Step 0 背景收集表单、Question 1..N / up to N adaptive questions 追问序列、Decision Point 分支停顿、Before moving on 对外确认、workshop-facilitation 的成稿前确认，也不重新询问开场模式或重问已知背景。
> - **不替子技能重跑其内嵌子技能编排**：若子技能内部 Phase 又要求加载本流程其他步骤已经做过的技能，直接复用本流程已产出的成果（本会话上下文里已有某技能的完整 <skill_content> 时，绝不重复调用 skill 工具加载同名技能）。
> - 每一步产出的结论直接作为下一步输入。全部步骤完成后，**一次性交付下方全部交付物**，并在末尾统一附上检查点核对结果与待确认的 🔵 清单（仅当用户明确要求“每一步都停下来让我确认”时才分步停顿）。

1. 用 skill 工具加载 `problem-statement`（仅取其问题陈述句式与要素清单），明确用户是谁、被什么阻碍、为什么重要以及现状体验，形成一页问题定义。
2. 用 skill 工具加载 `proto-persona`（仅取其画像维度字段），基于已知信息对齐 1 个核心目标用户画像、角色特征与核心诉求（推断处标 🔶 假设），不重新访谈用户。
3. 用 skill 工具加载 `prd-development` 并读取其 `template.md`（若需原文模板细节可用文件工具按 Base directory 读取，路径见 skill_resources），**只取标准 PRD 章节结构与各节自检要求**：把第 1、2 步已产出的问题定义与核心画像直接填入对应章节，补齐其余章节草稿（背景目标、方案概述、功能需求、非目标、成功指标、依赖与风险等）；**不要重跑 `prd-development` 内部列出的其他子技能 Phase**（问题陈述与画像直接用第 1、2 步成果；Epic/故事部分搭好结构，留待第 4、5 步统一填入）。
4. 用 skill 工具加载 `user-story`（仅取其用户故事句式与 Gherkin 验收标准格式规范），为核心功能需求撰写 Mike Cohn 格式用户故事与 Given/When/Then 验收标准，并回填到 PRD 的故事/需求章节中。
5. 用 skill 工具加载 `user-story-splitting`（仅取其故事拆分模式清单），把体量过大的故事或 Epic 按独立可交付价值拆成适合研发排期的小故事，更新进最终 PRD。

## 检查点（交付前逐项核对）

- 写功能需求前先校验范围边界：明确写了什么、更明确了**不做什么**（non-goals）。
- 成功标准必须可衡量，并绑定到具体的业务或用户成果指标，不写“提升体验”这类无法验证的话。
- 在风险部分至少指出一个常见反模式（anti-pattern）或失败诱因。
- 所有信息缺口必须原地标注：🔶 **Assumption**（合理但未经验证的假设）或 🔵 **Open Question**（需要通过调研回答的问题）。
- 完成每个 PRD 章节后，对照 `prd-development` 模板中该节自带的 “Before moving on” 跨章节检查提示做内化自检，不把模板里的引导语或确认提示抛给用户。
- 全文完成后，补上 **自我评估（Self-Assessment）**：最扎实的一节、最薄弱的一节、最需优先验证的 Top 假设，以及建议的下一步动作。

## 交付物

- 结构化 PRD 文档
- 核心用户画像与需求边界
- 可直接进入研发排期的用户故事与验收标准初稿

## 后续建议

- 用 `/pm-plan-roadmap` 安排交付节奏与版本切片。
- 如果需求范围超出当前团队产能，用 `/pm-prioritize` 做砍项与排序。

---

> 改编自 Product-Manager-Skills 的 write-prd 流程（Dean Peters，CC BY-NC-SA 4.0），针对 DeepSeek Harness 的技能加载与连续编排方式做了适配。
