# Phase 3 · Fieldwork v0.2.0 Personal Beta 发布记录

**2026-12-02，正式数据库已就绪，托管发布与真机验收进行中。** 已验收基线 `a159cdb`，工作分支 `codex/phase-3-deployment`，正式分支名称 `production`。正式访问地址、托管 deploy ID、线上截图和最终版本标签在对应验收后登记。

## 平台选择

所有者已选择 **Netlify Free + 标准 Next.js**。现有应用的页面可以预渲染，账户数据由浏览器通过 Supabase Auth 与受 RLS 保护的 PostgREST 读取。采用标准构建可在同一项目中增加服务端路由。Vercel 此前等待审核，本轮没有验证其账号审批状态。

| 比较项 | Netlify 标准 Next.js | Vercel 标准 Next.js | 纯静态输出 |
|---|---|---|---|
| 现有页面 | OpenNext 适配器托管，使用 `.next` | 原生 Next.js 预设 | 可托管 `out`，已在 Phase 2 验证 |
| OAuth 回调与 AI 密钥 | Route Handler 可在服务端换取令牌和调用模型，私密配置使用函数环境 | 同样可使用 Route Handler 与运行时环境变量 | 静态文件本身不能保存客户端密钥或处理服务端回调，需另设后端 |
| 环境隔离 | Production、Deploy Preview 和分支使用对应项目的变量，构建时检查分支与项目 | Production、Preview 环境分别配置，启用系统环境变量供构建检查 | 客户端公开配置编入产物，要按目标分别构建 |
| 定时自动化 | Scheduled Functions 在已发布部署按 UTC 调度 | Vercel Cron 调用服务端入口，Hobby 最多每日一次 | 需外部调度服务 |
| 免费使用 | 当前 credit-based Free 为 300 credits/月、硬上限；生产发布、流量及计算消耗额度。免费 Git 集成适用于个人用户拥有的私有仓库 | Hobby 限个人非商业用途，受函数、流量和调度配额限制，组织私有库连接有限制 | 静态输出可减少服务端执行，仍消耗托管及 Supabase 的使用额度 |

平台能力与套餐依据。[Netlify Next.js](https://docs.netlify.com/build/frameworks/framework-setup-guides/nextjs/overview/) · [环境变量](https://docs.netlify.com/build/environment-variables/overview/) · [定时函数](https://docs.netlify.com/build/functions/scheduled-functions/) · [Free 配额](https://docs.netlify.com/manage/accounts-and-billing/billing/billing-for-credit-based-plans/credit-based-pricing-plans/) · [Vercel Hobby](https://vercel.com/docs/plans/hobby) · [Vercel Cron](https://vercel.com/docs/cron-jobs/usage-and-pricing)

## 已验证

- 所有者在 Free 组织新建东京区域的 `fieldwork-prod`，项目 ref 为 `mwqbkkzzgxjoddhlfzhc`。原 `fieldwork-qa` 为 `mfpaslmieuhdradwvynv`。使用明确的远程 ref 执行正式迁移，本地开发链接继续指向 QA。
- 写入前只读核对业务表 0、Auth 账户 0、无迁移历史。dry run 精确列出原七条迁移，经确认后应用，随后读回七个版本逐一匹配。未导入种子或个人资料。
- 本人创建账号后，正式项目统计为 **1 个已确认邮箱账户，12 张业务表合计 0 行**。公开 Auth 设置返回邮箱登录开启、匿名登录关闭、注册关闭。未向生产发起注册或写入测试。
- 正式与 QA 逐表核对 12 张业务表。每张表均启用 RLS，单一 authenticated 策略同时按 `owner_id = auth.uid()` 限制读写，anon 无表级增删改查权限。Production 匿名只读任务请求和快照 RPC 均返回 HTTP 401 / PostgreSQL 42501。跨账户写入与完整恢复在 QA 验证。
- 标准 Next.js 在本机按 Netlify Preview 上下文构建，`next start` 连接真实 QA 完成 **5 套云端测试**。本机生产模式 UI **4 项通过、1 项跳过**，该项需要可选的 Docker Auth 栈。类型检查及 **25 项**本地测试通过。正式公开配置的候选构建通过，检查 27 个客户端静态文件，出现目标正式 URL，未匹配 QA URL 或受检私密凭据格式。
- 应用源码未发现显式输出请求正文、邮箱、任务或笔记的日志调用。QA 及正式 Auth 设置验收只采集状态、计数和布尔值。托管平台实际访问日志与 HTTPS 仍需上线核查。依赖公告复查未报告已知漏洞。

## 发布与验收

| 项目 | 状态 |
|---|---|
| Netlify Free、GitHub 授权范围、生产分支和 HTTPS | 待托管端验证 |
| 正式 Auth Site URL、Redirect URLs | 待主机名确定后按精确地址配置与回读 |
| 线上本人登录、刷新恢复、退出 | 待本人验证 |
| 线上截图 | 待采集不含私人信息的实际入口 |
| Windows、MacBook、iPhone | 待正式设备验收；写入、恢复及并发演练用 QA |
| Git release | 所有必要验收完成后，对已部署 SHA 建立 `v0.2.0` |

发布、备份、回滚和首次部署的确认点见[部署手册](PHASE_3_DEPLOYMENT.md)。Beta 的首次使用步骤和逐设备操作见[个人使用指南](PERSONAL_BETA.md)。
