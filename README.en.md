# dsh-pm-mode — Product Manager Mode for DeepSeek Harness (DSH)

[![test](https://github.com/KevinZhangNothing/dsh-pm-mode/actions/workflows/test.yml/badge.svg)](https://github.com/KevinZhangNothing/dsh-pm-mode/actions/workflows/test.yml)
[![License: CC BY-NC-SA 4.0](https://img.shields.io/badge/License-CC%20BY--NC--SA%204.0-lightgrey.svg)](https://creativecommons.org/licenses/by-nc-sa/4.0/)

**中文说明**: [README.md](./README.md)

A **Product Manager (产品经理)** Agent preset for [DeepSeek Harness (DSH)](https://github.com/deepseek-ai/deepseek-harness): a product-coach persona shell with a focused toolset, plus **101 bundled skills** adapted from [deanpeters/Product-Manager-Skills](https://github.com/deanpeters/Product-Manager-Skills). You can simply describe your situation in plain language, or jump into end-to-end flows via `/pm-` slash commands.

> **Attribution**: Bundled methods come from Dean Peters' [Product-Manager-Skills](https://github.com/deanpeters/Product-Manager-Skills) (pinned upstream commit `222e27f4`, see [upstream.lock.json](./upstream.lock.json)), used under [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/) with adaptations for DSH. This package is **not** an official release of the upstream project. See [THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md) for the full list of changes and license details.

## Multi-harness support: DSH · OpenCode · Pi agent · MiniMax Code

In addition to the native DSH bundle (`dsh-pm-mode`), this repository ships standalone multi-host PM Mode packages. They share **one source of skills and PM coaching rules** while using each host's native role/mode mechanisms to preserve role isolation and 24/77 skill layering — rather than dumping 101 skills into a shared directory like `~/.agents/skills`.

> Why not a shared skills folder? `~/.agents/skills` is scanned by every session of multiple hosts, flooding coding sessions with 101 skills. Pi also ignores `user-invocable: false`, OpenCode uses different skill fields and `skill({ id })` semantics, and MiniMax Code only loads skills explicitly listed in its manifest. Native per-host shells keep the 24 visible entries / 77 background methods split intact.

| Host | Support level | Native form & how to enter | Skill layering & isolation | Verified baseline |
| --- | --- | --- | --- | --- |
| **DSH** | GA (reference) | Native Agent Preset `pm` (`产品经理`) in mode selector | Preset-scoped bundled skills (24 user-invocable / 77 `user-invocable: false`), 48k tool-result pruner threshold | `0.3.0-rc.4` / `0.3.0-rc.5` |
| **OpenCode** | GA | OpenCode V2 plugin `pm-mode-opencode`: registers `pm` primary agent + 24 `/entry-name` commands | Skills are **not** put in OpenCode's global skill registry; all 101 load via dedicated `pm_skill` tool; `context` hook removes `pm_skill` declaration for non-PM agents and tool checks `context.agent`; entry commands switch session to `pm` and inject `<skill_content>` in user message | `v2.6.7` |
| **Pi agent** | GA | Native Pi Package `pm-mode-pi`: `/pm` toggles mode, `/pm <entry> <input>` or direct `/entry-name` for 24 entries | `pi` manifest sets `skills: []` so 101 skills never become native Pi skills; `pm_skill` tool loads all 101; state persisted per session (`resume` and `/tree` restore, `/new` stays clean) | `1.11.0` |
| **MiniMax Code (MCode)** | **Preview** | Local plugin `pm-mode`: 24 native Skill `/name` entries + hook-injected persona | **Soft isolation**: 24 entries are visible in `/` for all sessions while plugin enabled; 77 backend methods stay unregistered and are read via absolute path with `read`; hook injects persona on entry, session resume and post-compaction SessionStart (no per-turn re-injection) | `0.7.4` (registration/materialization/enable-disable/hook protocol verified; live LLM turns require a signed-in MCode session) |

### Quick start per host

**Build step for source checkouts only**: after cloning this repository, run `npm run build:hosts` once at the repo root to generate each adapter package's `skills/`, `persona.md`, etc. (generated artifacts are gitignored). Release tarballs / published npm packages already include prebuilt files and need **no** build step.

- **OpenCode (`pm-mode-opencode`)**:
  - Once published to npm: `opencode plugin add pm-mode-opencode` (uninstall: `opencode plugin remove pm-mode-opencode`).
  - From source: after `npm run build:hosts`, add the **absolute path** of `packages/opencode` to `"plugins"` in `opencode.json(c)` (`opencode plugin add` does not accept local directory paths).
  - Prebuilt Release tarball (uploaded, no build needed): download [`pm-mode-opencode-0.1.0.tgz`](https://github.com/KevinZhangNothing/dsh-pm-mode/releases/download/v0.1.0/pm-mode-opencode-0.1.0.tgz) (checksums: [`SHA256SUMS.txt`](https://github.com/KevinZhangNothing/dsh-pm-mode/releases/download/v0.1.0/SHA256SUMS.txt)), extract it into its own folder (`tar -xzf` creates `package/`), and add the absolute path of that `package/` directory to `"plugins"` in `opencode.json`.
  - Enter: select `pm` in the agent selector or run one of the 24 `/entry-name` commands (e.g. `/pm-write-prd`). Exit: switch back to `build`/`plan` in the agent selector (always switch out of `pm` before uninstalling).
- **Pi agent (`pm-mode-pi`)**:
  - Once published to npm: `pi install npm:pm-mode-pi` (uninstall: `pi remove npm:pm-mode-pi`).
  - From source: run `npm run build:hosts`, then `pi install /abs/path/to/dsh-pm-mode/packages/pi` (uninstall with the same source string). **Do not** run `pi install` on the repository root (root is a DSH bundle; Pi would fall back to auto-discovering `skills/`). Use the npm package `pm-mode-pi` or the `packages/pi` subdirectory.
  - Prebuilt Release tarball (uploaded, no build needed): download [`pm-mode-pi-0.1.0.tgz`](https://github.com/KevinZhangNothing/dsh-pm-mode/releases/download/v0.1.0/pm-mode-pi-0.1.0.tgz), extract into a dedicated directory, and run `pi install /abs/path/to/package` (`package/` is the unpacked package root; Pi loads local-path packages in place, so keep this folder in place).
  - Enter: `/pm`, then ask naturally, or `/pm <entry-name|1-24> <input>`, or directly `/<one-of-24-entries>` (e.g. `/prd-development`). Exit: `/pm off`.
- **MiniMax Code / MCode (`pm-mode-mcode` · Preview)**:
  - Prebuilt Release tarball (uploaded, no build needed): download [`pm-mode-mcode-0.1.0.tgz`](https://github.com/KevinZhangNothing/dsh-pm-mode/releases/download/v0.1.0/pm-mode-mcode-0.1.0.tgz), run `tar -xzf pm-mode-mcode-0.1.0.tgz && node package/scripts/install.mjs --install` (add `--dry-run` first to preview with zero writes).
  - From source: run `npm run build:hosts`, preview with `node packages/mcode/scripts/install.mjs --dry-run`, then install with `node packages/mcode/scripts/install.mjs --install` (`--data-dir <dir>` supported). Files are copied as a real directory (no symlinks, no config/sqlite edits, ownership-checked) to `${MINIMAX_DATA_DIR:-~/.minimax}/plugins/pm-mode`. Start a new MCode session afterwards.
  - Verify: `mcode plugin list --available --json` shows `pm-mode@local` enabled with `capabilities.skillCount === 24`.
  - Enter: invoke one of the 24 native skills (`/pm-write-prd`, etc.) or say 「进入产品经理模式」. Exit: say 「退出产品经理模式」 (most reliable; `/pm-exit` also works if your client forwards unknown slash text). Uninstall: from a source checkout `node packages/mcode/scripts/install.mjs --uninstall`, or after unpacking a release tarball `node package/scripts/install.mjs --uninstall`.
  - MCode's `mcode exec` requires a signed-in MiniMax account even for custom providers, so live LLM turns were not automated in an unauthenticated sandbox. Follow the 2-minute manual checklist in `packages/mcode/README.md` on GitHub. Prefer DSH or OpenCode if you want a hard role-isolated preset.

All four prebuilt release tarballs (`dsh-pm-mode-0.1.0.tgz` and the three `pm-mode-*-0.1.0.tgz` packages) plus `SHA256SUMS.txt` are attached to the [`v0.1.0` GitHub Release](https://github.com/KevinZhangNothing/dsh-pm-mode/releases/tag/v0.1.0). Until the three `pm-mode-*` names are first published to npm, install directly from these Release tarballs (unpacking any single tarball produces `package/`). To rebuild locally: run `npm run pack:release` — outputs land in `release/` together with `SHA256SUMS.txt`.

## Why a preset with bundled skills (DSH native form)

- **Agent preset shell**: Adds a `产品经理` card to DSH's mode selector under the Custom group. Sessions in this mode stay in a product-coach persona instead of reverting to coding-assistant habits, and your existing presets or default preset are not changed.
- **Curated skill layering**: All 101 skills are bundled with the preset scope (they never leak into your standard/coding presets). Of those 101 bundled skills:
  - **24** are `userInvocable` (available via `/` slash menu).
  - **77** set `user-invocable: false` so they **do not clutter your slash menu**, yet remain `modelInvocable` in the model's skill catalog and load automatically via the `skill` tool.

## Installation

> This section and **How to use** below describe the **native DSH plugin**. For OpenCode / Pi / MCode see **Multi-harness support** above.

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

### Multi-host build, tests and packaging

`packages/*/{skills,persona.md}` (plus `pm-manifest.json` for OpenCode/Pi) and generated license copies are deterministic build outputs (gitignored, never committed as a second skill source):

```bash
npm run build:hosts            # generate OpenCode / Pi / MCode package content
npm run build:hosts -- --check # verify generated outputs are up-to-date without writing
npm run validate:hosts         # offline manifest / 24+77 / link / license / root-DSH guardrails
npm run test:hosts             # offline unit & contract tests via node:test
npm run pack:release           # pack 4 self-contained tarballs + release/SHA256SUMS.txt
```

With local host binaries installed, zero-cost real-host E2E suites (local mock OpenAI server / isolated CLI data dirs, no API keys needed) can be run with `node packages/opencode/e2e/e2e.mjs`, `node packages/pi/e2e/e2e.mjs`, and `node packages/mcode/e2e/e2e.mjs`.

The scripts never publish externally. To publish after verification: make sure `npm run build:hosts` has been run (packages deliberately have no `prepack` lifecycle scripts), then run **`npm publish ./packages/<host>` from the repository root** (keep the **`./`** prefix: omitting it makes npm parse `packages/opencode` as GitHub shorthand `<user>/<repo>` and fetch a nonexistent `packages/opencode.git` repository — verified by real `npm publish` CLI run), or run `npm publish` **inside each** `packages/opencode`, `packages/pi` (or `packages/mcode`) directory independently (check package-name availability on npm first), and upload the matching `release/*.tgz` files to a GitHub Release. For DSH releases that keep the unversioned asset URL `.../releases/download/<tag>/dsh-pm-mode.tgz`, upload a copy of `dsh-pm-mode-<version>.tgz` named `dsh-pm-mode.tgz` and bump the version link in `README.md` accordingly. Root `package.json` intentionally does not use npm workspaces, so DSH git/tarball installs remain unchanged.

## License (CC BY-NC-SA 4.0 — non-commercial for the skills themselves)

Licensed under **[CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/)** in line with upstream (see [LICENSE](./LICENSE), plain-language permissions in [LICENSING.md](./LICENSING.md), and [THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md)):
- **Allowed**: personal use, internal use inside for-profit companies, copying for teammates, modifying, and redistributing adapted skill sets with attribution + CC BY-NC-SA 4.0.
- **Not allowed without Dean Peters' written permission**: selling the skills themselves (packaging them into paid products, courses, or consulting deliverables where the skills are the deliverable).
- **Outputs you produce** with these skills (PRDs, analyses, roadmaps, etc.) belong to you / your employer and do not trigger ShareAlike.
- **Multi-host packages** under `packages/` use split licensing: adapted content (`skills/`, `persona.md`, Chinese descriptions) stays under CC BY-NC-SA 4.0, while original adapter code (`packages/opencode/src/`, `packages/pi/src/`, `packages/mcode/hooks/pm-hook.mjs`, `packages/mcode/scripts/install.mjs`) and build/pack tooling are MIT-licensed under `LICENSE-MIT` at the source repository root (the root DSH bundle remains under CC BY-NC-SA 4.0 via `LICENSE`; the root DSH npm tarball ships only CC content and `LICENSE`, not the adapter code); see [LICENSING.md](./LICENSING.md) and each package's `LICENSE.md`.

---

[![](https://img.shields.io/badge/powered_by-dsh-4D6BFE?style=flat-square&logo=deepseek&logoColor=white)](https://github.com/deepseek-ai/deepseek-harness)
