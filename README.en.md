# dsh-pm-mode — Product Manager Mode for DeepSeek Harness (DSH)

[![test](https://github.com/KevinZhangNothing/dsh-pm-mode/actions/workflows/test.yml/badge.svg)](https://github.com/KevinZhangNothing/dsh-pm-mode/actions/workflows/test.yml)
[![License: CC BY-NC-SA 4.0](https://img.shields.io/badge/License-CC%20BY--NC--SA%204.0-lightgrey.svg)](https://creativecommons.org/licenses/by-nc-sa/4.0/)

**中文说明**: [README.md](./README.md)

A **Product Manager (产品经理)** Agent preset for [DeepSeek Harness (DSH)](https://github.com/deepseek-ai/deepseek-harness): a product-coach persona shell with a focused toolset, plus **101 bundled skills** adapted from [deanpeters/Product-Manager-Skills](https://github.com/deanpeters/Product-Manager-Skills). You can simply describe your situation in plain language, or jump into end-to-end flows via `/pm-` slash commands.

> **Attribution**: Bundled methods come from Dean Peters' [Product-Manager-Skills](https://github.com/deanpeters/Product-Manager-Skills) (pinned upstream commit `222e27f4`, see [upstream.lock.json](./upstream.lock.json)), used under [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/) with adaptations for DSH. This package is **not** an official release of the upstream project. See [THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md) for the full list of changes and license details.

## Why a preset with bundled skills

- **Agent preset shell**: Adds a `产品经理` card to DSH's mode selector under the Custom group. Sessions in this mode stay in a product-coach persona instead of reverting to coding-assistant habits, and your existing presets or default preset are not changed.
- **Curated skill layering**: All 101 skills are bundled with the preset scope (they never leak into your standard/coding presets). Of those 101 bundled skills:
  - **24** are `userInvocable` (available via `/` slash menu).
  - **77** set `user-invocable: false` so they **do not clutter your slash menu**, yet remain `modelInvocable` in the model's skill catalog and load automatically via the `skill` tool.

## Installation

Requires DSH **`^0.3.0-rc.4`**. Pure declarative bundle: no install scripts, no runtime npm dependencies, no build step.

In a DSH conversation, run `plugin_manager` (via your agent):

```text
# Option A — prebuilt tarball from GitHub Release v0.1.0 (pinned & fast)
plugin_manager({ action: "install_bundle", target: "https://github.com/KevinZhangNothing/dsh-pm-mode/releases/download/v0.1.0/dsh-pm-mode.tgz" })

# Option B — install straight from the GitHub repo (pinned tag or main)
plugin_manager({ action: "install_bundle", target: "https://github.com/KevinZhangNothing/dsh-pm-mode.git#v0.1.0" })
plugin_manager({ action: "install_bundle", target: "github:KevinZhangNothing/dsh-pm-mode" })
```

Or clone locally for development and pass the absolute clone path as `target`.

### Where to open it

Open a **New task → Mode selector → Custom group → 产品经理 (Product Manager)** and send your first message.

- **Preset locks after the first turn**: DSH locks a session's agent preset once started; start a new session to switch modes.
- **Do not verify via `dsh --profile headless`**: the official `dsh-headless` runner does not mount `agentPresets` (it explicitly *composes no preset roster*). Use the Web GUI mode selector or create a session with `agentPreset: "pm"` / `ctx.agentPresets.mount(agentCtx, "pm")`.

## How to use

1. **Speak naturally**: e.g. *“老板突然让我两周内做一个竞品都有的功能，帮我看看该不该接”* (works in Chinese or English — prompts and deliverables follow your language).
2. **Use `/pm-` for end-to-end flows**:
   - `/pm-discover` — discovery & assumption-validation planning
   - `/pm-write-prd` — problem → persona → PRD → user stories & acceptance criteria
   - `/pm-prioritize` — ranked options table with scores, rationale and explicit trade-offs
   - `/pm-plan-roadmap` — sequenced roadmap slices (Now / Next / Later)
   - `/pm-strategy` — positioning → opportunity → strategic choices & non-goals
   - `/pm-leadership-transition` — PM → Director → VP/CPO transition planning
   - `/pm-skills-navigator` — routes your situation to the right flow or single method
3. **Switch working mode anytime**:
   - **Guided (default)**: plain-chat `Context Qx/Y` numbered options — reply `1` or `1,3`, interrupt to ask “还剩几个” or go back anytime (non-blocking). Clickable `ask_user_question` cards are only used if you explicitly ask for them.
   - **Context dump**: paste raw notes/docs; it summarizes Known / Assumed / Missing / Conflicting and asks only high-value gaps (`incoming-request-advisor` defaults to this).
   - **Best guess**: ask for a draft right away — inferences are inline-tagged with 🔶 **假设** / 🔵 **待确认** (`Assumptions to Validate` at the end).

During `pm-*` flows, child skills act as **non-interactive references** (frameworks, templates, dimensions, checklists) rather than launching separate question rounds per sub-skill.

### The 24 user-invocable bundled skills

- **6 flows**: `pm-discover`, `pm-write-prd`, `pm-prioritize`, `pm-plan-roadmap`, `pm-strategy`, `pm-leadership-transition`
- **Navigator (1)**: `pm-skills-navigator`
- **Discovery & framing (4)**: `incoming-request-advisor`, `problem-framing-canvas`, `opportunity-solution-tree`, `discovery-interview-prep`
- **Synthesis & definition (5)**: `research-synthesis`, `positioning-workshop`, `prd-development`, `user-story`, `user-story-mapping-workshop`
- **Strategy, competitors & lifecycle (8)**: `competitive-research-snapshot`, `prioritization-advisor`, `roadmap-planning`, `now-next-later-roadmap`, `swot-analysis`, `tam-sam-som-calculator`, `stakeholder-engagement-advisor`, `lifecycle-play-advisor`

Project skills (`.dsh/skills` rank 100, `.agents/skills` rank 200) and user skills (`~/.dsh/skills` rank 400, `~/.agents/skills` rank 500) override bundled rank-600 skills of the same name, so teams can customize easily.

## Maintenance (regenerating from upstream)

Requires Python 3.10+ with `PyYAML` (`pip install pyyaml`).

```bash
git clone https://github.com/KevinZhangNothing/dsh-pm-mode.git
cd dsh-pm-mode
PYTHONDONTWRITEBYTECODE=1 python3 -B scripts/sync-skills.py   # pulls upstream main and regenerates skills/
PYTHONDONTWRITEBYTECODE=1 python3 -B scripts/validate.py      # validates structure, links, scripts, and DSH native config
```

Run `python3 scripts/validate.py` locally — when DeepSeek Harness is installed on your machine it also runs `scripts/validate-dsh.mjs` against real DSH schemas and `EntryTree` mounting; in CI it runs all Python checks.

## License (CC BY-NC-SA 4.0 — non-commercial for the skills themselves)

Licensed under **[CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/)** in line with upstream (see [LICENSE](./LICENSE), plain-language permissions in [LICENSING.md](./LICENSING.md), and [THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md)):
- **Allowed**: personal use, internal use inside for-profit companies, copying for teammates, modifying, and redistributing adapted skill sets with attribution + CC BY-NC-SA 4.0.
- **Not allowed without Dean Peters' written permission**: selling the skills themselves (packaging them into paid products, courses, or consulting deliverables where the skills are the deliverable).
- **Outputs you produce** with these skills (PRDs, analyses, roadmaps, etc.) belong to you / your employer and do not trigger ShareAlike.

---

[![](https://img.shields.io/badge/powered_by-dsh-4D6BFE?style=flat-square&logo=deepseek&logoColor=white)](https://github.com/deepseek-ai/deepseek-harness)
