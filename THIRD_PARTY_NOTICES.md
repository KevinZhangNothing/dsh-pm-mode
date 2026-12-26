# Third-Party Notices / 第三方来源与许可说明

## Product-Manager-Skills

- **上游项目**：Product-Manager-Skills — https://github.com/deanpeters/Product-Manager-Skills
- **作者**：Dean Peters (https://github.com/deanpeters)
- **许可证**：[Creative Commons Attribution-NonCommercial-ShareAlike 4.0 International (CC BY-NC-SA 4.0)](https://creativecommons.org/licenses/by-nc-sa/4.0/)
  - 完整法律文本见本包根目录的 [LICENSE](./LICENSE)，与上游仓库 `LICENSE` 文件逐字节一致；作者关于“公司内部使用允许、技能本体不可售卖、产出物归使用者”的白话说明见 [LICENSING.md](./LICENSING.md)（基于上游 [LICENSING.md](https://github.com/deanpeters/Product-Manager-Skills/blob/main/LICENSING.md) 编写，并补充了多宿主适配代码 MIT 许可边界说明，已做修改）。
  - 许可要点：允许内部使用、复制、修改、再分发及用于营利性组织的内部日常工作；**修改后的技能集再分发须署名并以 CC BY-NC-SA 4.0 同协议共享**。禁止将技能本身打包出售或作为付费产品/课程交付（除非获得作者书面许可）。
- **本包中的改编范围与改动说明**（遵循 CC BY-NC-SA 4.0 标注“已做修改”的要求）：
  - `skills/` 下 95 个技能目录复制自上游 `skills/`（保留了模板、示例、HTML 画布和 Python 辅助脚本），未包含上游 `pm-skill-creator` 与 `skill-authoring-workflow` 两个面向技能仓库作者的元工具。
  - 针对 DeepSeek Harness（DSH）做了以下适配修改（所有改动均由 `scripts/sync-skills.py` 与 `scripts/curated_metadata.py` 确定性生成）：
    1. 重写 frontmatter 为 DSH 规范字段（`name`、追加中文场景触发词的 `description`、`user-invocable` 分层开关、`metadata` 收纳上游分类字段）；
    2. 采用**两阶段构建**：先把全部 95 个上游技能目录与 6 个新流程目录完整写入 staging，再统一把所有仓库根相对路径（`skills/<name>/...`）改写为包内相对路径、修复代码块内错误的引号转义，避免顺序依赖导致断链；
    3. 自带 Python 脚本调用写成 `python3 <BASE_DIR>/scripts/...` 并由人设指引替换为该技能 Base directory 绝对路径执行；修复了上游 `market-sizing.py` `argparse` help 中未转义 `%` 导致 `--help` 崩溃的问题；
    4. 将默认入口模式说明改写为 DSH 预设内置规则（移除外部配置文件依赖，但保留上游单技能差异默认值——如 `incoming-request-advisor` 保留 `Context dump`），去除“先列 1/2/3 模式菜单又立刻提问”的编号歧义，默认采用文本编号工作坊协议（保留回复 `1,3` 与即时插话能力）；
    5. 针对 `incoming-request-advisor` 将英文专用的 `ASCII only` 便利贴字数规则本地化为中英自适应短要点，消除 Step 4 二次连环追问与组合指令矛盾，同步修正其示例对话结尾；将 `workshop-facilitation` 的参考文档改写为面向 DSH 用户运行规则的 [guided-context-capture.md](./skills/workshop-facilitation/references/guided-context-capture.md)（放在技能包 `references/` 下）；
    6. 将上游 `commands/` 下的 6 个提示词命令改编为 `pm-discover`、`pm-write-prd`、`pm-prioritize`、`pm-plan-roadmap`、`pm-strategy`、`pm-leadership-transition` 6 个连续编排技能：说明文字与检查点适配中文表达，补齐优先级打分排序主表产出逻辑、Director 与 VP/CPO 分支区分、子技能非交互参考（non-interactive reference）覆盖规则，防止子技能各自停顿提问；
    7. 改造 `pm-skills-navigator` 输出规范与示例，增加 6 个 `pm-` 主流程优先分流表，区分 24 个可见入口与 77 个模型后台技能；清理了面向原仓库贡献者的占位说明与失效外链。
  - `cordis.patch.yml` 中的 PM 教练人设与预设组合配置为本包原创适配配置（声明式，不含 Host JS 插件代码）。

## 多宿主产物与分许可说明

- 根目录的 `dsh-pm-mode` 包（`cordis.patch.yml`、根 `skills/`、`skills.manifest.json`、`locale/`、`icon.svg` 等）以及随根 DSH bundle 一起分发的原 DSH 脚本（`scripts/sync-skills.py`、`scripts/curated_metadata.py`、`scripts/validate.py`、`scripts/validate-dsh.mjs`）继续整体按 **CC BY-NC-SA 4.0** 分发；根 DSH npm tarball 只分发这些 CC 内容与 CC `LICENSE`，不包含 `LICENSE-MIT` 或任何 MIT 许可的适配器/工具代码。
- `packages/opencode/`、`packages/pi/`、`packages/mcode/` 由 `scripts/build-hosts.mjs` 从同一事实源（`skills/`、`skills.manifest.json`、`upstream.lock.json`、`src/persona/`）确定性生成，按文件/目录划分许可：
  - **改编内容（CC BY-NC-SA 4.0）**：各包内的 `skills/` 全部技能正文（含模板、示例、HTML 画布与 Python 辅助脚本）、`persona.md`、`pm-manifest.json` 中的中文描述与分层元数据（仅 OpenCode 与 Pi 包随包分发该文件，MCode 不生成/不分发），以及由 `src/persona/core.md` 与 `src/persona/hosts/*.md` 生成的宿主中立人设文本。这些内容仍是上游 [Product-Manager-Skills](https://github.com/deanpeters/Product-Manager-Skills)（锁定 commit `222e27f4101d38146583874a92720593679dd809`）的改编作品，保留署名、修改说明并须以 [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/) 同协议共享；非商业边界不变（不得把技能本体作为付费产品/课程/训练营/咨询交付物售卖，产出文档归用户）。
  - **原创适配代码（MIT，全文见源码仓库根目录 `LICENSE-MIT`）**：`packages/opencode/src/`、`packages/pi/src/`、`packages/mcode/hooks/pm-hook.mjs`、`packages/mcode/scripts/install.mjs`，以及仓库源码中新增的多宿主构建/校验/打包脚本（`scripts/build-hosts.mjs`、`scripts/validate-hosts.mjs`、`scripts/pack-release.mjs`）与 `tests/`、`packages/*/test/` 下的测试代码；这些新增源码工具不随根 DSH tarball 分发。`LICENSE-MIT` 位于源码仓库根目录（根 DSH tarball 不含 `LICENSE-MIT`）；各 `pm-mode-*` 包自带 `LICENSE-MIT` 与 `LICENSE-CC-BY-NC-SA-4.0`。文件级许可边界见各包内的 `LICENSE.md`；MIT 仅适用于这些原创适配代码，不适用于 `skills/`、`persona.md` 等 CC 内容，也不解除 CC 内容原有的非商业与 ShareAlike 约束。

