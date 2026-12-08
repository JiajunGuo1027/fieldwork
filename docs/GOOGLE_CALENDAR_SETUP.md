# Google Calendar 只读集成配置

## 本轮 QA 配置

1. 在 Google Cloud 新建独立项目，例如 `fieldwork-calendar-qa`。选择该项目并启用 Google Calendar API。使用免费标准配额，保持结算关闭。[项目选择器](https://console.cloud.google.com/projectselector2/home/dashboard) · [Calendar API](https://console.cloud.google.com/apis/library/calendar-json.googleapis.com)
2. 在 Google Auth Platform 的 Branding 填写应用名、支持邮箱和联系邮箱。在 Audience 选择 External，发布状态保持 Testing，在 Test users 添加自己控制的 **Google 测试账号**。Fieldwork 的 Supabase QA 登录是另一套身份。[Google Auth Platform](https://console.cloud.google.com/auth/overview)
3. Data Access 仅选 `https://www.googleapis.com/auth/calendar.calendarlist.readonly` 和 `https://www.googleapis.com/auth/calendar.events.readonly`。前者可列出订阅的日历，后者允许读取事件。Google 授权的范围覆盖该账号可访问的日历，Fieldwork 进一步按应用内的勾选限制实际事件请求。账号标识来自主日历 ID。[作用域清单](https://developers.google.com/workspace/calendar/api/auth)
4. Clients → Create client → Web application。在 Authorized redirect URIs 精确填写 `http://127.0.0.1:3000/api/google/callback`。这个服务端流程可留空 JavaScript origins。登录、点击连接与返回使用同一个浏览器和主机名。[Web Server OAuth](https://developers.google.com/identity/protocols/oauth2/web-server)
5. 将客户端 ID 和 Secret 写入项目根目录已被 Git 忽略的 `.env.local`。使用本机密码管理器妥善保管。Google 下载的客户端 JSON 保存在项目目录以外。

| 本机变量 | 来源或含义 |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | QA 项目 `https://mfpaslmieuhdradwvynv.supabase.co` |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | 同一 QA 项目的 publishable key |
| `GOOGLE_REDIRECT_URI` | 第 4 步的精确本机回调 |
| `GOOGLE_CLIENT_ID`、`GOOGLE_CLIENT_SECRET` | QA Web 客户端 |
| `SUPABASE_SECRET_KEY` | 仅服务端使用的 QA Supabase secret key，在 QA 项目 Settings → API Keys 查看。保留在正式环境以外 |
| `GOOGLE_TOKEN_ENCRYPTION_KEY` | 用密码学随机数生成的 32 字节，标准 Base64 编码，稳定保存在同一 QA 服务端 |

6. 在本地开发分支使用 QA 迁移，确认迁移历史连续，再启动标准 Next.js。保存密钥后重新启动进程。在回环地址登录 Fieldwork 的 QA 账户，进入 Settings → Integrations，点击 Connect Google account。在 Google 页面核对 QA 客户端、测试账号和两项只读权限，通过后回到同一个 Fieldwork 工作区。[本机 Fieldwork](http://127.0.0.1:3000/)
7. 在 Google Calendar 手工新建仅含合成事件的独立测试日历。Fieldwork 首次连接默认不选日历。只给测试日历勾选 Show 与 Use for planning，点 Save selection。创建一个定时忙碌事件与一个显示为空闲的事件，手工刷新，核对 Calendar、Today 与可用时间。再在测试日历中手工更改单次重复例外、删除一个合成实例，刷新后核对。工作区的任务、截止日及实际耗时独立于这些操作。
8. 断开连接后检查 Fieldwork 移除了外部事件，Google 测试日历仍在。如出现远端撤销未确认的提示，通过 Google 账号的第三方连接页复核。重新连接需要再次同意并选择日历。[Google 账号连接](https://myaccount.google.com/connections)

本次验收提供了 2026 年 12 月 8–12 日的合成活动。所有者可在 Google 日历网页版创建独立日历 `Fieldwork QA 4A`，然后在「设置 → 导入和导出」中选择 ICS。导入菜单默认指向主日历，先将目标改为新建的测试日历，再点导入。在 Fieldwork 手动刷新日历列表后，即可为该测试日历单独勾选「显示」与「参与规划」。[测试 ICS](../tests/fixtures/fieldwork-qa-2026-12-08.ics) · [Google 导入说明](https://support.google.com/calendar/answer/37118?hl=zh-Hans)

12 月 8 日已用上述测试日历完成验收，并经所有者同意在线撤权。下次试用时打开本机 Fieldwork 首页，登录 QA A，在「设置 → 集成」重新连接，并重新勾选现有的 `Fieldwork QA 4A`。这次撤权只清除了 Fieldwork 的授权与缓存，原有测试日历可继续使用。[实际结果和截图](PHASE_4A.md)

## Phase 4B 的 QA 重新授权

在同一 Google Cloud QA 项目的「Google Auth Platform → 数据访问权限」中保留两项 4A 只读权限，添加 `https://www.googleapis.com/auth/calendar.app.created` 后保存。Google 允许应用创建辅助日历，并管理应用创建的日历中的活动。正式使用中的个人主日历没有获得事件写权限。[Google Calendar 权限表](https://developers.google.com/workspace/calendar/api/auth)

在同一个浏览器打开本机 Fieldwork 首页，使用 QA A 登录。从「设置 → 集成」选择「授权专属日历同步」，在 Google 页面选择 QA 测试账号，同意后等浏览器自动返回工作区。设置页显示三项权限才表示服务端收到了本次授权。「连接 Google 账户」继续提供 4A 的只读模式。[本机 Fieldwork](http://127.0.0.1:3000/) · [4B 验证记录](PHASE_4B.md)

首次使用时，从「双向同步 → 创建专属日历」确认名称。成功后点击「立即同步」。之后若重新授权，使用同一 Google 测试账户；已绑定的工作区应直接显示「Fieldwork QA 4B」。点击「恢复同步」及「立即同步」即可使用原映射。若显示账户不匹配，重新选择最初拥有该日历的 Google 账户。

## 测试授权的期限与长期个人使用

External / Testing 最多可指定 100 个测试用户。这组 Calendar scope 超出基本身份范围，测试 refresh token 通常在 **7 天**后过期。访问令牌本身使用 Google 返回的 `expires_in`；到期可用有效 refresh token 更新。撤销、Google 管理员策略等也会使授权提前失效。出现重新授权提示时，在 Settings 重新连接。[令牌过期规则](https://developers.google.com/identity/protocols/oauth2#expiration) · [应用状态](https://developers.google.com/identity/protocols/oauth2/production-readiness/overview)

长期仅本人使用时，可在未来独立正式项目评估 Google **Personal mode** 的可用性。它只绑定创建者账号，无需 OAuth 验证，亦无 Testing 专属七天期限。该项目无法直接改成面向其他用户的 External 项目。若计划面向其他用户发布，另设 External 项目；发布状态与敏感权限验证是两个步骤，需按 Google 规则准备品牌、域名、隐私政策和权限用途，并检查 Workspace 管理策略。[个人模式与适用条件](https://support.google.com/cloud/answer/15549945) · [政策及环境隔离](https://developers.google.com/identity/protocols/oauth2/production-readiness/policy-compliance)

## 将来获准正式发布时

单独创建正式 OAuth 客户端和密钥。在该客户端登记唯一正式回调 `https://fieldwork-personal-beta.netlify.app/api/google/callback`。当前集成只接受固定 QA 项目和本机回调，正式启用需要另行评审 HTTPS 白名单、Secure Cookie、代理访问日志、密钥轮换和迁移。独立 QA HTTPS 预览也需要固定主机、独立回调和 QA 凭据。随机 Preview URL 不适合作为 OAuth 回调。部署上下文中的密钥只供服务端使用，详见[架构](ARCHITECTURE.md)。
