VERDICT: CONDITIONAL_PASS

## 1. 审核者身份与环境（宿主、所用模型、审核范围）

- 身份：独立第三方审核员（未参与实现）。当前运行宿主为 DeepSeek Harness（DSH）`0.3.0-rc.5`（`dsh --version` 实测），使用 `deepseek-flash` 模型与原生 `standard` 编码预设。
- 审核目录：独立临时快照 `/private/var/folders/cv/g81y31v56gqbb65v50dpc7hc0000gn/T/opencode/pm-independent-reviews/dsh-repo`（基线 commit `6f35d36`，含未提交改动与预生成产物）。只读检查 `../release-assets/`。
- 审核范围：DSH 零回归硬指标；`scripts/build-hosts.mjs` / `tests/build-hosts.test.mjs` 及生成物；101 个技能 frontmatter YAML 序列化；`cordis.patch.yml` 人设与 `src/persona/` / 三端 persona 保真度；OpenCode / Pi / MCode 适配器实现与机制一致性；README / 方案书 / 验收报告声称核对；4 个发布 tarball 与 `SHA256SUMS.txt`。
- 纪律：未修改任何仓库文件或 git 状态；未执行 `dsh plugin` 子命令，未读写 `~/.dsh/profiles`；未读取凭证、密钥、`.env`；未安装 npm 包、未发布；测试均在只读、系统临时目录或隔离临时副本中执行。最终 `git status --short` 与初始一致。

## 2. 我实际执行的命令与结果（逐条：命令、退出码、关键输出摘要）

1. **`git status --short` / `git diff --stat` / `git diff --name-only` / `git ls-files --others --exclude-standard` / `git log --oneline -3`**
   - 退出码 0。基线 `6f35d36`。仅 `README.md`、`README.en.md`、`CHANGELOG.md`、`LICENSING.md`、`THIRD_PARTY_NOTICES.md`、`package.json`、`.github/workflows/test.yml` 为已跟踪修改；其余 `LICENSE-MIT`、`docs/`、`packages/`、新增 3 个脚本、`src/`、`tests/` 均为 untracked。共 1002 个 untracked 文件（其中约 965 个为生成物形态）。
   - 受保护文件检查 `git status/diff -- cordis.patch.yml skills skills.manifest.json upstream.lock.json scripts/sync-skills.py scripts/curated_metadata.py scripts/validate.py scripts/validate-dsh.mjs LICENSE assets locale icon.svg .gitignore`：退出码 0，无任何改动输出。

2. **`cat .gitignore` / `git check-ignore -v packages/...` / `git log --all -- .gitignore` / `ls -la`**
   - `.gitignore` 不存在（`cat` 退出码 1）；`git check-ignore` 无输出；`git log --all -- .gitignore` 无提交；根目录存在 `.gitattributes`、`.npmignore`，但无 `.gitignore`。

3. **`PYTHONDONTWRITEBYTECODE=1 python3 -B scripts/validate.py`**
   - 退出码 0。输出：`Python validation passed: 101 skills (24 user-visible, 77 model-only)...`；`Schema/entryListProblem/!!js checks on 22 leaf rows: OK`；`Real EntryTree + scope skill runtime check: bundled total=101 userInvocable=24 modelInvocable=101, globalLeak=0`；`DSH NATIVE VALIDATION PASSED (target DSH 0.3.0-rc.5)`。

4. **`npm run test:hosts`**
   - 退出码 0。`tests 111 / pass 111 / fail 0 / cancelled 0 / skipped 0 / todo 0`，耗时约 7.2s；覆盖 MCode、OpenCode、Pi 契约/单元测试及 build/pack 测试。

5. **`npm run build:hosts -- --check`**
   - 退出码 0。`source: 101 skills ... replacements: defaultEntry=49 workshopDefaultEntry=1 workshopHeadsUp=1 workshopInteraction=1 pmParams=6 pmAttribution=6 navigatorTable=1 navigatorOutput=1 guidedTitle=1 guidedAdaptation=1 guidedHeading=1 guidedPresetRefs=3 navigatorPresetRefs=2`；`check OK packages/opencode: 321 files, 2658975 bytes`；`pi: 321 files, 2659068 bytes`；`mcode: 323 files, 2678504 bytes`；`check PASS`。

6. **`npm run validate:hosts`**
   - 退出码 0。`validate-hosts PASS`：root DSH guardrails OK；三包 package.json / 101 skills / pm-manifest / persona / licenses OK；MCode plugin.json schema / hooks / icon / marker OK；`pending source entries: none`。

7. **`npm pack --dry-run --json`（根包）**
   - 首次因沙箱内 `/Users/kevin/.npm/_cacache` 权限 EPERM 退出 255；改用 `npm_config_cache=/tmp/audit-npm-cache npm pack --dry-run --json` 后退出码 0。解析结果：`dsh-pm-mode-0.1.0.tgz`，332 entries，`skills/<name>/SKILL.md` 恰好 101 个且目录唯一 101；`packages/`、`src/`、`docs/`、`tests/`、`release/`、`LICENSE-MIT`、`.gitignore` 均未混入；非技能文件仅 README/CHANGELOG/LICENSE/LICENSING/THIRD_PARTY_NOTICES/cordis/icon/locale/package.json/4 个 scripts/manifest/lock。

8. **4 个包重新 `npm pack --pack-destination /tmp/...` 并与 `../release-assets/` 对比**
   - 4 次 pack 均退出码 0；sha256 全部与 `release-assets` 字节一致：`dsh-pm-mode-0.1.0.tgz 9a28b467...`、`pm-mode-opencode 08c40981...`、`pm-mode-pi 8ca64c7c...`、`pm-mode-mcode 5dc3dc5b...`。
   - `cd ../release-assets && shasum -a 256 -c SHA256SUMS.txt`：退出码 0，4 个 `OK`。
   - 只读 tar 扫描：4 个 tarball 均恰好 101 个 `package/skills/<name>/SKILL.md`；无 `.env`/凭证/`__pycache__`/`.pyc`/`node_modules`；各包内 Markdown 本地相对链接断链数为 0；各 tarball 成员与当前工作区对应包逐字节一致（root 332、opencode 324、pi 325、mcode 328 文件）。

9. **`timeout 120 node packages/pi/e2e/e2e.mjs --skip-build`**
   - 退出码 0。`E2E PASS: 8/8 steps, 6157ms total`（真实 Pi 1.11.0 + 临时 `PI_CODING_AGENT_DIR` + 本地 mock；真实 `~/.pi/agent/settings.json` 未变化，仓库无 `.pi/` 残留）。

10. **在临时仓库副本运行真实 OpenCode e2e**：`cp -R . /tmp/audit-oc-repo && ... && node packages/opencode/e2e/e2e.mjs`
    - 退出码 0（临时副本已删除，未改本仓库）。真实 OpenCode v2.6.7：`A: 24/24 slash commands ... PASS`、B1/B2/C/D/E/F 全 PASS；`Mock requests: 34 total (unhandled=0)`；最长技能工具消息实测 `43135` chars 未截断；子进程全部退出、临时目录已删除。

11. **MCode 真实 e2e 未执行（原因）**
    - `mcode --version` 退出码 1：沙箱禁止写 `/Users/kevin/.minimax-code/.mcode-active/8703.json`（即便改临时 `HOME` 仍指向该路径），故未运行 `packages/mcode/e2e/e2e.mjs`，MCode 真实宿主注册/物化/启停/Hook 协议声称仅做静态核对；MCode 单元测试已包含在 `test:hosts` 中通过。
    - 另行执行 README 中 `node packages/mcode/scripts/install.mjs --dry-run --data-dir <临时目录>`：退出码 0，输出 `files to copy: 326 / native entries: 24`，确未创建目标目录。

12. **frontmatter YAML 校验（用系统临时内联脚本，无仓库文件残留）**
    - 以 PyYAML 6.0.3 解析三包全部 101×3 个 `SKILL.md`：`bad 0 / desc_mismatch 0`，`name`、`description`（逐值与 manifest 相等）、`license`、`metadata.source/license/tier` 全部合法且值不变。
    - 当前 101 个 description 含特殊字符统计：`:` 10 个、双引号 17 个、单引号 1 个，无换行/`#`；合成测试覆盖冒号、`#`、引号、反斜杠、换行/CRLF/Tab、控制字符均 OK；但 U+0085/U+2028/U+2029 测试出现 PyYAML round-trip 值变化（详见 P2）。

13. **`build-hosts.mjs` 维护场景临时副本探针（不写仓库）**
    - A：把 1 个技能 `**Default entry mode:** Guided ·` 的 `·` 改成 `-` → `loadSourceArtifacts` 退出错误：`replacement count mismatch for defaultEntry: expected 49, got 48`（无文件/行号）。
    - B：在 md 末尾追加 `Use DeepSeek ...` → 通过（无报错）。
    - C：在 md 末尾追加 `DSH 规则：...` → 报错并给出 `skills/prd-development/SKILL.md:664 contains forbidden substring "DSH"`。
    - D：在 `now-next-later-roadmap/assets/roadmap-visual.html` 追加 `<!-- DSH 专用说明 -->` → 通过（非 md 不扫描）。
    - E：在 Default entry mode 行 `·` 后追加大段新规则 → 通过，且新内容被静默丢弃（`count=1`，`IMPORTANT NEW RULE` 不保留）。

14. **文档/声明核对命令**
    - PyYAML 解析 `.github/workflows/test.yml`：jobs = `validate`, `hosts`, `pack-check`（3 个）；所有命令/路径比对：OpenCode README 24 命令表与 manifest 完全一致；MCode `plugin.json` skills 24 项与 manifest `userVisibleNames` 集合完全一致；三包 `pm-manifest.json` 的 `userVisibleNames` 与根 manifest 完全一致。
    - 只读扫描生成包：`grep -rInE "DSH|DeepSeek|dsh-pm-mode|Harness|本预设"` 在 `packages/{opencode,pi,mcode}/skills` 下无命中；但 `ask_user_question`、`skill_resources`、`skill_resources` 相关残留有命中（见 P2）。

15. **未执行项（明确说明）**
    - 未执行任何 `dsh plugin` 子命令、未创建/使用真实 DSH profile，因此验收报告 §3.2 第 1 项的真实 DSH 临时 profile + tarball 会话验证我未复现（按审核纪律禁止操作 profile）。
    - 未执行 Node 22 复核（本环境仅 Node `v25.5.0`，不允许安装包）。
    - 未直接运行 `npm run pack:release`（它会先执行 `build-hosts` 写仓库生成物；已用 `--check` + 4 次独立 `npm pack` 到临时目录 + 与 release-assets 哈希比对替代，另 `tests/pack-release.test.mjs` 已随 `test:hosts` 通过）。
    - `opencode --version` 单独命令因沙箱写日志 EPERM 失败；但隔离副本 e2e 启动的真实 server 报告 `version=2.6.7`。`pi --version` 输出 `1.11.0`。

## 3. 分级问题清单

### P0（阻断开源发布）

无。

### P1（发布前应修）

1. **[`.gitignore`（仓库根缺失）；README.md:27,215；README.en.md:27,121；docs/pm/acceptance-report.md:16,52,92] 生成物“已 gitignore”声明与仓库实际不符，965 个生成文件处于未忽略的 untracked 状态。**
   - 触发条件与证据：`ls -la` 无 `.gitignore`；`git log --all -- .gitignore` 为空；`git check-ignore` 对 `packages/opencode/skills/...`、`packages/opencode/persona.md`、`release/...` 均无输出；`git status --short` 只显示 `?? packages/`，实际 `git ls-files --others --exclude-standard` 有 1002 个未跟踪文件（其中约 965 个为 `packages/*/{skills,persona,manifest,licenses}` 生成物）。验收报告称“全部 38 个新增源码/文档/清单文件均未被 gitignore”，而当前非生成物形态的 untracked 文件为 37 个（加上本应存在的 `.gitignore` 恰为 38），且其“仅复制 Git 可见文件、不含 gitignored 生成物”的干净检出模拟在当前仓库无法按描述成立。直接 `git add -A` 会把三份 101 技能副本、persona 与许可副本一起提交，违反“不提交第二份技能源”的单一事实源约束。
   - 最小修复建议：在仓库根新增精确的 `.gitignore`（注意不能误伤根 `skills/` 与包内源码）：忽略 `/release/`、`/packages/*/skills/`、`/packages/*/persona.md`、`/packages/*/pm-manifest.json`、`/packages/*/LICENSE-MIT`、`/packages/*/LICENSE-CC-BY-NC-SA-4.0`、`/packages/*/LICENSE.md`、`/packages/*/THIRD_PARTY_NOTICES.md`、`/packages/mcode/icon.png`、`/packages/mcode/.pm-mode-package.json`、`**/__pycache__/`、`*.pyc`、`.DS_Store`；必须保留 `packages/*/{src,test,e2e,package.json,README.md}`、`packages/mcode/{hooks,scripts,.minimax-plugin/plugin.json}`、`packages/opencode/src`、`packages/pi/src` 等源文件。根 `.npmignore` 已包含 `.gitignore`，不会影响根 tarball。补全后重跑干净检出模拟并修正验收报告数字/表述。

2. **[scripts/build-hosts.mjs:29-45,144-231,355-385] 单一事实源校验的维护诊断与“无 DSH 残留”兜底存在静默漏网路径。**
   - 触发条件与证据：① 锁定替换计数出错时仅抛 `replacement count mismatch for <key>: expected X, got Y`（见 scripts/build-hosts.mjs:355-360），不提供文件/行号/受影响技能；临时副本探针 A 仅得到该一行错误，维护者需自行在 101 个技能中排查。② `BANNED_SUBSTRINGS` 仅 `["DSH","DeepSeek Harness","dsh-pm-mode"]`（build-hosts.mjs:29），探针 B 追加英文 `DeepSeek` 通过、探针 D 在 HTML 资产追加 `DSH` 也通过（`findBannedSubstrings` 仅遍历 `mdEntries`，非 `.md` 的 HTML/模板脚本原样复制不扫描）；`dsh` 小写、`Harness`、中文“预设”（仅单独检查“本预设”）同样不拦截。③ Default entry mode 正则以 `·.*$` 吞掉整行剩余部分（build-hosts.mjs:149-152），探针 E 在 `·` 后追加的新规则被静默丢弃且计数仍为 49；替换后的非 DSH 文案与 DSH 源内容发生静默分叉。
   - 最小修复建议：让 `neutralizeMarkdown` 记录每次替换的 `relPath:line`，计数失败时输出各文件贡献值与缺失/多余位置；将禁用字符串检查扩展到所有生成的文本文件（至少 `.md`、`.html`、`.py`、`.json`）并补充常见变体（`DeepSeek`、大小写不敏感 `dsh`、`Harness`、`预设` 等）；对默认行采用“保留非 DSH 尾随内容”或明确断言尾随格式并拒绝未知内容；将 `ask_user_question`、`skill_resources` 等 DSH 专有机制词也纳入检查（见 P2）。

### P2（可选改进）

1. **[src/persona/core.md:10,16,22 vs cordis.patch.yml:21,22,25] 核心人设遗漏 DSH 人设中的技能级默认模式优先级与两项细节。**
   - DSH `persona.prefix:25` 明确“独立运行某技能时，默认方式以该技能正文的 `**Default entry mode:**` 行为准（多数 Guided；`incoming-request-advisor` 默认 Context dump）”，`core.md:16` 只写“默认工作节奏是 Guided”，生成后的 `packages/{opencode,pi,mcode}/skills/incoming-request-advisor/SKILL.md:66` 却声明 `Default entry mode: Context dump`；若未加载 `workshop-facilitation`（其 SKILL.md:28 与 guided-context-capture.md:37-40 才写明优先级），系统人设与技能正文对同一入口给出不同默认值。另 `core.md:10` 删除 DSH 的“不主动扫描仓库”，`core.md:9` 删除“直接引用的原话不受字数限制”。
   - 最小修复建议：在 `core.md` 的三种工作节奏段补一句“独立运行某技能时以技能正文 `Default entry mode` 行为准；incoming-request-advisor 默认 Context dump”，并补回“不主动扫描仓库”和“直接引用原话不受贴纸字数限制”。

2. **[packages/opencode/skills/pm-write-prd/SKILL.md:25,36（pi/mcode 同路径同内容）；packages/opencode/skills/workshop-facilitation/references/guided-context-capture.md:25（pi/mcode 同）] 生成的非 DSH 技能仍残留未映射的 DSH 专有工具/包络名称。**
   - 证据：6 个 `pm-*` 主流程的 SKILL.md:25 与 guided-context-capture.md:25 仍写 `ask_user_question`；三端 overlay 实际工具名是 OpenCode `question`、Pi/MCode `questionnaire`，overlay 未建立 `ask_user_question → 宿主提问工具` 的映射；guided-context-capture.md:25 在用户明确要求卡片时会引导调用不存在的 `ask_user_question`（默认不调用路径与 core 一致，故风险有限但会浪费轮次/报错）。`pm-write-prd/SKILL.md:36` 写“路径见 `skill_resources`”，而三端生成的 envelope 只有 `<skill_content>` + `Base directory for this skill` + `<skill_files>`（OpenCode/Pi）或 `read` 规则（MCode），不存在 DSH 的 `<skill_resources>` 标签。
   - 最小修复建议：在 `neutralizeMarkdown` 中替换/改写这些 DSH 术语（如改为中性的“宿主提问卡片工具”“见 Base directory”），并在三端 overlay 明确映射；同时纳入 P1-2 的检查列表，避免后续同步再次漏出。

3. **[packages/opencode/skills/ai-shaped-readiness-advisor/SKILL.md:212,220-227；director-readiness-advisor/SKILL.md:79-85；vp-cpo-readiness-advisor/SKILL.md:128-134；derisk-measurement-advisor/SKILL.md:138-143（pi/mcode 同源）] 4 个交互型后台技能正文硬编码“先打印 1/2/3 模式菜单再同轮问第一题”，与 core.md:22 / workshop-facilitation SKILL.md:27,46 的“禁止双编号/禁止先列模式菜单”冲突。**
   - 证据：这些技能保留 “Before we start... 1. Guided 2. Context dump 3. Best guess” 或 “How do you want to do this? 1. Guided mode...” 后紧跟 “Same turn... ask Context Q1/8 right after the options”；这是共享技能源的既有内容（根 `skills/` 同样存在，本次未改根技能），但在非 DSH 三端同样会被加载，模型在系统人设与技能正文冲突时可能输出被禁止的双编号开场。系统人设通常优先，故列为 P2。
   - 最小修复建议：在 `sync-skills.py` 模板或 `build-hosts.mjs` 的非 DSH 改写中，将这几处 opening prompt 改为“一句话告知默认方式，不列模式菜单”；若保持 DSH 根技能零改动，则仅在非 DSH 生成阶段做定向改写并加测试。

4. **[scripts/build-hosts.mjs:613；scripts/validate-hosts.mjs:593-600,1053；packages/mcode/package.json:13-27；packages/mcode/test/contract.test.mjs:180；packages/mcode/README.md:117；tests/pack-release.test.mjs:241-244] MCode 的 `pm-manifest.json` 生成/校验/契约不一致。**
   - 证据：build-hosts 为 MCode 生成 `pm-manifest.json`，validate-hosts 对所有 host 强制检查该文件，MCode contract 测试也读取它；但 MCode `package.json` 的 `files`、LICENSE.md/THIRD_PARTY_NOTICES、install 白名单与 README 均声明其不分发且 hook 不读取它。结果是从发布 tarball 解包出的 MCode 目录若单独跑 `validate-hosts` 会缺文件失败，且工作区多出一个不分发的产物。
   - 最小修复建议：二选一并保持所有检查一致——要么把 `pm-manifest.json` 加入 MCode 包分发与白名单/许可说明，要么在 build-hosts/validate-hosts/mcode contract 测试中跳过 MCode 的 pm-manifest 生成与校验。

5. **[packages/pi/README.md:80；docs/pm/acceptance-report.md:59] 文档/验收数字小误差。**
   - 证据：Pi README:80 写“其余 23 个入口与 `/pm-*` 入口由 `input` 钩子处理”，但 manifest 的 24 个入口名中不含 `pm`，`input` 钩子实际处理全部 24 个入口名（测试 C 也验证 24 个）；建议改为“24 个入口名”。验收报告:59 记录最长技能工具结果 `43,161 字符`，我在临时副本复跑真实 OpenCode e2e 输出为 `43135` chars（仍 >40000 未截断，结论不变）；建议按最新实测更正数字或说明测量口径。
   - 最小修复建议：修正 Pi README 措辞与验收报告数字，保持证据精确。

6. **[scripts/build-hosts.mjs:69-83] `yamlQuote` 未转义 Unicode 行分隔符（U+0085/U+2028/U+2029），极端字符下 YAML 往返值会变化。**
   - 证据：临时探针显示含 U+2028/U+2029/U+0085 的 description 经 `serializeSkillFrontmatter` 输出后，PyYAML `safe_load` 得到的字符串与原值不一致；当前 101 个 description 已扫描确认不含这些字符，且冒号/引号/`#`/换行/控制字符均正常。
   - 最小修复建议：在 `yamlQuote` 中将这些 Unicode 换行分隔符转义为 `\u0085` / `\u2028` / `\u2029`，并补一条回归测试。

## 4. 专项核对结论

- **DSH 受保护文件与根 `package.json`**：✅ 无受保护文件改动；`cordis.patch.yml`、根 `skills/`、`skills.manifest.json`、`upstream.lock.json`、`scripts/{sync-skills.py,curated_metadata.py,validate.py,validate-dsh.mjs}`、`LICENSE`、`assets/`、`locale/`、`icon.svg` 均无 diff；根 `package.json` diff 仅新增 4 个 `scripts`（`build:hosts`、`validate:hosts`、`test:hosts`、`pack:release`），无生命周期脚本、无 workspaces/dependencies。
- **`.gitignore` 追加项与 DSH 发布文件误伤**：❌ `.gitignore` 根本不存在（不是“追加项”）；根 tarball 未受影响，但文档/验收声称已忽略生成物不实，存在误提交生成物风险（P1-1）。若按建议补建，必须避免忽略根 `skills/` 与包内源码。
- **真实 DSH 校验与根 tarball**：✅ `python3 -B scripts/validate.py` 通过真实 schema/EntryTree（`globalLeak=0`，target 0.3.0-rc.5）；根 `npm pack --dry-run --json` 恰好 101 个 `SKILL.md`，无 `packages/`、`src/`、`docs/`、`tests/`、`release/`、`LICENSE-MIT`。
- **构建确定性、测试与发布物一致性**：✅ `build:hosts -- --check` 通过；`test:hosts` 111/111 pass；三包生成文件与 4 个 release tarball 逐字节一致，4 个 tarball 重新 pack 的 sha256 与 `release-assets/SHA256SUMS.txt` 全部匹配；tarball 内无敏感/缓存文件，Markdown 本地链接断链 0。
- **上游同步可持续性与禁用残留兜底**：❌ 锁定计数报错无可定位文件/行号；禁用子串表不完整且不扫描非 md 技能资产；Default entry mode 替换会静默吞掉 `·` 后新内容（P1-2，已用临时副本探针验证）。当前生成物对字面 `DSH`/`DeepSeek`/`Harness`/`本预设` 扫描为 0，但 `ask_user_question`、`skill_resources` 等机制残留仍在（P2-2）。
- **Frontmatter YAML 序列化**：✅ 全部 101×3 个 `SKILL.md` 经 PyYAML 解析合法，description 与 manifest 逐值一致；冒号/引号/反斜杠/换行/控制字符均正确转义（P2-6 仅涉及当前未出现的 Unicode 行分隔符边界）。
- **人设迁移四条不变量与细则**：⚠️ PM 岗位隔离、24/77 分层、`pm-*` non-interactive 覆盖、Guided 纯文本一次一问可插话及 ABC/中文短要点/证据纪律/交付纪律/子代理禁问/长技能保护在 `core.md` 与三端 overlay 中基本完整保留；但遗漏技能级 Default entry mode 优先级（尤其 `incoming-request-advisor`）及“不主动扫描仓库”等细节，且部分技能正文仍保留与系统人设冲突的编号模式菜单/DSH 工具名（P2-1、P2-2、P2-3）。
- **人设规则 vs 各端实际机制/代码**：✅ 命令与入口集合一致：OpenCode 24 命令、Pi `/pm` 与 24 入口、MCode 24 原生 Skill 均与 manifest `userVisibleNames` 完全相同；OpenCode 的 `pm` agent + `pm_skill` + context hook + 替换 `{{PM_AGENT_ID}}` 与真实 v2.6.7 e2e 全 PASS；Pi 的 `/pm on|off|exit|status`、24 直达、pm_skill 激活/恢复、`session_tree`/`new_session` 隔离与真实 1.11.0 e2e 8/8 PASS；MCode hook 的 `/pm`、`/pm-exit`、24 入口识别、77 非入口、状态哈希与占位符替换与静态代码/单测一致。⚠️ MCode 的 `ask_user_question`/`skill_resources` 残留映射不完整；MCode 真实宿主 e2e 因沙箱无法复跑。
- **文档与验收报告声称抽查**：✅ 属实项：根 `package.json` 仅 4 个非生命周期 scripts；`validate.py` 输出、`test:hosts` 111/111、`build:hosts` 321/321/323 与 MCode persona `14,673 chars`、根 pack 101 技能、4 个 tarball 校验和与内容、OpenCode/Pi e2e 结果（Pi 8/8；OpenCode A–F+24/24，`Mock requests 34 unhandled=0`）、CI YAML 3 jobs、README 各端命令表与 manifest 一致。❌/⚠️ 不实或不精确项：README/验收报告“生成物 gitignored”、验收报告“38 个新增文件/干净检出不含生成物”、`43,161` vs 实测 `43,135`、Pi README “23 个入口”；验收报告的 MCode 真实 e2e（14/14）与 DSH 临时 profile 会话安装本次未能在沙箱复现（前者因 `mcode` CLI 写 `~/.minimax-code` 被沙箱拒绝，后者按纪律禁止操作 profile）。

## 5. 开源发布建议（3–6 句：是否建议开源、发布前必做事项、整体评价）

建议**有条件通过（CONDITIONAL_PASS）**：没有发现运行时 P0，DSH 根包实现零回归、校验与打包产物干净且可重现，OpenCode/Pi 真实宿主 e2e 均已复现通过，技术实现整体扎实。开源前必须完成 P1：补建精确的根 `.gitignore` 并确保只忽略生成物、不误伤根 `skills/` 与包内源码，随后修正 README/验收报告中“已 gitignore / 38 文件 / 干净检出”的不实描述并重跑干净检出模拟；同时建议一并修复 `build-hosts.mjs` 的计数诊断与禁用子串兜底（扩展非 md 扫描、补全 DSH/预设/DeepSeek 变体、避免静默丢弃 `·` 后内容）。建议在发布前顺手处理核心人设的 Default entry mode 优先级、残留 `ask_user_question`/`skill_resources`、4 个技能的模式菜单冲突以及 MCode `pm-manifest.json` 契约不一致，避免把已知跨端困惑带入首个开源版本。完成上述修改后重新执行 `build:hosts -- --check`、`validate:hosts`、`test:hosts`、`validate.py`、4 包 pack/SHA 校验与真实 OpenCode/Pi e2e，即可放行开源。
