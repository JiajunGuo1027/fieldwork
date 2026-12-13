# Phase 5 技术调研建议 · 从邮件到待确认事项

> 2026-12-13 优先级更新后，先完成 [5A 对话读写](PHASE_5A.md)，再评估 5B 来源连接与 5C 后台规划。下方是 4D 时期保留的调研资料，顺序以[路线图](ROADMAP.md)为准。

2026-12-13。只做方案评估。没有启用邮箱 API、申请邮件权限、读取邮箱、安装邮件连接器或调用模型。以下保存周期、预算和研发顺序均为建议，实施前需所有者批准。

## 建议先做什么

先用合成邮件打通「候选事项 → 原文依据 → 人工确认 → 统一任务或日程」流程。先衡量漏提、误提及重复率，再决定是否需要正文权限与外部模型。HKU 对第三方应用的许可应在开发早期核实。若学校账号不允许接入，保留本人主动提供且允许处理的少量片段作为输入。

### Gmail

- 仅个人创建者使用时可评估独立的 Personal 项目。日历、邮件分开客户端，优先分项目，令牌和密钥独立，以便单独撤权。Google 的 Personal 验证例外和 Workspace 管理限制见[授权政策核对](GOOGLE_PERSONAL_MODE.md)。未完成邮件安全审查前不收集数据。
- 仅标题、发件人、标签及时间可评估 `gmail.metadata`。它也属于受限权限，不能取正文，`messages.list` 不能带 `q`。需要按用户选择提取正文时才评估 `gmail.readonly`，它允许读取整个邮箱的内容。标签和时间窗由应用实施，不会缩小 OAuth 实际权限。无需发送、修改、删除、存草稿或永久读写权限。[范围表](https://developers.google.com/workspace/gmail/api/auth/scopes) · [查询约束](https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.messages/list)
- 首次仅选定标签，默认最近 7 天，先估算数量再确认。metadata 模式按标签分页，用日期在服务端过滤，超出页数上限时提示范围不完整。先记录起始 `historyId`，分页获取 ID、去重、按需读取单封，再重放从起点开始的变化。处理新增、删除及标签进出。后续按账号使用 `history.list(startHistoryId)`，最后一页全部持久化后才推进历史游标。HTTP 404 表示起点可能失效，重新清点已批准范围并对账，超出范围重新确认。[Google 增量同步](https://developers.google.com/workspace/gmail/api/guides/sync)
- 受限权限有额外安全义务。若扩展到公共应用、将受限数据送服务器或第三方，应逐项核实验证豁免、数据使用披露和安全评估义务，不能据自用身份承诺豁免所有要求。[Google Workspace 数据政策](https://developers.google.com/workspace/workspace-api-user-data-developer-policy)

### Outlook 和 HKU

1. 使用 Microsoft 身份平台授权码、PKCE、一次性 state 和服务端回调，按租户、主体和本地所有者绑定授权。先用委托权限 `Mail.ReadBasic`，不含正文、预览和附件。需要正文时单独申请 `Mail.Read`。无人值守刷新时显式请求 `offline_access`。禁止应用级全校邮箱权限和发信权限。[授权码流程](https://learn.microsoft.com/en-us/entra/identity-platform/v2-oauth2-auth-code-flow) · [委托权限](https://learn.microsoft.com/en-us/graph/permissions-reference#mailreadbasic) · [消息列表](https://learn.microsoft.com/en-us/graph/api/user-list-messages?view=graph-rest-1.0)
2. 先限 Inbox。每个文件夹单独维护 `messages/delta`，按原样使用 `@odata.nextLink`，处理完整轮次后才提交 `@odata.deltaLink`。链接加密保存，校验 HTTPS、Graph 域名和路径，不接受任意跳转。每页都使用 `Prefer: IdType="ImmutableId"`。同一邮箱内跨文件夹移动按稳定消息 ID 合并，删除标记先按文件夹处理。游标失效时对该文件夹重建，429 遵守 `Retry-After`。[Delta 查询](https://learn.microsoft.com/en-us/graph/delta-query-messages) · [稳定标识](https://learn.microsoft.com/en-us/graph/outlook-immutable-id) · [限流](https://learn.microsoft.com/en-us/graph/throttling)
3. [HKU ITS 的 Microsoft 365 指引](https://its.hku.hk/kb/procedure-on-account-setup-for-hku-connect-email-account/)说明账号配置，未据此确认 HKU 允许个人注册的第三方 OAuth 应用读取邮箱。个人 Outlook 同意成功也不能证明学校租户可用。租户可限制用户同意、要求已验证发布者、管理员批准或条件访问。[Microsoft 的用户和管理员同意规则](https://learn.microsoft.com/en-us/entra/identity/enterprise-apps/user-admin-consent-overview)
4. 先请本人核对院系的数据出境、保密和科研伦理要求，再向 ITS 确认第三方客户端、回调域名、权限、服务地区和留存周期是否允许。收到管理员审批、受管设备或多因素认证要求时停止并走学校流程。禁止使用邮箱密码、共享账号、自动转发到个人邮箱或替代协议规避限制。

## 推荐架构

| 组件 | 责任与边界 |
|---|---|
| Settings | 每个邮箱分别连接、展示真实权限，预览时间窗、标签或文件夹、条数及最长保留时间。手动同步起步。外部模型默认关闭，单独确认。 |
| Next.js 路由 | 沿用 Supabase 身份校验、浏览器绑定、一次性授权和同源检查。按服务区分回调和令牌加密用途。前端只取得脱敏状态和本人审核队列。 |
| Supabase 私有数据 | 建议独立连接、文件夹游标、最小消息索引、候选和作业记录。每个唯一键及外键含所有者和连接，RLS 加最小权限。令牌、邮件内容及游标从常规 JSON、日志和截图排除。 |
| Cron 与 Edge | 沿用单次短效票据、到期检查、租约、授权代次、失败分类和指数退避。独立邮件队列，日历优先，不把邮件抓取或模型执行塞进现有单账户日历处理函数。 |
| 提取与审核 | 初期用规则解析，模型仅处理明确许可的最少文字。审核后使用现有 Task、Calendar 和建议接纳事务，后续邮件变更只能产生新候选。 |

**幂等与恢复。** 按 owner、连接、邮件稳定 ID、版本和候选类型生成去重键。以唯一约束和接纳事务阻止重复建任务。一次只处理一小页，保存续页位置与已处理事件，超时可重放，按日历租约同等标准检查账户代次。用户撤权后禁止领取或提交该代次任务。错误分为授权失效、管理员拒绝、限流、网络、过大邮件和解析失败，坏邮件隔离后可人工重试。日志只含计数、错误分类和耗时。

**调度。** 初期建议每 30 分钟轮询一次已授权的收件箱，先看延迟需求。日计划由用户选择香港时间，只读取已确认任务、日程的忙闲区间与风险原因。按本地日期和输入版本保存一次建议，过期建议需复核。禁止后台自动排程、参会、发信和更改截止日期。模型失败时回到现有规则建议。

## 任务、会议和截止日期

| 输入样例（合成） | 推荐的审核结果 |
|---|---|
| “Please send the revised abstract by 18 Dec.” | 候选任务和仅日期 DDL。显示来源短句，年份有歧义时请本人确认。不生成执行时间块。 |
| “Meeting moved to 3 pm London time.” | 结合邮件日期、原活动与 IANA 时区换算。保留原始时区，若时间含糊则标记待补充。会议邀请按 UID、RECURRENCE-ID 和 SEQUENCE 去重，先匹配已有日历。 |
| “Deadline extended” 或 “Cancelled” | 给原候选附上新依据。已接受的任务和真实会议保持原样，由本人选择是否修订。 |

保留结构化字段 `kind`、`title`、`dueDate` 或 `dueAt`、`startsAt`、`endsAt`、`timeZone`、`sourceRef`、`evidenceSpan`、歧义说明和版本。拒绝无依据的推断。优先解析纯文本和结构化邀请，忽略签名、转发历史和重复引用。按来源类型、中文英文、相对日期、时区及改期样本分别记录精确率、召回率、重复率和时间错误，不预设已达指标。

## 隐私与提示注入防护

- 默认正文只在处理过程短暂使用，禁取附件、跟踪像素和外链。可选加密故障样本需本人开启，建议最长 24 小时。候选及最短证据建议 14 天，去重摘要建议 30 天，已接纳的任务独立保存。断开立即停队列、清令牌及临时索引，提示如何清除未采纳候选。清理策略须覆盖备份轮换。
- 所有邮件正文、标题、HTML、日历邀请及引用都是不可信数据。解析有长度、解压和嵌套上限。去掉脚本、隐藏内容与远端资源。将资料与系统指令分开，外部模型不持有凭据、工具、联网、写库或发信权限。禁止跨发件人或跨账号拼接上下文。
- 仅允许受约束的结构化输出。服务端独立验证字段类型、日期范围、原文位置和来源归属，拒绝未知字段、伪造 ID 和诱导执行指令。转义界面文本，操作始终要由人确认。用含隐藏文字、虚假系统消息、恶意链接和诱导外传的合成邮件做负样本。[OWASP 防护指南](https://cheatsheetseries.owasp.org/cheatsheets/LLM_Prompt_Injection_Prevention_Cheat_Sheet.html)
- 外部模型前必须确认服务商数据条款、Google Limited Use、学校与研究数据规则以及用户明确知情同意。只发送必要、已脱敏的片段，不用邮箱数据训练通用模型。受限研究内容默认不出本地，若政策不允许或无法确认就保留人工流程。[Google 数据使用政策](https://developers.google.com/terms/api-services-user-data-policy) · [Workspace 限制](https://developers.google.com/workspace/workspace-api-user-data-developer-policy)

## 成本与上限

| 项目 | 以单人使用估算 |
|---|---|
| Gmail REST | Standard Tier 按当前规则无调用费。项目每分钟 120 万单位，每人每项目每分钟 6,000 单位。`history.list` 2、`messages.list` 5、`messages.get` 元数据 20、完整正文 60 单位。每天 48 次单页增量加 30 封单次正文读取合计 1,896 单位，未含回填、分页和重试。限制按分钟计算，首轮尤其要节流。[官方配额](https://developers.google.com/workspace/gmail/api/reference/quota) |
| Graph | 普通邮件读取与增量端点未列在当前[按量收费 API 清单](https://learn.microsoft.com/en-us/graph/metered-api-list)。假定已有有效邮箱许可，不估算学校许可、审核或额外付费服务。 |
| 后台 | 30 天一个邮箱每半小时最多 1,440 次调度另加 30 次规划。与 2,880 次日历调度合计约 4,350 次，假设每次一次函数、无额外分页重试。组织内共用每月 50 万次免费函数配额，还需计算出站流量、存储及其他项目。[Supabase 用量](https://supabase.com/docs/guides/platform/manage-your-usage/edge-function-invocations) |
| 模型 | 规则方案模型成本为零。若以后获批使用独立 API，按 [GPT-5 mini 公开单价](https://developers.openai.com/api/docs/models/gpt-5-mini)示例，每百万输入 0.25 美元、输出 2 美元。900 封 × 每封 1,000 输入和 150 输出约 0.495 美元。30 次日计划 × 每次 2,000 输入和 300 输出约 0.033 美元。合计约每月 0.53 美元，未含推理额外输出、重试、税及其他功能，价格需启用前复核。 |

[ChatGPT Plus](https://help.openai.com/en/articles/6950777-what-is-chatgpt-plus) 与 [API 平台](https://developers.openai.com/api/docs/quickstart) 分开计费，不能把订阅当作自动化的 API 额度。未来若采用 API，仅从服务端调用。建议使用同步请求、`store:false`，仍需考虑默认最长 30 天的滥用监测日志及例外，不能承诺零保留。默认不参与训练也不能替代学校的数据许可。[OpenAI 数据控制](https://developers.openai.com/api/docs/guides/your-data)

## 分步决策

1. 5A 仅用合成样本实现规则提取、审核、去重及安全回归。两账号跨读、跨写及提示注入测试通过后再接真实服务。
2. 5B 先取得本人授权和合规确认，再做一个只读连接器。建议先验证个人 Gmail。HKU 的租户许可确认后再接 Graph。只允许手动读取已选范围。
3. 5C 验证断点续传、删除、撤权、隔离及保留期后，单独审批后台任务。检查任务挤占日历、配额告警及停机机制。
4. 5D 对合成集比较规则与可选模型的增益。只有确有收益、内容可外发且获得预算后再启用。设置每次输入和输出限制、单日和单月本地硬预算，超限停用模型。所有建议保持人工审核。
