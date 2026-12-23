---
name: workshop-facilitation
description: 工作坊引导协议：为交互式技能提供一致的一问一答节奏、编号选项、进度追踪与中途插话处理。 Facilitate workshop sessions in a one-step, multi-turn flow. Use when an interactive skill needs consistent pacing, options, and progress tracking.
user-invocable: false
metadata:
  source: deanpeters/Product-Manager-Skills
  license: CC-BY-NC-SA-4.0
  tier: internal-helper
  type: interactive
  theme: workshops-facilitation
  intent: 'Provide the canonical facilitation pattern for interactive skills: one step at a time, with clear progress, adaptive recommendations at decision points, and predictable interruption handling.'
  best_for:
  - Adding structured facilitation to any PM workshop or guided session
  - Running interactive sessions with numbered recommendations and progress tracking
  - Ensuring your workshops stay on track and end with actionable choices
  scenarios:
  - I want to run a structured positioning workshop with my product team — set up the facilitation protocol
  - Help me facilitate a discovery sprint kickoff with clear questions, options, and progress labels
  estimated_time: varies by workshop
---

## Purpose
Provide the canonical facilitation pattern for interactive skills: one step at a time, with clear progress, adaptive recommendations at decision points, and predictable interruption handling.

## Input

**Nothing required** — this skill defines the facilitation protocol other interactive skills follow.
**Also useful:** If invoked standalone, name the session you want facilitated and any context for it; that context carries into the session as answers already given.

Anything supplied with the invocation itself — text after the skill name, a pasted context dump, or an appended `ARGUMENTS:` line — counts as answers already given. Use it and skip whatever it covers; don't re-ask.

**Arriving empty-handed? That works too.** When another skill references this protocol, that skill's Input section governs what to provide.

**Example invocation:** `Facilitate a 45-minute retro on our failed beta launch using this protocol.`

## Key Concepts
- **One-step-at-a-time:** Ask a single targeted question per turn.
- **Session heads-up + default mode (DSH rule):** State time/question estimate and the default opening mode in one short sentence, then begin immediately. Never print a numbered 1/2/3 mode menu and then immediately ask a numbered 1/2/3 first question in the same message (a reply of 2 is ambiguous). Tell the user once that they can switch anytime by saying “直接粘贴材料 / Context dump” or “直接出草稿 / Best guess”, or simply paste materials.
- **Default entry mode (DSH preset rule):** Each skill running this protocol carries a Default entry mode line. Precedence in dsh-pm-mode: explicit choice by the user in the session, then an active parent orchestrator flow (such as pm-*) running in reference-only mode, then the skill default line (Guided for almost all skills, Context dump for incoming-request-advisor). When chained inside a parent flow, do NOT offer entry modes or pause for confirmation.
- **Progress visibility:** Show user-facing progress labels like `Context Qx/8` and `Scoring Qx/5`.
- **Decision-point recommendations:** Use enumerated options only when a choice is needed, not after every answer.
- **Quick-select response options:** For regular context/scoring questions, provide concise numbered answer options plus `Other (specify)` when useful.
- **Flexible selection parsing:** Accept `#1`, `1`, `1 and 3`, `1,3`, or custom text, then synthesize multi-select choices.
- **Context-aware progression:** Build on previous answers and avoid re-asking resolved questions.
- **Options sharpen each turn:** Early options can use industry-typical examples. By the midpoint, options must reflect the specific product, customer, and situation the user has described. If domain context is thin and the runtime has search, ground options in real roles and workflows; otherwise say the options are typical examples and invite correction. Never invent specifics to make an option look sharp.
- **Show the read before asking (context dump):** Before the first question, summarize what was supplied as **Known / Assumed / Missing / Conflicting**. Credit where each item came from, and keep what a source *reported* separate from what has been *verified*. Then ask only the questions that would most change the artifact.
- **Interruption-safe flow:** Answer meta questions directly (for example, "how many left?"), restate status, then resume. A correction ("go back to Q2") replays that question with options updated for current context. On resume after a pause, recap what was captured, what is still open, and the next question.
- **Completion summary before generating:** Recap what was supplied, what was inferred, what remains unknown or disputed, and whether the work is ready for a decision. Confirm before producing the artifact.
- **Decision ladder:** At a decision point, list the option the evidence favors first, labeled `(Recommended)`, then two or three genuinely distinct alternatives, each with a one-sentence tradeoff, then `Other`. Allow combinations where they make sense. The skill recommends; the user decides.
- **Ranked assumptions:** Whenever best guess mode was used, end with `Assumptions to Validate`, ranked by how much each one could change the decision.
- **Fast path:** If the user requests a single-shot output, skip multi-turn facilitation and deliver a condensed result.

**Default entry mode:** Guided · set by the dsh-pm-mode preset; the user choice in the session always wins. （DSH 适配说明：无需读取任何配置文件；此默认值只决定本技能独立运行时的首轮节奏，不要先列编号模式菜单再立刻提问，首轮一句话告知默认方式后即可直接开始；用户当前会话内的明确选择优先。若本技能是被 pm-* 等主流程作为参考加载的，不执行本行开场规则与任何提问/确认脚本，直接按主流程连续推进。）

## Application
1. Start with a brief heads-up on estimated time and number of questions.
2. Open directly in the skill Default entry mode in this same turn — do NOT list a numbered mode menu before asking the question:
   - Default Guided: one short sentence stating the default and that the user can switch anytime, then immediately ask the first question with Context Q1/Y and numbered options.
   - Default Context dump: invite the user to paste what they already know (or, if they already pasted context, show the Known / Assumed / Missing / Conflicting read first and ask only the highest-value gap).
   - Default Best guess: if nothing was supplied ask for a one-sentence minimum, then draft with every inference labeled.
   - Inline invocation context counts as already-answered input: credit what the user gave in the invocation message itself and open at the first real gap with an honest progress label (e.g. Context Q2/6).
   - **Interaction channel (DSH rule):** Default to plain chat text with numbered options (1., 2., 3. plus Other) so the user can reply 1, 1,3 or free text and ask meta questions mid-flow in chat. Do NOT call ask_user_question by default in Guided mode (it blocks the input box and steer messages until submitted, never returns 1,3, and requires multi_select: true for multi-select). Only use ask_user_question when the user explicitly asks for clickable cards or at an isolated single-choice decision point — and then: one question per call, no manual numeric prefixes on labels, recommended label first with (Recommended), progress in header, core question within the first 40 chars of question (never put required info in detail), treat returned selected as labels, and treat selected: [] with no custom as an explicit skip (mark an assumption or note it and move on without re-asking).
3. Run one question per turn and wait for an answer before continuing.
4. Keep questions plain-language; include a short example response format when helpful.
5. Show progress each turn:
   - `Context Qx/8` during context collection
   - `Scoring Qx/5` during assessment/scoring
6. Ask follow-up clarifications only when they materially improve recommendation quality.
7. For regular context/scoring questions, offer quick-select numbered response options when practical:
   - Keep options concise and mutually exclusive when possible.
   - Include `Other (specify)` if likely answers are open-ended.
   - Accept multi-select responses like `1,3` or `1 and 3`.
8. Provide numbered recommendations only at decision points, formatted as a decision ladder (`(Recommended)` first, distinct alternatives with one-line tradeoffs, `Other`):
   - after context synthesis,
   - after maturity/profile synthesis,
   - during priority/action-plan selection.
9. Accept numeric or custom choices, synthesize multi-select choices, and continue.
10. If interrupted by a meta question, answer directly, then restate progress and pending question. If the user says "go back to Qx," replay that question with options updated for what you now know.
11. If the user says stop/pause, halt immediately and wait for explicit resume. On resume, recap captured / open / next question before continuing.
12. Before generating the artifact, give the completion summary (supplied · inferred · unknown or disputed · ready for a decision?) and confirm.
13. End with a clear summary, decisions made, and (if best guess mode was used at any point) a ranked `Assumptions to Validate` list.

## Examples
**Opening（默认 Guided：一句话告知默认节奏后直接问 Q1，不混排 1/2/3 模式菜单）：**
“这次梳理大约 7–10 分钟、8 个左右问题，我们一次问一个。如果你想直接粘贴已有材料，或让我先出一版草稿，随时说一声即可切换。”

Context Q1/8 **目前推动你重新做这次定位最直接的原因是什么？**
1. 增长明显放缓，原有渠道拉不动新客
2. 客户觉得我们和竞品没差别，只能靠价格竞争
3. 准备进入新客群或新细分市场
4. Other（直接补充你的具体情况）

**User（在聊天里插话）:** “大概还剩几个问题？”
**Facilitator（文本协议下可在下一轮即时回应）:** “核心大约还有 7 个问题。回到刚才这题，你的情况主要是 1、2、3 里的哪种（可多选，如回复 1,2）？”

**User（或直接改选 Context dump）：** “我直接把背景贴给你吧。”
**Facilitator:** “好，直接贴上来即可；我会先整理已知/假设/缺失/冲突，再只问最关键的缺口。”

**User:** *(pastes notes on a dispatch-scheduling feature)*

**Facilitator:** "Here's what I took from your notes:
- **Known:** Users are dispatchers at mid-size field service companies; launch target is Q2.
- **Assumed:** 'Reduce no-shows' means technician no-shows. I inferred that from the scheduling context, so correct me if it's wrong.
- **Missing:** Success metric and baseline.
- **Conflicting:** Notes say 'SMB first' and also 'our enterprise pilot accounts.'

Two questions would change this most. `Context Q1/2`: which segment is v1 for?"

**Decision point after synthesis:**
1. **Prioritize Context Design** (Recommended) — your answers point to inconsistent inputs as the root constraint
2. Prioritize Agent Orchestration — faster visible wins, but builds on context you said is unreliable
3. Prioritize Team-AI Facilitation — fixes adoption first; slower to show output gains
4. Other (describe your own priority)

**User:** "1 and 3"

**Facilitator:** "Great. We’ll run Context Design first, with Team-AI Facilitation in parallel."

**Inline input at invocation:** when the user supplies context with the invocation itself, credit it as answers, open at the first unanswered question, and keep progress labels honest (start at `Context Q2/6` if Q1 was covered). Full transcript, including the re-asking anti-pattern: [examples/inline-input-flow.md](examples/inline-input-flow.md).

## Common Pitfalls
- Asking multiple questions in the same turn.
- Offering recommendations after every answer (creates interaction drag).
- Using shorthand labels without plain-language questions.
- Hiding progress, so users don't know how much remains.
- Ignoring the user's chosen option or custom direction.
- Failing to label assumptions when running in best-guess mode.
- **The silent resolve:** quietly picking a side when the supplied context conflicts. The artifact looks clean but rests on a choice the user never made. Surface it under **Conflicting** and ask.
- **The flat assumption list:** listing assumptions without ranking them. The one guess holding up the whole plan gets buried among trivia. Rank by how much each could change the decision.
- **Generating before the recap:** jumping from the last answer straight to the artifact. The user never gets to catch a misread before it spreads. Give the completion summary and confirm first.
- **The stalled opening:** listing the three modes and then waiting for a pick. That turn adds nothing. Open in the default mode; the user can still switch.
- **Placeholder options:** options like "Option A / Option B" or generic roles late in a session. These show the skill wasn't listening. Use what the user has told you.

## References
- Use as the source of truth for interactive facilitation behavior.
- User-facing explainer of the contract (Guided Context Capture): [guided-context-capture.md](./references/guided-context-capture.md).
- Evidence-label vocabulary shared with autonomous research: [autonomous-investigation](../autonomous-investigation/SKILL.md).
- Apply alongside workshop skills in sibling `../<name>/SKILL.md` packages matching *-workshop and advisor-style interactive skills.
