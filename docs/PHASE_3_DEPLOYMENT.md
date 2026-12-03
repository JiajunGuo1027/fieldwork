# Phase 3 个人部署准备清单

本轮选择 **Netlify Free + 标准 Next.js**。仓库的 `netlify.toml` 指定 `pnpm build` 和 `.next`，Node 主版本 24、pnpm 11.25.0。Netlify 的官方 Next.js Runtime 在构建期间生成托管所需的路由、函数和公开静态资源。当前七个视图均在根路径应用内切换，每次发布都要实际打开并刷新根路径验证入口。[运行状态和证据](PHASE_3.md)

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
| Netlify | 使用标准 Next.js 构建和官方 `@netlify/plugin-nextjs`，保留仓库的 `.next` 设置供适配器处理 | 核对适配器运行、服务端函数、静态资源及最终根页面。见 [Netlify Next.js](https://docs.netlify.com/build/frameworks/framework-setup-guides/nextjs/overview/)。 |
| Vercel | 备用平台使用标准 Next.js 预设及默认输出 | 启用时重新验证分支、目标 Supabase、页面和静态资源。见 [Vercel Next.js](https://vercel.com/docs/frameworks/full-stack/nextjs)。 |

两条托管路径均保持 `FIELDWORK_STATIC_EXPORT` 未设置。构建保护会拒绝在托管构建中启用静态导出。

### Netlify 绑定仓库和复核发布

1. 在已有空站点绑定私有仓库时，先核对生产分支 `production`、候选 SHA 和环境变量。检查站点是否已启用 **Next.js Runtime**。如果插件列表为空，在 Project configuration → Developer settings → Build plugins 启用官方 `@netlify/plugin-nextjs`。记录修改并按所有者授权从同一候选提交构建。[Netlify 构建插件说明](https://docs.netlify.com/extend/install-and-use/build-plugins/)
2. 首次和后续发布均核对实际生效的 `published_deploy.id`、完整提交 SHA、生产分支和 `production` 上下文。在构建记录确认 Next.js Runtime 执行，并检查部署摘要中的服务端函数。若站点文件列表直接包含 `cache/webpack/`、`server/` 和构建清单，授权访问根页面又返回 404，应先检查适配器设置与构建日志，再验收新部署。
3. 从 HTTP 检查到 HTTPS 的跳转。启用团队访问保护时，在未登录的浏览器确认 Netlify 提示团队登录。随后用授权团队会话打开同一个正式根地址，确认 Fieldwork 邮箱密码登录表单、样式和脚本正常，刷新后仍能加载。核对公开脚本使用正式 Supabase 项目，保存空白登录表单截图并记录部署编号。

## 上线验收与回滚

- 首先在平台 Preview 使用 QA 记录检查登录、刷新、登出、Calendar、两个标签页的编辑冲突、导出及移动端交互。在实体 iPhone Safari 核对软键盘、表单滚动、选择日期、文件下载、重新登录和跨设备刷新。
- 获得正式部署授权后发布。由本人在正式站验证登录、刷新和退出，检查工作区内容及目标项目 ref。写入、删除、冲突和恢复演练仅在 `fieldwork-qa` 使用合成记录执行。真实记录由本人确认后开始录入。
- 页面或构建配置异常时回切上一个已验证的构建及其匹配的环境配置。当前迁移向后扩展表约束及 RPC，先保留数据库和新产生的用户记录。旧客户端通过备份降级时可能无法识别 Research Idea 来源。
- 数据异常时暂停写入，先保存故障点快照。日常恢复演练使用 QA 合成备份，核对 Auth 用户映射、表数量、树、依赖、日历例外和 Focus。正式数据如需灾难恢复，由所有者另行授权，在独立恢复目标核实后决定是否切换。个人 JSON 恢复必须登录目标账户并使用空工作区。恢复后比较快照，并从备份时间点起对账后续新增记录。
- 记录发布 SHA、迁移版本、目标 ref、最近可用备份及恢复演练结果。真实平台发布、生产账户验证与真机验收属于 Phase 3。
