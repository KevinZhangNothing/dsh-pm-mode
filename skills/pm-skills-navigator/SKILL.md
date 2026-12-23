---
name: pm-skills-navigator
description: 产品经理方法总导航：当你不知道当前产品问题该用哪个技能、不知道从哪个阶段入手，或想把模糊处境理出下一步路线时使用。 Find the right PM skill for the situation on your desk. Use when you don't know where you are in the product lifecycle or which skill in this library to start with.
metadata:
  source: deanpeters/Product-Manager-Skills
  license: CC-BY-NC-SA-4.0
  tier: user-entry
  type: interactive
  theme: navigation
  intent: Guided triage from a situation to a route. Places the work on the product lifecycle by what is validated versus assumed, names the bundle and motion that fits, recommends one to three skills in order with a reason each, says plainly when the library has no skill for the need yet, and hands over a paste-ready first prompt.
  best_for:
  - Not knowing which of the library's skills fits the problem on your desk this week
  - Checking whether you are about to do a later-phase job (a PRD, a roadmap) before an earlier one is done
  - Learning how the library's skills fit together by lifecycle phase
  scenarios:
  - Leadership wants a feature and I can't tell if we should be framing, testing, or specifying it
  - I'm new to this library and want to know where to start for my product
  estimated_time: 5-10 min
---

# PM Skills Navigator

## Purpose

Get from "here's what's on my desk" to "here's the skill to open first, and why", in about five
minutes. The library has dozens of skills. Most PMs don't need a catalog; they need a place to
start and a sense of what comes next.

The navigator works by finding **where the work is in the product lifecycle**, because the most
common mistake in product work is doing a later job before an earlier one is finished: writing the
PRD for a problem nobody has validated, or prioritizing solutions before the outcome is named. The
phase tells you which skills are premature.

It recommends a route, not a mandate. Every skill it points to runs on its own.

## Input

**Works best with:** The situation on your desk, in a sentence or two: what's happening, and what
you're supposed to produce or decide.

**Also useful:** What you already know for sure versus what you're assuming, who's asking, and how
much time you have.

Anything supplied with the invocation itself (text after the skill name, a pasted context dump, or
an appended `ARGUMENTS:` line) counts as answers already given. Use it and skip whatever it covers;
don't re-ask.

**Arriving empty-handed? That works too.** The first question asks what's on your desk, and the rest
are answerable from what you already know. "I don't know" is a valid answer and becomes a labeled
assumption in the route.

**Example invocations:**
- `Our dispatchers don't use the route optimizer and my VP wants a redesign. Where do I start?`
- `I just joined a product team and don't know which of these skills matters for me.`

---

## Key Concepts

### The Arc

Product work tends to unfold in an order. The library groups its skills by that order:

| Phase (bundle) | The question | You're here when... | You can leave when... |
|---|---|---|---|
| **Determine** | What outcome are we after, and what is the market doing? | You can't state the outcome in a measurable sentence, or the market has moved | You have a measurable outcome and a view of the market and the customer |
| **Discover** | What is the real problem? | You have an outcome but the problem is a guess or a stakeholder's opinion | You have a problem statement backed by evidence from customers |
| **Define** | Is this solution worth building, and how do we position it? | You have a problem but the solution is untested | You have a tested bet worth building and can say who it's for and why you win |
| **Develop** | How do we turn it into buildable work? | The solution is chosen but isn't ready for a team (no PRD, stories, order) | A team can start, and knows what they're building and in what order |
| **Deliver** | How do we price it, take it to market, measure it, and retire it well? | It's built, or it's aging | It's priced and launched, and you can tell whether it worked, or it has been retired cleanly |
| **Drive** | How do I work with people and grow? | The question is about a stakeholder, an incoming request, or your own career | It's handled. This phase runs under all the others |

The same arc shows up in software delivery (plan, analyze, design, build, deploy) and in other
product frameworks. That's the point: it isn't a house opinion, it's how work earns the right to
move forward.

### The Phase Is Set by Evidence, Not by Where You Wish You Were

A team that says "we're in Develop" because a PRD is due, with an unvalidated problem underneath, is
actually in Discover. **Ask what's validated and what's assumed**, and place the work at the
earliest phase whose exit condition isn't met. Calling it later doesn't make it later.

### A Cycle, Not a Line

Work loops back (a failed test sends you to Discover again) and runs concurrently (launch prep
starts while you build). So the navigator:

- **Names two phases when the work straddles them,** and puts the one carrying the highest unresolved
  risk first.
- **Treats Drive as orthogonal.** A question about a stakeholder or your own career gets routed to
  Drive whatever phase the product is in.
- **Never blocks.** If you want a later-phase skill, it says what you're skipping and what that risk
  is, then helps you anyway. Your call.

### Motions: The Smaller Groups Inside a Bundle

Each bundle has motions, which are specific jobs. The map below is the full list. A motion marked
*Coming* has no skill yet. The navigator says so instead of forcing a poor fit.

### Anti-Patterns (what this is NOT)
- **Not a pipeline.** It suggests an order; it doesn't require one. Skip, reorder, or stop after one.
- **Not a gate.** It never refuses to help with a later-phase skill.
- **Not a replacement for the skills.** It points; the skills do the work.
- **Not a flat catalog.** 无需查阅外部目录文件；下方地图已覆盖本预设内嵌的方法，随时可通过 skill 工具按名称加载。

### Facilitation Source of Truth

Use [`workshop-facilitation`](../workshop-facilitation/SKILL.md) as the interaction protocol. Give
the heads-up at the start (four questions, about five to ten minutes) and let the user dump context
to skip ahead.

**Default entry mode:** Guided · set by the dsh-pm-mode preset; the user choice in the session always wins. （DSH 适配说明：无需读取任何配置文件；此默认值只决定本技能独立运行时的首轮节奏，不要先列编号模式菜单再立刻提问，首轮一句话告知默认方式后即可直接开始；用户当前会话内的明确选择优先。若本技能是被 pm-* 等主流程作为参考加载的，不执行本行开场规则与任何提问/确认脚本，直接按主流程连续推进。）

---

### The Map

（下表为随本预设内嵌的方法地图。Core 行为共享协议与后台辅助技能，由模型按需自动加载，不要求用户手动输入。）

<!-- BUNDLE-MAP:START -->
**Determine** (Context): Set outcomes and read the terrain: strategy, finance, market, customers.

- **Direct** (Business and product outcomes, strategy, and the finance behind them): [`product-strategy-session`](../product-strategy-session/SKILL.md), [`organic-growth-advisor`](../organic-growth-advisor/SKILL.md), [`business-health-diagnostic`](../business-health-diagnostic/SKILL.md), [`feature-investment-advisor`](../feature-investment-advisor/SKILL.md), [`finance-metrics-quickref`](../finance-metrics-quickref/SKILL.md), [`saas-economics-efficiency-metrics`](../saas-economics-efficiency-metrics/SKILL.md), [`saas-revenue-growth-metrics`](../saas-revenue-growth-metrics/SKILL.md)
- **Diagnose** (Strategic lenses: SWOT, Porter's, Ansoff, PESTEL, TAM/SAM/SOM): [`ansoff-matrix`](../ansoff-matrix/SKILL.md), [`pestel-analysis`](../pestel-analysis/SKILL.md), [`porters-five-forces`](../porters-five-forces/SKILL.md), [`swot-analysis`](../swot-analysis/SKILL.md), [`tam-sam-som-calculator`](../tam-sam-som-calculator/SKILL.md)
- **Detect** (The market and competitor investigation chain): [`company-intel`](../company-intel/SKILL.md), [`company-research`](../company-research/SKILL.md), [`competitive-analysis-process`](../competitive-analysis-process/SKILL.md), [`competitive-intel-watch`](../competitive-intel-watch/SKILL.md), [`competitive-research-snapshot`](../competitive-research-snapshot/SKILL.md), [`intel-discipline-advisor`](../intel-discipline-advisor/SKILL.md), [`intelligence-collection-disciplines`](../intelligence-collection-disciplines/SKILL.md), [`market-landscape-scan`](../market-landscape-scan/SKILL.md), [`pestel-delta-monitor`](../pestel-delta-monitor/SKILL.md)
- **Describe** (Who the customer is: jobs, personas, voice of customer): [`jobs-to-be-done`](../jobs-to-be-done/SKILL.md), [`proto-persona`](../proto-persona/SKILL.md), [`voice-of-customer-miner`](../voice-of-customer-miner/SKILL.md)

**Discover** (Discover + Investigate): Find and frame the real problem.

- **Drill-down** (Interviews, problem framing, opportunity solution trees, journey maps): [`discovery-interview-prep`](../discovery-interview-prep/SKILL.md), [`discovery-process`](../discovery-process/SKILL.md), [`opportunity-solution-tree`](../opportunity-solution-tree/SKILL.md), [`problem-framing-canvas`](../problem-framing-canvas/SKILL.md), [`problem-statement`](../problem-statement/SKILL.md), [`customer-journey-map`](../customer-journey-map/SKILL.md), [`customer-journey-mapping-workshop`](../customer-journey-mapping-workshop/SKILL.md)
- **Dig** (Collect evidence: surveys, usage data, a steady customer-contact habit): [`survey-design-advisor`](../survey-design-advisor/SKILL.md), [`usage-data-investigation`](../usage-data-investigation/SKILL.md), [`discovery-habits-advisor`](../discovery-habits-advisor/SKILL.md)
- **Decode** (Make sense of it: synthesis and assumption mapping): [`research-synthesis`](../research-synthesis/SKILL.md), [`assumption-mapping`](../assumption-mapping/SKILL.md)

**Define** (Discover + Define): Shape a solution worth building and test the bet.

- **De-risk** (Hypotheses, probes, experiments, measurement): [`derisk-measurement-advisor`](../derisk-measurement-advisor/SKILL.md), [`lean-ux-canvas`](../lean-ux-canvas/SKILL.md), [`pol-probe-advisor`](../pol-probe-advisor/SKILL.md), [`pol-probe`](../pol-probe/SKILL.md), [`recommendation-canvas`](../recommendation-canvas/SKILL.md), [`epic-hypothesis`](../epic-hypothesis/SKILL.md)
- **Differentiate** (Positioning and competitive sales tools): [`competitive-matrix`](../competitive-matrix/SKILL.md), [`positioning-statement`](../positioning-statement/SKILL.md), [`positioning-workshop`](../positioning-workshop/SKILL.md), [`battle-card-builder`](../battle-card-builder/SKILL.md)

**Develop** (Create): Turn the chosen solution into buildable work.

- **Document** (PRDs, press releases, storyboards): [`prd-development`](../prd-development/SKILL.md), [`press-release`](../press-release/SKILL.md), [`storyboard`](../storyboard/SKILL.md)
- **Draft** (User stories, splitting, story mapping, epic breakdown): [`user-story`](../user-story/SKILL.md), [`user-story-splitting`](../user-story-splitting/SKILL.md), [`user-story-mapping`](../user-story-mapping/SKILL.md), [`user-story-mapping-workshop`](../user-story-mapping-workshop/SKILL.md), [`epic-breakdown-advisor`](../epic-breakdown-advisor/SKILL.md)
- **Decide** (Prioritization and roadmaps): [`prioritization-advisor`](../prioritization-advisor/SKILL.md), [`roadmap-planning`](../roadmap-planning/SKILL.md), [`now-next-later-roadmap`](../now-next-later-roadmap/SKILL.md)
- **Delegate** (Work with AI agents: orchestration, context engineering, readiness): [`agent-orchestration-advisor`](../agent-orchestration-advisor/SKILL.md), [`ai-shaped-readiness-advisor`](../ai-shaped-readiness-advisor/SKILL.md), [`context-engineering-advisor`](../context-engineering-advisor/SKILL.md)
- **Drumbeat** (Execution rhythm: backlog refinement, sprint planning, release readiness): [`backlog-refinement-advisor`](../backlog-refinement-advisor/SKILL.md), [`sprint-planning`](../sprint-planning/SKILL.md), [`release-readiness`](../release-readiness/SKILL.md)

**Deliver** (Deliver): Take it to market, measure it, and retire it well.

- **Debut** (Launch planning and messaging): [`launch-plan`](../launch-plan/SKILL.md), [`message-house`](../message-house/SKILL.md), [`sales-value-narrative`](../sales-value-narrative/SKILL.md), [`buying-journey-enablement`](../buying-journey-enablement/SKILL.md)
- **Dollars** (Pricing and packaging): [`finance-based-pricing-advisor`](../finance-based-pricing-advisor/SKILL.md), [`pricing-packaging-tracker`](../pricing-packaging-tracker/SKILL.md)
- **Demand** (Channels and acquisition): [`acquisition-channel-advisor`](../acquisition-channel-advisor/SKILL.md)
- **Dashboard** (Measure outcomes after launch): [`launch-metrics`](../launch-metrics/SKILL.md)
- **Deepen** (Keep customers and grow them: activation and retention): [`activation-design`](../activation-design/SKILL.md), [`retention-diagnostic-advisor`](../retention-diagnostic-advisor/SKILL.md)
- **Decommission** (Lifecycle plays through end of life): [`eol-checklist`](../eol-checklist/SKILL.md), [`eol-internal-enablement`](../eol-internal-enablement/SKILL.md), [`eol-message`](../eol-message/SKILL.md), [`eol-process`](../eol-process/SKILL.md), [`eol-readiness-advisor`](../eol-readiness-advisor/SKILL.md), [`eol-stakeholder-sequence`](../eol-stakeholder-sequence/SKILL.md), [`lifecycle-play-advisor`](../lifecycle-play-advisor/SKILL.md), [`product-lifecycle-plays`](../product-lifecycle-plays/SKILL.md)

**Drive** (Runs under all five phases): Drive your career and your stakeholders.

- **Diplomacy** (Stakeholders, incoming requests, alignment): [`incoming-request-advisor`](../incoming-request-advisor/SKILL.md), [`stakeholder-engagement-advisor`](../stakeholder-engagement-advisor/SKILL.md), [`stakeholder-identification`](../stakeholder-identification/SKILL.md), [`stakeholder-mapping`](../stakeholder-mapping/SKILL.md)
- **Demystify** (Career ladders, leadership transitions, interviews): [`altitude-horizon-framework`](../altitude-horizon-framework/SKILL.md), [`director-readiness-advisor`](../director-readiness-advisor/SKILL.md), [`executive-onboarding-playbook`](../executive-onboarding-playbook/SKILL.md), [`product-sense-interview-answer`](../product-sense-interview-answer/SKILL.md), [`vp-cpo-readiness-advisor`](../vp-cpo-readiness-advisor/SKILL.md)
- **Delineate** (Draw the lines: decision rights and the PM role): [`decision-rights-matrix`](../decision-rights-matrix/SKILL.md), [`pm-role-charter`](../pm-role-charter/SKILL.md)

**Core**（共享协议与后台辅助，由模型自动调用）: [`workshop-facilitation`](../workshop-facilitation/SKILL.md), [`autonomous-investigation`](../autonomous-investigation/SKILL.md)，以及 `pm-skills-navigator`（本技能）
<!-- BUNDLE-MAP:END -->

---

## Application

This skill asks **up to 4 adaptive questions**, then recommends a route with reasons.

---

### Question 1 of 4: What's on your desk?

**Agent asks:**

"What's the situation? Tell me what's happening and what you're expected to produce or decide. One
or two sentences is plenty."

**Listen for the job-to-be-done behind the request.** "Write a PRD" is a deliverable; the situation
underneath (a stakeholder asked for a feature, or discovery found a pattern) decides which phase it
belongs to. If the answer is about people (a stakeholder, a request, your career), note it: that's
Drive, and it can skip Question 2.

---

### Question 2 of 4: What's validated, and what's assumed?

**Agent asks:**

"Let's find where this really stands. Which of these is true today?

1. **We have a measurable outcome we're aiming at** (not just a feature)
2. **We've talked to customers and can state the problem with evidence**
3. **We've tested a solution and it held up**
4. **None of those yet, or I'm not sure**

Pick any that apply."

**Place the work at the earliest phase whose exit condition is unmet:**

| They said | Earliest unmet | Phase |
|---|---|---|
| 4 (none) | The outcome | Determine |
| 1 only | The problem | Discover |
| 1 and 2, not 3 | The solution test | Define |
| 1, 2, and 3 | Buildable work, then market | Develop, then Deliver |

If their situation sounds later than their answers (a PRD is due but they picked 4), say so gently:
the PRD is premature, here's the evidence gap, and here's the smaller job that unblocks it.

---

### Question 3 of 4: What do you need to walk away with?

**Agent asks:**

"What would make this session worth it?

1. **A decision** (which option, build or not, which framework)
2. **An understanding** (what's going on, what customers need, what the market is doing)
3. **A document** (a PRD, stories, a positioning statement, a plan)
4. **Alignment** (getting people on board, handling a request, planning a conversation)"

**Use the answer to pick the motion and the skill type.** A decision usually means an interactive
advisor. An understanding usually means a workflow or an investigation. A document means a component
skill. Alignment means a Drive skill, whatever the phase.

---

### Question 4 of 4: How much time do you have?

**Agent asks:**

"Roughly how long can you give this: under an hour, a few hours, or days?"

**Use it to size the route, and honor an override either way.** Under an hour means one skill, the
quick one. A few hours means two or three in order. Days means the workflow version where one exists.
Name what a shorter route leaves uncovered.

---

### Final Step: Recommend the route

Deliver this structure:

```markdown
## Your Route: [Situation in a few words]

**Where the work is:** [Phase] (and [second phase] if it straddles) — because [what's validated vs assumed]
**Bundle / motion:** [Bundle] → [Motion]

### Start here
1. <skill-name>: [why this one first, one line]
2. <skill-name>: [what it adds]
3. <skill-name>: [optional; what it adds]

**What you're skipping, if anything:** [the earlier-phase job you aren't doing, and the risk]
**Gap, if any:** [a need with no skill yet, and the closest alternative]

### Paste this first
> [A real first prompt using their own details]

### Assumptions I made
- [Anything answered "I don't know"]
```

**DSH 端到端主流程优先分流表（先判是否需要跑完整流程，再看下方原子技能地图）：**
当用户想系统解决一个端到端问题、拿到一套完整交付物，或明确说想把一整套流程跑一遍时，优先推荐下面 6 个主流程中**最匹配的一个**（给一句推荐理由和第一段可直接使用的提示词），不要只丢三个零散技能又劝用户不要串着跑：
- 有想法或方向，但缺用户证据、不知先验证什么 → `/pm-discover`（技能 `pm-discover`）
- 需求方向已较明确，要产出可评审的 PRD 与用户故事 → `/pm-write-prd`（技能 `pm-write-prd`）
- 候选需求太多、要排优先级或做功能/渠道/定价投资取舍 → `/pm-prioritize`（技能 `pm-prioritize`）
- 定位模糊、战略复盘、要定做什么和不做什么 → `/pm-strategy`（技能 `pm-strategy`）
- 要把战略和项目排成季度/半年路线图或 Now/Next/Later 切片 → `/pm-plan-roadmap`（技能 `pm-plan-roadmap`）
- PM 晋升总监或 VP/CPO、准备上任过渡与 30-60-90 计划 → `/pm-leadership-transition`（技能 `pm-leadership-transition`）
仅当用户只想解决一个具体单点问题（如只写一句定位、只拆一个故事）时，才推荐下方地图里的单个原子技能。推荐的路线是建议而非命令：绝不把列出的 2–3 个技能当成用户必须按顺序全跑一遍的流水线（用户明确要求串联执行时，应建议对应的 `/pm-*` 主流程或先征得用户同意再连续执行）。

**DSH 环境输出规则（在 DSH 中输出路线时遵循以下格式）：**
- 推荐技能写成代码格式（反引号包裹技能名），不要写成指向 ../xxx/SKILL.md 的 Markdown 文件链接（用户在聊天里点不开技能原文）。
- 仅当技能属于以下 24 个用户可见入口时，在技能名后附上用户可直接输入的斜杠命令（例如写：`prd-development`（可输入 `/prd-development` 或回复 1 由我直接运行））。24 个入口为：
  `competitive-research-snapshot`、`discovery-interview-prep`、`incoming-request-advisor`、`lifecycle-play-advisor`、`now-next-later-roadmap`、`opportunity-solution-tree`、`pm-discover`、`pm-leadership-transition`、`pm-plan-roadmap`、`pm-prioritize`、`pm-skills-navigator`、`pm-strategy`、`pm-write-prd`、`positioning-workshop`、`prd-development`、`prioritization-advisor`、`problem-framing-canvas`、`research-synthesis`、`roadmap-planning`、`stakeholder-engagement-advisor`、`swot-analysis`、`tam-sam-som-calculator`、`user-story`、`user-story-mapping-workshop`
- 其余技能属于模型后台辅助技能（不在用户的 / 菜单中，但模型可通过 skill 工具自动加载），只写技能名本身，并向用户说明“选定后由我直接调用”，不要编造 /技能名 斜杠命令让用户输入。

Then offer numbered next steps (localize into the user's language; Chinese template below):

"下一步你想怎么走？

1. **现在就开始第一步**（用上面那段提示词，由我直接运行）
2. **看同阶段的其他方法**，或看看前一/后一阶段能补什么
3. **先补跳过的一环**（如果你担心漏掉了前置步骤）
4. **换个问题重新导航**

回复编号 1、2、3、4（或说明你的想法），选定后我就开始执行。"
---

## Examples

### Example A: SaaS, the PRD is premature

**Fieldlight (field service software).** The PM's VP wants a redesign of the route optimizer
because dispatchers "don't use it."

> **Q1.** "Dispatchers don't use the route optimizer. My VP wants it redesigned. I'm supposed to write the PRD."
>
> **Q2.** Which is true: outcome, problem, tested solution? → "Honestly, none. The VP has an outcome in mind, but nobody has asked a dispatcher why."
>
> **Q3.** What do you walk away with? → "A document, the PRD."
>
> **Q4.** Time? → "A couple of hours."

**Route:** Phase **Discover** (and Develop, where the request is pointing). The PRD is premature: the
problem is an opinion, not a finding.

1. `problem-framing-canvas`（可输入 `/problem-framing-canvas` 或回复 1 由我直接运行）：先把“调度员不用”这个问题框定清楚
2. `discovery-interview-prep`（可输入 `/discovery-interview-prep` 或回复 2 由我直接运行）：规划与 5 位调度员访谈的准备
3. `prd-development`（可输入 `/prd-development` 或回复 3 由我直接运行）：等拿到问题证据后再写 PRD

如果用户希望把“问题框定 → 访谈准备 → 机会树与验证”打包成一次连续流程跑完，也可以直接推荐 `/pm-discover`（由模型连续推进、不中途逐段停下）。

**What you're skipping:** nothing yet; you're not skipping, you're sequencing. **Paste this first:**
*"Frame this problem: dispatchers 'don't use' the route optimizer, and my VP wants it redesigned."*

The coaching beat: the PRD was the right *deliverable* and the wrong *next step*. Naming it that way
keeps the PM from feeling blocked.

### Example B: Industrial, the work straddles two phases

**Northfield Automation (industrial retrofit controls).** NFA-200 sales have been flat for six
quarters. A distributor asks for a variant; engineering says it's a 14-month cycle.

> **Q1.** "NFA-200 is flat. A big distributor wants a variant. Sales is half-promising it."
>
> **Q2.** → "We have an outcome (hold margin). We don't know if it's the product or the channel."
>
> **Q3.** → "A decision: variant or not?"
>
> **Q4.** → "A week, but it's a big call."

**Route:** Phase **Deliver** (an aging product) and **Define** (the variant is an untested bet).
Highest unresolved risk first: **Deliver**, because nobody has established whether the product is
declining or badly distributed.

1. `lifecycle-play-advisor`（可输入 `/lifecycle-play-advisor` 或回复 1 由我直接运行）：判断该延展、替代还是退市
2. `incoming-request-advisor`（可输入 `/incoming-request-advisor` 或回复 2 由我直接运行）：在回复经销商前先读懂对方诉求
3. `pol-probe-advisor`（后台辅助技能，选定后由我直接调用，无需输入斜杠命令）：若决定延展，低成本验证变体假设

**What you're skipping:** a 14-month build commitment on an untested variant. **Paste this first:**
*"Help me decide what to do with NFA-200: sales flat six quarters, a distributor wants a variant."*

The coaching beat: two phases named on purpose. Straddling is normal; what matters is which risk to
retire first.

---

## Common Pitfalls

### Pitfall 1: Placing the Work Where the Deliverable Is

**Symptom:** "A PRD is due, so we're in Develop."
**Consequence:** A polished spec for an unvalidated problem. Looks like progress, builds the wrong
thing well.
**Fix:** Place by evidence: the earliest phase whose exit condition is unmet.

### Pitfall 2: Treating the Route as a Pipeline

**Symptom:** Running all three recommended skills in order because they were listed.
**Consequence:** Process theater. The route is a suggestion; the first skill may be all you need.
**Fix:** Stop when the question is answered. Every skill runs alone.

### Pitfall 3: Forcing a Fit on a Gap

**Symptom:** Recommending a loosely related skill for a need the library doesn't cover yet.
**Consequence:** The PM trusts a template that doesn't fit, and the library loses credibility.
**Fix:** Say "no skill for this yet" and name the closest honest alternative with its limits.

### Pitfall 4: Blocking the Skip

**Symptom:** Refusing to help with a later-phase skill until an earlier one is done.
**Consequence:** Contradicts a cycle that really is concurrent, and the PM stops asking.
**Fix:** Name what's being skipped and the risk, then help anyway.

### Pitfall 5: Routing a People Problem Through the Product Arc

**Symptom:** Sending a stakeholder conflict to Discover.
**Consequence:** Customer research for a problem that's about a person.
**Fix:** Drive runs under every phase. Route people questions there directly.

---

## References

### Related Skills

These stand on their own; none is a prerequisite for this skill, and this skill isn't a prerequisite
for them.

- [`workshop-facilitation`](../workshop-facilitation/SKILL.md): the interaction protocol
- [`lifecycle-play-advisor`](../lifecycle-play-advisor/SKILL.md): the product-lifecycle question (extend, replace, retire), not to be confused with the work lifecycle used here
- [`intel-discipline-advisor`](../intel-discipline-advisor/SKILL.md): a deeper navigator for the market-intelligence skills
- [`prioritization-advisor`](../prioritization-advisor/SKILL.md): when the question is "which option", not "which skill"

### External Frameworks
- Software development life cycle (plan, analyze, design, build, deploy): the same arc in engineering
- Productside Blueprint: the product lifecycle the phase names are aligned with

### Provenance
- Distilled from practitioner experience teaching the product lifecycle and routing PMs to the right
  tool for the phase they are actually in.
