# Licensing — Plain-Language Permissions

The product method content in this repository (every skill, template, example, adapted persona, and Chinese description, as well as the root `dsh-pm-mode` bundle and its bundled scripts) is licensed under [CC BY-NC-SA 4.0](LICENSE). The multi-host adapters and the newly added multi-host build/tooling code are licensed under the MIT License (see the boundary section below and `LICENSE-MIT` at the source repository root; each `pm-mode-*` package also ships its own `LICENSE-MIT`). This page explains, in plain language, how the CC BY-NC-SA 4.0 content license applies to the most common situations. It is written so you can cite it to a manager or a legal team.

> This page states the author's intent as the copyright holder for the CC BY-NC-SA 4.0 content. The [LICENSE](LICENSE) text governs that content license if the two ever differ, except where this page grants *additional* permission, which it does below. The MIT-licensed code is governed by `LICENSE-MIT`.

---

## Quick answers

| Your situation | Permitted? |
|---|---|
| Use the skills in your day job at a for-profit company (PRDs, discovery, strategy, and so on) | ✅ Yes |
| Load them into your own AI agent setup (Claude, Codex, OpenCode, etc.) | ✅ Yes |
| Share them with colleagues at your employer so they can use them too | ✅ Yes |
| Adapt or remix them for your own workflow | ✅ Yes |
| Share your adaptations outside your employer | ✅ Yes, under CC BY-NC-SA 4.0, with attribution |
| Teach with them: workshops, brown bags, mentoring | ✅ Yes |
| Sell the skills, or repackage them into a paid product, course, training, or service | ❌ Not without written permission |

---

## Internal use at a for-profit company

**Using these skills as tools in your daily work at a for-profit employer is within the intent of this license.** "NonCommercial" here means *do not sell the skills or build a paid offering out of them*. It does not mean your employer must be a nonprofit. A manufacturer, a health-tech company, a bank, and a SaaS company can all have their PMs use these skills to do their jobs.

The line is what you do with the **skills themselves**:

- Using them to do your work: fine.
- Selling them, or wrapping them into something you sell (a paid course, a consulting deliverable that *is* the skills, a commercial product or service): needs written permission.

## Who owns what you produce with them

**What you produce by *using* the skills is yours.** The PRD, analysis, roadmap, or interview guide you create with a skill is your work product (or your employer's, per your employment terms). It is not an adaptation of the skill, and the share-alike requirement does not attach to it.

Share-alike applies when you distribute **an adapted version of the skills themselves**: a modified `SKILL.md`, a forked template, a remixed skill pack. In that case, license your adaptation under CC BY-NC-SA 4.0 and credit the original.

## Attribution

If you share the skills or an adaptation outside your organization, credit **Dean Peters, [Product-Manager-Skills](https://github.com/deanpeters/Product-Manager-Skills)**, link the license, and note what you changed.

## Not sure?

[Open an issue](https://github.com/deanpeters/Product-Manager-Skills/issues) and describe your use. If you're using these skills to get better at the craft and to help others do the same, the answer is almost certainly yes. For commercial uses (selling, bundling, paid training), ask first and get written permission.

---

## Code (MIT) vs. content (CC BY-NC-SA 4.0) boundary

Multi-host packages (`packages/opencode/`, `packages/pi/`, `packages/mcode/`) use split licensing at the file and directory level instead of one license covering the whole package:

| Scope | License | What you may do |
|---|---|---|
| Original root DSH bundle and its bundled scripts: the root `dsh-pm-mode` bundle, `cordis.patch.yml`, `scripts/sync-skills.py`, `scripts/curated_metadata.py`, `scripts/validate.py`, `scripts/validate-dsh.mjs`, and the root `skills/` / `locale/` / icon assets | **CC BY-NC-SA 4.0** (`LICENSE`, at the repository root; also shipped as `LICENSE-CC-BY-NC-SA-4.0` in each `pm-mode-*` package) | Internal use, modification, and redistribution are allowed; sharing an adaptation outside your organization requires crediting Dean Peters, noting what changed, and licensing it under CC BY-NC-SA 4.0; selling the skills themselves as a paid product, course, bootcamp, or consulting deliverable requires written permission |
| Adapted content: every skill body under `skills/` in each package, `persona.md`, the Chinese descriptions in `pm-manifest.json` (OpenCode and Pi packages only), and editorial text generated from `src/persona/` | **CC BY-NC-SA 4.0** (see `LICENSE` at the repository root and each package's `LICENSE-CC-BY-NC-SA-4.0`) | Same CC BY-NC-SA 4.0 terms as above |
| Multi-host adapter code and newly added multi-host tooling: adapters `packages/opencode/src/`, `packages/pi/src/`, `packages/mcode/hooks/pm-hook.mjs`, `packages/mcode/scripts/install.mjs` (shipped in the matching `pm-mode-*` packages and in the source repository), plus source-repository-only tooling `scripts/build-hosts.mjs`, `scripts/validate-hosts.mjs`, `scripts/pack-release.mjs` and tests (`tests/`, `packages/*/test/`) (source repository only). None of these ship in the root DSH tarball. | **MIT** (see `LICENSE-MIT` at the source repository root; each `pm-mode-*` package also ships its own `LICENSE-MIT` for its bundled adapter code) | Use, modify, redistribute, and include in commercial products freely, keeping the copyright and permission notice |

Mixed packages keep the `"license": "SEE LICENSE IN LICENSE.md"` field in `package.json`, and each package's `LICENSE.md` indexes which files fall under which license. The root `dsh-pm-mode` npm tarball ships only the CC-licensed bundle and content (including `LICENSE` and the bundled original DSH scripts such as `scripts/sync-skills.py`, `scripts/curated_metadata.py`, `scripts/validate.py`, and `scripts/validate-dsh.mjs`); it does not include `LICENSE-MIT` or any MIT-licensed adapter/tooling code. The MIT-licensed multi-host adapter code lives in the source repository and is also distributed inside the matching `pm-mode-*` packages; the MIT-licensed build, validation, and packaging scripts (`scripts/build-hosts.mjs`, `scripts/validate-hosts.mjs`, `scripts/pack-release.mjs`) and tests live in the source repository only and are not shipped inside the `pm-mode-*` npm packages. None of the MIT-licensed code is shipped in the root DSH tarball. The MIT license covers only the original code in its table row and does not remove the NonCommercial or ShareAlike obligations that apply to the CC BY-NC-SA 4.0 content. Outputs you create with the skills (PRDs, analyses, roadmaps, etc.) still belong to you and do not trigger ShareAlike.

---

*Related: the companion [product-manager-prompts](https://github.com/deanpeters/product-manager-prompts) library has its own `LICENSING.md`, which governs that repo.*
