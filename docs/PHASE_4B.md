# Phase 4B · Google Calendar 双向同步交付报告

**技术验收通过，等待所有者验收。** 2026 年 12 月 8 日，在真实 Supabase Cloud `fieldwork-qa` 和 QA A 授权的独立 Google 辅助日历 **Fieldwork QA 4B** 上完成双向联测。所有 Google 写入均限于这本日历中的无参与者合成日程。开发基线为 `e0f39e4`，分支为 `codex/phase-4b`。Netlify 当前发布记录为 `ready`，分支 `production`、提交 `59bb69d`，与 `v0.2.0` 标签一致。

## 使用方法

1. 在本机 QA 工作区打开「设置 → 集成」。只读模式继续提供日历列表、显示与参与规划的选择。双向模式在独立授权后才显示专属日历。首次创建需要确认，已有绑定会显示原日历名称。
2. 在 Calendar 中编辑日程，勾选「将此日程同步到专属日历」。新建的科研任务执行时间块默认具备资格。普通日程以及升级前已存在的时间块由本人选择。任务截止日期继续在日历中作为截止标记显示。
3. 在「设置 → 集成 → 双向同步」点击「立即同步」，查看上次成功时间、待处理项、冲突与错误。日历和编辑框显示已同步、待同步、有冲突、失败或仅本地。可暂停同步，失败项支持手动重试。
4. 遇到冲突时，设置页显示两个版本。可以保留 Fieldwork、保留 Google 或稍后处理。若打开页面后任一端再次变化，服务端会重新读取版本并重新判断。[本机入口](http://127.0.0.1:3000/) · [QA 授权步骤](GOOGLE_CALENDAR_SETUP.md)

## 授权、目标和数据边界

QA A 实际获得 `calendar.calendarlist.readonly`、`calendar.events.readonly` 和新增的 `calendar.app.created`。最后一项允许应用创建辅助日历并管理此应用创建的日历中的事件。Google 的授权可覆盖此应用创建的多本日历。Fieldwork 将写入进一步限定在每个所有者确认的一个目标。QA B 的连接状态为空。[Google 官方作用域](https://developers.google.com/workspace/calendar/api/auth)

浏览器向同源 Next.js Node 路由提交命令。服务端先验证 Supabase 身份，派生所有者，再从私有数据库读取 Google 授权和目标。创建时保存应用生成的凭据标记与 Google 返回的日历 ID。每轮同步重新向 Google 核对目标标记、所有者权限和辅助日历身份。重复点击创建会复用原绑定。OAuth 使用一次性 state、PKCE 和服务器端加密令牌。客户端不能在同步命令中指定外部日历 ID。

同步载荷包括日程标题、地点、日程描述、开始和结束时间、时区、忙闲与重复规则。科研项目、任务 ID、依赖、任务笔记、文献、截止日期和实际耗时由 Fieldwork 管理。在 Google 新建日程只产生普通本地时间块。已归档或完成的任务继续保留历史日程。专属日历的本地投影与其他已选只读日历按日历身份及 iCalUID 去重，透明事件可显示，工作容量计算将其视为空闲。

## 事件映射、冲突和删除

- 私有映射绑定 Fieldwork 所有者、专属目标、本地时间块 UUID 与 Google event ID，保存 ETag、上次同步快照、本地修订和实例原开始时间。创建请求预存固定的 Google event ID。若网络在写入成功后中断，重试可识别原事件。
- 服务端按页读取增量，持久保存完整一轮数据，使用租约避免同一账户同时运行两个同步。Google 返回 HTTP 410 时重新获取完整基线。已改变的本地修订或租约会中断过期写入。Google 更新与删除都附带 ETag 条件。[增量同步](https://developers.google.com/workspace/calendar/api/guides/sync) · [ETag 条件请求](https://developers.google.com/workspace/calendar/api/guides/version-resources)
- 三方比较使用上次同步值和当前两端值。不同字段可以合并。开始、结束、时区、全天与重复规则作为一组处理。同字段竞争、删除与修改竞争，以及系列结构与单次例外同时变更，均产生可见冲突。
- 单侧删除会传递到另一端的对应日程。同步保留删除标记。若 Google 已删除而用户选择保留 Fieldwork，同一时间块绑定新的 Google ID，旧 ID 进入停用记录。若本地已删除而选择保留 Google，会恢复原时间块 ID、仍有效的任务关联和本地备注。
- 取消勾选同步会保留两端已有事件。断开连接会撤权、清除只读缓存并暂停目标，映射和本地日程可用于同一 Google 账户重新连接。整本日历删除及批量清空都没有操作入口。

## 迁移与备份

三条新增迁移仅应用在 QA，已与远端历史逐条核对。前两条建立目标、映射、提供方缓存及同步资格，第三条保留 v4 备份恢复后的忙闲属性。私有表启用 RLS。匿名及普通已登录角色均没有私表访问权和服务端映射 RPC 的执行权。[数据库设计](DATABASE_SCHEMA.md)

工作区 JSON 保持 v4，可恢复既有 v1–v4 数据。导出包含本地工作区记录。OAuth 凭据、服务端标记、游标、远端映射及冲突裁决没有进入备份。恢复会暂停同步、冻结旧映射、清除传入的外部身份和送出资格。恢复 Google 同步前，用户需启用目标并逐条选择要发送的时间块。服务端在恢复后保留全天、重复、任务关系及忙闲属性。

## 实测结果

| 验收项 | 环境及观测结果 |
|---|---|
| 最小授权与目标 | 本人完成真实 Google 同意流程。建历后核对 Google 元数据。第二次确认创建复用同一目标。带任意目标参数的命令返回 HTTP 400，未连接的 QA B 同步请求返回 HTTP 403。 |
| Fieldwork → Google | 关联任务的新时间块在 Google 出现一次。第二次同步保留原 ETag。标题与地点的不同字段改动合并。单个删除后，原任务的截止日期、状态和 13 分钟实际耗时均保留。普通日程先验证仅本地，再显式勾选同步。 |
| Google → Fieldwork | Google 新建、修改和取消跨两天的全天事件，QA 数据库反映对应变化。按香港自然日保存排他结束日期，保留透明属性。Google 编辑后本地任务关系与私有备注仍在。 |
| 并发与删除 | 同标题双端编辑产生冲突。「稍后处理」保留两个版本。「保留 Fieldwork」更新远端。「本地删、Google 改」选择 Google 后恢复原任务关联与备注。「Google 删、本地改」选择 Fieldwork 后只创建一个替代事件。故意使用合成事件的旧 ETag，Google 实际返回 HTTP 412，较新的位置得以保留。 |
| 系列、例外与时区 | 真实 Google 日系列验证固定次数、双方各修改一个实例、取消单次及整系列地点修改。同一实例的两个独立字段能合并。修改系列时间与另一端修改单次实例会出现可裁决冲突。全天系列的单次取消已回读。纽约跨午夜、跨夏令时事件保留 IANA 时区和 4 小时实际跨度。 |
| 撤权与重连 | QA A 真实换发令牌成功。经本人授权断开后 Google 拒绝旧 access token，应用清除服务器凭据，任务、时间块与例外的校验值保持一致。本人重新授权后取得新授权，恢复原目标，连续同步两次。撤权前后的日历、本地事件和 Google 事件标识均匹配，验证日程两端各一条。 |
| 隔离与恢复 | 使用匿名、QA A、QA B 逐一访问两个所有者的三个私有 RPC，18 项均返回权限拒绝。QA B 的工作区看不到 QA A 的合成日程。将 A 的真实 QA 快照恢复到 B 的数据库事务，校验记录数、透明事件与空同步资格后回滚。 |
| 重试、回环与容量 | 云端重复同步不改变未修改事件的 ETag。可控接口测试覆盖创建响应丢失、增量游标过期、分页中断、游标提交顺序和镜像时段去重。透明本地投影对占用时间的贡献为零。 |
| 构建与回归 | `pnpm check`、`pnpm build` 通过。本地自动化 50/50 通过。Chrome 回归 4 项通过，1 项依赖可选本地 Auth 环境而跳过。真实 Supabase Cloud 双账户回归 6/6 通过，覆盖既有 Research、Tasks、Calendar、Today、备份恢复与 4A。该组 4A 用例使用可控 Google 响应，前面各行的在线测试实际调用 Google。 |
| Git 与客户端 | 构建静态文件和本次 Git 候选文件均未检出本机 Google 客户端密钥、令牌加密密钥或 Supabase 服务端密钥的实际值。凭据文件及重连校验文件位于 Git 忽略范围。 |

首次回归遇到旧用例要求跨账户保留同步资格，已按本阶段恢复规则核对其余全部字段并重新运行六套回归。Google 的实例列表会把修改后的例外放在不同位置，联测按原开始时间找到实例后通过。旧回归临时使用英文，已恢复 QA A 原有的中文偏好。

完整测试入口包括 `pnpm test`、`pnpm test:ui`、`pnpm test:cloud` 和 `node --test tests/google-store.cloud.mjs`。真实 Google 脚本位于 `tests/google-roundtrip.cloud.mjs`，运行时需要同一回环地址的 QA 服务和已确认的目标。设置 `FIELDWORK_GOOGLE_LIVE_QA=1` 后，`roundtrip` 验证双向 CRUD，`race` 验证版本竞争，`occurrences` 验证系列与单次例外，`review` 从真实浏览器检查界面。`checkpoint` 记录本机校验值，独立授权的 `disconnect` 使用单独的 `FIELDWORK_QA_REVOKE=1` 开关，重新同意后运行 `reconnect`。恢复测试脚本 `tests/google-sync-restore.qa.sql` 在 QA 数据库内回滚事务。

## 实际运行截图

截图来自本机标准 Next.js 构建、独立 Chrome 会话、真实 QA A 和上述合成事件。设置页遮盖了 Google 账户标识及其他订阅日历的名称。

- [Integrations 和手动同步](screenshots/phase-4b/integrations.png)
- [Calendar 日视图](screenshots/phase-4b/calendar.png)
- [单条日程的同步资格](screenshots/phase-4b/event-editor.png)
- [双端编辑相同字段](screenshots/phase-4b/conflict.png)
- [删除与修改冲突](screenshots/phase-4b/deletion-conflict.png)

## 验收边界与下一阶段

- Google External / Testing 对当前作用域签发的刷新令牌通常七天后到期。长期发布状态和定时刷新留至 Phase 4C。[Google 令牌期限](https://developers.google.com/identity/protocols/oauth2#expiration)
- 当前只在 QA 回环主机提供 Google 路由。人工手动同步适合本次个人测试。每轮读取上限为 10,000 条资源。带参与者、锁定或特殊类型的 Google 活动会阻止对外写入。超出本地日、周、月模型的复杂重复规则保留错误状态，等用户处理。
- 真实环境验证了 OAuth、双向写入、条件冲突、撤权和重连。不可控的 Google 网络中断与自然发生的游标过期使用可控响应验证。本阶段截图来自桌面 Chrome。
- 为便于所有者复核，QA 中保留专属日历、合成重复系列及重连验证日程。4A 遗留的 Windows 临时构建副本仍不参与构建。正式数据、正式迁移历史及公开发布均沿用 Phase 3 的验收版本。下一阶段等待所有者另行授权。
