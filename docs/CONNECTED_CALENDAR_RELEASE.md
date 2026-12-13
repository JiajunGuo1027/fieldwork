# v0.3.0 Connected Calendar 发布与回滚清单

2026-12-13 发布前清单。以下基线与待办记录于 4D 验收时。所有者随后已授权本次发布、迁移和调度，决定将 12 月 20 日复测移至发布后，仍由本人确认首次同步范围。[正式使用指南](PERSONAL_CALENDAR.md)。禁止清空、重置正式数据库或删除 Google 日历。

## 2026-12-13 · 正式操作记录

- 所有者完成 Personal 客户端和 Calendar API 设置。正式站继续使用团队登录。GitHub 仓库所有者已关联 Netlify 团队所有者账号。
- 加密保存 v4 工作区、数据库逻辑备份、无密码角色定义和指纹。已校验解密、归档完整展开及关键表。没有在正式库执行恢复测试。
- 正式库已从七条升级到二十条，迁移前后工作区、业务表与身份关系核对通过。私有表 RLS 和浏览器权限已检查。
- 正式函数与 15 分钟调度已装好。未授权请求返回 401。首个空载周期未调用 Google。16:24 本人创建正式专属日历，确认零历史范围并开启后台。16:30:08 已有账号级后台成功记录。
- Netlify Free 使用仅限 production 上下文的变量，构建和函数均能读取。部署前已复核预览和分支变量隔离。应持续保护构建代码和日志。正式版回滚基线仍为 v0.2.0。
- [正式发布记录](RELEASE_0_3_0.md)列出实际托管版本、验收证据及回退点。下方为 4D 时的核对快照和可复用操作清单。已执行的迁移与定时安装不可重跑。

## 4D 发布前的环境快照（历史）

| 核对项 | 观察与下一道检查 |
|---|---|
| 稳定站 | Netlify `fieldwork-personal-beta` 的已发布记录 `6b10d25e70568bd0ff858b16` 为 ready，分支 `production`，提交 `59bb69d`，与 `v0.2.0` 相符。Next.js Server Handler 为 Node.js 24，Netlify 定时函数 0。保留部署记录及团队登录门禁。 |
| 发布来源 | GitHub 仓库可见性 private。默认分支仍为 `codex/phase-2a`，它不决定线上版本。只从 `production` 发布。验收候选来自 `codex/phase-4d`，基线 `a4608e3`。此次不改默认分支，不合并，不打版本标签。 |
| Netlify 环境 | 分别读取 Production、Deploy Preview、Branch Deploy。每个环境仅有 `NEXT_PUBLIC_SUPABASE_URL` 和 `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`。正式 URL 指向 `fieldwork-prod`，其余指向 `fieldwork-qa`。均为 publishable 格式，正式值与测试值不同。没有读取正式个人表。 |
| 凭据边界 | Google 服务端变量尚未在正式站配置。QA 的回调、客户端及加密材料只用于本地 QA 和该项目的后台。公开的品牌说明站不承载应用或凭据。 |
| 数据库 | 正式基线来自 4D 前的验收记录，共 7 条。**本轮未查正式数据库**，在获得权限后须现场确认。QA Cloud 已有 20 条，时间戳逐项核对一致，dry run 无待执行项。`fieldwork_google` 的 10 张表均启用 RLS，匿名、已登录和 PUBLIC 无直接表授权。 |

## A · 备份与变更窗口

- [ ] 确认 12 月 20 日的[跨七天复测](GOOGLE_LONG_TERM_CHECK.md)结果、[设备观察](REMINDER_RETEST.md)的风险接受情况、候选提交和终止条件。审批记录应写明准确项目、操作、时间和负责人。
- [ ] 升级前保存三端编辑，关闭旧标签页，停留在同一版本。由所有者导出便携 JSON v4 至私有加密位置。记录 UTC+8 时间、版本、文件大小、SHA-256、项目/任务/时间块/例外/Focus/周目标计数，无需记录标题。该文件排除授权、外部映射、刷新游标与后台作业。CSV、ICS 不足以还原工作区。
- [ ] 另行批准后获取可恢复的数据库级备份。确认角色、结构、数据、RLS、触发器、扩展、迁移历史、身份与用户 ID 对应关系的覆盖情况。Supabase 托管 schema 可能不在普通 CLI dump 中，须另核对 Auth 及 Storage，不能仅凭导出文件存在判定可恢复。密钥与密文分开托管，不在命令参数、日志、聊天和仓库中传递。Free 项目不能把 PITR 当作既有保障。[Supabase 备份说明](https://supabase.com/docs/guides/platform/backups)
- [ ] 用隔离、无出网作业的恢复环境演练。开发回归只用合成数据。真实备份的恢复需单独授权并使用受保护环境，不能导入共享 QA。便携恢复只进空工作区，核对授权表、触发器、行数、关系与样本散列。任何一层无法还原时停止升级。

## B · 数据库顺序

v0.2.0 的七条历史 SQL 保持字节不变。新增部分按下列顺序执行，正式迁移需要独立批准。先只读核对项目名称、ref、历史版本、schema 变动、权限及 dry run。仅当基线恰为七条且计划恰为下面十三条时，才提交审批。无种子、无角色重置、不跨项目复用 QA 链接。部分成功后不要机械地重跑全部。

| 序号 | 新增迁移 | 对旧数据与检查的影响 |
|---|---|---|
| 8 | `20261204000100_google_calendar` | 新建私有授权、列表与事件缓存。检查角色和 RLS。 |
| 9 | `20261204000200_google_grant_ownership` | 同一 Google 账号独占，回调暂存及撤销保护。 |
| 10 | `20261208000100_google_sync_target` | 增加专属日历绑定回执、目标、同步游标和租约。 |
| 11 | `20261208000200_google_event_maps` | 事件映射、冲突、暂存、恢复保护。旧 `google_sync` 为空，不主动上传。 |
| 12 | `20261208000300_google_portable_availability` | 便携恢复保留透明忙闲，清除外部同步身份。 |
| 13 | `20261208000400_calendar_reminders` | 已有 0–40320 分钟的提醒转换为 popup，保留旧列。更新触发器会更新相应日程 revision。先计数并检查超限旧值和异常记录，不自动截断。 |
| 14 | `20261208000500_calendar_jobs` | 每账户队列、失败重试和停用触发器。默认关闭。 |
| 15 | `20261208000600_calendar_worker_tickets` | 一次性短时调用票据。检查浏览器角色不能领取。 |
| 16 | `20261208000700_calendar_reconsent` | 同一所有者与授权代次才可重新同意。 |
| 17 | `20261208000800_restore_calendar_fields_on_insert` | 恢复时首次插入提醒和忙闲，避免追加更新导致修订漂移。 |
| 18 | `20261208000900_calendar_binding_label` | 服务端使用独立名称 `Fieldwork`，保留 QA 名称。 |
| 19 | `20261208001000_calendar_tick_alignment` | 作业成功后按自然刻钟对齐到期时间。 |
| 20 | `20261213000100_first_calendar_review` | 新绑定暂停，确认快照后才按选中 ID 允许上传。已建立的绑定不重置。 |

- [ ] 核对迁移前后数据量与稳定字段，忽略上述有依据的 revision 变化。任何项目不匹配、异常的权限、迁移失败或行数差异均须暂停。确认第 20 条已生效后才允许新客户端请求绑定，绝不在 10–19 的中间状态开放写入。
- [ ] 仅做非破坏性生产核对。检查十张私有表、服务端 RPC 和旧函数撤权，确保无开放 schema、无合成数据、无 Google 连接/调度自动生成。新功能出错时保留旧版数据访问路径。

## C · 正式 OAuth 和托管

- [ ] 由本人按[Personal 设置指南](GOOGLE_PERSONAL_MODE.md)为唯一 Google 账号另建项目、Web application 与 Calendar API。仅允许 `https://fieldwork-personal-beta.netlify.app/api/google/callback`。不共用 QA 项目、回环回调、密钥、数据库、Google 专属日历或开发者账号授权。只申请三项 Calendar 权限。
- [ ] 由所有者确认写入正式配置。Netlify 正式上下文保留两项公开 Supabase 配置。后端单独设 `FIELDWORK_GOOGLE_ENV=production`、`GOOGLE_REDIRECT_URI`、`GOOGLE_CLIENT_ID`、`GOOGLE_CLIENT_SECRET`、`GOOGLE_TOKEN_ENCRYPTION_KEY`（新生成的 32 字节随机值，标准 base64）及正式项目的 `SUPABASE_SECRET_KEY`。不加 `NEXT_PUBLIC_` 前缀。使用站点环境设置，若可用则限制 Functions 作用域。Free 若只允许全部作用域，必须单独限制 Production 上下文并严格保护构建代码、依赖和日志。若无法隔离则停止。[Netlify 环境变量](https://docs.netlify.com/build/environment-variables/overview/)
- [ ] 检查有效变量来源和上下文。二次确认密钥互不相同且对应正确项目，不输出值。预览与分支构建不得继承 Google 后端变量或 Supabase 管理凭据。构建守卫只能检查构建时可见值，运行时需复核。检查回调查询字符串、授权头和令牌不会进入日志、分析及客户端包。
- [ ] 正式发布另行批准。使用锁文件标准 Next.js 构建，验证登录门禁与 OAuth 回跳在同一浏览器完成，防止 Netlify 认证中间页丢失 state 或 cookie。回跳失败时保留门禁，停止接入并排查。测试网页直达、登录/退出、会话恢复、既有任务和日历只读一致性。只有通过验收的提交可以进入 `production`。

## D · 首次写入和后台启动

1. **另行确认连接及创建**。由本人完成正式 Google 同意，在 Integrations 核对返回账号和权限，再确认新建独立的 `Fieldwork` 辅助日历。服务端逐次核对目标 ID、owner、非主日历和应用回执。不得以同名日历代替真实绑定。
2. **逐项审阅**。新日历处于暂停状态。预览按现有日程及重复系列列出，明确排除已退出及外部来源。默认零选中。推荐首次确认「启用双向同步，不上传已有日程」。如果主动选中，重复系列含例外，事件的描述和地点也可能对日历可见。先核对隐私和数量。若日程变化导致预览失效，刷新后重新核对。确认动作只保存范围，不提交事件。
3. **另行确认首次同步**。核对只有预计的候选后手动执行。生产只进行本人同意的正常操作，不向正式日历写测试数据。核对本地 ID、远端映射数量、任务关联、提醒、重复实例、待处理及冲突。对有疑问的活动保留待处理。严禁自动覆盖或批量清理。
4. **单独批准后台部署**。正式 Supabase 的 Edge Secrets 设置 `FIELDWORK_WORKER_ENV=production`、本环境 Google 客户端 ID 和 Secret、与本环境网页后端一致的令牌加密密钥。函数使用所在项目注入的 Supabase URL 与服务端密钥。核对 `calendar-worker` 只接受一次性票据，90 秒后失效。函数部署与定时启用分两步。不要运行固定 QA ref 的脚本。
5. **单独批准启用**。检查 pg_cron、pg_net，正式 dispatch 只在有到期账户时请求本项目 `/functions/v1/calendar-worker`。使用独立名字 `fieldwork-calendar-prod`、一次性票据、15 分钟周期与 90 秒 HTTP 超时。禁用明文持久 Bearer。核对目标后开启 Cron，用户最后再启用自动同步。记录首次后台成功时间、后继周期、失败率、冲突及配额。所有验收和版本授权齐备后方可标记 v0.3.0。

## 额度与超时预算

2026-12-13 查阅公开规则。假设使用 Free / Standard 和一个启用账户，估算新增固定费用为 0。未查看个人账单余额，正式发布前须核实组织的共享实际用量。禁止自动购买或开通付费层。

- Supabase Cron 每刻钟执行一次，30 天 2,880 次，31 天 2,976 次。无到期任务时不调用 Edge。QA 与正式都满负荷 31 天最多约 5,952 次常规定时调用，另计重试和其他项目。Free 每组织每月含 500,000 次，Edge 最长 150 秒、CPU 2 秒，数据库每项目 500 MB，非缓存出站 5 GB 需留余量。现有作业提供方请求预算 65 秒、Edge 数据库请求总预算 85 秒、任务租约 100 秒。定时函数本轮只处理一个到期账号。[函数额度](https://supabase.com/docs/guides/platform/manage-your-usage/edge-function-invocations) · [执行限制](https://supabase.com/docs/guides/functions/limits) · [Free 资源](https://supabase.com/pricing)
- Netlify 计点 Free 每月 300 credits，共享于同一团队。每次成功正式部署 15，每 GB-hour 函数计算 10，每 GB 带宽 20，每万次请求 2。假定每月一次正式部署、1 GB 流量、1 万请求、1 GB-hour 普通函数计算，合计约 47 credits。流量超限可能影响站点可用性。同步函数上限 60 秒，定时函数 30 秒。正式网页前台作业从验身份前起算，40 秒后停止新的日历传输，预留收尾时间。此限制不保证平台端到端耗时，长数据库操作仍可超时，应按映射重试。[Netlify 计费](https://docs.netlify.com/manage/billing/billing-for-credit-based-plans/how-credits-work/) · [函数时限](https://docs.netlify.com/build/functions/configuration/)
- Calendar REST Standard Tier 当前无调用费，默认每项目每分钟 10,000、每用户每项目每分钟 600 次。96 次每日时钟触发不等于 96 次 API 请求。每次还有目标检查、分页、清单核对和条件写入。现有项目在控制台的配额可能不同。大批首次上传应避免，触发 403 限流或 429 时尊重限流并退避。无需启用 Scaled Tier。[Google Calendar 配额](https://developers.google.com/workspace/calendar/api/guides/quota)

## 紧急停用与恢复

1. **先控写入。** 在 Integrations 关闭自动同步，再暂停双向同步。关闭自动同步仍保留手动入口。记录目标、时间和最近一次成功。必要时由本人撤销授权。不得删除辅助日历。若应用不可用，在获准后从 Supabase Dashboard 停用特定 Cron 作业，必要时隔离正式站的 Google 服务端访问。已有在途请求可能已到达 Google，不能假定取消。
2. **核对调度。** 下列停机模板只适用于已获停机授权的正式环境，本次上线未执行停机操作。先确认项目 ref、唯一 job ID 和函数指向，若名称、环境或数量有异常立即停止。[Supabase Cron 管理](https://supabase.com/docs/guides/cron/quickstart)

```sql
select jobid, jobname, schedule, active from cron.job
where jobname = 'fieldwork-calendar-prod';
-- Only with the owner's stop authorization, after verifying the unique job.
select cron.alter_job(jobid, active := false) from cron.job
where jobname = 'fieldwork-calendar-prod' and active;
select jobid, active from cron.job where jobname = 'fieldwork-calendar-prod';
```

3. **观察停机。** 等待已发出的工作请求及租约结束，核对下一刻钟无新派发。禁用 Cron 不会停止网页手动操作或前台触发。保留映射、待处理变更、冲突和脱敏错误码。
4. **应用回滚。** 单独批准后优先在 Netlify 重新发布保留的 `6b10d25e70568bd0ff858b16`（v0.2.0 / `59bb69d`）。如需重建，先检查兼容环境和托管授权。本次新版本通过 CLI 发布，不能只依赖向 Git 推送回退提交。核对 HTTPS、门禁、登录、工作区与备份。旧网页不能显示新集成状态，也不能关闭独立 Edge 任务。紧急回退期间冻结旧页面对已同步日程的编辑与 JSON 导入，先核对接口兼容性。
5. **数据库恢复。** 应用回退不撤销已应用的 SQL。若迁移失败，记录最后一次提交成功的迁移、schema 差异、约束、授权和行数。先在隔离副本定位问题，优先追加修复迁移，保留已写入的数据。必要时用备份恢复到隔离实例、逐项比对增量，再经审批选择受控切换或修复。不得删库、清表、伪造迁移历史或对生产运行 reset。
6. **重新启用。** 对照 Google 实际状态逐项核对映射。JSON 不含同步凭据，不能据此自动重建外部活动。密钥遗失须重新授权，原账户与同一绑定优先。手动核对通过并取得单独批准后才恢复定时和用户开关。
