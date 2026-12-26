# docs/pm — 多宿主 PM Mode 产品方案与决策记录

本目录存放 `dsh-pm-mode` 仓库的多宿主扩展产品方案与已确认决策记录，不参与 DSH 插件运行时加载，也不会被打进根 npm 包（根 `package.json` 的 `files` 白名单不包含 `docs/`）。

## 文件

- [`multi-harness-pm-mode-plan.md`](./multi-harness-pm-mode-plan.md)：经 v2 审核的多宿主 PM Mode 方案（OpenCode / Pi / MiniMax Code Preview），包含发布结构、单一事实源与生成、分许可、分阶段验收门槛与待确认假设。
- [`acceptance-report.md`](./acceptance-report.md)：本仓库多宿主实现的实测验证与验收证据记录（命令、宿主版本、结果与已知边界，以及未执行的外部发布步骤说明）。
- 后续验收记录、决策补充与一次性 spike 结论可继续以 `docs/pm/<主题>.md` 形式追加到本目录。
