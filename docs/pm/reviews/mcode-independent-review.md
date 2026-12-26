VERDICT: CONDITIONAL_PASS

## 1. 审核者身份与环境

- 身份：独立第三方审核员，未参与实现；以 MiniMax Code（MCode）插件运行时与跨端安装体验视角独立审核。
- 宿主/模型：MiniMax Code CLI `0.7.4` 环境，运行模型标识 `deepseek-v4.1-flash-fireworks`。
- 审核对象：当前临时快照仓库（基线 `6f35d36`）未提交实现与预构建产物，`packages/{opencode,pi,mcode}`，以及上级目录 `../release-assets/` 的 4 个 tarball。
- 审核方式：只读代码/运行时源码检查、只读 CLI 帮助与本机 MCode 0.7.4 实现核对、临时 `MINIMAX_DATA_DIR` 真实安装/快照验证、离线测试与打包检查；未修改仓库或真实宿主配置，未执行任何真实安装到全局、`npm publish`、联网模型调用或交互式 TUI。

## 2. 我实际执行的命令与结果

以下命令均在当前审核仓库执行；涉及宿主 CLI 的均只读或使用系统临时目录隔离。

- `git status --short && git diff --stat && git ls-files --others --exclude-standard`
  - 退出码 `0`。确认改动面为 7 个已跟踪文件修改（`.github/workflows/test.yml`、`CHANGELOG.md`、`LICENSING.md`、`README.md`、`README.en.md`、`THIRD_PARTY_NOTICES.md`、`package.json`）及新增 `packages/`、`scripts/build-hosts.mjs`、`scripts/validate-hosts.mjs`、`scripts/pack-release.mjs`、`src/`、`tests/`、`docs/`、`LICENSE-MIT`。
- `npm run test:hosts`
  - 退出码 `0`。`111` 个测试全部通过（`111 pass / 0 fail`），覆盖 OpenCode、Pi、MCode 契约、Hook、状态机、安装脚本、打包脚本与根仓库测试。
- `npm run validate:hosts`
  - 退出码 `0`。输出 `validate-hosts PASS`；根 DSH 护栏、三包 101 技能/24 入口/77 后台清单、许可证与 MCode 插件清单校验通过。
- `npm run build:hosts -- --check`
  - 退出码 `0`。`check PASS (opencode, pi, mcode)`；确认当前生成物已是最新且确定性一致。
- `PYTHONDONTWRITEBYTECODE=1 python3 -B scripts/validate.py`
  - 退出码 `0`。DSH 原生校验通过（101 技能、24 可见/77 模型侧、2 示例命令 rc=0、EntryTree/SkillRegistry 检查通过）。
- `mcode --version; mcode plugin --help; mcode plugin list --help; mcode plugin remove --help`
  - 退出码 `0`。确认 MCode 版本 `0.7.4`，`plugin list` 支持 `--available --json`，`plugin remove <plugin[@marketplace]>` 用法与 README 一致。
- `pi --version; pi install --help; pi remove --help; pi update --help`
  - 退出码 `0`。Pi 版本 `1.11.0`；确认 `pi install <source>`、`pi remove <source>`、`pi update [source|--extensions]` 语法与 README 一致。
- `opencode --version; opencode plugin add --help; opencode plugin remove --help; opencode plugin --help`
  - 退出码 `0`。OpenCode 版本 `v2.6.7`；确认 `opencode plugin add <package>`、`opencode plugin remove <package>` 语法与 README 一致。
- `web_fetch https://opencode.ai/config.json`
  - 成功获取 OpenCode 当前 JSON Schema。确认 `plugins` 为数组，元素允许 `string` 或 `Config.Plugin.EntryEncoded`，后者仅允许 `package` 与可选 `options`（`additionalProperties: false`），与 README 中的字符串形式及 `{ "package": ..., "options": ... }` 写法完全一致。
- 临时目录 MCode 安装/卸载闭环（**仅临时 `--data-dir`，未触碰真实 `~/.minimax`**）：
  - 解压 `../release-assets/pm-mode-mcode-0.1.0.tgz` 到含中文和空格的临时路径 `/tmp/.../解压 测试/package`，从 `/tmp` 非仓库 cwd 执行 `node .../package/scripts/install.mjs --install --data-dir "/tmp/.../mcode 数据目录"`；退出码 `0`。
  - 验证 `--dry-run` 未创建目标目录；实际安装复制 `326` 个文件、`101` 个 `SKILL.md`、`24` 个原生入口；目录 `0755`、文件 `0644`。
  - 执行 `MINIMAX_DATA_DIR="/tmp/.../mcode 数据目录" mcode plugin list --available --json`；退出码 `0`，输出 `pluginId: "pm-mode@local"`、`installed: true`、`enabled: true`、`capabilities.skillCount: 24`、`appCount: 0`、`mcpServerCount: 0`。
  - 执行 `--uninstall`；退出码 `0`，目标被移除；重复 `--uninstall` 退出码 `0` 且幂等；再次 `--install` 成功，重新安装后 `101` 个技能。
  - 临时目录已通过 shell `trap` 清理。
- MCode 真实物化快照复核（临时 `MINIMAX_DATA_DIR`）：
  - 安装后执行 `MINIMAX_DATA_DIR=... mcode plugin list --json`，确认 MCode 在 `<dataDir>/v2/plugin-hook-cache/sha256-tree-v1-<hash>/` 生成真实只读快照。
  - 快照内 `SKILL.md` 数量 `101`，`hooks/pm-hook.mjs`、`persona.md`、`skills/problem-statement/template.md` 均存在。
  - 从该快照目录以 MCode Hook 协议直接执行：`UserPromptSubmit` 激活输出 `event: "UserPromptSubmit"`、`chars: 16072`，人设中的技能根路径确实指向快照内 `skills/`。
- MCode Hook 直接协议模拟（从临时复制目录执行 `hooks/pm-hook.mjs`，使用 `PLUGIN_ROOT`/`PLUGIN_DATA` 环境变量）：
  - 未激活普通 prompt：stdout `0` 字节。
  - `/pm-write-prd 客服收件箱重构`：输出单个 `hookSpecificOutput` 对象，`hookEventName: "UserPromptSubmit"`，`additionalContext` 约 `15042` 字符，`{{SKILLS_ROOT}}` 已替换为绝对路径。
  - 已激活后 `SessionStart`（`source: "resume"`）：输出 `hookEventName: "SessionStart"`，首行标明「会话恢复：PM 模式已恢复」。
  - `退出产品经理模式`：输出 `hookEventName: "UserPromptSubmit"`，仅 `41` 字符退出说明。
  - 77 后台技能展开包络 `<skill_content name="problem-statement">`：stdout `0` 字节，确认不触发 PM 模式。
- 三包 `npm pack --dry-run --json`（在各自包目录）：
  - 退出码 `0`。
  - `pm-mode-opencode`：`324` 文件，含 `101` 个 `SKILL.md`、`src/`、三份许可/声明文件；无 `test/`、`e2e/`。
  - `pm-mode-pi`：`325` 文件，含 `101` 个 `SKILL.md`、`src/extension.ts`、`typebox`/宿主 peer 声明所需文件；无测试垃圾。
  - `pm-mode-mcode`：`328` 文件，含 `101` 个 `SKILL.md`、`hooks/`、`scripts/install.mjs`、三份许可/声明文件；无测试垃圾，不含 `pm-manifest.json`（运行时不需要）。
- 发布 tarball 检查：
  - `tar -tzf` 列出 4 个 tarball 条目；`cd ../release-assets && shasum -a 256 -c SHA256SUMS.txt` 退出码 `0`，4 个 SHA-256 全部 `OK`。
  - 解包后与当前 `packages/{opencode,pi,mcode}` 做 `diff -rq`：仅测试/e2e（及 MCode 的 `pm-manifest.json`，构建产物但不打包）存在目录内额外文件；其余发布文件逐字节一致。根 DSH tarball 与当前根仓库的发布文件一致。
  - 4 个 tarball 均未发现 `test/`、`e2e/`、`__pycache__`、`.pyc`、`.DS_Store`、`.env` 或敏感文件；许可证文件均存在。
- 本机 MCode 0.7.4 运行时只读核对：
  - 阅读 `/Users/kevin/.minimax-code/releases/0.7.4/lib/node_modules/@minimax-ai/code/chunks/chunk-66K6XTTT.js`（Hook 引擎与 Skill 工具实现）及 `chunk-YYSTRBDA.js`。
  - 确认 `timeout` 为秒（1–10，`aen` 转 `timeout * 1000`，默认 5000ms）；`${PLUGIN_ROOT}` 等占位符经 `obt` 展开；插件 Handler 无 `origin` 时注入 `PLUGIN_ROOT`、`PLUGIN_DATA`、`CLAUDE_PLUGIN_*` 等环境变量；`SessionStart`/`UserPromptSubmit` 输入包含 `hook_event_name`、`session_id`、`prompt`、`cwd`；stdout 仅接受 `hookSpecificOutput.hookEventName` 与 `additionalContext`（MINIMAX 格式）。本包 Hook 输出与该契约匹配。
  - 确认 MCode `composer` 将插件技能转换成 `usage: /<name> [instructions]`、`composerTemplate: /<name> `、`invocationKind: "skill"`；`skill` 工具 schema 参数确为 `name`（`Hoe`/`k9t` 定义），因此 24 个原生技能的 `/名称` 示例与 `ARGUMENTS:`/原消息取参数说明成立。
  - 确认 `beginTurn` 在同一轮可先运行 `SessionStart` 再运行 `UserPromptSubmit`，`NH` 用 `Rd` 换行拼接多个 `additionalContext`；`pluginHookContext` 被拼入当前用户消息内容。
- **未执行的检查及原因**：
  - 未运行 `node packages/mcode/e2e/e2e.mjs`：该脚本开头会调用 `scripts/build-hosts.mjs`，会改写仓库生成物，违反本次“不修改仓库文件”的只读纪律；已用临时目录安装/MCode CLI/物化快照/Hook 协议实测代替。OpenCode、Pi 的真实宿主 E2E 同样未运行（依赖本机宿主服务与较长运行时间），但其离线单测/契约测试已由 `npm run test:hosts` 全量覆盖并通过。
  - 未执行真实 MCode LLM 对话轮（`mcode exec` 按 README 说明需要登录托管账号），也未运行任何交互式 TUI。
  - 未对真实 `~/.minimax`、`~/.pi`、`~/.config/opencode` 执行任何写操作。

## 3. 分级问题清单

### P0（阻断开源发布）

无。

### P1（发布前应修）

- `[packages/mcode/hooks/pm-hook.mjs:223-241，packages/mcode/README.md:10]` 已开启 PM 模式的每个普通 `UserPromptSubmit` 都返回完整人设（约 15,000 字符）；MCode 会把它拼进用户消息上下文并保存，长会话会按轮持续累积，且会话恢复/压缩时 `SessionStart` 与 `UserPromptSubmit` 会在同一轮各注入一份，产生约两份重复人设。
  - 触发条件与证据：任意已开启 PM 模式的 MCode 会话；我们在临时目录直接执行 Hook 证实已激活会话的每轮 `UserPromptSubmit` 都输出约 15,042 字符，且 `SessionStart`（resume/compact）也会输出完整人设。只读核对 MCode 0.7.4 运行时 `beginTurn` 显示同一轮可运行 `SessionStart`（新激活插件或压缩后）与 `UserPromptSubmit`，并通过 `NH` → `Rd` 以换行拼接 `additionalContext`；`pluginHookContext` 随后被拼入用户消息文本，因此不是仅当轮临时字段。当前 README 只写“每轮注入约 15–16 KB……可抵抗对话压缩”，未说明每轮累计的上下文/token 代价，也未说明 resume/compaction 同轮双份注入。
  - 最小修复建议：在 `evaluateTransition` 中让普通已开启轮次（`active`）返回 `outputKind: "none"`，只在进入模式时注入完整人设，并在 `SessionStart` 的 `resume`/`compact` 场景注入一次（`parseHookInput` 已经读取了 `source` 字段，可直接利用）；同时避免 `SessionStart` 与同轮 `UserPromptSubmit` 重复注入。把 README 从“每轮注入”改为“进入/恢复/压缩后注入”，并如实说明上下文占用策略。

### P2（可选改进）

- `[src/persona/hosts/mcode.md:22-24，packages/mcode/skills/pm-write-prd/SKILL.md:36]` `pm-write-prd` 正文写“路径见 skill_resources”，但 MCode `skill` 工具对插件技能的返回体只有 `Base directory for this skill: ...` 和空的 `<!-- <skill_files> placeholder ... -->`，没有 `skill_resources` 区块。Persona 已有 Base directory 相对路径规则，模型通常能绕过，但这是 MCode 适配的一条明确缝隙。最小修复：在 `src/persona/hosts/mcode.md` 的技能加载规则中补一句：“MCode 的 skill 工具输出可能不含 `skill_resources`/`skill_files`；读取模板或附件时一律按 `Base directory` 拼相对路径（如 `template.md`），不要等待该字段。”
- `[packages/mcode/README.md:10]` 文案数字/单位不准确：`packages/mcode/persona.md` 实测为 `14,682` 字符、`29,910` 字节；临时安装环境替换占位符后约 `15,042` 字符，物化快照路径下约 `16,072` 字符，不是“15–16 KB”字节数。建议改为“约 1.5 万字符（UTF-8 约 30 KB）”并同步 P1 的注入频率描述。
- `[README.md:236]` 中文发布说明“在**各自包目录**执行 `npm publish packages/<host>`”路径关系错误：在包目录内该相对路径不存在；`README.en.md:133` 写的是在各自包目录执行 `npm publish`，两者不一致。最小修复：改为“在仓库根执行 `npm publish packages/<host>`，或在各自包目录内执行 `npm publish`”。
- `[packages/mcode/README.md:87]` 卸载示例只给了源码仓库路径 `node packages/mcode/scripts/install.mjs --uninstall`，未给 Release tarball 解包后的 `node package/scripts/install.mjs --uninstall` 路径；根 README 同样存在该缺口，用户从 tarball 安装后需要自行推断。建议两处同时列出两种路径。
- `[.github/workflows/test.yml:64-91]` `pack-check` job 只在仓库根执行 `npm pack --dry-run`，只验证根 DSH 包；三个新增 `packages/*/package.json` 的 npm 发布内容未在该 job 中逐一校验（虽然 `hosts` job 的 `pack:release` 会间接验证 tarball）。最小修复：对 `packages/opencode`、`packages/pi`、`packages/mcode` 各执行一次 `npm pack --dry-run --json`，分别断言 `101` 个 `SKILL.md`、无测试/pycache、`src/`/`hooks/`/`scripts/install.mjs` 及三份许可证/声明文件存在。
- `[packages/mcode/scripts/install.mjs:98-102]` `formatCommandPrefix` 在 Windows 上仍输出 POSIX 形式 `MINIMAX_DATA_DIR="/path" mcode ...`，PowerShell/cmd 用户无法直接复制执行。最小修复：按 `process.platform === "win32"` 输出 PowerShell `$env:MINIMAX_DATA_DIR="..."; mcode ...` 或 cmd `set MINIMAX_DATA_DIR=...` 提示，或者只打印无前缀的通用说明。

## 4. 专项核对结论

1. **MCode Preview 插件与真实 MCode 运行时契合度：✅（主体） / ⚠️（注入频率与一处技能引导细节）**
   - `plugin.json` 字段、`hooks/hooks.json` 的事件名、`timeout: 3`、`${PLUGIN_ROOT}` 命令写法、`SessionStart`/`UserPromptSubmit` 输入读取与 stdout JSON 结构均已通过真实 MCode 0.7.4 运行时源码核对；MCode 实测识别 `pm-mode@local`、`skillCount: 24`，生成只读快照含 101 个 `SKILL.md` 及 `template.md`。
   - 24 个原生技能确实进入 MCode 技能目录/`/` 菜单；宿主 `skill` 工具参数确为 `name`；`/名称` 模板和 `ARGUMENTS:`/原消息取参在 MCode composer 调用链下成立；77 个后台技能并未注册，且实测扫描 101 个技能正文后，`skill 工具`/`skill tool` 引用只出现在 7 个用户入口技能中（77 个后台技能正文为 0 处），persona 明确把后台引用映射为 `read`，因此不会误导模型对 77 技能误调 `skill` 工具。
   - `persona.md` 已明确覆盖「77 后台用 read、不调用 skill 工具」、「Base directory 父目录规则」、「<BASE_DIR> 替换」等冲突；只缺 `skill_resources` 空区块的显式说明（P2）。
   - 未验证项：真实已登录 MCode 会话中的模型实际对话行为与 read 工具在桌面权限门禁下的外部路径审批体验，仓库 README 已在“未验证项/手动验收”中如实披露。整体仍属于软隔离 Preview，未伪装成 DSH 的硬 preset 隔离。

2. **安装/升级/卸载脚本与真实 MCode CLI 行为：✅（主体） / ⚠️（Windows 提示文案、文档路径）**
   - 实测空格+中文路径、中文数据目录、非仓库 cwd、dry-run 零写入、`MINIMAX_DATA_DIR`/`--data-dir` 优先级、原子替换、卸载幂等、重新安装闭环均正常；`mcode plugin list --available --json` 真实识别并显示 `skillCount: 24`。
   - `mcode plugin --help`、`plugin list --help`、`plugin remove --help` 与 README 命令一致；脚本不调用 `mcode`、不写真实配置目录，所有权/symlink 防护单测通过。
   - 仅发现 Windows 命令提示为 POSIX 语法（P2），不影响脚本本身路径解析与安装功能。

3. **三端 README 命令与真实 CLI 参数核对：✅（主体） / ⚠️（根 README 发布命令措辞）**
   - `pi install/remove/update`、`opencode plugin add/remove`、`mcode plugin list/remove/disable/enable` 的语法均与实际 `--help` 输出一致；Pi 的 `peerDependencies` 写法符合 Pi 1.11.0 官方 `docs/packages.md`（host-provided 包使用 `"*"` peer，不放进 dependencies）。
   - OpenCode v2.6.7 配置 schema 实际确认 `plugins` 支持字符串与 `{ package, options }` 对象，README 写法成立。
   - 根 README 的 `npm publish packages/<host>` 位置说明存在 P2 措辞错误；MCode tarball 卸载路径覆盖不完整（P2）。

4. **Release tarball 与 npm 发布就绪度：✅（主体） / ⚠️（CI pack-check 覆盖范围）**
   - 4 个 tarball 的 SHA-256 全部校验通过；与当前构建目录逐字节一致（仅排除测试/e2e/非运行时 manifest）；许可证文件与各包 `LICENSE.md`/`package.json` 的 `files` 声明匹配，无测试垃圾或敏感文件。
   - 各 `package.json` 的 ESM/入口/`pi`/`exports`/`license`/`repository`/`files` 合理；MCode 包不依赖未打包的 `pm-manifest.json`，运行时从自身 `persona.md` 与 `skills/` 读取，临时 tarball 安装验证通过。
   - `.github/workflows/test.yml` 新增 `hosts` job 的命令在 Ubuntu + Node 22 上自洽：显式安装 PyYAML、无 macOS 绝对路径依赖、`sha256sum` 可用、权限为 `contents: read`；仅 `pack-check` 只检查根包（P2）。

5. **其他 P0/P1 代码问题**：除上述 P1 上下文重复注入外，未发现其他 P0/P1 级功能性、安全性或隔离绕过问题；Hook 状态文件哈希防路径穿越、原子写入、权限、昵称/否定词退出逻辑、安装脚本 symlink/ownership 保护均有测试并通过。

## 5. 开源发布建议

建议在修复 P1 的「每轮/双份人设注入」后再开源，或至少在发布说明中明确告知这是高上下文成本 Preview 行为并给出关闭方式；当前功能链路、安装卸载、MCode 协议与发布 tarball 自洽，Preview 边界披露总体诚实，适合以 Preview 形态发布。开源前必做事项：先修复 P1 注入频率并同步 README 文案，再处理 P2 中的 `skill_resources` 说明、根 README 发布命令、MCode tarball 卸载路径和 CI 三包 pack 校验；Windows 命令提示可以顺手修。整体实现扎实，尤其是 MCode Hook 的防御性解析、真实快照验证、tarball 自包含性和各端隔离设计，均未发现阻断性缺陷。
