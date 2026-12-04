# Phase 4A · Google OAuth 与只读日历

**验收范围**　开发分支 `codex/phase-4a` 从正式标签 `v0.2.0` 的提交 `59bb69d` 建立。2026-12-04 通过 Netlify API 只读核对，生产分支为 `production`，已发布部署 `6b10d25e70568bd0ff858b16` 状态为 ready，提交匹配。开发分支补入了 Phase 3 验收后保存的文档与入口截图。

## 用户可验证的行为

- 在 **设置 → 集成 → Google Calendar** 连接独立 Google 账号，查看已授权权限、最后成功刷新时间、同步覆盖区间与错误状态。首次连接列出日历，默认全部取消勾选。手动刷新、断开与 Fieldwork 自身的登录相互独立。
- **显示**决定 Calendar 和 Today 展示哪些活动。**参与规划**决定哪些不透明活动计入时间占用、每周规划、任务风险和排程冲突。可显示但不占用时间，也可隐藏活动但保留忙碌时段。外部活动显示来源、日历和时区，只读详情没有编辑或删除入口。
- 定时活动用绝对时刻呈现，显示时区为香港。全天或跨多天活动保留日期和排他结束日期。服务端请求 Google 展开重复实例，保留原实例开始时间与供应商修订号；取消的实例从成功刷新的窗口移除。
- 仅被授予空闲摘要权限的共享日历可在列表中识别。使用事件 API 需要阅读权限，界面会禁用这类日历的选择。
- 同一会议出现在多个日历时，可用 iCalUID、原实例和时间范围合并显示。空闲容量用忙碌时间区间的并集计算，和本地时间块重叠的片段只扣一次。外部日程不会创建任务，也不会调节任务状态、截止日、预计或实际耗时。

## 架构、配额与成本

| 方案 | 对 Fieldwork 的影响 | 本轮决定 |
|---|---|---|
| Next.js Node Route Handlers | 复用同源浏览器入口、Supabase 用户身份与已验收的 Netlify Next.js Runtime；可在本机直接跑完整服务端 | 采用。QA 固定在回环地址，生产稳定分支保持独立 |
| 单独编写 Netlify Functions | 同样有服务端密钥和 Node；需要另一组端点、转发规则与本地开发入口 | 现有适配器已提供服务函数 |
| Supabase Edge Functions | 可独立运行，Free 为每月 50 万次调用、256 MB、每请求 CPU 2 秒、worker 最长 150 秒；需要另一套部署、跨域和密钥配置 | 留待有独立任务生命周期时评估 |

Netlify 当前 credit-based Free 为每月 300 credits，标准同步函数默认 60 秒、1 GB 内存、缓冲响应上限 6 MB。个人 QA 在本机执行 Node 路由；Supabase QA 和 Google 使用各自免费配额。本轮没有新建托管部署、后台作业或付费服务。[Netlify 额度](https://docs.netlify.com/manage/accounts-and-billing/billing/billing-for-credit-based-plans/how-credits-work/) · [函数限制](https://docs.netlify.com/build/functions/configuration/) · [Supabase 调用配额](https://supabase.com/docs/guides/platform/manage-your-usage/edge-function-invocations) · [Edge 限制](https://supabase.com/docs/guides/functions/limits)

Google Calendar REST 默认滚动分钟限额为每项目 10,000 次、每用户每项目 600 次。具体项目配额以 Cloud Console 为准。Google 已公告 2027-04-01 的 Standard / Scaled 政策变化；本轮使用 Standard，未开通 Scaled 或结算。应用仅在用户连接、手动刷新或保存选择时读取 Google；切换页面读取本地缓存。限流或网络异常使用有界退避。[Calendar API 配额](https://developers.google.com/workspace/calendar/api/guides/quotas) · [费用与政策时间表](https://developers.google.com/workspace/guides/quota-usage-tiers)

## 安全边界与维护

应用核对 QA Supabase 主机、固定回调和请求来源，服务器向 Supabase 验证当前用户。OAuth 使用短效一次性 state、浏览器绑定与 PKCE S256。服务端用 AES-256-GCM 加密令牌，以所有者和用途绑定密文。本机开发日志忽略回调查询；接口响应禁用共享缓存。浏览器 API、常规 JSON 备份及 ICS/CSV 导出均不包含 Google 令牌。仅展示获准的两个只读 scope。

迁移只在 `fieldwork-qa` 应用。私有 schema 的五张表启用 RLS，浏览器角色不能调用特权 RPC。数据按所有者和日历标识关联。数据库保留一次完整刷新结果；新的刷新、变更选择或断开会阻止过期刷新覆盖新状态。同一环境中，一个 Google 主账号只绑定一个 Fieldwork 所有者。表结构及备份边界见[数据库说明](DATABASE_SCHEMA.md)。

## 验收证据

| 检查 | 方法和结果 |
|---|---|
| Production 保护 | Netlify 只读核对生产 SHA，数据库迁移显式指向 QA。开发期间未访问正式科研记录 |
| 真实 Supabase QA | 本地与远端迁移历史 9/9；真实 GoTrue 双账号可登录，匿名身份及两个账号向两个 owner 请求集成特权 RPC 共六次均以 `42501` 拒绝。QA SQL 断言在事务中验证并回滚 |
| 编译与本地测试 | `pnpm check`、`pnpm build` 成功。标准输出包含七个动态 API 路由和一个确认页面；本地自动化 41/41 通过 |
| OAuth 与同步适配器 | 本地自动化覆盖 state、浏览器绑定、PKCE、精确 scope、令牌加解密、过期刷新、撤权、分页、去重、取消、跨时区、失败保留缓存与原子更新。Google 响应在这些用例中由测试提供 |
| 浏览器与回归 | 标准 Next 构建 + 真实 QA 双账户，6 套 Playwright 用例通过。包含 Phase 2A–2B.4，以及使用合成 Google 响应的设置、Calendar 和 Today。首次运行时 QA A 使用中文，旧用例预期英文；临时切换语言重跑后已恢复原偏好 |
| Demo 与设备 | 独立 Chrome UI 回归 4 项通过，依赖可选本机 Auth 栈的 1 项跳过。窄屏为浏览器验收 |
| Google Cloud 人工步骤 | 本人确认已建 QA 项目、启用 API、添加测试用户。截图确认两项 scope 已保存，事件只读被列为敏感，受限范围为空。Web OAuth 客户端已创建 |
| 真实 OAuth 前置检查 | 所有者确认旧客户端密钥停用。本机读取轮换后的 QA JSON，核对客户端和精确回调，配置服务端凭据。实际 Next 进程中，匿名状态请求返回 401；两个真实 QA 账号均返回 200，配置就绪。|
| 修复后复测 | QA B 在独立 Chrome 中从设置发起连接，授权目标、两项 scope、回调和 PKCE S256 符合预期。测试在浏览器中拦截 Google 页面并模拟用户拒绝，实际回调成功返回设置。36 个静态客户端文件均未匹配本次使用的三项服务端私密值。|
| 真实 Google OAuth / Calendar API | 等待本人在 Google 同意页授权，并选择独立测试日历。真实活动读取及在线撤权须以实测补记。|

## 界面截图

以下为本机标准 Next.js 工作区实际渲染。Fieldwork 登录使用真实 Cloud QA，Google 数据使用 Playwright 合成响应，截图不含个人账户或真实活动。

![Integrations：账号、只读权限与独立日历选择](screenshots/phase-4a/integrations.png)

![Calendar：只读外部活动及其日历来源](screenshots/phase-4a/calendar.png)

![Today：显示时长、忙碌并集和科研时间分别计算](screenshots/phase-4a/today.png)

## 使用边界与后续设计

首次带真实本机配置启动时，Next.js 将内部请求 URL 的 IPv4 回环地址规范化成了 `localhost`，使连接状态误报为未配置。QA 服务器现在同时核对实际 HTTP Host、协议与端口，并在变更请求上核对精确 IPv4 Origin。注册给 Google 的回调仍为 `http://127.0.0.1:3000/api/google/callback`。回归覆盖真实 NextRequest 的规范化，以及缺失或错误的 Host 与跨站 Origin。

1. 手动刷新覆盖香港自然日从过去 30 天到未来 180 天（含）。25 秒读预算、约 3.5 MB 响应预算及最多 10,000 个事件的上限用于防止部分数据替换完整缓存。查看窗口外日期时页面提示覆盖不足。网络错误时可查看上次成功时间再重试。
2. Google 的 External / Testing 对本项目签发的 refresh token 通常只有七天；到期或撤销后需要重新连接。长期单人使用和正式 HTTPS 客户端由独立项目承担。详见[Google 配置与长期使用指南](GOOGLE_CALENDAR_SETUP.md)。
3. 当前按窗口重新拉取，Phase 4B 计划为每个日历单独保存 `nextSyncToken`，收到 410 时重新建立完整基线。Google 事件映射需区分 owner、calendarId 和 eventId；实例另有 recurringEventId 与 originalStartTime。同步本地时间块时保留独立 task ID 和稳定幂等键。外部修订、删除墓碑、条件写入以及出站操作记录将用于避免回写循环与覆盖并发修改。目标日历默认为独立的 Fieldwork Google Calendar，写入前另行征得授权。
4. Phase 4C 再评估后台同步与提醒。此次没有合并至正式分支、创建新生产标签或开启生产 OAuth。正式 v0.2.0 的回滚入口见[发布记录](PHASE_3.md)。
