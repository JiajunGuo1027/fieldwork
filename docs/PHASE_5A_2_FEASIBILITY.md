# 个人 Plus 账号可以怎样维护 Fieldwork

2026-12-13 核对。目标是省掉逐条录入，同时让个人工作区保留最终决定权。这里按本人的产品实测、官方开放范围、系统仍需的授权分别判断。没有读取账号内部配置，也没有购买服务或调用计费模型。

## 今天可行的选择

| 入口 | 已核实的能力和限制 | 对 Fieldwork 的决定 |
|---|---|---|
| 普通 ChatGPT 和私有 MCP | [自定义 MCP 连接说明](https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt)列出的完整支持范围为网页端 Business、Enterprise 和 Edu，受工作区角色控制。个人 Plus 未列入。 | 没有证据表明本账号可以安装私有远程写工具。停止在部署 MCP 之前，也不把本机插件地址放到公网。 |
| ChatGPT Work | [云端浏览器](https://help.openai.com/en/articles/20001280-using-cloud-browser-in-chatgpt)可在受支持的付费账号和网站填写表单、通过接管登录；任务可在合上电脑后继续。会话与本机分开，站点许可、重新登录、多因素认证和重要操作确认仍可能打断流程。 | 本账号在旧 QA 草稿遇到 Netlify 跨域登录，自动安全审核拒绝跳到 `app.netlify.com`。旧站测试到此停止。改用独立站后，Work 实际读出预计用时与子任务名，提交了 1 份待审草稿，回执 `49205ca1`。 |
| Dot | [Dot 使用说明](https://help.openai.com/en/articles/20001530-getting-started-with-your-dot)介绍了独立云端浏览、定期检查、接管、可选本机访问和用量限制。Plus 有使用上限，所委派的 Work / Codex 任务也会计入相应额度。 | 本人已看到入口。Dot 按要求仅用云端点击了 [QA 公开说明](https://fieldwork-qa-info.netlify.app/)上的隐私链接，正确返回[页面标题及地址](https://fieldwork-qa-info.netlify.app/privacy/)。这两页无需登录，也不连接数据库。在独立 QA 站经本人接管登录后，Dot 读回了项目、优先级、截止日和时间块，提交了 1 份待审草稿，回执 `4f29e48b`。详见[现场记录](PHASE_5A_2.md)。 |
| 计划任务 | [官方计划任务说明](https://help.openai.com/en/articles/10291617-scheduled-tasks-in-chatgpt)目前列出 Plus 最多 5 个活动任务，付费重复任务最快每小时一次。符合条件的 Work 用户可配置 Gmail、Slack、GitHub 事件触发，依赖产品开放、连接和授权，需批准的动作会暂停。 | 可以先用于整理已授权资料、产出候选清单。任务可以云端触发，仍需另验 Fieldwork 的登录、提交权限及续期。未创建邮箱任务或启用连接。 |
| Apps SDK 与插件目录 | [审核要求](https://developers.openai.com/plugins/deploy/app-review)面向公开分发，涉及身份验证、隐私、审核与可测试性。个人私有连接另受计划限制。[个人 GPT 创建和退役规则](https://help.openai.com/en/articles/8554397-creating-and-editing-gpts)已禁止个人账号新建或发布 GPT。 | 不公开个人专用插件，不新建 Custom GPT Actions。 |
| 订阅与 API | [账单说明](https://help.openai.com/en/articles/9039756-managing-billing-for-chatgpt-and-the-api-platform)区分 ChatGPT 与开发平台。[Sign in with ChatGPT](https://developers.openai.com/cookbook/articles/sign-in-with-chatgpt)有特定项目资格，如开源、本机个人项目及选定的私有应用。 | 没有确认这套私有云端应用符合计划内推理条件。无人值守预算按独立 API 计算。 |

不要把本人在一段对话或 Dot 中允许使用的记忆、邮件连接、聊天内容当成第三方程序可批量读取的档案。只处理当前上下文明确可见、本人提供或单独批准的资料。需要补充进度时，只向对话提供相关任务的最小字段。系统不会抓取账号历史、模拟点击授权、导出 Cookie 或复用其他浏览器会话。

## 建议按三步推进

1. **先减少录入。** 让日常 ChatGPT 用当前可见资料一次生成计划。网页登录后粘贴一次，检查完整预览，确认明确事项。网页即使选自动写入也先排队。开发分支已通过真实 QA 测试，待正式授权才可用于本人。参考[初始化流程](ASSISTANT_INITIAL_IMPORT.md)。
2. **用云端助手减少粘贴。** [隔离 QA 入口](ASSISTANT_QA_PORTAL.md)已在本人账号的 Dot 和 Work 分别验证。两者均能在正常登录后读取模拟项目并提交一项待审任务。服务器和收件箱分别核实回执。该路线最适合先做按需整理与一批一次确认。现阶段云端入口一次最多五个任务标题，尚未将完整批量计划接口委托给云端。保留原先个人网页导入方案。正式接入前要将代理与所有者身份分开，提供可撤销授权，限制项目、来源、动作和写入风险。不能把真实个人账号的完整会话交给代理。关机、长时间运行、跨会话续期与定时执行仍需另验。
3. **需要稳定的无人值守写入时，采用独立服务。** 把步骤和权限固定在服务端，定时器只投递工作，不保存个人浏览器登录。实际评估成功率、误报和成本后再决定是否启用模型。本轮只设计。

## 独立后台的建议架构

- 在现有 Supabase 项目内为助手单独设置 [Cron](https://supabase.com/docs/guides/cron) 和短时 Edge Function，沿用日历任务的账户租约、超时、重试和停机思路。工作队列、授权和停机开关彼此独立。每 30 分钟检查增量，每天 07:30 及周日 18:00 香港时间规划一次。无候选时跳过模型。模型调用不占用日历同步锁。
- 先单独授权一个邮箱的只读增量。[Gmail](https://developers.google.com/workspace/gmail/api/guides/sync) 用 `historyId`，失效时只按已批准的窗口重建，避免回填旧任务。[权限](https://developers.google.com/workspace/gmail/api/auth/scopes)单独评估，现有 Calendar 同意不包含邮件。[Microsoft Graph](https://learn.microsoft.com/en-us/graph/delta-query-messages) 按文件夹保存 `deltaLink`，学校租户先核对管理员政策。官方连接能够满足的阅读需求无需重复授权。需要服务端持续读取时另评估 delegated 权限及撤权，不借用 ChatGPT 令牌。
- 先按来源 ID、线程、修订、已处理摘要和确定性规则去重。只发必要的脱敏片段、当前未完成任务和忙闲区间。限制输入尺寸、单轮次数和输出字段。邮件、附件、网页、日历文案都当数据处理，禁止模型自行获取凭据、访问原文链接、决定权限、执行 SQL、回信或调用外部日历。依据不够时只投递候选。
- 定时器用独立短期服务身份。按账户签发用途受限的执行权，数据库仅开放领取任务和提交受限计划的函数，身份由队列绑定。模型只能产出固定结构。服务端用 5A 的取数、字段、时间冲突和版本规则复核，再由策略决定是否申请写入。首批全审。允许自动写入时也仅限明确授权来源、已核实的低风险字段和未被人工修改的助手记录。未知、删除、重大改期、覆盖人工内容及外部日历变更全部留给本人。
- 每次处理有来源指纹、独立回执和操作历史。游标在回执持久化后推进。限流退避、重试封顶、失败隔离；重新授权后按旧游标续跑。邮件正文不进入审计、导出或普通日志。保留最少的定位信息、短证据与变更记录。可按账户停用并清除队列。模型返回使用 `store:false`，仍需评估[服务端数据保留](https://developers.openai.com/api/docs/guides/your-data)；默认滥用监测日志可能包含内容并保留最多 30 天，存在例外。不得假定零留存。

## 每月估算

按 30 天、每天筛后 10 条，每条输入 1,200、输出 150 tokens。每日和每周共 34 次规划，每次输入 6,000、输出 700。总计 564,000 输入与 68,800 输出。按标准文本、未缓存、美元，计入所有实际消耗的推理输出后应重算。

| 模型及官方价格 | 每百万输入 | 每百万输出 | 该工作量每月 |
|---|---:|---:|---:|
| [GPT-6 Luna](https://developers.openai.com/api/docs/models/gpt-6-luna) | $0.10 | $0.50 | $0.0908 |
| [GPT-6.1 Terra](https://developers.openai.com/api/docs/models/gpt-6.1-terra) | $1.00 | $5.00 | $0.9080 |

建议先以 Luna 筛选、Terra 做规划，按上述拆分约 $0.382/月。价格仅含估算的文本推理，未含重试、额外输出、模型可用性、工具、税、充值门槛或超额托管。未来启用前由本人单独确认预算，服务内预留最坏情况消耗，达到上限时只保留待处理项。此轮新增 API 支出为零。

单次轮询合并账户，按每 30 分钟一次加 34 次规划，约每月新增 1,474 次基础调用。另有既有 15 分钟日历调度约 2,880 次，重试和分页另计。[Supabase 免费配额](https://supabase.com/docs/guides/platform/manage-your-usage/edge-function-invocations)为每月 500,000 次，受项目所在组织的总用量约束。[Edge 限制](https://supabase.com/docs/guides/functions/limits)包括免费工作进程 150 秒墙钟时间、CPU 2 秒，应分片并限制单次请求。[Netlify 计点方案](https://www.netlify.com/pricing/) Free 有每月 300 点上限，生产部署每次 15 点，网络和计算另计。按账户实际套餐和剩余量核对，不开启付费补充。
