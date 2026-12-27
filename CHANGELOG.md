# Changelog

All notable changes to `dsh-pm-mode` are documented here.

## [Unreleased]

### Added
- Multi-host deterministic build (`scripts/build-hosts.mjs`) generating `pm-mode-opencode`, `pm-mode-pi` and Preview `pm-mode-mcode` packages under `packages/` from the single source of truth (`skills/`, `skills.manifest.json`, `upstream.lock.json`, `src/persona/`), with host-neutral skill copies, normalized frontmatter, `pm-manifest.json`, generated `persona.md` with the embedded 101-skill index, and MCode `.minimax-plugin/plugin.json` / `hooks/hooks.json` / `icon.png` artifacts. The root `dsh-pm-mode` bundle is unchanged.
- Shared PM coach persona `src/persona/core.md` plus host overlays `src/persona/hosts/{opencode,pi,mcode}.md`.
- Split licensing: original adapter and build/pack tooling code under MIT (`LICENSE-MIT`), adapted skills/persona/descriptions remain CC BY-NC-SA 4.0, with per-package `LICENSE.md` and updated `THIRD_PARTY_NOTICES.md` / `LICENSING.md`.
- Offline validation and packaging helpers: `scripts/validate-hosts.mjs`, `scripts/pack-release.mjs` (4 self-contained release tarballs and `SHA256SUMS.txt`, no install lifecycle scripts), `tests/` and per-package contract tests.
- `pm-mode-opencode` (OpenCode V2 plugin, verified on OpenCode v2.6.7 with isolated real `opencode serve` + local mock model): `pm` primary agent, 24 `/entry-name` commands (`switchAgent` + user-message `<skill_content>` injection; command failures propagate instead of being silently swallowed), dedicated `pm_skill` tool for all 101 skills with project/user override priority (project roots restricted to workspace) and non-PM tool-declaration removal plus agent check, deliberately keeping skills out of OpenCode's global skill registry (where skill attachments bypass permission hooks in v2.6.7).
- `pm-mode-pi` (native Pi Package, verified on Pi 1.11.0 via isolated `pi install` + real Pi RPC sessions + local mock model, and against unpacked npm tarball): `/pm` command with completions, 24 `/name` input-hook entries (77 background skills pass through untouched), `pm_skill` tool active only in PM mode, section-based persona injection, per-session persisted state restored on `resume` and `session_tree` and isolated on `new_session`, and clean `pi remove` uninstall.
- `pm-mode-mcode` (MiniMax Code local plugin **Preview**, verified on MCode 0.7.4 offline CLI and hook protocol): strict `.minimax-plugin/plugin.json` declaring 24 native skills (`skillCount: 24`), 77 on-disk methods read by absolute path, `UserPromptSubmit`/`SessionStart` hook injecting persona on entry and on `SessionStart` (startup/resume/compact) with zero per-turn persona re-injection (no context accumulation in persisted user messages), per-session hashed state in `PLUGIN_DATA`, atomic file writes, GC that skips the current session and never follows `.last-gc` symlinks, question- and negation-aware natural-language entry/exit detection, and an ownership-checked copy installer (`install.mjs` with `--dry-run` / `--install` / `--uninstall`, zero-symlink policy, stale staging/backup cleanup and Windows PowerShell env hints). Live MCode LLM turns require a signed-in MiniMax account and are documented as a manual acceptance checklist.
- Multi-host product plan, decision records, verbatim independent reviews from Pi agent, MCode and DSH (`docs/pm/reviews/`) and acceptance evidence under `docs/pm/`; prebuilt adapter tarballs (`pm-mode-*-0.1.0.tgz`) and `SHA256SUMS.txt` attached to the `v0.1.0` GitHub Release.

## [0.1.0] - 2026-12-23

### Added
- Initial public open-source release as a declarative DSH bundle registering the `pm` Agent preset (`产品经理`, `order: 10`, Custom group).
- Bundled **101 skills** adapted from `deanpeters/Product-Manager-Skills` at upstream commit `222e27f4101d38146583874a92720593679dd809` (95 upstream skills + 6 `pm-*` orchestrated flows adapted from upstream `commands/`).
- Two-tier visibility: **24 user-invocable** bundled skills exposed via `/` slash commands, and **77 model-only** skills (`user-invocable: false`) loaded automatically by the model without cluttering the user menu.
- Preset-scoped skill mounting (`bundledSkillDir` at bundled rank `600`) — zero skill leakage to other presets, project/user skills keep priority override.
- Product-coach persona with a consistent Guided text protocol (supports `1` / `1,3` replies and mid-flow interruptions), Context dump (Known / Assumed / Missing / Conflicting) and Best guess (`🔶 假设` / `🔵 待确认` markers), and non-interactive reference rules for continuous `pm-*` execution.
- Raised `tool-result-pruner` threshold (`48000` chars) to keep long `SKILL.md` templates intact during compaction.

### Adaptations & fixes over upstream
- Two-stage deterministic build eliminating order-dependent broken relative paths and cross-skill link loss.
- Preserved upstream `Context dump` default for `incoming-request-advisor` and localized `ASCII only` sticky-note rules; simplified step-end follow-up options to 4 mutually exclusive choices.
- Fixed `user-story` fenced bash quote escaping and `market-sizing.py` `argparse` help `%` formatting crash so both helper scripts and their documented examples run with exit code 0.
- Added real DSH schema / `interpolate` / `EntryTree` / `SkillRegistry` validator (`scripts/validate-dsh.mjs`) plus Python validator (`scripts/validate.py`) and GitHub Actions CI.

[0.1.0]: https://github.com/KevinZhangNothing/dsh-pm-mode/releases/tag/v0.1.0
