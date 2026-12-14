# Requirements and acceptance criteria

## 2026-12-14 · Phase 5A.3

- 分别验收 Windows 完全关机后的 Dot、Work 查询与待审回执，定时任务另需无人操作的运行记录。本人接管、重试、已有回执和计划内的自动写入要分开记录。
- 单次配对可选只读、读取与提议或预授权低风险写入。首次整理整批预览。人工修改、会议、存疑事项和不可信来源保留审核，不允许删除、写外部日历或跨账号访问。
- 正式工作区先备份。等待明确的生产迁移及发布授权，保留日历同步和两项长期授权观察。首次真实导入另行确认，不接入新邮箱，不付费。

## 2026-12-13 · Phase 5A.2

独立 QA 入口只把登录页公开给访客。回归 B 以正常方式登录后，仅可查「海岸观测」的活动任务、相关本地时间块并提交模拟任务草稿。重复提交应命中同一回执，任何提交都不直接改工作区。本人保留确认与撤销权。分别核对[独立站](ASSISTANT_QA_PORTAL.md)与旧站、测试浏览器与个人云端代理的证据。

以减少本人逐项整理工作为目标，分别验收本机工具、正式写入、云端 Work / Dot 和关机后的自主运行。网页登录后一次提交结构化内容，完整显示依据和修改，首次导入经本人批准。分离存疑事项，禁止自动删除、上传历史日程、覆盖过期编辑和泄漏管理员凭据。公开页面访问、QA 浏览器测试及个人设备关机后的真实写入须分别记录。正式迁移、发布、首次真实导入与新增授权分别由本人决定。参见[验收矩阵](PHASE_5A_2.md)。

## 2026-12-13 · Phase 5A 优先级变更

以自然语言要求直接更新工作区。真实对话调用工具后，必须能在独立 QA 网页查看结果。允许在明确授权下自动写入来源明确的新事项及未被人工改动的助手记录。预览首次导入，阻止重复和过期写入，保留证据和批量撤销。未确定信息进入收件箱，不能补造会议时间、完成状态或截止日期。高风险修改由本人决定。正式初始化、邮件连接和自动规划分别授权。[实施记录](PHASE_5A.md)。下方为历史阶段记录。

## v0.3.0 发布授权

所有者已验收 4D，授权本次正式升级与后台调度，保留手动确认首轮范围。只有正式账户本人进行登录、Google 同意和正常使用验收。QA 与 Personal 的长期观察独立，12 月 20 日复测不再阻塞本次上线。正式验收只跟踪本人新建且不含参与者的一条日程。核对同一映射、提醒、关页后的云端回写和单条删除，不执行自动化生产写入测试。Phase 5 未启动。

## 4D 发布前验收

正式站继续使用 `v0.2.0`。新专属日历绑定后必须先预览，既有日程默认零选中。确认前不可启用或写入，过期快照、跨账户 ID 和重复提交必须被拒绝。确认范围和实际同步为独立操作。不得修改用户原有 Google 日历。正式环境的备份、权限配置、迁移、发布和定时任务由所有者分步授权。

提醒验收分别记录 Google 回读、设备显示、通知渠道和时间。长期授权按原项目、授权模式与同一代次核对。External 的成功不得替代 Personal 观察。Phase 5 限于调研。[当前报告](PHASE_4D.md)

## 4C 验收补充

后台同步及提醒需要独立 QA 账户与专属辅助日历的在线验证。用户主动启用自动同步，关闭网页后由服务端运行。任务截止日期和日程提醒独立，设备投递以实体设备记录验收。[Phase 4C 验收报告](PHASE_4C.md)

Phase 4B uses one application-created secondary calendar for QA A. Event edits and individual cancellations may travel in either direction after eligibility is set. Matching event IDs, recurrence instance identities, pending changes and conflicting versions must survive a server restart. The owner chooses between incompatible edits. Private task metadata stays in Fieldwork. Reconnecting the same Google account resumes the existing mapping after manual enablement. [Acceptance evidence](PHASE_4B.md)

The private Personal Beta is deployed and tagged v0.2.0. On 4 December 2026 the owner confirmed successful sign-in and normal use on Windows, MacBook and iPhone. Use the dedicated QA project for write and restore exercises. [Device checklist](PERSONAL_BETA.md)

The owner plans experiments, simulations, papers, teaching and personal activities across Windows, macOS and iPhone. Travel between Hong Kong and mainland China makes a predictable time zone and graceful degradation important. The working week and display timezone should eventually be configurable. Default timezone is Asia/Hong_Kong.

The Phase 1 table below records the initial delivery plan. The approved revision brings authentication, persistence, RLS and backup into 2A. Phase 2B.1 delivers research and task management. Phase 2B.2 delivers calendar editing and scheduling. Phase 2B.3 adds daily focus, weekly goals, schedule occupancy and explained deadline risks. Phase 2B.4 adds account-scoped commands, atomic research moves, multi-session safeguards, shared workload checks and portable exports. Physical iPhone validation and dated work entries remain future requirements. The [current roadmap](ROADMAP.md) defines the phase gates.

| Area | Required behaviour and acceptance example | Delivery |
|---|---|---|
| Today | Show agenda, time blocks, three open priorities, deadlines and completion. Completing a task updates the relevant summaries. | Sample implemented in 1, live data in 2–3 |
| Research | Project → milestone → task → subtask. Create, edit, move, reorder and archive items. Show objectives, descriptions, notes, links, dependencies and effort. Moving a parent preserves valid descendants. | Sample detail in 1, editing in 2 |
| Tasks | Store title, description, project, milestone, parent, priority P0–P3, Not Started/In Progress/Waiting/Completed, deadlines, estimates, scheduled work, dependencies, reminders, notes, links, source and timestamps. | Completion and creation demo in 1, full record in 2 |
| Calendar | Day, week and month views with create, edit, delete, drag and reschedule. Support categories, all-day dates, start/end times, recurrence and optional reminders. A deadline alone creates no event. | Day preview in 1, private persisted calendar in 2B.2, Google in 4 |
| Deadlines | Distinguish overdue, today, upcoming and completed. Show priority, remaining calendar days and completion. | Sample tracker in 1, full filters in 2 |
| Inbox | Retain sender, source reference, brief evidence, suggested action, priority and deadline. Accept, edit, merge or dismiss. Replaying the same thread action creates at most one task. Provide manual import and review. | Sample accept/dismiss in 1, ingestion in 5 |
| Planning | Daily/weekly priority proposals, time blocks, conflict checks and follow-ups require review. Core planning works with AI disabled. | Manual in 2, assisted in 5 |
| Calendar interoperability | Google owns event data. Edits via Apple Calendar using the same Google account round-trip. Test creation, edit, deletion and recurring exceptions on both clients. | 4 |
| Reminders | Support none, at start, 10/30/60/1440 minutes and custom provider-supported offsets. Use native calendar notifications and display unsupported intervals before saving. | 4 |
| Privacy | Single-owner authentication, owner-scoped RLS, server-side secrets and least-privilege OAuth. Mail text is inert. Sending/deleting mail and changing external meetings require approval. | Design in 1, enforce before each integration |
| Portability | Responsive bilingual UI, dark/light themes, configurable category colours, JSON backup and restore, task CSV, calendar ICS, offline reads of previously synced data. | Prototype themes in 1, exports in 2–4, PWA/offline in 6 |

Each phase delivers a working version, a test record, verification steps and limitations. Account approval, paid services and external actions have separate gates in the roadmap.

Phase 4A reads explicitly selected Google calendars for display and/or availability. Calendars default to deselected. External events have no task identity and do not affect task state or time worked. Writes to Google, reminders and background jobs require separate phase approval.
