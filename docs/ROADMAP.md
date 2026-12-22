# Delivery and authorisation

| 阶段 | 范围与验收 |
|---|---|
| 1 · 已验收 | 交互原型、需求与方案，Git 基线 a395af3。 |
| 2A · 技术验收通过 | 私有 Git 基础、Supabase 持久化、Auth 会话、所有者隔离、迁移与备份。独立 Cloud QA 已验证双账户隔离、刷新与重登录、备份恢复。状态见 [验收记录](PHASE_2A.md)。 |
| 2B.1 · 已验收 | 科研层级、可编辑任务、依赖及循环检查、归档和恢复、叶子任务进度与备份 v2。[交付证据](PHASE_2B_1.md) |
| 2B.2 · 已验收 | Calendar & Scheduling，日周月视图、执行时间块、重复系列及例外、排程冲突和备份 v3。[交付报告](PHASE_2B_2.md) |
| 2B.3 · 已验收 | Today、Deadlines、每日 Focus、可解释风险与每周目标。[交付记录](PHASE_2B_3.md) |
| 2B.4 · 已验收 | 全局录入与搜索、科研排序与事务移动、跨设备刷新、容量预警和数据导出。[交付报告](PHASE_2B_4.md) |
| 3 · 已验收 | 独立正式 Supabase 已配置。Netlify 已从 `production` 的 `59bb69d` 发布，已验证团队门禁、正式 HTTPS 入口及刷新。2026-12-04 本人确认三端登录和使用正常，已发布 `v0.2.0` Personal Beta。[发布记录](PHASE_3.md) |
| 4A · 所有者已验收 | 真实 OAuth、手动刷新、重复例外、忙闲分析及在线撤权均已验证。[验收记录](PHASE_4A.md) |
| 4B · 所有者已验收 | 本机专属辅助日历、手动双向同步、持久映射、增量读取与冲突处理。实测项目与待办记录在[阶段报告](PHASE_4B.md)。 |
| 4C · 核心同步获技术认可 | 三层同步、多条提醒、重新授权。设备与长期授权证据延续至 4D。[测试记录](PHASE_4C.md) |
| 4D · 已验收 | 新绑定范围预览、旧数据升级演练、[设备通知复测](REMINDER_RETEST.md)、[Personal 设置](GOOGLE_PERSONAL_MODE.md)。[12 月 20 日观察](GOOGLE_LONG_TERM_CHECK.md)仅针对 QA External · In production。[准备报告](PHASE_4D.md) |
| v0.3.0 · 已发布 | [2026-12-13 上线](RELEASE_0_3_0.md)。本人确认首次零历史上传，生产后台已启用。12 月 20 日观察 QA，12 月 21 日独立观察 Personal。保留 Git 自动部署识别问题。[使用说明](PERSONAL_CALENDAR.md) · [清单](CONNECTED_CALENDAR_RELEASE.md) |
| 后续日历规划 | 评估主动选入、透明且有独立映射的任务截止提醒。所有者验收后再安排正式发布。 |
| 5A · 本机 QA 已验收 | [本机对话读写](PHASE_5A.md)通过，基线 `30e3a03`。 |
| 5A.2 · 云端 QA 已验收 | [批量导入与审核](PHASE_5A_2.md)在 QA 通过。Work 和 Dot 均可在[独立登录站](ASSISTANT_QA_PORTAL.md)读取合成资料、写入待审任务。关机运行和无人值守仍需独立验证。[正式部署](ASSISTANT_RELEASE.md)与[个人初始化](ASSISTANT_INITIAL_IMPORT.md)各待授权。 |
| 5A.3 · 已上线 | [正式发布](ASSISTANT_RELEASE.md)、首批确认、云端配对及米苏按使用续期已启用。按[运行说明](ASSISTANT_RUNBOOK.md)区分定时访问、实际写入与物理关机实测。 |
| 5B · 待授权 | 优先复用已获准的连接。依次评估 Gmail、Outlook 与学校租户、现有 Google Calendar、Notion、当前上下文、手动选取的微信内容及指定站点。保留依据，外部文本不能下指令。[来源调研](PHASE_5_PROPOSAL.md) |
| 5C · 待授权 | 每日与每周规划、增量检查、临时变更重排、必要的提醒。先验证定时工具与批准行为，再决定是否采用独立后台和单独计费的模型。[可行性和估价](PHASE_5A_2_FEASIBILITY.md) |
| 6 · 移动与可靠性 | PWA、离线读取、设备和跨区域验证。 |

域名、付费服务和 API 额度由所有者另行批准。真实邮箱及外部会议操作不属于 2A。

后续版本可复用三端清单检查会话恢复、退出和具体浏览器交互。恢复演练在隔离环境进行。[设备验收清单](PERSONAL_BETA.md)

后续独立 Work Log / Time Entry 将记录日期、实际科研投入和历史状态，累计耗时无法反推出每日记录。后续日历工作包括大型历史档案性能、保存后复核窗口之外的并发变更，以及高级 RRULE 和更长重复系列的支持评估。2B.2 新建系列当前支持 1–366 次。不同设备同时新增的时间块可能重叠，同一系列的过期修订已有保护。
