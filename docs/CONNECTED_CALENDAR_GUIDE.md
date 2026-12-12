# Google 授权与 Apple 日历验收

## 长期授权

Fieldwork 的登录账户与 Google 授权分别管理。QA 只使用独立的 Google 测试项目、Supabase `fieldwork-qa` 及经所有者确认的辅助日历。正式个人使用建议新建单独的 Google Cloud 项目，并在创建 OAuth 应用时选择 **Personal**，前提是项目创建者就是唯一使用的 Google 账户。Google 对这一模式免除应用验证、未验证警示和 Testing 七天期限。Personal 与 External 的选择无法事后互换。将来如需多人使用，应为新的受众重新规划项目、权限和验证。[Google 受众说明](https://support.google.com/cloud/answer/15549945)

现有 QA 项目为 External。Testing 下，这三项 Calendar 权限通常使离线刷新授权在七天后到期。希望继续使用原专属日历，可在原 QA 项目发布 OAuth 应用，随后重新同意。In Production 扩大可发起授权的 Google 受众，Fieldwork 的登录、注册控制和账户隔离继续独立生效。少于 100 名用户的有限受众可能适用验证例外，仍受未验证应用提示、用户上限及组织策略约束。正式验证是否必要取决于受众、使用的权限和 Google 的实际审核要求。[Google OAuth 验证例外](https://support.google.com/cloud/answer/13464323) · [敏感权限验证](https://developers.google.com/identity/protocols/oauth2/production-readiness/sensitive-scope-verification)

| 已用权限 | 用途及核验依据 |
|---|---|
| `calendar.calendarlist.readonly` | 列出账户订阅的日历。此前 QA 控制台将其列为非敏感。 |
| `calendar.events.readonly` | 查看所选日历中的活动。此前 QA 控制台将其列为敏感。 |
| `calendar.app.created` | Google 允许创建辅助日历并管理应用创建的日历中的事件。Fieldwork 进一步限定到每个账户确认的一本。Google 公共作用域表说明访问能力，正式提交前在本项目「数据访问权限」核对其当前敏感性标签。 |

这三项权限足以同步活动和提醒。未来 Gmail 接入需独立说明用途、增量申请同意并重新评估验证要求。[Calendar 作用域](https://developers.google.com/workspace/calendar/api/auth) · [Google 作用域分类说明](https://developers.google.com/identity/protocols/oauth2/scopes)

### 现有 External QA 项目的可选操作

当前 QA 已重新授权，保留现有连接进行跨七天换发复测。现阶段无需上传演示视频或提交 QA 验证申诉。以下为需要检查或重新配置 External 客户端时的记录。更改受众发布状态、客户端或重新授权须由所有者决定。重复授权会使原定的凭据观察期失去可比性。

1. 项目所有者打开 QA 项目的 **Google Auth Platform → 品牌**。填写应用名称、用户支持邮箱和开发者联系邮箱。首页填 `https://fieldwork-qa-info.netlify.app/`，隐私权政策填 `https://fieldwork-qa-info.netlify.app/privacy/`。已获授权网域接受主机名时填 `fieldwork-qa-info.netlify.app`。若 Console 提示验证所有权，用该项目所有者的 Google Search Console 按实际提示验证可控制的站点。保留准确的品牌资料与可公开访问的政策。[应用首页](https://fieldwork-qa-info.netlify.app/) · [隐私政策](https://fieldwork-qa-info.netlify.app/privacy/) · [品牌说明](https://support.google.com/cloud/answer/15549049)
2. 在 **受众群体** 核对 External 项目及当前状态，由所有者选择「发布应用」。用状态栏确认 **In production**。这一步作用于整个 Google Cloud 项目。
3. 确认 Web 客户端仍使用精确 QA 回调 `http://127.0.0.1:3000/api/google/callback`。在同一台电脑用 QA A 登录 Fieldwork，进入 **设置 → 集成 → 重新授权 Google 账户**，选择原 Google 测试账户并同意。回到 Fieldwork 核对原专属日历后，依次恢复双向和自动同步。
4. 核对新授权时间、Google 返回的刷新令牌到期信息、实际换取访问令牌和专属日历读取结果。即使 Google 没有提供到期日，仍需在新授权超过七个自然日后再次在线刷新。用户撤权、长期不用（通常六个月）、活动令牌数量上限、限时授权或组织策略均可能终止授权。收到“需要重新授权”时，后台会暂停，原任务和映射保留。[Google 令牌有效期](https://developers.google.com/identity/protocols/oauth2#expiration)

### Google 要求验证域名时

QA 项目所有者已在 Google Search Console 验证网址前缀资源 `https://fieldwork-qa-info.netlify.app/`。后续更新首页时应保留现有 HTML 验证标记。可在该资源的「设置 → 所有权验证」查看状态。[Search Console 所有权验证](https://support.google.com/webmasters/answer/9008080)

本项目的 Google Cloud 品牌面板提示等待 24 小时，从 Search Console 首次显示验证成功时算起。满 24 小时后，用管理 QA 项目的同一账号打开「Google Auth Platform → 品牌塑造 → 品牌验证问题」，选择「我已解决相关问题」并点击「继续」。按下一页提示确认是否重新提交。若 Google 仍报告需要登录或读取旧内容，可在 Search Console 分别检查首页和政策的完整网址，点「测试实际网址」并查看该次抓取的 HTML。预期首页主标题为 `Fieldwork QA`，政策主标题为 `Fieldwork QA 隐私权政策`。保留 Google 返回的具体抓取或审核原因，以便定位。OAuth 的发布状态另在「目标对象」中核对。[Google 品牌验证要求](https://developers.google.com/identity/protocols/oauth2/production-readiness/brand-verification) · [Search Console 网址检查工具](https://support.google.com/webmasters/answer/9012289?hl=zh-Hans)

## Apple 日历接入

**iPhone**。在「设置 → App → 日历 → 日历账户 → 添加账户」中选择 Google 并由本人登录，打开「日历」开关。旧版 iOS 可从「设置 → 日历 → 账户」进入。在「日历」App 底部点「日历」，勾选 `Fieldwork QA 4B`。在「设置 → 通知 → 日历」允许通知并检查锁屏、横幅、声音、专注模式和通知摘要。日历账户的「获取新数据」会影响修改到达设备的时间。[Apple 日历指南](https://support.apple.com/guide/iphone/use-multiple-calendars-iph3d1110d4/ios) · [将 Google 活动添加到 Apple 日历](https://support.google.com/calendar/answer/99358?co=GENIE.Platform%3DiOS&hl=zh-Hans)

**MacBook**。在「日历 → 添加账户」或「系统设置 → 互联网账户」添加同一 Google 账户，开启日历，在日历侧栏勾选专属日历。检查「系统设置 → 通知 → 日历」和「日历 → 设置 → 提醒」中的账户选择。若设备提供日历刷新频率，可在账户设置中检查。[Mac 日历账户](https://support.apple.com/guide/calendar/add-calendars-and-calendar-accounts-icl4308d6701/mac) · [Mac 提醒设置](https://support.apple.com/guide/calendar/change-alerts-settings-in-calendar-on-mac-icl40727/mac)

**选择一处接收通知**。先选 Apple 日历或 Google Calendar iOS App 作为主提醒渠道，关闭另一款 App 对该日历的重复通知；保留日历账户同步。如果 Apple 端未显示所有 Google 提醒，先在 Google 网页确认活动级设置，再用 Google Calendar iOS App 对同一合成活动单独验收。[Google 日历 iOS 通知](https://support.google.com/calendar/answer/37242?co=GENIE.Platform%3DiOS&hl=zh-Hans)

### 日程可见但锁屏没有通知

1. 在苹果「日历」中点开测试日程，核对所属日历、开始时间和提醒。必要时进入「编辑」查看「提醒」和可能出现的「第二次提醒」，然后点「取消」。先不要手动补填，避免影响本次同步测试。提前通知不会在时间轴上单独生成日程。[Apple 日程提醒](https://support.apple.com/zh-cn/guide/iphone/iph3d110f84/27/ios/27)
2. 在「日历」App 底部点「日历」，点测试日历旁的 ⓘ，核对「日程提醒」。再到「设置 → 通知 → 日历」核对「允许通知」、锁定屏幕和自定义通知中的临近日程。记录修改开关的时间。[单个日历的开关](https://support.apple.com/zh-cn/guide/iphone/iph3d1110d4/27/ios/27) · [系统通知设置](https://support.apple.com/zh-hans/guide/iphone/iphdafdf98a1/ios)
3. 提醒前锁屏，记录通知的应用、时间和设备。若佩戴已解锁的 Apple Watch，也要查看手表。iPhone 锁定时通知可能送到手表。[Apple Watch 通知路由](https://support.apple.com/zh-cn/108369)
4. 若 Google 保留了两条通知，手机详情只显示一条或零条，分别记录各端的值。可改用 Google Calendar iOS App 单独复测，避免把 Google 的通知记作苹果「日历」的投递结果。

## 真机验收记录

只使用无参与者的独立 QA 日历和新的合成日程。以下步骤需要所有者操作实体设备。可记录香港时间、系统版本、所选通知渠道及实际结果，无需提供私人日历截图。

| 步骤 | 预期与记录 |
|---|---|
| 1 | 在 Fieldwork 创建「QA 真机提醒」，将开始时间设在至少 60 分钟后，勾选专属日历同步，添加提前 15 和 5 分钟的通知。 |
| 2 | Google 网页确认专属日历、时区和两条提醒；在 iPhone 和 Mac 日历确认同一活动。记录出现时间。 |
| 3 | 关掉所有 Fieldwork 标签页。在 iPhone 日历把开始时间顺延 30 分钟。先在 Google 网页确认该修改抵达 Google。 |
| 4 | 等待下一个 15 分钟后台时段，再打开 Fieldwork。核对「上次后台成功」晚于手机修改，并核对新时间及原任务关联。 |
| 5 | 锁屏并等待应有通知。分别记录预期和实际送达时间、是否只收到一次、专注模式状态。 |
| 6 | 使用单独的合成活动。先在手机确认原时间及提醒，再在原提醒之前改期并确认手机已更新。选取与原提醒点错开的新开始、结束和提醒时间。记录原提醒点是否仍响、修改后的提醒是否触发。 |

系统通知的实际投递由 Google、Apple 和设备设置共同决定。Fieldwork 的服务端写入成功、设备列表出现日程及锁屏通知送达是三项单独的验收结果。
