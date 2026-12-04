# Phase 3 · Fieldwork v0.2.0 Personal Beta 发布记录

**Fieldwork v0.2.0 Personal Beta 已发布。** 2026-12-04，所有者确认在 Windows、MacBook 和 iPhone 上均可登录正式工作区并正常使用。正式站于 12 月 3 日上线，发布标签对应已部署的 `production` 提交 `59bb69de8de71f63dfbfcc297cf3d4711ebde24e`。打开站点后，先通过 Netlify 团队访问验证，再用 `fieldwork-prod` 中的个人账户登录。[打开正式工作区](https://fieldwork-personal-beta.netlify.app/) · [GitHub Release · v0.2.0](https://github.com/JiajunGuo1027/fieldwork/releases/tag/v0.2.0)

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
- 应用源码未发现显式输出请求正文、邮箱、任务或笔记的日志调用。QA 及正式 Auth 设置验收只采集状态、计数和布尔值。依赖公告复查未报告已知漏洞。对修复后部署当时可读取的 129 条构建日志和 2 条函数日志进行了私密凭据格式检查，匹配数为 0。检查范围限于该时间窗口与所检查的格式。
- Netlify CLI 已登录并关联 Free 团队 `jiajun-guo` 的空站点 `fieldwork-personal-beta`。预留主机名为 `https://fieldwork-personal-beta.netlify.app`。在环境变量配置后回读时，Git 仓库尚未绑定，部署历史为 0。此时尚无线上应用可供登录。
- 正式 Auth 的 Site URL 和唯一允许的重定向 URL 已配置为上述 HTTPS 根地址。使用显式指定正式 ref 的配置比对确认两项均匹配，注册仍关闭。Netlify 两项公开 Supabase 变量均已逐项回读：Production 使用正式项目的 URL 和 publishable key，Deploy Preview 与 Branch deploy 使用 QA 项目各自对应的值；两项变量均无全环境默认值。

## Netlify 托管 QA 验收

候选提交 `59bb69d` 的草稿部署编号为 `6b10305f8362b4554b9bd9b0`。草稿使用 `fieldwork-qa`。未登录 Netlify 团队账户直接访问草稿时，服务返回 HTTP 401，团队访问保护保持开启。[QA 草稿 HTTPS 入口](https://6b10305f8362b4554b9bd9b0--fieldwork-personal-beta.netlify.app/)

验收使用所有者已登录 Netlify 团队的 Windows Chrome 窗口。获准操作后，在草稿页使用合成 QA 账户完成 Fieldwork 登录、刷新、导航和退出。

| 操作 | 实测结果 |
|---|---|
| 登录前查看入口 | 显示 Fieldwork 登录表单，在填写账户前保存截图 |
| 使用 QA 合成账户登录、刷新 | 登录后显示私人工作区与今日概览，刷新后可再次打开私人页面，无需重新输入密码 |
| 打开 Research、Tasks、Today 和 Deadlines | 四个页面均加载成功 |
| 切换 Calendar 视图 | 日、周、月三种视图均加载成功 |
| 退出并刷新 | 退出后返回登录表单，再次刷新仍保持退出状态 |

![Windows Chrome 显示实际托管的 QA 登录入口，邮箱和密码栏均为空](screenshots/phase-3/qa-hosted-signin.png)

## 正式 Git 部署

Netlify 已通过 GitHub App 安装 `188455673` 绑定私有仓库 `JiajunGuo1027/fieldwork`，正式分支为 `production`。首次部署 `6b10c4092cbb31d36cdb35d2` 于香港时间 2026-12-03 09:21 发布，实际构建的完整提交与已验收提交一致。HTTP 根地址以 301 跳转到 HTTPS，匿名访问得到 Netlify 团队门禁的 401。

首次正式部署未通过首页验收。团队身份访问根地址返回 Netlify 404。Git 构建识别出 Next.js，站点插件列表为空，部署摘要显示无函数和转发规则，托管文件列表包含原始 `.next` 构建目录。该部署不能作为可用应用的回滚目标。

经所有者确认，在站点启用官方 `@netlify/plugin-nextjs`，重新构建同一提交。香港时间 **2026-12-03 10:23**，Netlify 将部署 `6b10d25e70568bd0ff858b16` 设为正式版本。构建日志确认使用 Next.js Runtime 5.16.10。部署生成了 1 个服务函数 `___netlify-server-handler`、3 条重写或重定向规则和 1 条响应头规则。列出的 27 个发布文件中未见首次部署的原始服务端目录和 webpack 缓存路径。此部署是今后应用回滚时可复核的首个可用入口版本。[正式部署记录](https://app.netlify.com/projects/fieldwork-personal-beta/deploys/6b10d25e70568bd0ff858b16)

独立的 Windows Chrome 测试进程通过官方 Netlify CLI 获取团队有权访问的真实 HTTPS 页面与资源。首次打开和刷新正式根路径均返回 HTTP 200，均显示邮箱和密码为空的 Fieldwork 登录表单。入口加载的 7 个 JS 和 1 个 CSS 文件通过 MIME 与内容检查，JS 中确认存在正式 Supabase 地址。未登录 Netlify 团队的独立请求返回 401，HTTP 请求仍以 301 转到 HTTPS。测试没有向正式 Fieldwork 账户提交凭据或写入业务记录。

另外从正式主机逐一读取已发布文件清单中的全部 25 个 Next.js 静态 JS/CSS 文件，均返回 HTTP 200。一个文件包含生产 Supabase URL。未匹配 QA 项目标识、所检查的私密凭据格式或 `service_role` JWT。

修复后针对同一应用代码重跑了类型检查、标准 Next.js 构建、25 项本地测试及独立浏览器回归。浏览器回归 4 项通过，1 项需要本地 Supabase Auth 栈，按预期跳过。

![正式托管登录页，邮箱和密码为空](screenshots/phase-3/production-signin.png)

## 发布与验收

| 项目 | 状态 |
|---|---|
| Netlify Free、站点与环境隔离 | 已核对团队套餐、默认主机名与三个部署环境的变量 |
| GitHub 私有仓库与正式分支 | 已从 GitHub、站点和生产部署核对仓库、分支及提交 |
| Netlify 正式 HTTPS 入口 | 团队门禁、正式登录表单、刷新和资源加载均已验证 |
| 正式 Auth Site URL、Redirect URLs | 两项已按精确根地址配置并回读 |
| 正式个人账户登录与使用 | 所有者于 2026-12-04 亲自确认三端正常。登录后的刷新、关闭重开及退出结果未逐项报告 |
| 线上截图 | 已保存 QA 和正式站点的实际登录入口截图 |
| 设备与浏览器 | Windows、MacBook、iPhone 均有本人使用反馈。具体浏览器及版本、iPhone 主屏幕启动、触摸及导出等细项没有独立结果。Windows Chrome 的 QA 工作区及正式登录入口另有上述测试记录 |
| GitHub 发行 | 正式标签 `v0.2.0` 对应已部署提交 `59bb69d`。[Personal Beta 发行记录](https://github.com/JiajunGuo1027/fieldwork/releases/tag/v0.2.0) |

发布、备份、回滚和首次部署的确认点见[部署手册](PHASE_3_DEPLOYMENT.md)。Beta 的首次使用步骤和逐设备操作见[个人使用指南](PERSONAL_BETA.md)。
