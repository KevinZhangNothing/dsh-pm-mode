# Changelog

All notable changes to `dsh-pm-mode` are documented here.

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
