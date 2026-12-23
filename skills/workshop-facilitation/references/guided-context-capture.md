# Guided Context Capture（引导式上下文采集 — DSH 用户说明）

> 改编自 Dean Peters / Product-Manager-Skills 的 docs/guided-context-capture.md（CC BY-NC-SA 4.0），已按 DeepSeek Harness「产品经理模式」预设的运行方式调整（去除原仓库配置文件与维护脚本内容）。

Guided Context Capture is how interactive skills gather context and hand the decision back to you. You can show up with a complete brief, a messy paste, or nothing at all, and the skill meets you where you are: it never asks you for something you already gave it, and it never presents a guess as a fact.

协议的执行规则以 [workshop-facilitation/SKILL.md](../SKILL.md) 为准，本页向 PM 用户解释这套规则为什么这样设计、用起来是什么体验。

## Why It Exists

A product manager should not need a perfect brief before getting useful help, nor be pushed through a questionnaire when the answer is already in a pasted doc or earlier artifact. Most AI-assisted workflows fail one of two ways: **the interrogation** (ten questions dumped at once, half already answered) and **the confident fabrication** (silently filling gaps and presenting guesses as facts).

Guided Context Capture keeps incomplete context usable without letting hidden assumptions pass as evidence, and helps you see which parts of your thinking are supported, inferred, or still open.

## How It Behaves in PM Mode（在 PM 预设中的三种工作节奏）

| 模式 | 适合什么时候 | 你会看到什么 |
|---|---|---|
| **Guided（默认，多数工作坊）** | 想一步步把问题想清楚、顺便学习方法论 | 首轮一句话告知问题量后直接问第一题；聊天正文显示进度标签 Context Qx/Y、一个问题、编号选项（支持回 1、1,3），中途可随时插话问“还剩几个”或要求回到上一题 |
| **Context dump（incoming-request-advisor 默认）** | 手头已有会议纪要、聊天记录、截图或文档，想直接让它消化 | 先给出 **已知 / 假设 / 缺失 / 冲突**（Known / Assumed / Missing / Conflicting）摘要，区分原始材料陈述与推断，然后只问最改变结论的少量缺口；材料足够就直接出结果 |
| **Best guess（随时一句话切换）** | 赶时间先要一版草稿看结构 | 立即给出完整草稿，推断处用 🔶 **假设** 标注、未确认事项用 🔵 **待确认** 标注，末尾给出按影响大小排序的 Assumptions to Validate |

**开场不会给你两套数字选**：预设不会在同一个开场消息里先列 1/2/3 模式菜单、再马上列 1/2/3 问题选项。默认直接开始，你想换方式时直接用中文说一句（如“我直接贴材料”“先出草稿”）即可。

**默认用文本对话而非弹窗卡片**：Guided 默认在聊天正文输出编号选项，这样你能随时插话讨论、回复组合编号或暂停继续。如果你明确要求“给我弹窗/卡片点选”，才会调用 ask_user_question 卡片；卡片弹出期间你的输入框消息要等卡片关闭后才被看到，卡片上点“跳过”表示你主动跳过本题（会标为假设或待确认并继续）。

## Context Dump 摘要示例

> **我从你的材料里读到的：**
> - **已知（Known）**：目标用户是中型现场服务公司的调度员（来自你的笔记）；计划 Q2 上线（来自你的笔记）。
> - **假设（Assumed）**：“减少未到场”指的是技师未到场而非客户未到场——这是我的推断，若不对请纠正。🔶
> - **缺失（Missing）**：成功指标与当前基线；范围由谁拍板。🔵
> - **冲突（Conflicting）**：笔记里同时写了“先做 SMB”和“我们的企业试点客户”。v1 先做哪一类？🔵

## Default Entry Mode 与优先级（DSH 规则）

本预设**不使用**任何外部 YAML 配置文件。每个技能正文里的那一行 Default entry mode 就是它独立运行时的默认开场方式：

- 绝大多数技能默认为 **Guided**；incoming-request-advisor 默认为 **Context dump**（因为你贴进来的那条消息本身就是上下文，若空参调用它会直接请你贴消息，而不是先问抽象问题）。
- **优先级从高到低**：你在当前会话里的明确选择（如“别问了直接写”） › 正在运行的 pm-* 主流程（连续推进、不中途确认） › 该技能自己的 Default entry mode 行 › Guided。
- 在 pm-* 等主流程中被加载的子技能只提供框架与模板参考，不会单独再开一场引导工作坊。

## Grounding Options When Domain Context Is Thin

When the runtime has web search and domain context is thin, options should reflect real roles, products, and workflows grounded in search rather than invented specifics. When search is unavailable or domain context is insufficient, say clearly that options are typical examples and invite correction.

Worked inline-input transcript: [inline-input-flow.md](../examples/inline-input-flow.md)。