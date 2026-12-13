# Fieldwork 的 Google Personal 模式

政策核对日期为 2026-12-13。仅面向一位所有者的个人科研工作区。本文不包含账号、客户端文件、验证代码或密钥。

## 是否适合这个账户

**适合按 Personal 模式新建独立正式项目。** 所有者确认只有自己一个 Google 账号使用，已看到个人模式入口允许新建项目和 Web application。前提是将来授权 Calendar 的账号就是创建该应用的账号。不同设备使用同一个 Google 账号可以，另一个 Google 账号即便获加为项目编辑者也不能授权。若更换所有者或开放多人用，需另建合适的项目。2026-12-13 本人通过独立向导创建正式客户端、启用 Calendar API 并完成授权。服务端已确认返回的三项权限和独立专属日历。长期使用按[观察记录](GOOGLE_LONG_TERM_CHECK.md)另行核对。

| 模式 | 能授权的人 | 验证及期限 |
|---|---|---|
| Personal | 创建应用的唯一 Google 账号 | 不要求 OAuth 品牌审核或权限审核，不显示未验证应用警告，不计测试用户名额，无测试用户七天限制。受管组织仍可限制访问。 |
| External · Testing | 获列为测试用户的账号 | Calendar 已超出基本身份权限例外。离线刷新令牌通常七天到期。 |
| External · In production | 可向外部 Google 账号发起授权，Fieldwork 仍独立验证登录用户 | 不套用 Testing 七天规则。敏感权限可能有未验证警告、用户上限或审核要求。小范围个人使用和测试存在例外。此状态本身不代表已获审核。 |

依据为 Google 的[项目设定说明](https://support.google.com/cloud/answer/15544987?hl=en)、[受众规则](https://support.google.com/cloud/answer/15549945?hl=en)、[验证例外](https://support.google.com/cloud/answer/13464323?hl=en)与[刷新令牌失效条件](https://developers.google.com/identity/protocols/oauth2#expiration)。保留以下英文原文节选，便于以后比较政策。

- [Personal Mode](https://support.google.com/cloud/answer/15544987?hl=en) 对验证和期限的限定为 “do not require OAuth app verification” 和 “7-day test user token expiration”，后者列在不适用的限制中。
- [验证例外](https://support.google.com/cloud/answer/13464323?hl=en) 明确写明 “Personal mode is a one-time selection” 和 “restricted exclusively to the creator's Google Account”。
- [OAuth 2.0](https://developers.google.com/identity/protocols/oauth2#expiration) 对 External Testing 的表述为 “a refresh token expiring in 7 days”。该段还列有仅请求基本身份信息的例外。

原 `fieldwork-calendar-qa` 项目继续保留。所有者确认 12 月 12 日授权前已经是 **External · In production**，其发布状态只作用于该 Google 项目。原项目不能切换成 Personal。无须为了建立正式 Personal 项目向 Google 提交 QA 演示视频或就 QA 品牌申请复审。不要删除原客户端、测试日历或更换观察中的授权。跨七天验证见[记录](GOOGLE_LONG_TERM_CHECK.md)。

## 申请权限的边界

完整前缀为 `https://www.googleapis.com/auth/`。以下用途按[Google Calendar 官方范围表](https://developers.google.com/workspace/calendar/api/auth)与实际 QA 许可对照。敏感度取自现有 QA 数据访问页，正式创建时再核对控制台标记。

| 后缀 | QA 分类 | Fieldwork 使用方式 |
|---|---|---|
| `calendar.calendarlist.readonly` | 非敏感 | 列出订阅日历和访问级别供选择。 |
| `calendar.events.readonly` | 敏感 | Google 授权可读用户能访问的日历活动。应用用选择项限制读取对象，供展示和忙闲计算。 |
| `calendar.app.created` | 非敏感 | 允许创建辅助日历并管理本应用所建日历中的事件。应用进一步限定为绑定、回执和所有者校验通过的唯一专属日历。 |

上述三项适用于唯一创建者的 Web 客户端，受众模式没有给应用额外权限。只读连接先请求前两项，双向连接才加第三项。此次正式项目的返回权限集合已核对。授权如缺失、超出集合或账号不符，应停止检查，禁止换成全日历读写权限。

**未来 Gmail** 可按同一创建者的 Personal 规则评估自用只读授权。Google 把 `gmail.readonly` 和 `gmail.metadata` 都列为受限权限。Personal 的 OAuth 验证豁免不免除数据使用、安全、传输或组织审批要求，也不保证特定账号可获批。学校账号不能借用此个人项目。未来单独决定客户端与授权范围，避免邮件授权撤销或密码变化牵连日历。本轮不启用 Gmail API、不登记其权限。[Gmail 权限表](https://developers.google.com/workspace/gmail/api/auth/scopes) · [Workspace 数据政策](https://developers.google.com/workspace/workspace-api-user-data-developer-policy)

## 初次配置记录

以下步骤已完成，保留给未来独立环境初次配置。现有部署无需重新创建项目、下载密钥或重复同意。

1. **已完成查看**。用将来唯一授权的账号进入 [Personal 模式向导](https://console.cloud.google.com/auth/overview/personal)，确认可以新建项目并选 Web application。保留原 QA 项目。
2. **创建客户端**。选 Create a new project，若允许命名可用 `fieldwork-calendar-personal`。选择 Web application。授权重定向 URI 只填写 `https://fieldwork-personal-beta.netlify.app/api/google/callback`，末尾不加斜线。不要添加 localhost、预览地址或 QA 说明站。Fieldwork 用服务端授权码流程，此处无须添加 JS 来源。不要选 AI 代理或其他服务。
3. **由本人保管凭据**。Google 的 Continue 可能一次创建项目和客户端。本人决定是否接受条款并继续。生成后立即将 JSON 保存在项目以外的私人加密位置，关闭窗口后可能无法再看完整密钥。只反馈创建状态，勿发送文件、密钥、授权链接或截图。不启用试用账单。
4. 在新项目 API 库中核对 [Google Calendar API](https://console.cloud.google.com/apis/library/calendar-json.googleapis.com)，若未启用仅启用此项。确认受众为 Personal。若向导列出权限，仅核对上述 Calendar 集合。若出现外部用户、品牌申诉或视频要求，先核对所选项目，停止提交。
5. **经所有者批准后**，用正式客户端、独立令牌加密密钥及正式 Supabase 凭据配置后端。不能将本地 `.env.local` 的 QA 配置复制过去。前端仅保留两项允许公开的 Supabase 变量。正式版本就绪后，才由本人登录、核对授权页和三项返回权限，按[发布清单](CONNECTED_CALENDAR_RELEASE.md)绑定单独的 `Fieldwork` 日历，核对预览，再决定手动及自动同步。

## 长期有效性的边界

Google 仍可能因用户撤权、超过六个月未使用、按时限授权到期、同一账号与 OAuth 客户端的刷新令牌超过上限（当前为 100，旧令牌被替换）或管理员限制使授权失效。含 Gmail 权限时，修改密码也是失效条件之一。不要把访问令牌正常过期与长期授权被撤销混为一谈。[Google 令牌生命周期](https://developers.google.com/identity/protocols/oauth2#expiration)

出现授权失效时保留原映射，暂停自动写入。检查 Integrations 的状态、最近成功时间和失败类型，区分网络退避和重新同意。仅由本人使用同一账号重新授权并确认原专属日历，先手动比对，再恢复自动任务。令牌未返回到期字段不保证永久可用。
