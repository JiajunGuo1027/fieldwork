# Phase 4C · 后台日历同步、提醒与发布准备

**开发基线**为已验收的 `8766cb9`，候选分支为 `codex/phase-4c`。所有应用联测使用 `fieldwork-qa`、QA 身份和 `Fieldwork QA 4B` 专属 Google 辅助日历。2026 年 12 月 8 日核对 Netlify 正式应用部署状态为 ready，其生产提交、Git 生产分支与 `v0.2.0` 标签均指向 `59bb69d`。v0.3.0 的验收门槛包括长期授权及实体设备实测。

## 同步与错误恢复

| 入口 | 行为 |
|---|---|
| 日程保存、修改或删除 | 数据库事务把符合条件的修改记入所属账户的待同步代数。页面提交成功后发起去抖的同步检查；即使关闭页面，未处理代数仍在数据库。 |
| 打开页面、重新获得焦点、恢复网络 | 启用自动同步的账户重新读取外部变化。数据库合并一分钟内的重复检查；期间新写入的日程可立即处理。 |
| 网页关闭 | Supabase pg_cron 每小时 00、15、30、45 分检查队列。存在到期作业时，pg_net 调用同项目 Edge Function。函数消费一次性票据，领取一个账户的作业，再调用与网页相同的同步引擎。网页和手动同步的成功记录保留下一个整刻钟检查。 |
| 手动同步及重试 | 自动同步开关默认关闭，手动操作仍可使用。显示账户、授权期限（若 Google 提供）、上次后台执行与成功时间、重试时间、待处理、失败及冲突。 |

数据库租约用所有者、授权代次及随机标识绑定运行。并发入口只允许一个执行者；完成时核对租约与代次。执行中新增的修改由下一次领取处理。超时租约可被接管。临时故障按约 1、2、4、8 分钟递增，常规上限 60 分钟，并尊重 Google 传回的有限 Retry-After。后台调度实际在下一个可用 tick 重试。永久授权错误转为等待重新授权。事件 ETag、稳定映射、删除标记和三方合并继续由 Phase 4B 引擎管理。两端同时编辑同一提醒设置会显示可人工处理的冲突。

定时执行和手动同步会重新读取专属日历的完整事件清单，以覆盖只改提醒而 Google 不更新 `updated` 的情况。日常页面和编辑触发通常使用增量游标。Google 返回无效游标时重新读取。每次写入仍检查专属日历回执、活动保护条件和映射版本。后台只持久记录状态、时间、重试计数和有限错误码；普通备份排除凭据、运行租约及同步映射。[Google Events 资源](https://developers.google.com/workspace/calendar/api/v3/reference/events)

## 日程提醒和任务截止日期

日程及重复例外可选择无提醒、跟随日历默认或自定义多条通知。支持 5、15、30、60 分钟、1 天、1 周、开始时及自定义分钟数。Google 每个活动最多允许 5 条覆盖，范围为 0–40,320 分钟。界面新增原生通知；从 Google 已读取的 email 提醒按方法保留。全天活动按活动日期和日历时区解释，重复系列可有单次例外。旧版单分钟字段可继续读取。历史超出 Google 上限的值保存在本地，编辑器要求选择受支持的提前量再同步。[Google 提醒语义](https://developers.google.com/workspace/calendar/api/guides/reminders) · [数量及范围](https://developers.google.com/workspace/calendar/api/v3/reference/events)

独立的**任务截止提醒**列入后续版本。它需要单独的按任务投影、选入状态、稳定 ID、无占用标记及完成、删除和恢复策略。当前任务截止日期只属于 Fieldwork；提醒附在日历事件上。实际工作时长、任务状态与项目归属继续独立管理。

## 平台与成本

| 方案 | 已核对的边界与选择 |
|---|---|
| **Supabase Cron + Edge Functions** | 采用此方案。与 QA 数据库同项目，私有队列存在事务边界内。15 分钟一次每天 96 个数据库 tick；单账户 30 天最多约 2,880 次定时函数调用；没有到期作业就跳过 HTTP。Free 含每月 500,000 次 Edge 调用，多个项目及其他功能共享组织额度。Free 的 Edge worker 墙钟时限 150 秒、CPU 2 秒、内存 256 MB。实现对 Google 请求设置时间预算，Edge 数据库请求有 85 秒截止，作业租约 100 秒。个人规模之外需要重新评估数据库负载、函数用量与 egress。 [Cron](https://supabase.com/docs/guides/cron) · [调度 Edge](https://supabase.com/docs/guides/functions/schedule-functions) · [限制](https://supabase.com/docs/guides/functions/limits) · [调用额度](https://supabase.com/docs/guides/platform/manage-your-usage/edge-function-invocations) |
| Netlify Scheduled Functions | 基于 UTC，只在已发布部署执行定时任务；分支与 Preview 无自动调度。官方 Scheduled 执行时限 30 秒。按 credits 计费的 Free 方案每月 300 credits，有硬上限；Functions 计算每 GB-hour 10 credits。Next.js 继续承担界面、OAuth 及前台服务端路由。 [Scheduled Functions](https://docs.netlify.com/build/functions/scheduled-functions/) · [执行限制](https://docs.netlify.com/build/functions/overview/) · [额度](https://docs.netlify.com/manage/accounts-and-billing/billing/billing-for-credit-based-plans/credit-based-pricing-plans/) |
| GitHub Actions 定时工作流 | 需依赖默认分支、托管 runner 分钟数与作业排队；高负载时可能延迟。当前选择避免把 Google 密钥放入第三个运行环境。 [GitHub 定时工作流](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule) |
| Google Calendar API | 官方列出的默认速率为每项目每分钟 10,000 次、每用户每项目每分钟 600 次，实际以项目配额页为准。Standard Tier 不产生 Google Cloud 费用。保留速率限制处理，无需升级 Scaled Tier 或购买配额。 [Google 配额](https://developers.google.com/workspace/calendar/api/guides/quotas) |

## 安全、备份和隔离

三项已有 Calendar scope 足以同步提醒。服务端使用现有的 AES-GCM 令牌存储、OAuth state、PKCE、回调浏览器绑定及 Supabase 用户身份验证。重新同意只允许当前已登录的所有者替换同一 Google 账户及原授权代次。原有日历和映射保留，重新同意后需显式恢复同步。断开会撤销授权并移除相关作业。私有作业表与票据表启用 RLS，浏览器角色没有读取或调用服务端 RPC 的权限。每次定时 HTTP 调用的随机票据仅存摘要、90 秒过期、成功消费后立即作废。

v4 工作区 JSON 新增可选提醒字段，兼容旧备份。还原时在记录首次插入时恢复这些字段及忙闲状态，保留修订号；原有同步映射留置审核，导入数据不会自动写入 Google。定时任务须独立安装和启用。已发布的 QA 说明站只包含应用首页、隐私政策与样式；匿名浏览器验证两页 HTTP 200，正式应用的匿名请求仍返回 401。[QA 首页](https://fieldwork-qa-info.netlify.app/) · [隐私政策](https://fieldwork-qa-info.netlify.app/privacy/)

## 测试记录

| 验收项目 | 环境与结果 |
|---|---|
| 构建及本地回归 | 首轮 TypeScript 检查、标准 Next.js 生产构建与 Edge 入口 Deno 类型检查通过，54/54 项测试通过。12 月 9 日补充 QA 首页名称、所有权标记与隐私政策链接测试后，重跑 TypeScript、Next.js 构建及 55 项测试，全部通过。本地 UI 套件再跑为 4 项通过、1 项跳过，跳过项依赖本地 Auth 栈。 |
| QA 云端业务回归 | 新建独立合成回归账户对。真实 Supabase Cloud + Chrome 的项目树、日历、JSON 恢复、双标签并发、身份恢复等 6/6 通过。独立本地 UI 套件 4 通过、1 跳过；跳过的是依赖本地 Auth 栈的用例，Cloud 套件实际覆盖了刷新和重新登录。 |
| 浏览器触发 | 真实 Chrome 在日历编辑器创建、改名及删除同一日程，每次保存后 Google API 均返回对应变化。在专属日历端改名及改地点后，测试模拟浏览器断网再联网，页面自动读回新标题，并从 QA 数据库确认新地点。排查时创建的少量合成日程保留在 QA 日历。 |
| 真实 Google API | 原授权能实际刷新访问令牌。验证定时活动 5/30 分钟提醒、Google 改为默认值、Fieldwork 清除提醒、全天重复系列与单次例外双向提醒、删除、跨账户和并发手动/编辑触发。Google 返回的 Testing 凭据期限与长期授权验证分开记录。 |
| 双向同步回归 | 独立 Google QA 日历重跑 4B 冲突流程。过期 ETag 写入返回 HTTP 412；选择保留本地时只建立一个替代映射。跨午夜的纽约夏令时重复系列读回正确，外部删除能传回 Fieldwork。 |
| QA 数据库及访问边界 | 真实两账户和匿名客户端均无法调用私有日历/作业 RPC。QA 事务测试验证一次性票据、防并发领取、退避、失效暂停、更换账户被拒、同账户重新授权恢复，以及断开停止。事务测试使用合成授权，不向 Google 制造真实限流。 |
| 客户端产物与依赖 | 39 个浏览器构建文件与候选提交的全部 197 个跟踪文件中，三项实际 QA 服务端凭据匹配数均为零。Git 历史常见私钥模式扫描命中 0 个提交。pnpm 生产依赖审计报告 0 项已知漏洞。 |
| Google 故障及资源边界 | 受控 Google 响应验证 403/429、Retry-After、网络异常、401 刷新、游标过期、ETag 与冲突。没有向 Google 发送流量制造限流。 |

**关页后的真实云端同步通过。** Google 端把合成日程从香港时间 10:00 改至 13:00，并改为提前 15、60 分钟提醒。停止本机 QA 网页服务后，香港时间 18:15:00.195 数据库定时器完成派发，18:15:06.116 Edge 领取作业，18:15:09.518 成功，HTTP 204，错误码为空。在重新启动网页前，直接从 QA 数据库只读核对此日程的新时间与两条提醒；重新打开后再次核对原映射 ID。云端函数拒绝无票据请求及未签发的票据（均为 HTTP 401）。联测保留一个关页同步样本供复核。

修正网页操作对定时检查的影响后，QA 的 19 条迁移与仓库逐一匹配。第二次自然定时器在香港时间 18:30:00.197 派发，18:30:13.356 完成，返回 HTTP 204。原测试记录的时间及提醒保持正确。

**QA 品牌复核（2026 年 12 月 9 日）。** 所有者确认 Search Console 已显示「已成功通过验证」。首次成功的确切时间未记录。Google Cloud 上次检查仍列出六项反馈，涉及首页所有权、公开访问、应用名称、用途、隐私政策和 Google API 服务条款。独立 QA 说明站已更新，Netlify 部署 ID 为 `6b18bf1f8f3a098b8c8f2ee1`。公开首页的网页标题和主标题均为 `Fieldwork QA`，中英文正文说明科研计划、Calendar 权限与专属日历。政策逐项说明访问的数据、用途、服务提供方和保护措施，并写明缓存期限、撤权后保留的记录及删除请求方式。[QA 首页](https://fieldwork-qa-info.netlify.app/) · [QA 隐私权政策](https://fieldwork-qa-info.netlify.app/privacy/)

匿名 GET 和 HEAD 访问两个品牌网址均直接返回 HTTP 200。桌面 Chrome（1360 像素、关闭 JavaScript）和窄屏 Chrome（320 像素）均可从首页打开政策和英文段落。原始首页的 `<head>` 保留一条原所有权标记。W3C Nu 服务也取到了两个网址的新版正文并报告零个 HTML 错误。当天远端 `production` 和 `v0.2.0` 标签仍指向 `59bb69d`。

**长期授权待验。** 2026 年 12 月 12 日，所有者在原 QA 账户完成重新授权，三项 Calendar 权限和原专属日历均可用。Google 未返回新授权的到期日。此前显示的 12 月 15 日 17:17 属于上一次授权。计划于 12 月 20 日或之后，在未再次授权的前提下检查实际令牌换发及日历读取结果。Google Cloud 的受众发布状态仍待单独核实。按 [Google 验证例外说明](https://support.google.com/cloud/answer/13464323?hl=en)，QA 测试项目暂不提交验证。

### iPhone 日历与后台回写实测

2026 年 12 月 12 日，所有者确认 iPhone 原生「日历」可见 `Fieldwork QA 4B` 及其中的合成日程 `QA Demo - Research planning`，随后在手机上改动时间。该日程日期为 12 月 10 日，独立于科研任务。下表均为香港时间。

| 12 月 12 日验收时间 | 只读核对结果 |
|---|---|
| 18:22:28 | QA 数据库仍显示 14:00–15:00，保留一条提前 15 分钟的通知。 |
| 18:30:07.609–18:30:09.573 | 定时任务 `cron` 运行成功。原映射在 18:30:09.429 完成同步，时间戳落在这次后台执行窗口内。 |
| 18:30:29 | 原日程已变为 14:30–15:30。内部日程、Google 活动和绑定标识均未改变，同日同名单条，仍有一条提前 15 分钟的通知。无冲突、无待处理修改、无失败。 |

核对期间未触发手动同步。所有者随后在 Windows 的 Fieldwork QA 和 MacBook 原生「日历」上复核，两端都显示 14:30–15:30。跨端显示和后台回写通过。

### iPhone 锁屏提醒实测

12 月 12 日 19:13:36，Fieldwork 在专属 QA 日历同步了一条无参与者的独立测试日程，原定 19:45–19:55。按所有者选择的 19:15 通知时间，19:14:10 将同一日程调至 19:30–19:40。实际回读 Fieldwork 和 Google Calendar 各一条，映射保持一致，Google 保存了提前 15 分钟和 5 分钟的两条通知。

19:15:07 后台任务成功完成。随后复核 Google 和 QA 数据库，仍为同一日程，保留两条通知，无冲突或待处理更改。

| 香港时间 | 实测结果 |
|---|---|
| 19:15 | 所有者反馈未收到第一次提醒。iPhone 上可见 19:30 的日程。Google 确认改期与首次提醒相隔约 50 秒，手机何时收到改期及两条提醒尚未确定，暂不能归因。 |
| 19:20 | 再次从 Google 和 Fieldwork 读取同一条记录，时间仍为 19:30–19:40，Google 保留提前 15 分钟、5 分钟两条 `popup` 通知。 |
| 19:22 | 所有者在 iPhone 原生「日历」的该日程详情确认，两条提醒分别为提前 15 分钟和提前 5 分钟。此时手机已同步两项设置，无法据此推断 19:15 前是否已经收到它们。 |
| 19:25 | 所有者确认 iPhone 收到了来自苹果「日历」的第二次提醒。该手机未安装 Google Calendar App。19:25:26 复查 QA 的原日程，保留两条通知，无冲突或失败。 |
| 19:30 | 所有者反馈电脑上的 Google 日历和手机上的苹果「日历」均出现提示。该时刻与原日程的第一次提醒及新日程开始时间重合。两台设备分别收到通知，尚未确定触发原因。 |
| 19:31 | 定时任务于 19:30:09 成功。只读复核 Google 端的专属日历，测试日程只有一条，映射未变，最后更新时间为 19:14:09。提醒未使用日历默认值，只有提前 15 和 5 分钟两条，没有开始时提醒。当晚没有仍定于 19:45 开始的活动。 |
| 19:40 | 19:40:31 复查 Google 仍只有 19:15、19:25 两个通知时间。手机和电脑是否在 19:40 收到提示，另按设备观察记录。 |

本轮确认了两条提醒配置均能到达 iPhone，苹果「日历」实际送达过一次提前 5 分钟的通知。提前 15 分钟的通知未收到，双提醒完整送达尚未通过。后续复测应预留同步时间，在第一条提醒之前确认手机上的时间和两条提醒设置。

旧提醒点为 19:30、19:40，恰好与新日程的开始和结束时间重合。未确认手机曾接收原来的提醒计划。若需单独验证改期取消，应先在手机确认原日程和提醒，再改至提醒时间互不重叠的时段，记录手机同步时间和通知来源。

![QA 设置中的自动同步和运行状态](screenshots/phase-4c/integrations.png)

![QA 日程编辑器中的两条自定义提醒](screenshots/phase-4c/reminders.png)

## 验收与发布

2026 年 12 月 12 日复核 Netlify 当前发布记录，正式站为 `production` 分支的 `59bb69d`，状态为 `ready`，与 `v0.2.0` 标签一致。Google 日历集成仍仅在 QA 验收。正式升级、正式 Google 授权及后台任务启用尚未执行。

本阶段的本地入口为 `http://127.0.0.1:3000/`。QA 函数名为 `calendar-worker`，定时任务名为 `fieldwork-calendar-qa`。用 `scripts/enable-qa-calendar-worker.ps1` 可在重新取得授权后对同一 QA 项目重新配置；项目地址和上传变量有固定允许名单。停止某个账户可在 Settings 关闭自动同步，停止整个 QA 计划可在 Supabase Cron 将该 job 设为 inactive。

4A 遗留的 Windows 临时构建副本继续排除在日常运行流程之外。复测使用仓库根目录的标准 Next 构建。复杂 RRULE、含参与者或锁定的活动继续沿用 4B 的保护和错误处理。

长期授权步骤、Apple 原生账户设置和逐项真机记录见[账户与设备指南](CONNECTED_CALENDAR_GUIDE.md)。生产凭据隔离、升级前备份、迁移顺序、独立启停以及应用和数据库回滚见[v0.3.0 发布清单](CONNECTED_CALENDAR_RELEASE.md)。
