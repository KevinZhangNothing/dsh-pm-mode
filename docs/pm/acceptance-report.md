# 多宿主 PM Mode 验收与验证证据报告

日期：2026-12-26 初验；2026-12-27 完成三宿主独立 agent 审核与全部 P1/P2 修复后终验  
仓库基线与交付状态：初始基线 commit `6f35d36`；经 Kevin 指令「合入主分支push」，全部实现、测试与审核文档已提交为 `12d7f7592eed2f8374d84f4d13c5248293cd7593`（`feat: add multi-host PM mode adapters for OpenCode, Pi and MCode`，49 文件）并推送至 `origin/main`（GitHub `KevinZhangNothing/dsh-pm-mode`）；随后 Release 下载链接与发布状态补充的文档提交也已推送至 `main`  
执行原则：按 [multi-harness-pm-mode-plan.md](./multi-harness-pm-mode-plan.md)（经本仓库 DSH 插件真实 PM 预设审核产出的 v2 方案）实施；非平凡编码派给独立 Pi worker，协调者亲自重跑全部测试与真实宿主验证，并由全新只读 `pi-task review` reviewer 独立评审。除首轮实现评审外，本报告 §4.2 记录了由 **Pi agent、MiniMax Code（MCode）、DSH 三个真实宿主各自独立运行的第三方审核 agent** 完成的交叉审核及修复闭环。

## 1. 交付物与支持级别

| 产物 | 目录 / 包名 | 版本 | 支持级别 | 核心形态 |
| --- | --- | --- | --- | --- |
| DSH 原生插件 | 仓库根 `dsh-pm-mode` | `0.1.0`（不变） | GA（参考实现） | 原生 Agent Preset `pm` + preset scope `skills/`（101 个，24/77） |
| OpenCode 插件 | `packages/opencode` / `pm-mode-opencode` | `0.1.0` | GA（实测 `v2.6.7`） | `pm` 主代理 + 24 个 `/` 命令 + `pm_skill` 专属工具 + 非 PM 工具移除 |
| Pi agent 扩展包 | `packages/pi` / `pm-mode-pi` | `0.1.0` | GA（实测 `1.11.0`） | 原生 Pi Package + `/pm` 命令 + 24 入口输入支持 + `pm_skill` + 会话状态持久化 |
| MiniMax Code 本地插件 | `packages/mcode` / 发布包 `pm-mode-mcode`（MCode 插件名 `pm-mode`） | `0.1.0` | **Preview**（`0.7.4`） | 24 个原生 Skill + 77 个磁盘 `read` + Hook 进入/恢复/压缩时注入（普通轮零注入不累积）+ 安全复制安装脚本 |

四个发布 tarball 均为**自包含产物**（包含预构建的 `skills/`、`persona.md`、许可与声明文件），用户安装发布包无需构建；仓库内 `packages/*` 下的生成文件不提交 git（根 `.gitignore` 已显式包含 `!.gitignore` 防止被用户全局 gitignore 误遮蔽），避免维护多份技能源。

## 2. 实施相对 v2 方案的调整与依据（全部来自真实 spike 证据）

v2 方案本身规定「先 spike 验证关键 API，再定 GA」。实施前的真实隔离 spike 与后续独立审核证实了若干关键机制，导致以下有意调整（与原方案目标一致，机制更稳）：

1. **非 DSH 包采用自包含 tarball，不强依赖一个先发布的 `pm-mode-core` npm 包**：各包 `files` 打进构建好的 `skills/`、`persona.md`、许可副本，根目录无 npm `workspaces`，包之间独立版本与故障半径。许可按 v2 §5.7「混合产物」条款使用 `license: "SEE LICENSE IN LICENSE.md"`，包内附 `LICENSE-MIT`（适配代码与新增多宿主工具）+ `LICENSE-CC-BY-NC-SA-4.0`（内容）+ `LICENSE.md` 索引 + `THIRD_PARTY_NOTICES.md` 署名与修改说明。根 DSH 包 `name/version/files/exports/dsh` 完全不变，只多 4 个非生命周期 npm scripts（`build:hosts`、`validate:hosts`、`test:hosts`、`pack:release`）。
2. **OpenCode 不使用 `ctx.skill.transform` 全局技能表**：协调者在真实 OpenCode v2.6.7 `serve` 上实测发现，`POST /api/session/{id}/prompt` 携带 `skills:[{id}]` 附件与 `POST /api/experimental/session/{id}/skill`（`resume:false`）都能直接注入技能正文，且**不触发** `ctx.permission.hook("evaluate")`，给非 PM agent 追加 `skill` 的 `deny` 规则也不拦截这两条通道。因此改为：101 个技能完全不进入全局 skill 注册表，仅通过插件自定义工具 `pm_skill` 加载；`context` hook 在非 `pm` 代理请求里删除 `ev.tools.pm_skill`；`execute` 内再次校验 `context.agent`；24 个 `/` 命令执行时先 `switchAgent("pm")` 再用 `session.prompt` 注入 `<skill_content>` 用户消息。支持项目/用户同名技能覆盖优先（`.opencode/skills` > `.agents/skills` > `$XDG_CONFIG_HOME/opencode/skills`（默认 `~/.config/...`）> 包内）；项目覆盖根目录若是指向工作区外的整目录 symlink 会被拒绝，用户级 dotfiles symlink 允许。
   - 备注：OpenCode v2.6.7 的 `GET /api/agent`、`/api/skill`、`/api/command` 列表接口在本机测试中未完整回显 plugin transform 注册项（尽管 agent/skill/command 功能执行均生效），因此验收以真实 API 执行行为断言为准。
3. **Pi 扩展 API 实测修正**：Pi 1.11.0 命令 handler 上下文中没有 `ctx.sendUserMessage`，真实方法在 `pi.sendUserMessage` 上（扩展已用 `pi.sendUserMessage` 并保留兼容回退，流式时 `deliverAs: "followUp"`）。Pi `pi` manifest 写 `skills: []`、`prompts: []` 后实测 0 个本包技能进入原生 `skill:` 命令；24 个用户入口名全部由 `input` 钩子识别拦截，77 个后台技能直通不开启 PM；状态持久化在跨进程 `--session` 恢复、RPC `fork` 分叉到历史分支与 `switch_session` 切回原分支、`new_session` 隔离均由真实 E2E 验证；`session_tree`（TUI `/tree` 交互选择器触发的事件）恢复逻辑由单元测试覆盖（Pi RPC 不暴露 TUI `/tree` 斜杠命令，报告据此如实区分验证层级）。
4. **MCode 保持 Preview 并诚实披露限制**：
   - 24 个入口在插件启用期间对 MCode 全部会话 `/` 菜单可见（MCode 不解析 `user-invocable`），77 个后台技能走 `read` 绝对路径读取；
   - **人设注入收敛（三方审核后修订）**：MCode 0.7.4 会把 `UserPromptSubmit` 的 `additionalContext` 拼入**用户消息正文持久化**，若每轮注入约 1.5 万字符人设会导致 O(N²) 上下文累积。现改为只在**进入模式当轮**（`UserPromptSubmit`）与**已开启会话的 `SessionStart`**（启动、`resume` 会话恢复、上下文压缩 `source: "compact"` 后）注入完整人设（约 1.5 万字符，UTF-8 约 30 KB，替换占位符后远低于 MCode 原生 `additionalContext` 65,536 字符上限）；已开启的普通 `UserPromptSubmit` **stdout 零字节**（只原子刷新状态文件 mtime），既不逐轮累积上下文，也避免 `SessionStart` 与同轮 `UserPromptSubmit` 双份注入；
   - 未在 101 个技能正文加隐形 HTML 注释标记；hook 通过 `/pm`、24 个 `/name`、自然语言开启词与原生展开包络（`<skill_content name>`、`# Skill:`、`Location:`，限定 24 名）识别开启；自然语言进入/退出已过滤疑问句（如「怎样退出产品经理模式？」）与否定句（如「我不想进入产品经理模式」），显式斜杠命令仍直接生效；
   - 状态不在 `SessionEnd` 删除，以便会话恢复（`mcode --continue` / `--session <id>`；hook `source` 协议值为 `"resume"`）时由 `SessionStart` 恢复 PM；30 天惰性 GC 清理过期状态文件（跳过当前会话文件、`.last-gc` 不跟随 symlink 且原子写入）；
   - MCode 0.7.4 的 `mcode exec` 在**全新无登录临时 `MINIMAX_DATA_DIR`** 下强制要求登录 MiniMax 托管账号（返回 `Sign in to MiniMax...`）。本仓库自动化不复制用户凭证、不绕过登录，因此 CI/仓库自动化覆盖真实 MCode CLI 插件识别/物化/启停/卸载与从真实物化快照执行 Hook；真实 LLM 对话轮提供已登录环境下的 2 分钟手动验收清单（见 `packages/mcode/README.md`）。
5. **许可声明精确化**：根 `LICENSE`（CC BY-NC-SA 4.0 与上游逐字节一致）不动；根 `LICENSING.md` 与 `THIRD_PARTY_NOTICES.md` 明确区分：原 DSH bundle 及其随包脚本（`scripts/sync-skills.py`、`curated_metadata.py`、`validate.py`、`validate-dsh.mjs`）随根 DSH tarball 按 **CC BY-NC-SA 4.0** 授权；MIT 仅覆盖多宿主适配器源码与**新增**的多宿主构建/校验/打包脚本及测试（位于源码仓库与 `pm-mode-*` 包内，不随根 DSH tarball 分发）。根 DSH tarball 只含 CC 内容与 `LICENSE`，`package.json` `files` 保持原样未改。

## 3. 协调者亲自执行的验证（非转述 worker 汇报）

本机环境：macOS arm64、Node `v25.5.0` / npm `11.8.0`、Node `v22.24.0`（经 `npm exec --package=node@22` 获取）、DSH `0.3.0-rc.5`、OpenCode `v2.6.7`、Pi `1.11.0`、MCode `0.7.4`。以下均为**三方审核修复完成后在最终工作区/最终 tarball 上重跑**的结果。

### 3.1 离线构建、单元/契约测试与 DSH 零回归校验

| 命令 | 退出码 | 关键结果 |
| --- | --- | --- |
| `npm run build:hosts` | 0 | 替换计数锁定：`defaultEntry=49`、`workshopDefaultEntry=1`、`workshopHeadsUp=1`、`workshopInteraction=1`、`pmParams=6`、`pmAttribution=6`、`navigatorTable=1`、`navigatorOutput=1`、`guidedTitle=1`、`guidedAdaptation=1`、`guidedHeading=1`、`guidedPresetRefs=3`、`navigatorPresetRefs=2`，以及审核后新增的 `skillResourcesRef=1`、`pmAskToolRef=6`、`guidedCardParagraph=1`；生成文件数 opencode 321 / pi 321 / mcode 322；`persona.md` 字符数：opencode 14,325、pi 14,370、mcode 15,089（UTF-8 30,752 字节） |
| `npm run build:hosts -- --check` | 0 | `check PASS (opencode, pi, mcode)`（逐字节一致；检查生成文件内容、`skills/` 下非预期目录/空目录、包根 `STALE top-level` 多余项、mcode `pm-manifest.json` 残留，跳过 `.DS_Store`） |
| `npm run validate:hosts` | 0 | `validate-hosts PASS`：根 DSH 精确护栏、OpenCode/Pi `pm-manifest.json` 与 101/24/77 校验、mcode **不存在** `pm-manifest.json` 且对照根 `skills.manifest.json` 校验 101/24/77、全文本后缀 `BANNED_SUBSTRINGS` 与 `persona.md` 扫描、链接与许可检查全部通过，`pending source entries: none` |
| `PYTHONDONTWRITEBYTECODE=1 npm run test:hosts`（Node v25.5.0） | 0 | **141 tests / 141 pass / 0 fail / 0 skipped**（首轮验收 111/111；第 1 棒基础修复增至 118，第 2 棒 MCode 修复增至 134，第 3 棒 OpenCode/Pi/包根检查增至 139，终审后 P2 打磨增至 141） |
| 真实 Node 22 兼容性复核（Node `v22.24.0` 二进制直跑） | 0 | `node@22` 二进制直跑 `scripts/build-hosts.mjs --check`、`scripts/validate-hosts.mjs` 与 `node --test tests/*.test.mjs packages/*/test/*.test.mjs` 全部 rc=0（**141/141 pass**） |
| `PYTHONDONTWRITEBYTECODE=1 python3 -B scripts/validate.py` | 0 | Python 校验 101 skills（24 可见/77 后台）通过；真实 DSH Electron Node 跑 `validate-dsh.mjs`：22 leaf rows schema OK，EntryTree 挂载 `bundled total=101 userInvocable=24 modelInvocable=101, globalLeak=0`，`DSH NATIVE VALIDATION PASSED (target DSH 0.3.0-rc.5)` |
| 根 tarball 与 `HEAD` 逐字节比对 | — | 最终 `release/dsh-pm-mode-0.1.0.tgz` 内 **326 个文件与 `HEAD` 字节完全一致**（含 `cordis.patch.yml`、全部根 `skills/`、`locale/`、`icon.svg`、`skills.manifest.json`、`upstream.lock.json`、`LICENSE`、4 个原 DSH 脚本）；仅 5 个文档/声明文件（`README.md`、`README.en.md`、`CHANGELOG.md`、`LICENSING.md`、`THIRD_PARTY_NOTICES.md`）与 `package.json` 不同，而 `package.json` 除新增上述 4 个 `scripts` 外所有字段与 `HEAD` 完全相等 |

CI `.github/workflows/test.yml` 包含 3 个 jobs（PyYAML 解析合法）：
- `validate`（原有 Python 3.10/3.12 DSH 校验）：不变；
- `hosts`（Node 22 + Python 3.12 + PyYAML）：build → build `--check` → validate:hosts → test:hosts → `pack:release` → `sha256sum -c` → 无 Python cache 检查；
- `pack-check`（原根包 `npm pack --dry-run` 检查保留，审核后新增）：先 `node scripts/build-hosts.mjs` 生成子包产物，再对 `packages/{opencode,pi,mcode}` 各跑 `npm pack --dry-run --json`，断言 101 个 `SKILL.md`、无 `test/`/`e2e/`/`__pycache__`/`.pyc`/`node_modules`、公共许可与 `persona.md` 齐、各端运行入口齐、mcode 不含 `pm-manifest.json`。

**GitHub Actions 远端真实 CI 验证（已通过）**：commit `12d7f75` 推送后触发的 GitHub Actions workflow `test`（run ID [`52006883983`](https://github.com/KevinZhangNothing/dsh-pm-mode/actions/runs/52006883983)）状态 `completed / success`；通过公开 API 读取其全部 4 个 job 均为 `conclusion: success`（GitHub 托管 Ubuntu `latest` 环境）：
- `Build, test & pack multi-host adapters`（Node 22，含 build/check/validate/141 单测/pack:release/sha256sum）：**success**（约 26s）；
- `Verify npm pack contents`（含新增的三子包 dry-run 断言）：**success**（约 7s）；
- `Validate bundle & skills (Python 3.10)` 与 `(Python 3.12)`：**success**。

**`.gitignore` 与干净检出模拟验证（三方审核 P1 闭环）**：
- 根因：`.gitignore` 文件此前虽已存在于磁盘，但本机用户全局排除文件 `~/.gitignore_global` 第 6 行包含 `.gitignore`，导致 **`.gitignore` 自身被 git 忽略而未跟踪**，`git ls-files --others --exclude-standard` 漏掉 `.gitignore` 并列出 1002 个 untracked 条目（约 965 个为生成物）。
- 修复与实测：根 `.gitignore` 保留全部生成物忽略规则并追加 `!.gitignore`（附说明注释）后：
  - `git status --short` 明确显示 `?? .gitignore`；
  - `git ls-files --others --exclude-standard` 实测输出 **恰好 42 条**（其中非 `docs/` 35 条且包含 `.gitignore` 本身，`docs/pm/` 下 7 条——含方案、本报告、`docs/pm/README.md` 与归档的 4 份三方审核原始报告/索引；归档原始报告前为 38 条），其中 `release/` 或 `packages/*/{skills,persona.md,pm-manifest.json,...}` 等生成物泄漏数为 **0**（Python 断言）；`git ls-files -co --exclude-standard` 的 Git 可见文件总数为 **378** 个。
  - **干净检出模拟**：用上述 `git ls-files -co --exclude-standard -z` 复制全部 Git 可见文件到全新临时目录（确认含 `.gitignore`、不含 `packages/*/skills/`），在副本内实跑 `build:hosts` → `build:hosts --check` → `validate:hosts` → `test:hosts` → `pack:release` → `shasum -a 256 -c SHA256SUMS.txt`（4 个全 OK）→ `python3 -B scripts/validate.py`（rc=0）以及从 `test.yml` 抽取的全部 3 个 `pack-check` `run` 步骤（bash 执行全部 rc=0，输出 `npm pack verified: 332 files, 101 SKILL.md, 0 pycache` 与三包 dry-run OK）——**全部通过**，且干净副本打出的 4 个 tarball 的 SHA-256 与工作区 `release/` 下最终 tarball **逐字节完全一致**（4/4 可重现构建），无 `__pycache__` 残留，临时目录已删除。

### 3.2 真实宿主进程 + 本地 mock 模型端到端（零 API Key、零费用、隔离用户目录）

| 命令 | 结果 | 关键证据摘要 |
| --- | --- | --- |
| 最终根 tarball 真实 `dsh plugin add` + DSH 原生运行时校验 | **PASS** | 创建一次性临时 profile `pm-final-check-42b2ad`，执行真实 `dsh plugin --profile pm-final-check-42b2ad add release/dsh-pm-mode-0.1.0.tgz`：rc=0（pnpm 319ms 安装 `dsh-pm-mode 0.1.0`），安装目录含 101 个 `SKILL.md` 与 `cordis.patch.yml` preset；用后已删除该临时目录，`~/.dsh/profiles` 恢复为原 6 项（`acp`, `desktop`, `headless`, `node_modules`, `sdk`, `web`）。更早一轮对同字节 DSH 运行时文件做过真实 SDK `pm` preset 会话内模型调用原生 `skill` 工具 `{"name":"pm-skills-navigator"}` 成功并返回 `TARBALL_PM_OK`，且最终 tarball 的 DSH 运行时文件与当时及 `HEAD` 逐字节一致，`validate.py` EntryTree 实测 `globalLeak=0`。 |
| `node packages/opencode/e2e/e2e.mjs` | **8/8 scenarios PASS + 24/24 命令 PASS** | 场景 A、B1、B2、C、D、E、E2、F 全 PASS（约 7.6s）。真实 `opencode serve` v2.6.7 隔离 `XDG_*` 与 `HOME`：24 个入口命令逐一执行全部切到 `pm` 并返回正确技能；`pm_skill` 加载后台 `problem-statement` 且用户消息包络完整；最长技能 `ai-shaped-readiness-advisor` 工具结果实测 **43,161 字符**未截断（以 E2E `tool message chars` 指标口径，本轮两次运行均为 43,161）；非 PM `build` 无 `pm_skill` 无 PM 人设；非 PM 强 call `pm_skill` 返回 `LEAK:false`（由第一层宿主 undeclared-tool gate 拦截，插件 `execute` 内 `context.agent` 第二层拒绝由单测直接覆盖）；项目覆盖生效；新增 **E2** 命令失败传播场景：mock 触发不可重试 400 后，`POST /command` 按 v2.6.7 异步机制返回 HTTP 204，会话上下文明确记录 `session.outcome=failed`、`idle.outcome=failed` 与 provider 错误消息、`forcedFailures=1`、无伪造 `CMD_OK`（同时单测直接断言 `cmd.execute` 在 `prompt`/`switchAgent` reject 与 `readSkill` 失败时向上 `throw`）；停用插件后 `pm-discover` 404、`pm` 代理不可用。`Mock requests: 35 total (unhandled=0, forcedFailures=1)`，server1/server2 进程全部退出、临时目录删除。 |
| `node packages/pi/e2e/e2e.mjs` | **9/9 steps PASS（约 8.1s）** | 真实 `pi install` 写入临时 `PI_CODING_AGENT_DIR`；本包原生 `skill:` 命令泄漏数 0（本机全局原有 73 个无关技能按路径归属过滤，不误判）；`/pm` 开启→`pm_skill` 后台技能→`/pm off` 恢复基线工具；24 `/name` 自动开启、77 后台直通；`/pm <入口>` 与序号映射；跨进程 `--session` 恢复、`new_session` 不串；新增 **E3 真实 RPC 分支恢复**：`get_entries` 定位开启 PM 前的 user 消息锚点 → `fork`（`position:"before"`）分叉到未开启 PM 的历史分支，验证后续模型请求 `tools` 无 `pm_skill` 且 system 无 PM 人设 → `switch_session` 切回原会话文件，验证 `pm_skill` 与 PM 人设恢复开启；最后 `pi remove` 干净卸载。真实 `~/.pi/agent/settings.json` mtime/size/SHA-256 不变，无残留子进程。 |
| `node packages/mcode/e2e/e2e.mjs` | **14/14 steps PASS** | 隔离 `MINIMAX_DATA_DIR`；`--dry-run` 零写入；复制安装无 symlink 权限正确；真实 `mcode plugin list --available --json` 得 `pluginId=pm-mode@local installed=true enabled=true skillCount=24`；物化只读快照含 101 技能；日志 0 条相关 hook 错误；disable/enable 切换正常；从**真实物化快照目录**精简 env 执行 hook：未开启普通消息空输出 → `/pm-write-prd` 开启注入（16,948 字符引用快照 `skills`）→ **连续 6 轮普通消息全部空输出且状态保留** → `SessionStart(compact)` 注入 1 份且同轮普通消息零输出（不双注入）→ `SessionStart(resume)` 正常 → 疑问句「怎样退出产品经理模式？」不退出 → 否定句「我不想进入产品经理模式」在新会话不进入 → `/pm-exit` 清空 → 下一轮空输出；快照内 `problem-statement/SKILL.md`（10,223 字节）与 `template.md` 可读；重装幂等、卸载后 `plugin list` 不再列出、tarball 独立安装 hook 注入（16,138 字符）通过。真实 `~/.minimax` 未改动（`plugins/pm-mode` 不存在、`config.yaml` size=16217 与 mtimeMs=1798301531476 前后不变）。 |

### 3.3 发布 tarball 本身解包后的独立复验

最终 `npm run pack:release` 后执行 `cd release && shasum -a 256 -c SHA256SUMS.txt`（4 个全部 `OK`），并做以下独立复验：

- 4 个最终 tarball 成员与 SHA-256 实测：
  - `dsh-pm-mode-0.1.0.tgz`：997,444 字节，sha256 `3ae9f5f0a96ccf5f063dab6dae77c69ea60268a3067e9f6db79a0afa07b9bf9f`，332 个文件、101 个 `SKILL.md`、仅 `LICENSE`（无 `LICENSE-MIT`），非技能文件全部来自根 `package.json` `files`；
  - `pm-mode-opencode-0.1.0.tgz`：931,545 字节，sha256 `df67829205144db046263ad3c4509713a852bf5e37f66170764275406909d91b`，324 个文件；
  - `pm-mode-pi-0.1.0.tgz`：933,068 字节，sha256 `1dd7c1c0ab2b8d25c07eb95d7259cfc523bb6e0de4107292b2f9f31fc888f86c`，325 个文件；
  - `pm-mode-mcode-0.1.0.tgz`：940,114 字节，sha256 `a0ecba26d58e4fcf78fc5a85e050a3cd8d81415fcebf422448a04e54166caba0`，328 个文件（不含 `pm-manifest.json`）。
  （注：补齐三包 `README.md` 内的 Release 下载直链与 `CHANGELOG.md` 说明后，已重新 `pack:release` 并刷新上传上述 5 个版本化附件，使 GitHub 下载到的包内文档与最新提交一致；DSH 运行时文件始终与 `HEAD` 零 diff。）
- **解包后跑真实宿主 E2E**：将 OpenCode tarball 解包到临时布局（`build-hosts` 置为 no-op 桩，E2E 驱动指向解包目录）跑真实 OpenCode E2E：**8/8 场景 + 24/24 命令全 PASS**（`Mock requests: 35 total (unhandled=0)`）；Pi tarball 解包后跑 `e2e.mjs --skip-build --package-dir <解包目录>`：**9/9 steps PASS**（含 E3 分支恢复）。
- **模拟 npm 安装后按裸包名加载**：临时 consumer 目录 `npm install --ignore-scripts --no-audit --no-fund` 同时安装三个新 adapter tarball（rc=0）后：
  - `createRequire`/`import` 按裸包名加载 `pm-mode-opencode` 并执行 `setup`：注册 1 个 `pm` primary agent、1 个工具、24 个命令，`skill.transform` 调用 0 次；
  - `pm-mode-pi` 的 `package.json` `pi.skills` 为 `[]` 且包内磁盘 `skills/` 恰为 101 个；
  - 直接以 `node_modules/pm-mode-mcode/hooks/pm-hook.mjs` 运行 hook：进入注入 16,248 字符（指向 `node_modules/pm-mode-mcode/skills`）、下一轮普通消息 stdout **0 字节**、`SessionStart(source:"compact")` 注入 16,253 字符且 `hookEventName === "SessionStart"`。
  测试临时目录已全部删除。
- **tarball 安全、禁用词与文档链接扫描**：对干净检出副本打出的 4 个 tarball 解包扫描：0 个 `__pycache__`/`.pyc`/`.DS_Store`/`test/`/`e2e/` 文件；4 个 tarball 内所有 Markdown 本地相对链接断链数均为 **0**；三个 adapter tarball 的 `skills/` 全部文本资产与 `persona.md` 中 `BANNED_SUBSTRINGS`（`DSH`、`DeepSeek`、`dsh-pm-mode`、`ask_user_question`、`skill_resources`）命中数为 **0**。

## 4. 独立评审与三宿主独立 agent 交叉审核

### 4.1 首轮实现期 `pi-task review`（全新只读 session）

- **Pi 适配器**：首轮 `PASS`（4 个 P2 已修）；**MCode 适配器**：首轮 `PASS`（5 个 P2 已修）。
- **基础构建/许可/打包 + OpenCode 适配器**：经多轮修复（构建写入 symlink 防护、包内 notices 与 `LICENSING.md` 许可一致性、`SHA256SUMS.txt`/tarball 输出 symlink 防护、MCode 许可文案、`{{PM_AGENT_ID}}` 渲染等）后，全新 session 窄范围复核结论 `PASS`（P0/P1 无）。

### 4.2 三宿主独立第三方 agent 审核（用户指定：利用 Pi agent、MCode、DSH 各自审核）

为避免「自己审自己」，在独立临时目录建立了三份相同的只读快照（各含 `.git` 与预构建产物；发布 tarball 放在只读 `release-assets/`），分别启动三个**真实宿主 agent CLI** 的独立会话执行同一份审核任务包，要求只读审核、不修改仓库/git/宿主配置/凭证，输出带命令证据的 `VERDICT` 与 P0/P1/P2 报告：

| 审核宿主 | 运行方式与模型 | 实际执行与纪律核验 | 结论 |
| --- | --- | --- | --- |
| **MiniMax Code (MCode)** | 本机已登录 MCode CLI `0.7.4` `exec`，模型 `deepseek-v4.1-flash-fireworks`，只读审核提示词 | 运行 399.8s，`rc=0`；自行读取 MCode 0.7.4 运行时 chunk 源码核对 Hook 机制并直接子进程执行 hook 复现；审核前后快照 git 状态完全未变 | `CONDITIONAL_PASS`（P0=0，P1=1，P2=6） |
| **DSH** | DSH `0.3.0-rc.5` 临时 profile 挂载原生 `standard` 编码预设（`sdk-preset` + `deepseek-official/deepseek-flash`） | 运行 376.8s，`rc=0`，107 次工具调用（含临时副本探针 A/B/D/E 实测）；快照 git 状态未变，临时 profile 用后自动删除确认 | `CONDITIONAL_PASS`（P0=0，P1=2，P2=6） |
| **Pi agent** | Pi CLI `1.11.0` `pi --mode json` 隔离会话与 session 目录（`read,bash,grep,find,ls` 工具，模型 `nothing-litellm/deepseek-v4.1-flash-fireworks`） | 在同一持久会话内实际执行 **110 次工具调用**（98 bash + 12 read，含单测/校验/E2E 复跑与 node 探针）完成验证后，在禁用工具的收尾轮输出完整报告（约 12.9k 字符）；快照 git 状态前后未变。注：最初另试 `kimi-coding/k3.2-flash` 因子进程网络挂起已终止，未产出报告，不计入审核结论 | `CONDITIONAL_PASS`（P0=0，P1=2，P2 多项） |

三家结论均为 **`CONDITIONAL_PASS`、P0（阻断发布的运行时/安全漏洞）均为 0**。三份原始审核报告已逐字归档在仓库 [`docs/pm/reviews/`](./reviews/README.md)（含各自运行方式、模型、工具调用与清理核验元数据索引），可随时复核。它们独立发现的问题互补性很强（例如 MCode 审核员结合自家运行时源码抓到了另两家未识别的 Hook 上下文累积 P1；Pi 审核员抓到了自然语言疑问/否定误切状态机 P1；DSH 审核员用探针抓到了构建脚本吞尾与禁用词漏网 P1；而 `.gitignore` 未生效是 Pi 与 DSH 两家同时抓到的 P1）。

### 4.3 三方审核发现的问题与逐条处理结果

**P1（全部已修复并实测）**：

1. **`.gitignore` 被全局 gitignore 遮蔽（Pi、DSH P1）**：根因与修复见 §3.1。补充说明：两家审核员在其快照里看到「`.gitignore` 不存在」，严格说文件在磁盘存在但未被 git 跟踪（其干净副本复制脚本按 `git ls-files` 复制所以副本里确实没有）；无论哪种解释，原状态下直接 `git add -A` 都会误提交约 965 个生成物，属真实发布阻断隐患。现已通过 `!.gitignore` 根治，并实测非忽略 untracked 全部为源码/测试/文档（非 `docs/` 恰为 35 条含 `.gitignore`，0 个生成物混入）、干净检出全部 CI 步骤通过。
2. **MCode 每轮注入人设导致持久化用户消息 O(N²) 累积与同轮双注入（MCode P1）**：已改为 `active` 零 stdout（仅刷新状态 mtime），只在进入与 `SessionStart`（startup/resume/compact）注入。新增 12 轮连续 active 累计注入 0 字符、compact 后同轮仅注入 1 份等单测与真实快照 E2E 断言（§3.2）。
3. **MCode 自然语言进入/退出对疑问句与否定句误触发（Pi P1）**：`detectExitSignal("怎样退出产品经理模式？")` 等 5 个探针修复前均误返回 `true`，现全部返回 `false`；新增 `isQuestionContext` 与英文否定检查，自然语言匹配跳过疑问/否定（支持「前句否定、后句肯定」继续命中），显式斜杠命令不受干扰；补纯函数、子进程状态机与 E2E 断言。
4. **`build-hosts.mjs` 替换吞尾、禁用词与非 `.md` 资产漏扫、错误定位缺失（DSH P1-2）**：
   - `defaultEntry` 正则改为精确匹配已知行尾格式（以 `）` 结束），行尾新增未知内容不再被 `·.*$` 静默吞掉，计数变 48 即 fail-loud；
   - 新增 3 项精确替换并锁定计数（`skillResourcesRef=1`、`pmAskToolRef=6`、`guidedCardParagraph=1`），将原残留的 `ask_user_question` 与 `skill_resources` 引用改写为宿主中立表述；
   - `BANNED_SUBSTRINGS` 扩为 `["DSH", "DeepSeek", "dsh-pm-mode", "ask_user_question", "skill_resources"]`，`validate-hosts.mjs` 直接从 `build-hosts.mjs` import 同一常量（测试断言 deepEqual）；
   - 文本扫描从仅 `.md` 扩展到 `TEXT_SCAN_EXTENSIONS`（含 `.md`/`.html`/`.htm`/`.py`/`.json`/`.js`/`.css`/`.txt`/`.svg`/`.xml`/`.yml`/`.yaml`/`.csv`/`.ts`/`.mjs` 等），`persona.md` 同样受检；
   - 计数不匹配错误附带各 key 的文件级分布与候选未命中文件定位；沙盒测试覆盖探针 A/B/D/E 等效注入均按预期报错并指出文件相对路径。

**P2（已修复 20+ 项；少数已披露设计取舍说明保留理由）**：

- **构建与校验一致性（DSH/Pi P2）**：
  - MCode `pm-manifest.json` 统一为**不生成**：build 自动清理旧的普通文件残留（遇 symlink 拒绝并抛错），`--check` 对残留报 STALE；`validate-hosts` 断言其不存在并改用根 `skills.manifest.json` 做同等强度 101/24/77 校验；mcode 契约测试同步改为 `.minimax-plugin/plugin.json` + 磁盘 `skills/` 契约。
  - `checkHostFiles` 新增 `skills/` 下非预期子目录（含空目录）检测与包根顶层条目白名单 `STALE top-level` 检测（忽略 `.DS_Store`），分别配单测。
  - `yamlQuote` 增加 `U+0085`/`U+2028`/`U+2029` 转义为 `\uXXXX`（顺序保证不二次转义反斜杠），用 PyYAML `safe_load` 做混合字符 round-trip 断言。
- **人设保真与技能正文冲突（DSH P2）**：`src/persona/core.md` 补齐技能级 `Default entry mode` 优先级（含 `incoming-request-advisor` 默认 Context dump）、直接引用原话不受便利贴字数限制、「非编码边界不主动扫描仓库」、以及「禁止先列编号模式菜单」的**显式优先级条款**（明确优先于技能正文里残留的「先列 1/2/3 模式菜单」指令，遇到冲突直接告知当前 Default entry mode 并问第一题）。关于 4 个英文 readiness 后台技能正文内仍印有旧菜单提示：选择靠系统人设优先级统一覆盖而**不**对共享英文长段落做脆弱字符串替换（根 `skills/` 保持零改动），在此如实披露该覆盖属于提示词优先级约束而非正文物理删除；审核验证三端 `persona.md` 均含该优先级条款且零禁用词。
- **OpenCode（Pi P2）**：
  - `collectSkillFiles` 根 `template.md` 回退改为 `lstatSync` 且拒绝 symlink（与 walk 一致）；
  - `resolveSkillLocation` 对项目 `.opencode/skills`、`.agents/skills` 覆盖根增加「解析后真实路径须在工作区内」约束（拒绝指向工作区外的整目录 symlink，允许工作区内软链与用户 dotfiles 软链），均有单测；
  - 24 命令 `execute` 失败在 `logger.warn` 后向上 `throw`，由 OpenCode 命令执行链报告失败而非静默吞掉（单测 + 真实 E2E E2）。
- **Pi（Pi/DSH P2）**：
  - `FRONTMATTER_RE` 兼容 UTF-8 BOM、空 frontmatter（`---\n---\n`）与闭合 `---` 后紧接 EOF，且不吞正文后续 `---` 分隔线（含边界用例单测）；
  - 修正 `packages/pi/README.md`「其余 23 个入口与 `/pm-*` 入口」错误表述为「其余全部 24 个用户入口名统一由 `input` 钩子处理」；
  - E2E 新增真实 RPC `fork` + `switch_session` 分支恢复验证（E3），验收报告明确区分 `session_start`（真实 E2E 覆盖）与 `session_tree`（单测覆盖，TUI `/tree` 不暴露于 RPC）。
  - *保留的已披露取舍*：PM 内手动增删工具在 `/pm off` 时被 `toolsBefore` 快照覆盖、以及外部移除 `pm_skill` 后重复 `/pm on` 可能多写一条幂等的 `enabled:true` custom entry——这两项在 `packages/pi/README.md` 已明确披露，恢复逻辑按分支最新 entry 幂等处理，不产生错误状态，保留现状不扩大改动。
- **MCode（MCode/Pi P2）**：
  - GC 不删当前会话状态（`excludeFileName` + `SessionStart` 恢复时刷新 mtime），`.last-gc` 用 `lstatSync` 遇 symlink 跳过且采用临时文件 + rename 原子写入（外部目标文件不被覆盖）；
  - `install.mjs` 新增 `cleanupStaleStagingAndBackups`：严格名称正则、仅真实目录跳过 symlink、5 分钟安全时间窗、目标缺失时完整 backup 优先 rename 恢复、`--dry-run` 绝不清理、归属校验通过后才执行（解决 MCode 会把 `.pm-mode.staging-*` 扫描为本地插件的问题），7 组单测覆盖；
  - `formatCommandPrefix` / Next steps 在 Windows（`platform === "win32"`）不再输出 POSIX 内联环境变量前缀，改输出 PowerShell `$env:MINIMAX_DATA_DIR` 提示，跨平台参数注入单测覆盖；
  - `src/persona/hosts/mcode.md` 补充 MCode `skill` 输出只有 `Base directory`、附件占位区可能为空时按 `Base directory` 拼 `template.md` 等相对路径的指引（注意未写入 `skill_resources` 字面以免违反新禁用词规则）；
  - 文档修正：`packages/mcode/README.md` 改为「约 1.5 万字符（UTF-8 约 30 KB）」与进入/恢复/压缩注入时机说明；并修正 MCode CLI **并不存在 `--resume` 旗标**的笔误，统一写为 `mcode --continue` / `--session <id>`（区分 hook 协议 `source: "resume"`）；卸载补充 tarball `node package/scripts/install.mjs --uninstall` 路径；根 `README.md` 发布命令改为「仓库根 `npm publish ./packages/<host>` 或包目录内 `npm publish`」（后续实跑 `npm publish packages/opencode --dry-run` 进一步发现：**省略 `./` 时 npm 会把 `packages/opencode` 当作 GitHub `<user>/<repo>` 简写**，去 `git ls-remote ssh://git@github.com/packages/opencode.git` 报 `Repository not found`；改为带 `./` 后三个包 `npm publish ./packages/<host> --dry-run` **全部 rc=0 通过**，分别为 324 / 325 / 328 个文件、`public` access、`latest` tag）；CI `pack-check` 增加三包 dry-run 断言（均已实跑通过）。
- **许可归属（Pi P2）**：不重排根 `package.json` `files`（保持根 DSH tarball 原样只含 `LICENSE`），通过 `LICENSING.md`、`THIRD_PARTY_NOTICES.md` 与各包 `LICENSE.md`/`THIRD_PARTY_NOTICES.md` 明确写出：根 tarball 内的原 DSH 脚本属 CC BY-NC-SA 4.0 随包许可；MIT 中适配器代码随对应 `pm-mode-*` 包分发，而多宿主构建/校验/打包脚本与测试代码**仅存于源码仓库**（不随根 DSH tarball 分发、也不随 `pm-mode-*` npm 包分发）；并写明根 tarball 不含 `LICENSE-MIT` 及其所在位置。
- **终审 reviewer 非阻断 P2 收尾（修复后复测全绿）**：在两家全新 session `pi-task review` 均判 `PASS`（P0/P1 无、反膨胀检查通过）后，又顺手收掉了它们留的少量 P2 细节：
  - PowerShell 提示改用单引号逐字字符串字面量（`'` 转 `''`），Windows 路径反斜杠不翻倍、`$` 不被展开；
  - backup 恢复条件改为复用 `checkOwnership(candidate).owned`（同时校验 `.pm-mode-package.json` 与 `plugin.json`），不满足归属的残留不恢复；
  - uninstall 在非 dry-run 且非他人目录拒绝时也清理超龄 staging/backup，并显式传 `restoreMissingTarget: false` **只清理不恢复**（与 README 描述完全一致）；
  - 自然语言过滤补常见英文 `will not`/`won't`/`not` 与 `should I`/`can you` 疑问、`退出...可以吗/好吗` 尾部，同时加正例回归断言保证「进入产品经理模式，帮我分析用户为什么流失？」不被误伤；
  - 修正 `packages/mcode/README.md` 把源文件 `.minimax-plugin/plugin.json` 误写为 build 生成物的注释，以及上述 `LICENSING.md` / 包内 `LICENSE.md` / `THIRD_PARTY_NOTICES.md` 对构建脚本与测试「不随本包分发」的精确表述。
  - 收尾后协调者重跑：`npm run build:hosts`、`build:hosts --check`、`validate:hosts`、`test:hosts` **141/141**（Node 25 与 Node 22.24.0 均 141/141）、`validate.py` DSH 原生校验、MCode E2E **14/14**（真实 `~/.minimax` 未变）、`pack:release` 与 `shasum -c`（4 个全 OK）及 tarball 断链扫描（4 包全 0 断链）全部通过。
- **测试真实性边界说明（Pi P2，如实披露）**：
  - OpenCode E2E 场景 D 非 PM 强 call `pm_skill` 由 OpenCode 宿主 undeclared-tool gate 先拦截（证明第一层移除工具声明有效）；插件 `execute` 内 `context.agent !== agentId` 拒绝分支由单测直接以 `build`/`plan`/自定义 agent/无 context 等调用验证。两层防护均有效，测试层级在此写明。
  - OpenCode v2.6.7 `POST /api/session/{id}/command` 对已注册命令异步分发返回 HTTP 204，命令执行失败在会话上下文中体现为 `session.outcome=failed`/`idle.outcome=failed`（E2 已断言该失败状态且非伪造成功），`execute` 本身向上 throw 由单测直接断言。
  - Pi 流式期间命令 handler 走 `deliverAs:"followUp"` 的分支未在 E2E 中做计时敏感的竞态强测（避免 flaky），其余状态恢复、跨进程与跨分支路径均有真实 E2E。

## 5. 安全与用户环境隔离核验

- 在验证与审核阶段全程未做任何 git 写操作或外部发布；完成验收后，经 Kevin 在当前会话明确指令（「合入主分支push」「帮我把项目都完成」），协调者执行了：
  - 通过 `git-safe-commit -A` 提交 `main`（commit `12d7f75`，`remaining_changes: 0`，提交后用 `git ls-files` Python 断言 0 个生成物入库）并 `git push origin main` 成功（`git ls-remote` 回读远端 `refs/heads/main` 与本地一致；本 OpenCode 环境中该 push 未被本地策略拦截）；
  - 向已有 GitHub Release [`v0.1.0`](https://github.com/KevinZhangNothing/dsh-pm-mode/releases/tag/v0.1.0) 上传了 5 个新命名的附件（**始终未触碰原 `dsh-pm-mode.tgz` 与 `dsh-pm-mode.tgz.sha256`**）：`dsh-pm-mode-0.1.0.tgz`、`pm-mode-opencode-0.1.0.tgz`、`pm-mode-pi-0.1.0.tgz`、`pm-mode-mcode-0.1.0.tgz`、`SHA256SUMS.txt`；补齐包内 README 下载链接后仅对这 5 个新增附件做 `--clobber` 覆盖刷新，release notes 注明对应构建 commit。
  - **公开匿名下载回读验证（无任何 GitHub 鉴权头）**：用 `urllib` 不带鉴权头从 `releases/download/v0.1.0/` 公开 URL 下载上述全部 5 个新附件，4 个 tarball 的 SHA-256 与 `SHA256SUMS.txt` **逐一匹配**；同时下载旧附件 `dsh-pm-mode.tgz` 核实仍为原字节数 `984,305` bytes，且与旧 `dsh-pm-mode.tgz.sha256`（`047d6e9274dd...`）自洽未变；另外用 `git diff 47e6204..12d7f75` 核实旧 tag `v0.1.0` 与当前 `main` 的 DSH 运行时文件（`cordis.patch.yml`、全部 `skills/` 等）零 diff，因此旧链接用户无功能差异。
  - **npm 未发布**（原因见 §6：`npm whoami` 返回 401 未登录）；未做任何外部消息发送。
- 全程未修改用户的 `~/.config/opencode/opencode.json`、`~/.pi/agent/settings.json`、`~/.minimax/config.yaml` 或任何 `~/.dsh/profiles/*` 正式 profile（三方审核会话本身只读，MCode 审核员在本机已登录默认环境运行 `mcode exec` 只读审核，未安装/卸载本插件到 `~/.minimax/plugins`；MCode E2E 实测断言 `~/.minimax/plugins/pm-mode` 不存在且 `config.yaml` size/mtime 不变）。
- 各次验证临时创建的 DSH profile（`pm-review-*`、`pm-tgz-test-*`、DSH 审核的 `pm-dshrev-*`、终验的 `pm-final-check-*`）均已删除，`~/.dsh/profiles` 保持原有 6 项；早期 SDK 测试产生的临时会话目录与本次三份审核临时快照/脚本在报告定稿核验后清理。
- 本仓库工作区无 `node_modules`、`__pycache__`、`.pyc`、`.pi/` 会话目录或 stray `.tgz` 残留；`release/` 与 `packages/*` 生成物均被 `.gitignore` 忽略，而 `.gitignore` 本身通过 `!.gitignore` 可被 git 正常跟踪（首次提交前实测非忽略 untracked 恰为 42 条非生成物源码/文档、其中非 `docs/` 35 条；提交推送后工作区干净）。
- 无遗留测试进程（OpenCode E2E 自建 `opencode serve` 子进程全部确认退出；Pi/MCode 临时子进程全部退出；用户原有后台服务未触碰）。

## 6. 剩余步骤状态（已完成的勾销，仅剩依赖 Kevin 本人账号交互的步骤）

已完成并核实：
1. **提交与推送 `main`**：✅ 已完成（`12d7f75` 及后续文档提交已推送，`origin/main` 与本地同步；CI run `52006883983` 全 4 个 job 绿）。
2. **GitHub Release 多宿主附件与下载链接**：✅ 已完成（5 个新附件已上传、匿名下载 sha256 全过；根 `README.md` / `README.en.md` 已补上三包 Release tarball 直链、`package/` 解包说明与校验和链接；原 DSH 无版本号附件与链接原样未动）。
3. **发布前 dry-run 与包名可用性**：✅ 三个包名 `pm-mode-opencode`、`pm-mode-pi`、`pm-mode-mcode` 在 2026-12-27 查询 npm registry 仍为 **404（未注册、可用）**；`npm publish ./packages/<host> --dry-run` **三个全部 rc=0 通过**（包内已预构建、无生命周期脚本）。

仍需 Kevin 本人处理的事项：
1. **npm 首次发布（唯一卡在账号登录的外部发布步骤）**：本机 `npm whoami` 实测返回 **`401 Unauthorized`**（`~/.npmrc` 无有效 npmjs 登录态），因此无法代替你完成 `npm login`（交互式账号/浏览器/2FA 流程）。你在终端执行 `npm login` 成功后，二选一：
   - 自己跑（在仓库根，已先 `npm run build:hosts`）：
     ```bash
     npm publish ./packages/opencode
     npm publish ./packages/pi
     npm publish ./packages/mcode   # 若只想发 GitHub Release 而不发 MCode 到 npm，可跳过这行
     ```
     （务必带 `./` 前缀，理由见 §4.3 实测记录。）
   - 或者你在终端做完 `npm login` 后回来告诉我「npm 已登录，继续发布」，由协调者依次执行 publish 并用 `npm view <name> version` 与从 registry 拉包解包回读验证。
   发布前若再隔很久，先 `npm view <name>` 复核包名仍为 404。
2. **安装到本机全局配置试用（有意不擅自执行）**：当前只做了隔离环境验证和 GitHub Release 分发，**未**修改你的全局 `opencode.json`、`~/.pi/agent/settings.json` 或 `~/.minimax/plugins`（尤其 MCode Preview 开启后 24 个入口对你所有 MCode 会话的 `/` 菜单可见，属于影响面较广的配置变更）。若要装到你本机某一端的日常使用环境，直接点名要装哪一端（如「只装 OpenCode」「装 OpenCode 和 Pi」），命令见根 `README.md` 各端「Release tarball（已上传）」条目，也可由协调者按你指定安装并做加载验证。
3. **MCode 已登录环境手动验收（2 分钟）**：在你本人已登录 MiniMax 的 MCode 环境安装 Preview 后，按 `packages/mcode/README.md` 的清单跑「开启 → 主流程读取 77 后台技能并一次性交付 → 跨轮保持（人设不逐轮重复注入但行为保持）→ 退出 → `--continue` 恢复」检查，确认软隔离体验符合预期再对外宣传 Preview。
