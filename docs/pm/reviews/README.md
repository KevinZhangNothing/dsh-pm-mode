# 三宿主独立 agent 交叉审核原始报告索引

本目录保存 2026-12-27 由**三个真实宿主各自启动的独立 agent 会话**产出的原始只读审核报告（逐字保存、未改写内容；报告中的 `/private/var/folders/.../pm-independent-reviews/` 路径为当时的隔离临时快照目录，审核与修复核验完成后已清理）。

三份报告审核的代码基线均为 commit `6f35d36` 加上当时工作区的多宿主未提交实现（即三方审核**修复前**的版本；各份报告第 1 节记录了各自快照的 git 状态）。三份报告的结论均为 **`VERDICT: CONDITIONAL_PASS`（P0 均为 0）**，审核员提出的 P1/P2 后续处理与修复验证证据见上级目录的 [acceptance-report.md](../acceptance-report.md) §4.2–4.3。

| 文件 | 审核宿主与运行方式 | 模型 | 运行与纪律核验 | 原始结论 |
| --- | --- | --- | --- | --- |
| [mcode-independent-review.md](./mcode-independent-review.md) | MiniMax Code CLI `0.7.4`（在本机已登录的默认 MCode 环境下以只读审核提示词执行 `mcode exec`，审核对象是指向独立快照的路径；未向 `~/.minimax/plugins` 安装本插件） | `deepseek-v4.1-flash-fireworks` | `rc=0`，耗时 399.8s；直接读取 MCode 0.7.4 运行时 chunk 源码核实 Hook 机制并运行子进程探针；审核前后快照 `git status` 一致 | `CONDITIONAL_PASS`（P0=0，P1=1，P2=6） |
| [dsh-independent-review.md](./dsh-independent-review.md) | DeepSeek Harness CLI `0.3.0-rc.5`（临时 profile 挂原生 `standard` 预设，`sdk-preset` 非交互模式，模型 `deepseek-official/deepseek-flash`） | `deepseek-official/deepseek-flash` | `rc=0`，耗时 376.8s，107 次工具调用（含临时副本探针 A/B/D/E 实测）；快照 git 状态未变（`snapshot_clean_after: true`）；临时 profile 自动删除（`temp_profile_removed: true`），临时会话目录已删除 | `CONDITIONAL_PASS`（P0=0，P1=2，P2=6） |
| [pi-agent-independent-review.md](./pi-agent-independent-review.md) | Pi agent CLI `1.11.0`（`pi --mode json` 隔离 session 目录，`--no-extensions --no-mcp --no-skills --no-approve`，工具限 `read,bash,grep,find,ls`） | `nothing-litellm/deepseek-v4.1-flash-fireworks` | 在同一持久审核会话内执行 110 次工具调用（98 bash + 12 read）完成独立测试与探针验证，随后在禁用工具的收尾轮输出本报告（收尾轮 `rc=0`）；快照 git 状态前后一致。注：最初曾另起一个以 `kimi-coding/k3.2-flash` 运行的审核尝试，因子进程网络长时间无响应被终止、未产出任何报告，已替换为上述模型重新完成完整审核 | `CONDITIONAL_PASS`（P0=0，P1=2，另列多项 P2） |

## 为什么只保留报告文本、不保留临时快照与 runner 脚本

- 快照是同一基线 commit 加工作区补丁的临时副本，可由 git 与工作区完整重建，无需入库；
- 原始报告已包含审核员实际执行的命令、探针输入、观测输出与文件行号，足以复核每条结论；
- 修复后的协调者实测结果、干净检出模拟与终审 `pi-task review` PASS 结论统一记录在 [acceptance-report.md](../acceptance-report.md)。
