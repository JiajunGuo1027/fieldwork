# Phase 3 个人部署准备清单

本轮选择 **Netlify Free + 标准 Next.js**。仓库的 `netlify.toml` 指定 `pnpm build` 和 `.next`，Node 主版本 24、pnpm 11.25.0。平台提供的适配器负责需要服务端的路由。当前七个视图均在根路径应用中切换，直接打开或刷新根路径是受支持入口；以后增加独立页面时再验收对应 URL。[运行状态和证据](PHASE_3.md)

### 分支、环境和发布顺序

1. 在 `codex/*` 开发和提交，使用真实 QA 项目执行自动化测试。Phase 3 的候选分支为 `codex/phase-3-deployment`。首次检查发现远端默认分支仍指向 Phase 2A。导入仓库时需显式选择 `production`。
2. 在 Netlify 选择个人 Free 团队。仅授权 GitHub App 读取该私有仓库。为 Production 与 Deploy Previews/Branch deploys 分别设置 `NEXT_PUBLIC_SUPABASE_URL` 和对应项目的 **publishable key**。Production 指向 `mwqbkkzzgxjoddhlfzhc`，预览只指向 `mfpaslmieuhdradwvynv`。平台如不能隔离变量，则关闭生产站点的预览，QA 另建独立站点。正式构建不启用 `FIELDWORK_STATIC_EXPORT`。更新客户端变量后重新构建。
3. 评审候选提交和 QA 报告。所有者确认**具体候选提交、站点与生产 ref**后才将候选提交提升到 `production` 并发布。托管平台只跟踪这条稳定分支发布正式环境；开发分支最多触发 QA 预览。日常修改经评审合入，禁止强推稳定分支。若仓库套餐支持，可在 GitHub 进一步启用保护规则。
4. 在 Supabase Authentication → URL Configuration 将 Site URL 设为已确定的正式 HTTPS 根地址，仅登记必要的精确回调。正式项目关闭开放注册与匿名登录，保留 Email 密码登录。QA 主机和 localhost 只注册在 QA 项目。配置以面板读回为准。
5. 记录托管 deploy ID、源码 SHA、七条迁移、空工作区、真实 HTTPS 和设备结果。全部通过后从已部署 SHA 创建带说明的 `v0.2.0` 标签及 Personal Beta release。数据库回滚和应用回滚分别执行，下方列出操作顺序。

## 发布前

1. 所有者验收 2B.4，选择发布提交及平台。为 Preview 和 Production 建立独立的环境变量作用域。Preview 指向 fieldwork-qa，Production 指向独立的个人项目。禁止把测试配置复制到生产作用域。
2. 在生产 Supabase 项目启用邮件密码登录，创建本人账户并确认邮箱。个人使用可关闭开放注册。设置生产 Site URL 和准确的重定向白名单。CLI 管理授权和数据库密码仅保存在本机凭据管理器或部署管理员使用的密码管理器。
3. 清点现有记录并导出 v4 工作区 JSON，保存在受控位置。已有生产数据时再备份数据库结构、数据及必要的 Auth 配置，记录备份时间与恢复目标。工作区 JSON 仅包含当前用户的应用记录，不含 Auth 账户和密码。
4. 在单独的部署目录链接目标项目，先核对项目名称、ref，再执行 `supabase migration list --linked` 和 `supabase db push --linked --dry-run`。按版本顺序应用 workspace、restore、research、calendar、daily_weekly_planning、workspace_interactions、guard_research_headers 七条迁移。出现计划外版本差异时先核对历史。保留现有 QA 工作目录的链接。
5. 运行锁文件安装、类型检查、本地数据库测试和生产构建。在独立 QA 运行真实双账户回归和恢复演练。检查依赖公告、RLS 与 RPC 权限。

## 构建和发布

仓库使用 Node 24、pnpm 11。安装命令为 `pnpm install --frozen-lockfile`，构建命令为 `pnpm build`。浏览器构建只接受 `NEXT_PUBLIC_SUPABASE_URL` 与 `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`。它们会编入客户端，切换环境后需要重新构建。生产环境变量中不配置 QA 用户密码、数据库密码、服务端密钥或管理员令牌。

| 路径 | 配置 | 验收 |
|---|---|---|
| Vercel | 使用标准 Next.js 预设及默认输出，也可选择静态站点模式并显式指定输出 `out` | 检查构建日志、页面和静态资源，确认浏览器只连接目标项目。预设见 [Vercel Next.js](https://vercel.com/docs/frameworks/full-stack/nextjs)。 |
| Netlify | 可使用 Next.js 适配器。当前版本也可按静态站点发布，设置 `FIELDWORK_STATIC_EXPORT=1` 并发布 `out` | 核对发布目录，验证首页刷新及延迟加载 Calendar。适配器说明见 [Netlify Next.js](https://docs.netlify.com/build/frameworks/framework-setup-guides/nextjs/overview/)。 |

静态模式保留浏览器直接访问 Supabase 的现有架构。若未来使用需要服务器的路由，应重新验证静态输出。[Next.js 静态输出](https://nextjs.org/docs/app/guides/static-exports)

## 上线验收与回滚

- 首先在平台 Preview 使用 QA 记录检查登录、刷新、登出、Calendar、两个标签页的编辑冲突、导出及移动端交互。在实体 iPhone Safari 核对软键盘、表单滚动、选择日期、文件下载、重新登录和跨设备刷新。
- 获得正式部署授权后发布。本人登录生产地址，确认首次工作区、RLS 及目标项目 ref，使用可识别的非敏感记录核对保存与再次登录。自动化套件始终只使用 QA。
- 页面或构建配置异常时回切上一个已验证的构建及其匹配的环境配置。当前迁移向后扩展表约束及 RPC，先保留数据库和新产生的用户记录。旧客户端通过备份降级时可能无法识别 Research Idea 来源。
- 数据异常时暂停写入，先保存故障点快照。数据库级恢复在隔离的新项目演练，核对 Auth 用户映射、表数量、树、依赖、日历例外和 Focus 后再切换。个人 JSON 恢复必须登录目标账户并使用空工作区。恢复后比较快照，并从备份时间点起对账后续新增记录。
- 记录发布 SHA、迁移版本、目标 ref、最近可用备份及恢复演练结果。真实平台发布、生产账户验证与真机验收属于 Phase 3。
