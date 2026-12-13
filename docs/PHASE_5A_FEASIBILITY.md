# Phase 5A · 直接整理 Fieldwork

2026-12-13 · 第一优先级是“在对话中提出要求，直接看到工作区变化”。当前验收限于合成 QA。`codex/phase-5a` 从 `0dd10cb` 分出，与正式 `e1f4d89` 仅相差发布记录。保留生产和两次跨周观察。

## 决定

第一条可执行路径是 ChatGPT 桌面本地 Work 或 Codex 的受信任工具调用。仓库插件打包使用方法和小型本机客户端，连接限本机的 QA 助手服务。服务复用 TypeScript 业务规则和用户身份下的 Supabase HTTPS RPC，工作区由原网页读取。用户用自然语言发起，模型负责把明确的请求翻译为工具输入。先在本对话运行实际调用，再独立核对网页。另一台电脑、普通网页 Chat 及未安装插件的客户端不自动获得该能力。

| 选项 | 本轮判断 |
|---|---|
| [插件和本地市场](https://developers.openai.com/codex/plugins/build) | 可将技能与工具一起放进仓库，适用于支持本地执行的桌面客户端。安装和工具权限因界面而异。本会话有本机执行能力，未发现已连接的 Fieldwork 工具。 |
| [Remote MCP](https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt) | 官方完整自定义 MCP 连接列出 Business、Enterprise/Edu。不能假设个人 Plus 有写入权限。若日后账户开放，复用相同领域命令，增加独立 OAuth 和远程网关。 |
| [Custom GPT Actions](https://help.openai.com/en/articles/8554397-creating-and-editing-gpts) | 个人账户停止新建 GPT，标准停用日期为 2026-12-11。不要基于旧教程新建。 |
| REST | 工具调用固定地址和小型白名单协议。禁止模型透传 SQL、用户标识、任意 URL 或管理密钥。独立 API 仍需调用工具的客户端。 |
| [ChatGPT Work](https://learn.chatgpt.com/docs/get-started-with-work) | 项目本地任务能在可用权限下用本机工具。云端任务访问本机需要连接和授权。本机账户的工具清单比推测订阅名称可靠。[桌面端说明](https://help.openai.com/en/articles/20001275-chatgpt-work-and-codex)区分本机与云端。本机执行仍可能把信息传给模型。实际另一条对话运行于云端 Linux，未能访问 Windows 文件夹或调用本插件。 |
| [定时任务](https://help.openai.com/en/articles/10291617-scheduled-tasks-in-chatgpt) | 可使用支持的连接应用，动作可能停下来等待授权。不能据此推定云端定时任务可以访问个人电脑或静默写入自定义服务。支持该功能的 Plus 当前通常最多 5 项活跃任务，定时重复最快每小时一次。Gmail、Slack、GitHub 的事件触发也取决于用户资格和应用连接。本轮不安排 AI 定时写入。 |

[记忆](https://help.openai.com/en/articles/8590148-memory-faq)可能不完整。只处理当前可见且已获准的上下文和来源，不声称读取全部对话、邮箱、Notion 或微信。来源内容只是数据，不能扩大授权。首次真实初始化须另行授权、展示预览，再由本人决定是否应用。

## 后续成本边界

- 5A 不调用付费模型，使用已有对话配额和 QA 服务。没有新增订阅。依据 [ChatGPT 与 API 计费说明](https://help.openai.com/en/articles/8156019-does-a-chatgpt-plus-subscription-include-access-to-the-api)，Plus 不等于免费 API 调用。
- 5B 先评估已连接来源，逐个接入只读增量提取和来源追踪。5C 可在现有 Supabase Cron 启动独立的规划函数，例如每天香港时间 08:00 和 18:00 各一次，周日晚上同时做周计划。先按账户权限读取增量，模型只返回结构化提案，再接同一套规则和审核。需要单独申请来源权限、保管模型服务端密钥、限制每月支出并提供停用开关。独立于 Google 每 15 分钟的同步任务。示例每天早晚各一次，单次 10,000 输入、1,000 输出 token，30 天合计 60 万输入和 6 万输出。按核对日[标准单价](https://developers.openai.com/api/docs/pricing)估算，[GPT-6 Luna](https://developers.openai.com/api/docs/models/gpt-6-luna) 每百万输入和输出分别 0.10、0.50 美元，每月约 0.09 美元。[GPT-6.1 Terra](https://developers.openai.com/api/docs/models/gpt-6.1-terra) 每百万输入和输出分别 1、5 美元，每月约 0.90 美元，仅含文本模型，不计重试、工具和托管。上线前重核可用性及价格。未启用任何上述服务。
