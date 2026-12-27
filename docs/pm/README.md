# docs/pm — 多宿主 PM Mode 产品方案与决策记录

本目录存放 `dsh-pm-mode` 仓库的多宿主扩展产品方案与已确认决策记录，不参与 DSH 插件运行时加载，也不会被打进根 npm 包（根 `package.json` 的 `files` 白名单不包含 `docs/`）。

## 文件

- [`multi-harness-pm-mode-plan.md`](./multi-harness-pm-mode-plan.md)：实施前经 v2 审核的多宿主 PM Mode 方案历史原稿（OpenCode / Pi / MiniMax Code Preview）；实施与三方审核后的调整已在文首注明，最终落地以验收报告与各包 README 为准。
- [`acceptance-report.md`](./acceptance-report.md)：多宿主实现的实测验收证据、三方独立审核逐条处理闭环、GitHub CI / Release 发布与下载回读验证，以及剩余依赖本人账号的步骤说明。
- [`reviews/`](./reviews/README.md)：Pi agent、MCode、DSH 三个真实宿主各自独立运行的只读审核 agent 的原始报告（逐字归档，未改写）与来源元数据索引。
- 后续验收记录、决策补充与一次性 spike 结论可继续以 `docs/pm/<主题>.md` 形式追加到本目录。
