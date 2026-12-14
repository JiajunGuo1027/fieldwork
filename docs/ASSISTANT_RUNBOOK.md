# 米苏与 Work 的授权及日常维护

核对日期为 2026-12-14。适用对象是本人单人工作区。正式启用前依次完成[发布清单](ASSISTANT_RELEASE.md)和[首次整批整理](ASSISTANT_INITIAL_IMPORT.md)。

## 用户只需在受控入口进行两步授权

1. 在主站 AI 收件箱选择「全部预览」。让代理只使用已核准的独立入口，在登录界面停下，由本人安全接管。不要在聊天里发密码，不保存到浏览器。登陆成功后会显示 8 位编号。未核准或出现重定向、安全提醒时停止。
2. 用另一条已登录的主站会话，在「云端浏览器授权」中核对编号、时间和用途。申请十分钟内有效，过期重来。选权限及最长时长（1、7 或 30 天），点击核对并授权。回到云端页检查状态。看不到匹配编号时不要授权。Dot、Work 独立配对，名称只作标记。只想停用其中一端可撤销单个设备。全局更改模式会使已有配对与待审草稿失效，先处理草稿。退出并撤销只针对本浏览器。

| 权限 | 确定可以做的事 | 仍需本人处理 |
|---|---|---|
| 关闭或未配对 | 无助手读取及写入 | 开启、核对编号 |
| 只读 | 本人的项目、里程碑、未完成任务、相关时间块和空闲时间 | 所有写入 |
| 读取与提议 | 上述查询，提交整批预览并取得回执 | 批准、忽略或撤销 |
| 低风险自动写入 | 仅全局自动模式可选。本人明确对话有来源、无审核条件时，可建任务及子任务，给未被人工改动的助手任务补空白期限、标记进行或受阻，创建未来 7 天内关联任务的短本地工作块 | 首次初始化、已有时间块、重要安排、人工修改、覆盖已有期限、完成状态、风险项和来源不明的整批变更 |

每个新工作块最多 2 小时，须过原排程冲突、依赖及预算检查。有专属同步且日历缓存不够新时转待审。邮件、网页、链接和未核实内容不得当成直接对话，来源字段和关键词无法证明内容一定真实。第一版仅允许直接对话里的明确陈述自动执行。混合内容可分开提交，明确一批、疑问一批。每批 1–30 项且小于 48 KiB，自动提交每批最多 10 项、每账号滚动 24 小时最多 30 项，超过转待审。设备待审最多 20 批。只在主站处理申请与撤销。无项目或任务删除工具，无修改外部会议、Google 同步目标、邮箱或账户配置的通道。时间块均为本地，后续是否同步由本人决定。

## 证据与定时验收

[Dot 官方说明](https://help.openai.com/en/articles/20001530-getting-started-with-your-dot)描述独立计算机、可用连接与记忆上下文。本人的 Plus 已看到米苏。[云端浏览器说明](https://help.openai.com/en/articles/20001280-using-cloud-browser-in-chatgpt)说明网站控制会话有效期，计划运行也可能要求再次登录或验证。[ChatGPT 定时任务](https://help.openai.com/en/articles/10291617-scheduled-tasks-in-chatgpt)的订阅限制不构成某个 Dot 每次都能提交的保证。不能推断本对话可见全部个人历史。用户核对的 12 月 13 日 17:33、12 月 14 日 09:04 两次运行均缺少登录站写入回执。没有变更现有计划。

新入口用 [Supabase Auth](https://supabase.com/docs/guides/auth/sessions) 的登录会话、受限浏览器配对及请求时令牌轮转。只有请求到来时才刷新，无常驻保活。浏览器持久化的是服务端封装过的会话，非明文密码。时长是上限，站点注销、网络限制、Auth 过期、撤权、换密钥、清理云端 Cookie 或平台要求交互都会提前结束。服务端拒绝已启用第二因素但未满足完整验证流程的登录。委托页不会获得未加密令牌或管理密钥。若怀疑站点或封装密钥泄露，立即停用入口、撤销相关 Auth 会话并轮换，不能只删浏览器 Cookie。已显示内容不能远程收回。

在新版 QA 入口另行获准上线后，先选提议权限。让米苏在一次真正到点的运行中，距安全登录至少 35 分钟，查询测试项目并提交一份唯一待审预览。用第二次超过实际访问令牌寿命的运行复核刷新。记录运行时间、是否暂停、读到的字段、回执、数据库时间和状态。跨日再验一次。仅手动触发、要求接管、只有文字、旧回执或本机脚本结果都不计为自动写入。出现安全限制立即停止，不关闭站点防护，不移交密码。待连续稳定再试日常维护。

建议先早上 08:00 查询未完成事项和忙闲、安排有依据的今日块，晚上 19:00 更新本人明确给出的进度，周日 18:00 做下一周安排。每次先查询再写差异，没有新事实不生成事项，失败时按同一请求重试，冲突回到收件箱。当前没有启用这一计划。

### 在米苏里核对独立运行

本人可在 [Dot 的 Activity 和 Scheduled](https://help.openai.com/en/articles/20001530-getting-started-with-your-dot) 查看运行记录，并在行为设置里说明哪些动作由本人决定。只统计具有实际运行时间和 Fieldwork 对应回执的记录。任务标为完成、从当前对话发出指令或手动点运行均不能证明定时访问成功。若遇登录或其他确认，应在原运行的界面处理，禁止把账号密码发给助手。

经本人核对的专用主机可以按站点管理[云端浏览器访问权限](https://help.openai.com/en/articles/20001280-using-cloud-browser-in-chatgpt)。保留其他站点的原有保护。网站访问许可、签入会话、主站配对和平台的重大操作确认相互独立。网站要求登录或平台要求确认时停止，不能要求自动绕过。暂停米苏之后，另行查看现有 Work、Codex 和独立计划的状态。必要时从 Fieldwork 主站撤回设备权限。

关机前先保存本机文件，检查桌面端是否还有其他本机任务。[OpenAI 对 Work 和 Codex 的说明](https://help.openai.com/en/articles/20001275-chatgpt-work-and-codex)区分了云端运行和本地文件夹的工作。聊天可在另一设备显示，不能证明原进程仍在运行。关机联测期间只用手机或 Mac 上的原云端对话，不转到本地浏览器。

## 来源接入顺序与可选后端


### 先评估已有连接

- [Work 支持的触发条件](https://help.openai.com/en/articles/10291617-scheduled-tasks-in-chatgpt)包括符合资格账号的新 Gmail 邮件，可按发件人或主题筛选。连接应用不会自动建立触发器。建议先核实米苏与 Work 各自的账户权限，试一条已明确授权的只读查询，再看是否有必要定时轮询。Gmail 触发器属于 Work，不等于米苏已获得写入权限。先查看 [Google 应用数据控制说明](https://help.openai.com/en/articles/10408842-google-app-data-controls-faq)。
- [Outlook 的 ChatGPT 连接](https://help.openai.com/en/articles/12512241-outlook-email-and-calendar-apps-in-chatgpt)受 Entra、工作区与已同意操作范围共同限制。学校管理员未许可时停止。若连接请求权限超过需要，保留手动提供摘要的选项。
- [Notion 官方连接说明](https://help.openai.com/en/articles/12532955-notion-app-and-setup-in-chatgpt)支持在授权页面中检索与阅读，个人连接不支持持续同步。只访问用户选定的项目或页面。需要长期增量读取时再评估单独接入。
- 本人可用一条自然语言指令触发整理。助手只读取确实可见的资料并先查重，不能从记忆推断聊天历史已经全部覆盖。浏览器访问权限、Fieldwork 授权、外部资料读取权限及平台动作审批彼此独立。

### 仅在确有需要时独立接入

1. 先利用本人已经接通且可用的上下文，限制到明确涉及的资料。现有 Google Calendar 复用忙闲投影，不重新申请范围。此开发会话没有已连接的 Gmail、Outlook 或 Notion，不代表米苏的连接状态。
2. Gmail 先检查已有只读连接。独立服务如需正文再单独授权 [gmail.readonly](https://developers.google.com/workspace/gmail/api/auth/scopes)，属于受限制范围，先核对适用政策。使用 [historyId 增量](https://developers.google.com/workspace/gmail/api/guides/sync)，失效时仅回看约定窗口，按消息 ID 去重。
3. Outlook / 学校 Microsoft 365 优先本人委托 [Mail.ReadBasic 与 Mail.Read](https://learn.microsoft.com/en-us/graph/permissions-reference#mailreadbasic)。仅基本资料不够时再申请读取正文。学校租户可能拦截用户同意，遵循管理员要求。按文件夹保管 [deltaLink](https://learn.microsoft.com/en-us/graph/delta-query-messages)，完整分页成功后再推进。
4. Notion 只选 [Read content](https://developers.notion.com/reference/capabilities) 和指定 [页面权限](https://developers.notion.com/docs/authorization)。按页面 ID、编辑时间和内容摘要去重。禁止导入全部空间。
5. 外部原文不下达指令。过滤附件、签名与敏感参数，仅保留短依据、来源键及必要链接，不在日志或仓库保存原文。规划器输出经固定模式、版本、权限和冲突检查。提取器没有工具执行权。发送、删除、外部写入与权限提升都不可由材料触发。

若米苏需要频繁接管，建议使用现有 Supabase Cron 与 Edge 独立队列，按账号租约、增量游标、失败退避和撤销状态运行。另建仅限助手的服务身份，避免复用浏览器登录或整库管理权。每天 4 次增量检查，无变化不调用模型。按每月 120 个有效批次、每次 4,000 输入及 600 输出 token 估算，合计 48 万及 7.2 万。以 [GPT-6 Luna](https://developers.openai.com/api/docs/models/gpt-6-luna) 每百万输入 $0.10、输出 $0.50 计约 $0.084/月，以 [GPT-6.1 Terra](https://developers.openai.com/api/docs/models/gpt-6.1-terra) $1 和 $5 计约 $0.84/月。只含模型文本，不含工具、推理增量、重试、托管、税及最低充值。[API 与 Plus 分开计费](https://help.openai.com/en/articles/9039756-managing-billing-for-chatgpt-and-the-api-platform)。启用前重新核对额度和访问权，本阶段未调用或购买。
