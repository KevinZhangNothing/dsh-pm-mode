# -*- coding: utf-8 -*-
"""Curation metadata for dsh-pm-mode: visibility tiers, Chinese descriptions, and orchestrated pm-* flows."""

# Upstream repository-authoring meta skills depend on scripts/add-a-skill.sh and Claude upload flows;
# they are intentionally excluded from the end-user PM mode skill bundle.
EXCLUDED_UPSTREAM = {"pm-skill-creator", "skill-authoring-workflow"}

# The 17 upstream methods (plus pm-skills-navigator and 6 generated pm-* flows = 24 total)
# that appear in the user-facing "/" menu. Every other bundled skill sets user-invocable: false
# and remains model-invocable via the `skill` tool.
USER_VISIBLE_UPSTREAM = {
    "prd-development",
    "incoming-request-advisor",
    "problem-framing-canvas",
    "opportunity-solution-tree",
    "discovery-interview-prep",
    "research-synthesis",
    "user-story-mapping-workshop",
    "user-story",
    "positioning-workshop",
    "competitive-research-snapshot",
    "prioritization-advisor",
    "roadmap-planning",
    "now-next-later-roadmap",
    "lifecycle-play-advisor",
    "tam-sam-som-calculator",
    "swot-analysis",
    "stakeholder-engagement-advisor",
    "pm-skills-navigator",
}

# Chinese scenario-oriented descriptions: concise Chinese lead with trigger keywords,
# combined in sync-skills.py with the original English description for model routing precision.
ZH_INFO = {
    "acquisition-channel-advisor": "评估获客渠道的单位经济模型、客户质量与可扩展性，决定增长渠道该放大、试点还是关停。",
    "activation-design": "定义新用户首次获得真实价值的“激活时刻”，设计最短到达路径，改善试用停滞、装而不用或 onboarding 走不完。",
    "agent-orchestration-advisor": "设计多智能体产品工作流的职责边界、交接与监控，适合复杂 PM 任务拆成并行专家智能体协作。",
    "ai-shaped-readiness-advisor": "评估产品团队与流程是“AI-first”还是“AI-shaped”，判断 AI 成熟度并规划下一项团队能力建设。",
    "altitude-horizon-framework": "用“高度与视野”框架理解 PM 到总监的跃迁，诊断职责范围、时间跨度和领导力层级缺口。",
    "ansoff-matrix": "用安索夫矩阵（Ansoff Matrix）梳理有证据支撑的增长选项并按风险排序，回答下一波增长从哪里来。",
    "assumption-mapping": "列出创意或方案背后的关键假设，按重要性和证据强度排序，在投入前找出最脆弱的信念。",
    "autonomous-investigation": "上游调研类工作流共享的调查协议：检索计划门禁、事实/推断/假设标签、置信度叠加与可对比输出。",
    "backlog-refinement-advisor": "打磨产品待办列表（backlog refinement / 需求梳理），让条目清晰、够小、可测试，解决排期争议和冲刺中途返工。",
    "battle-card-builder": "基于公开证据调研并撰写竞品战斗卡（battle card / 销售作战卡），每条论点标注来源，供一线销售直接使用。",
    "business-health-diagnostic": "从增长、留存、效率和资本效率诊断 SaaS 业务健康度，用于业务复盘会（QBR/经营分析）和排定紧急修复项。",
    "buying-journey-enablement": "梳理采购决策小组（buying group）的购买旅程，为每个阶段和角色匹配销售/渠道赋能材料，解决客户采购卡点。",
    "company-intel": "用网络检索和七个分析透镜调研一家公司、一个行业或一组竞品，产出可供下游产品技能使用的结构化情报。",
    "company-research": "撰写公司调研简报（高管观点、产品战略、组织背景），适合求职面试准备、竞品分析、合作或进入新市场前摸底。",
    "competitive-analysis-process": "六步完整竞品分析流程（从市场格局到战略方向），适合需要全貌判断而不是单张对比表的竞品研究。",
    "competitive-intel-watch": "按周期对既有竞品快照做增量监测（delta monitoring），只报实质性变化、附证据引用并提示更新战斗卡。",
    "competitive-matrix": "把自家产品与目标客户的真实替代方案放进“收益 vs 差异化”2x2 矩阵，写定位前先看清楚自己站在哪。",
    "competitive-research-snapshot": "竞品调研快照与对比矩阵：带来源引用的竞品格局扫描、优劣势对比和对当前产品决策的“所以呢”启示。",
    "context-engineering-advisor": "诊断“上下文硬塞”（context stuffing）与真正的上下文工程，适合 AI 工作流臃肿、脆弱或难以稳定控制时。",
    "customer-journey-map": "绘制客户旅程地图（触点、行为、情绪、痛点与指标），用于诊断体验断点或让团队对齐端到端用户流程。",
    "customer-journey-mapping-workshop": "主持客户旅程地图工作坊（customer journey mapping），通过自适应提问共创某类用户在某场景下的阶段、情绪与机会点。",
    "decision-rights-matrix": "定义关键产品决策中谁拍板、谁被咨询、谁被知会（RAPID/RACI 类决策权），解决决策拉锯、反复翻案或谁声音大听谁的。",
    "derisk-measurement-advisor": "识别产品或 AI 创意需要通过什么指标、测试或追踪来降风险，结合内部 DUFV 与外部 PESTEL 做压力测试。",
    "director-readiness-advisor": "指导产品经理向产品总监（Director）转型，覆盖准备、面试、入职落地与角色再校准。",
    "discovery-habits-advisor": "建立稳定服务产品决策的用户接触节奏（discovery habits），改变“想起来才做调研”的状态。",
    "discovery-interview-prep": "准备用户探索访谈（discovery interview）提纲与计划：明确访谈目标、用户细分、约束和方法，适合问题验证或流失访谈。",
    "discovery-process": "运行完整需求探索循环（discovery），从问题假设出发经访谈、洞察综合到方案实验验证，给团队一条结构化探索路径。",
    "eol-checklist": "制定分阶段把关的产品退市检查清单（EOL checklist / 下线清单），明确每项负责人，适合退市决策已做后的落地执行计划。",
    "eol-internal-enablement": "在产品退市（EOL/停服）公告前，为客服与销售准备 FAQ、沟通话术和异议处理方案，避免一线措手不及。",
    "eol-message": "撰写产品退市/停服公告（EOL announcement），从简短通知到分阶段完整沟通，涵盖原因、客户影响与后续安排。",
    "eol-process": "端到端产品退市/下线流程（EOL / sunset），覆盖决策、内部对齐、计划、准备、公告到收尾关闭全链路。",
    "eol-readiness-advisor": "评估某产品或功能是否该退役（kill / sunset / 下线）的 go/no-go 决策，并匹配合理的退市投入力度。",
    "eol-stakeholder-sequence": "规划产品退市沟通的干系人顺序与谈话要点，在正式对外公告前先排掉内部与大客户的地雷。",
    "epic-breakdown-advisor": "把大 Epic 拆解为可交付的用户故事（epic breakdown），采用 Humanizing Work 拆分模式，解决无法估算和排期的问题。",
    "epic-hypothesis": "把 Epic/大型项目写成可验证的假设（epic hypothesis），明确目标用户、预期结果和验证方式，用于路线图和立项前定义。",
    "executive-onboarding-playbook": "制定 VP / CPO 级别产品高管的 30-60-90 天诊断式入职计划（executive onboarding），避免新官上任急于大改。",
    "feature-investment-advisor": "用收入影响、成本结构、ROI 和战略契合度评估功能投入是否值得（feature investment / 功能立项 ROI）。",
    "finance-based-pricing-advisor": "用 ARPU、转化率、流失风险、NRR 和回收期评估定价调整方案（涨价/降价/改套餐）该不该上线。",
    "finance-metrics-quickref": "快速查询 SaaS 财务与运营指标的定义、计算公式和参考基准（如 CAC、LTV、NRR、毛利率）。",
    "incoming-request-advisor": "解读老板、客户或合作方突然发来的消息/需求（Slack、邮件、临时指派、升级投诉），拆解字面要求与真实 JTBD 并起草得体回复。",
    "intel-discipline-advisor": "把模糊的竞品或市场研究问题分诊到合适的情报收集渠道、频率与执行技能，解决“知道要查但不知从哪查起”。",
    "intelligence-collection-disciplines": "像情报机构一样做竞品调研：八类情报收集渠道（OSINT 到 MASINT）、信号到推断的证据链与多源交叉验证。",
    "jobs-to-be-done": "用 JTBD（Jobs to Be Done，用户任务理论）拆解客户想完成的任务、痛点与期望收益，用于澄清未满足需求、重新定位或优化产品信息。",
    "launch-metrics": "在产品发布前定义上线成功指标、触发动作阈值以及 30/90/180 天复盘节点，让团队尽早知道发布是否奏效。",
    "launch-plan": "按发布层级制定完整上线计划（launch plan / GTM 发布准备），明确负责人、时间、go/no-go 标准和就绪度评分卡。",
    "lean-ux-canvas": "引导团队完成 Lean UX Canvas v2（精益 UX 画布），框定业务问题、暴露关键假设并确定下一步要学什么。",
    "lifecycle-play-advisor": "判断产品当前处于生命周期的哪个阶段，并选择延展、替代还是退市（extend/replace/retire）的应对策略。",
    "market-landscape-scan": "扫描市场格局：细分市场、主要玩家、替代方案和空白机会，附引用证据，适合进入或重新评估一个市场前摸底。",
    "message-house": "搭建产品信息屋（Message House）：一句核心主张、三大价值支柱、有出处的证据支撑，以及面向不同角色和渠道的变体话术。",
    "now-next-later-roadmap": "制定 Now / Next / Later（现在/接下来/以后）战略路线图，强调成果与学习目标而非按日期堆功能，并附战术发布切片。",
    "opportunity-solution-tree": "绘制机会解决方案树（OST, Opportunity Solution Tree），从业务成果到机会、方案和实验，把老板/干系人塞来的功能需求还原成问题。",
    "organic-growth-advisor": "判断该走哪条内生增长路径（新细分人群、新地域、新渠道或新产品），定位增长瓶颈所在的麦肯锡增长层级。",
    "pestel-analysis": "用 PESTEL（政治、经济、社会、技术、环境、法律）分析宏观外部力量对产品、路线图或战略的影响。",
    "pestel-delta-monitor": "对既往 PESTEL 分析做季度复扫（delta scan），追踪宏观因素变化、被打破的旧假设和新增风险机会。",
    "pm-role-charter": "撰写一页纸 PM 岗位职责章程（role charter），明确负责什么、拍板什么、影响什么、用什么指标考核，解决职责重叠与背锅。",
    "pm-skills-navigator": "产品经理方法总导航：当你不知道当前产品问题该用哪个技能、不知道从哪个阶段入手，或想把模糊处境理出下一步路线时使用。",
    "pol-probe": "设计低成本的“生存力验证探针”（Proof of Life probe）来测试高风险假设，在投入正式研发前先拿到残酷真实的反馈。",
    "pol-probe-advisor": "根据假设类型、风险等级和可用资源挑选最合适的 Proof of Life（PoL）验证探针，匹配真实学习目标而非顺手工具。",
    "porters-five-forces": "用波特五力模型分析行业结构（每项评级附可查证信号），落到行业利润池判断，适合评估市场进入或解释利润率下滑原因。",
    "positioning-statement": "撰写 Geoffrey Moore 风格的产品定位陈述（positioning statement），明确服务对象、核心问题、所属品类与差异化优势。",
    "positioning-workshop": "主持产品定位工作坊（positioning workshop）：当产品卖点模糊、同质化严重或团队各说各话时，梳理目标客户、未满足需求、品类与差异化。",
    "prd-development": "撰写结构完整、连接问题-用户-方案-成功标准的 PRD（产品需求文档），把探索笔记转成研发可执行、可评审的需求文档。",
    "press-release": "撰写亚马逊风格的新闻稿（Amazon PR/FAQ 逆向工作法），在动手开发前先对齐客户价值与产品卖点。",
    "pricing-packaging-tracker": "按月度或季度追踪竞品定价与套餐变化（pricing and packaging tracker），形成可对比的时间序列，监测档位、门槛和限额变动。",
    "prioritization-advisor": "根据产品阶段、团队处境和干系人诉求选择合适的优先级框架（RICE、ICE、价值/工作量等），解决需求排期吵架。",
    "problem-framing-canvas": "用 MITRE 问题框定画布（Problem Framing Canvas）理清问题定义，在急着跳到解决方案之前先达成共识。",
    "problem-statement": "撰写以用户为中心的问题陈述（problem statement），说清谁受阻、想完成什么、为何重要、体验感受如何。",
    "product-lifecycle-plays": "对照产品生命周期阶段选择延展、替代或退市打法（lifecycle plays），适合产品进入成熟期或衰退期后判断下一步动作。",
    "product-sense-interview-answer": "组织 PM 产品感面试（product sense interview）的口语化回答结构，包含假设、用户细分、痛点排序与 MVP 取舍。",
    "product-strategy-session": "主持端到端产品战略研讨会（product strategy session），串联定位、需求探索与路线图规划，先确立方向再投入执行。",
    "proto-persona": "基于现有调研、市场信号和团队认知快速创建临时用户画像（proto-persona），在深入验证前先形成工作假设。",
    "recommendation-canvas": "用结果、假设、风险与定位维度评估一个 AI 产品创意，判断它是否值得投入或向管理层推荐。",
    "release-readiness": "上线前就绪检查（release readiness）：测试、灰度发布、监控告警、回滚预案和客服准备，识别发布风险与回退方案。",
    "research-synthesis": "将原始访谈记录和用户反馈归纳为研究主题、洞察与机会陈述（research synthesis / 用户反馈聚类），在拍板前先读懂用户声音。",
    "retention-diagnostic-advisor": "诊断客户流失、续费下滑或活跃度降低的根因，匹配对症的留存方案，避免盲目上召回活动。",
    "roadmap-planning": "制定战略产品路线图（roadmap planning），串联优先级排序、Epic 定义、干系人对齐与节奏排序，把战略变成团队可执行计划。",
    "saas-economics-efficiency-metrics": "评估 SaaS 单位经济模型与资本效率（CAC 回收期、Rule of 40 等），判断业务能否健康扩张或需要先纠偏。",
    "saas-revenue-growth-metrics": "计算 SaaS 收入、留存与增长指标（ARR/MRR、 churn、扩张收入、PMF 信号），诊断增长动能和流失问题。",
    "sales-value-narrative": "构建销售价值叙事（sales value narrative）：为什么要变、为什么现在、为什么选我们、分角色价值与禁区话术。",
    "sprint-planning": "围绕冲刺目标、真实产能和明确风险做 Sprint 规划（敏捷迭代计划），解决冲刺遗留、工单杂乱和目标不清的问题。",
    "stakeholder-engagement-advisor": "为某个关键干系人制定针对性沟通策略，适合争取资源、化解阻力或在关键里程碑前搞定关键关系人。",
    "stakeholder-identification": "在制定沟通计划前全面盘点项目干系人（stakeholder identification），适合新项目立项、探索范围界定或大型跨部门协作启动。",
    "stakeholder-mapping": "用两张互补矩阵对干系人做优先级分层（stakeholder mapping / 权力-利益矩阵），明确谁需要重点沟通、谁的声音需要放大。",
    "storyboard": "创建六格用户故事分镜（storyboard），用画面讲清用户从遇到问题到获得解决方案的过程，适合方案评审对齐和演示。",
    "survey-design-advisor": "判断问卷调研（survey）是不是合适工具并设计问题，避免发出有诱导性、收回来无法用的问卷。",
    "swot-analysis": "基于公开来源为一家公司（自家或竞品）做带来源引用的 SWOT 分析，并推导 SO/WO/ST/WT 交叉策略，适合战略复盘与竞品深研。",
    "tam-sam-som-calculator": "测算市场规模 TAM / SAM / SOM（可获取市场容量），显式列出假设、测算方法和注意事项，用于商业论证、立项或高管汇报。",
    "usage-data-investigation": "基于产品埋点与行为数据分析用户真实做了什么（usage data investigation），每条结论标注事实/推断/假设，用行为证据代替拍脑袋。",
    "user-story": "撰写标准用户故事（user story）与 Gherkin 格式验收标准（Given/When/Then），把用户需求转成研发可直接开发、测试可验收的工作项。",
    "user-story-mapping": "绘制用户故事地图（user story map）：活动、步骤、任务与 Now/Next/Later 成果切片，在决定先做什么之前对齐完整用户流程。",
    "user-story-mapping-workshop": "主持用户故事地图工作坊（story mapping workshop），从问题框定一路共创出按 Now/Next/Later 切分优先级的故事地图。",
    "user-story-splitting": "把过大的用户故事或 Epic 按成熟模式拆小（user story splitting），使其可独立估算、排期和发布，适合待办事项粒度太大时。",
    "voice-of-customer-miner": "挖掘公开评论、应用商店评价和论坛讨论（VOC 客户之声），找出未满足需求、竞品弱点与换购触发点，每条附原文引用。",
    "vp-cpo-readiness-advisor": "指导产品负责人向 VP / CPO 高管层级跃迁，覆盖准备、面试、入职落地与职责再校准。",
    "workshop-facilitation": "工作坊引导协议：为交互式技能提供一致的一问一答节奏、编号选项、进度追踪与中途插话处理。",
}

FLOW_SPECS = [
    {
        "source_cmd": "discover",
        "name": "pm-discover",
        "zh_title": "用户洞察与问题验证流程",
        "zh_desc": "从产品想法到证据：完整的需求探索与问题验证流程，覆盖问题框定、访谈规划、机会树与 PoL 验证探针，适合有一个新想法或模糊方向、想系统判断值不值得做时。",
        "example_prompt_zh": "我想做一个帮跨境电商客服自动归类差评原因的功能，但还不确定是不是真痛点，帮我系统走一遍验证思路",
        "argument_hint": "\"<问题、机会或功能方向，例如：降低中小企业新用户引导流失>\"",
        "uses": [
            "discovery-process",
            "problem-framing-canvas",
            "discovery-interview-prep",
            "opportunity-solution-tree",
            "pol-probe-advisor"
        ],
        "outputs": [
            "探索与验证计划（Discovery plan）",
            "按风险排序的关键假设清单",
            "验证实验待办列表（实验 backlog）"
        ],
        "intro_zh": "帮你把“有个想法/方向”推进成“有证据支撑的验证计划”，不用你自己去手动拼接访谈、机会树和实验方法。",
        "steps_zh": [
            "用 skill 工具加载 `problem-framing-canvas`（仅取其问题框定结构），结合用户已给背景框定核心问题：谁在什么场景下遇到了什么阻碍、影响有多大。",
            "用 skill 工具加载 `discovery-interview-prep`（仅取其访谈提纲结构与样本规划框架），规划用户访谈与证据收集方式（目标用户细分、核心访谈问题、样本与渠道）。",
            "用 skill 工具加载 `opportunity-solution-tree`（仅取其树状结构与机会分类标准），围绕期望业务成果梳理机会分支与候选方案，避免一上来只押注单一功能。",
            "用 skill 工具加载 `pol-probe-advisor`（仅取其探针选型矩阵与适用条件），为最危险的假设挑选低成本、见效快的验证探针（PoL probe）。",
            "用 skill 工具加载 `discovery-process`（仅取其阶段产出模板与推进标准，不重跑其内部探索工作坊），把上述框定、访谈计划、机会树和验证探针汇总成一份完整可执行的探索验证计划。"
        ],
        "checkpoints_zh": [
            "进入方案设计前，先明确并校验目标用户（target user）和业务成果指标（business outcome）（若为用户未明说的推断，标 🔶 假设）。",
            "按风险高低挑出 2–3 个最关键的假设优先验证。",
            "优先选择最快、成本最低的实验，在承诺大规模研发投入前先拿到证据。"
        ],
        "next_steps_zh": [
            "对已验证的最优方案，运行 `/pm-write-prd` 进入 PRD 撰写。",
            "当验证后仍有多条方案路线并存时，运行 `/pm-prioritize` 做取舍排序。"
        ]
    },
    {
        "source_cmd": "write-prd",
        "name": "pm-write-prd",
        "zh_title": "PRD 撰写全流程",
        "zh_desc": "从问题到研发就绪：串联问题定义、用户画像、完整 PRD、用户故事与验收标准拆分，直接产出结构完整、可评审的 PRD 文档，适合需求方向已初步明确、需要写需求规格文档或准备研发评审时。",
        "example_prompt_zh": "帮我写一份客服团队共享收件箱重构的 PRD，核心目标是提升工单分拣效率",
        "argument_hint": "\"<功能、项目或产品变更，例如：客服团队共享收件箱重构以提升分拣效率>\"",
        "uses": [
            "problem-statement",
            "proto-persona",
            "prd-development",
            "user-story",
            "user-story-splitting"
        ],
        "outputs": [
            "结构化 PRD 文档",
            "核心用户画像与需求边界",
            "可直接进入研发排期的用户故事与验收标准初稿"
        ],
        "intro_zh": "把问题陈述、用户画像、正式 PRD 和用户故事串成一条流水线，产出一份从战略逻辑到研发执行都不脱节的需求文档。",
        "steps_zh": [
            "用 skill 工具加载 `problem-statement`（仅取其问题陈述句式与要素清单），明确用户是谁、被什么阻碍、为什么重要以及现状体验，形成一页问题定义。",
            "用 skill 工具加载 `proto-persona`（仅取其画像维度字段），基于已知信息对齐 1 个核心目标用户画像、角色特征与核心诉求（推断处标 🔶 假设），不重新访谈用户。",
            "用 skill 工具加载 `prd-development` 并读取其 `template.md`（若需原文模板细节可用文件工具按 Base directory 读取，路径见 skill_resources），**只取标准 PRD 章节结构与各节自检要求**：把第 1、2 步已产出的问题定义与核心画像直接填入对应章节，补齐其余章节草稿（背景目标、方案概述、功能需求、非目标、成功指标、依赖与风险等）；**不要重跑 `prd-development` 内部列出的其他子技能 Phase**（问题陈述与画像直接用第 1、2 步成果；Epic/故事部分搭好结构，留待第 4、5 步统一填入）。",
            "用 skill 工具加载 `user-story`（仅取其用户故事句式与 Gherkin 验收标准格式规范），为核心功能需求撰写 Mike Cohn 格式用户故事与 Given/When/Then 验收标准，并回填到 PRD 的故事/需求章节中。",
            "用 skill 工具加载 `user-story-splitting`（仅取其故事拆分模式清单），把体量过大的故事或 Epic 按独立可交付价值拆成适合研发排期的小故事，更新进最终 PRD。"
        ],
        "checkpoints_zh": [
            "写功能需求前先校验范围边界：明确写了什么、更明确了**不做什么**（non-goals）。",
            "成功标准必须可衡量，并绑定到具体的业务或用户成果指标，不写“提升体验”这类无法验证的话。",
            "在风险部分至少指出一个常见反模式（anti-pattern）或失败诱因。",
            "所有信息缺口必须原地标注：🔶 **Assumption**（合理但未经验证的假设）或 🔵 **Open Question**（需要通过调研回答的问题）。",
            "完成每个 PRD 章节后，对照 `prd-development` 模板中该节自带的 “Before moving on” 跨章节检查提示做内化自检，不把模板里的引导语或确认提示抛给用户。",
            "全文完成后，补上 **自我评估（Self-Assessment）**：最扎实的一节、最薄弱的一节、最需优先验证的 Top 假设，以及建议的下一步动作。"
        ],
        "next_steps_zh": [
            "用 `/pm-plan-roadmap` 安排交付节奏与版本切片。",
            "如果需求范围超出当前团队产能，用 `/pm-prioritize` 做砍项与排序。"
        ]
    },
    {
        "source_cmd": "prioritize",
        "name": "pm-prioritize",
        "zh_title": "优先级与投资决策流程",
        "zh_desc": "结合商业回报与战略约束排定需求优先级：选定评分框架、对候选清单逐项打分排序，并按适用情况纳入功能 ROI、获客渠道与定价维度，给出带明确取舍的排序主表，适合候选需求太多、多方抢资源、不知道先做哪个时。",
        "example_prompt_zh": "我们有 8 个候选需求（客户分级标签、工单自动分派、移动端离线打卡等），研发只有 4 个人，帮我排一下下个季度先做哪三个",
        "argument_hint": "\"<候选需求清单、约束条件和决策背景>\"",
        "uses": [
            "prioritization-advisor",
            "feature-investment-advisor",
            "acquisition-channel-advisor",
            "finance-based-pricing-advisor",
            "recommendation-canvas"
        ],
        "outputs": [
            "排好序的优先级清单",
            "决策依据与打分逻辑",
            "显式取舍（trade-offs）与后续行动项"
        ],
        "intro_zh": "用结合你当前处境的优先级框架与商业回报测算来决定“接下来做什么、不做什么”，而不是用感觉吵架。",
        "steps_zh": [
            "用 skill 工具加载 `prioritization-advisor` **仅用于选定合适的优先级框架与评分维度权重**（如 RICE、ICE、价值/工作量矩阵，采用其维度口径而不输出它的“框架推荐报告”，也不执行其 Question 1–4 提问）。紧接着**由你直接把选定的框架应用到用户给出的候选清单上**，逐项估算各维度得分与综合得分，形成按分数从高到低排列的初版排序（缺数据的维度给出合理估计值并标注 🔶 估计口径）。",
            "用 skill 工具加载 `feature-investment-advisor` **仅提取收入影响、成本结构、ROI 与战略契合度的评估维度**（不执行其 Step 0 收集表单），校准候选清单中涉及功能投入项的得分与排序理由。",
            "若候选事项涉及增长获客或渠道投入，用 skill 工具加载 `acquisition-channel-advisor` 提取获客渠道单位经济与客户质量维度并纳入相关项的评分；若候选清单与获客渠道无关，用一句话说明后跳过本步。",
            "若候选事项涉及定价或商业化调整，用 skill 工具加载 `finance-based-pricing-advisor` 提取 ARPU、转化、流失与回收期影响维度并纳入评分；若不涉及定价，用一句话说明后跳过本步。",
            "汇总并生成**核心交付主表「排好序的优先级清单」**（Markdown 表格，列：排名、候选项、各维度得分、综合/加权总分、置信度、一句话排序理由），紧接主表给出决策依据与打分逻辑说明、未排前项的显式取舍原因和后续行动项。另外，**仅当排名第 1（或争议最大的头部项）属于需要向决策者汇报 go/no-go 的 AI 产品创意时**，才用 skill 工具加载 `recommendation-canvas` 在主表之后附一张针对该单项的决策画布论证；不属于该情形时**不加载 `recommendation-canvas`**，直接交付排序主表。"
        ],
        "checkpoints_zh": [
            "区分可逆决策（reversible，小步快跑试）与不可逆决策（irreversible，需充分论证再押注）。",
            "找出一旦证伪就会颠覆当前排序的关键假设（标 🔶 假设）。",
            "为每一项优先级结论标注置信度（高/中/低）及理由，并保证最终交付里一定有一张从第 1 名排到末尾的完整排序表。"
        ],
        "next_steps_zh": [
            "对排名第一但风险很高的投入，先运行 `/pm-discover` 做低成本验证。",
            "对已确认批准的优先事项，运行 `/pm-plan-roadmap` 排入路线图。"
        ]
    },
    {
        "source_cmd": "plan-roadmap",
        "name": "pm-plan-roadmap",
        "zh_title": "产品路线图规划流程",
        "zh_desc": "把战略和已验证的机会转成排好节奏的产品路线图：明确战略取舍、Epic 假设、候选项打分排序与发布切片，适合需要制定季度或半年路线图、向上汇报路线图或把 backlog 组织成可执行节奏时。",
        "example_prompt_zh": "帮我排一份 Q3–Q4 的路线图，方向是企业报表体系和权限体系升级，团队 6 个研发，得先出汇报版",
        "argument_hint": "\"<时间跨度、目标与候选项目，例如：Q3–Q4 企业报表与权限体系建设>\"",
        "uses": [
            "roadmap-planning",
            "epic-hypothesis",
            "prioritization-advisor",
            "user-story-mapping",
            "epic-breakdown-advisor"
        ],
        "outputs": [
            "优先级明确的产品路线图",
            "核心 Epic 假设清单",
            "版本切片方案与排序理由"
        ],
        "intro_zh": "产出一份既体现战略意图、又考虑交付风险与现实节奏的路线图，避免变成按日期堆砌功能的愿望清单。",
        "steps_zh": [
            "用 skill 工具加载 `roadmap-planning`（仅取其路线图分层结构、成果导向原则与对齐维度，不运行其内部交互提问流程），搭建路线图整体上下文、业务成果指标与对齐逻辑。",
            "用 skill 工具加载 `epic-hypothesis`（仅取其 Epic 假设句式与要素），把路线图上的关键项目转化为“目标用户 + 预期成果 + 验证方式”的 Epic 假设清单。",
            "用 skill 工具加载 `prioritization-advisor` **仅用于选定匹配的优先级评分框架与维度口径**（不输出框架建议书、不执行其提问序列），随后**立即用该框架对本批路线候选项逐项打分排序**，给出按综合得分从高到低排列的排序表（含置信度与估计口径），作为下一步切片的先后依据。",
            "用 skill 工具加载 `user-story-mapping`（仅取其用户活动主干与 Now/Next/Later 切片结构），结合上一步的排序表和用户故事流划分 Now / Next / Later 成果切片与发布节奏（保证高优先级且有前置依赖关系的事项排在合适位置，并解释差异）。",
            "对体量过大、跨越多个版本的 Epic，用 skill 工具加载 `epic-breakdown-advisor`（仅取其拆分模式与粒度标准）做拆分，确保每个 Now 切片都有可独立交付的用户价值，并更新最终版本切片表。"
        ],
        "checkpoints_zh": [
            "路线图上的每一项都必须能追溯到明确的业务或用户成果指标，而不是孤立的 feature。",
            "公开说清楚“为什么不优先做某些需求”（非目标与延后理由）。",
            "标出跨团队依赖关系与排序风险（例如基础设施前置项、合规窗口期）。"
        ],
        "next_steps_zh": [
            "为排最前的版本切片运行 `/pm-write-prd`。",
            "对不确定性仍很高的战略方向，先运行 `/pm-discover` 补探索。"
        ]
    },
    {
        "source_cmd": "strategy",
        "name": "pm-strategy",
        "zh_title": "产品战略制定流程",
        "zh_desc": "从市场定位到路线图选择的完整产品战略流程：明确目标客户与定位、核心问题、机会取舍与战略方向，适合产品定位模糊、进入新市场、战略复盘或需要向管理层讲清做什么与不做什么时。",
        "example_prompt_zh": "我们要给中型电商品牌推一个 B2B 数据分析增值模块，帮我理清产品战略、定位和接下来半年的方向",
        "argument_hint": "\"<产品、市场背景与核心战略问题，例如：面向中型电商品牌的 B2B 数据分析增值模块>\"",
        "uses": [
            "product-strategy-session",
            "positioning-workshop",
            "problem-statement",
            "opportunity-solution-tree",
            "roadmap-planning"
        ],
        "outputs": [
            "产品战略叙事（Strategy narrative）",
            "核心战略选择与非目标",
            "排好节奏的路线图方向"
        ],
        "intro_zh": "带你跑完一次端到端产品战略推演，产出能指导取舍的战略叙事，而不是一页漂亮的口号。",
        "steps_zh": [
            "用 skill 工具加载 `positioning-workshop`（仅取其定位框架与 Moore 定位句式维度，不执行工作坊的逐轮提问），基于用户材料厘清目标客户、核心痛点、所属品类、收益与差异化定位草稿。",
            "用 skill 工具加载 `problem-statement`（仅取其问题陈述句式与要素），锁定最值得解决的核心问题陈述。",
            "用 skill 工具加载 `opportunity-solution-tree`（仅取其树状结构），围绕目标成果展开机会空间与备选战略方向。",
            "用 skill 工具加载 `product-strategy-session`（**只取其战略整合结构、战略选项评估维度与取舍表达框架**），把前 3 步已经产出的定位、问题陈述与机会空间结论整合为产品战略叙事和核心战略选择；**不要重跑其中的客户上下文采集或 Problem Framing 前置工作坊 Phase**（已有结论直接复用，缺项标 🔶 假设）。",
            "用 skill 工具加载 `roadmap-planning`（仅取其 Now / Next / Later 方向节奏结构），把选定战略方向转化为分阶段的战略承诺与探索/交付节奏。"
        ],
        "checkpoints_zh": [
            "严格区分“战略（选择与取舍）”与“执行待办清单（backlog）”，不要把战略写成 20 条功能列表。",
            "写清明确的非目标（non-goals）、主动放弃的方向，以及关键选项之间的显性 trade-offs（选择 A 意味着在哪些条件下放弃了 B）。",
            "为每个战略押注（strategic bet）设定衡量成功的结果指标和先行指标（leading indicators）。"
        ],
        "next_steps_zh": [
            "用 `/pm-plan-roadmap` 细化到版本级交付顺序。",
            "对最优先的战略切入点运行 `/pm-write-prd`。"
        ]
    },
    {
        "source_cmd": "leadership-transition",
        "name": "pm-leadership-transition",
        "zh_title": "产品领导力跃迁辅导流程",
        "zh_desc": "PM 晋升总监或 VP/CPO 的角色转型辅导：高度与视野诊断、岗位胜任差距与 30-60-90 天落地计划，适合准备晋升答辩、刚升管理岗或想从执行型 PM 转向产品战略与组织管理时。",
        "example_prompt_zh": "我刚从高级 PM 被提拔为产品总监，团队 8 个人，有点不知道该怎么从亲自写方案切换到带团队，帮我做个转型准备计划",
        "argument_hint": "\"<当前岗位、目标岗位与转型处境>\"",
        "uses": [
            "altitude-horizon-framework",
            "director-readiness-advisor",
            "vp-cpo-readiness-advisor",
            "executive-onboarding-playbook"
        ],
        "outputs": [
            "转型处境诊断报告",
            "岗位胜任准备计划（Role-readiness plan）",
            "前 30-60-90 天领导力行动清单"
        ],
        "intro_zh": "帮你完成从“把需求做好”到“定方向、带团队、对业务结果负责”的视角切换，既有诊断也有上任后的实战动作。",
        "steps_zh": [
            "用 skill 工具加载 `altitude-horizon-framework`（仅取其高度与视野分级模型），锚定用户当前岗位与目标管理层级在职责范围（scope）与时间视野（horizon）上的差异。",
            "用 skill 工具加载 `director-readiness-advisor`（仅取其总监胜任力维度、差距诊断项与落地建议结构，不执行其自适应问答序列），诊断当前向总监（Director）转型的准备度与具体差距。",
            "若目标岗位是 VP / CPO 级高管（或用户明确目标在此），用 skill 工具加载 `vp-cpo-readiness-advisor` 并提取其高管准备度补充维度；若目标是 Director 及以下，一句话说明已按 Director 层级诊断、跳过本步高管专项。",
            "制定上任后前 30–60–90 天行动计划：**若目标为 Director（或 VP 以下）**，直接复用第 2 步已加载的 `director-readiness-advisor` 落地框架与第 1 步 `altitude-horizon-framework` 模型制定 30-60-90 天行动与观察里程碑（本分支不再加载新技能）；**仅当目标岗位为 VP / CPO（或用户明确要求高管级入职诊断）** 时，才用 skill 工具加载 `executive-onboarding-playbook` 并按其模板制定高管 30-60-90 天计划。"
        ],
        "checkpoints_zh": [
            "先找准转型摩擦真正发生在哪里：职责范围（scope）、时间视野（horizon）、组织系统（systems）还是个人叙事（narrative）。",
            "与上级及关键干系人澄清决策权（decision rights）与绩效期望（未知项标 🔵 待确认，建议列入上任首周对齐动作）。",
            "为前 30-60-90 天定义基于证据的里程碑（看到什么信号算站稳了），而不只是排满的会议和文档。"
        ],
        "next_steps_zh": [
            "建议每季度复跑一次本流程或 `/pm-skills-navigator` 做角色再校准（recalibration）。",
            "如果上任后还需要同时重塑产品方向，搭配 `/pm-strategy` 使用。"
        ]
    }
]
