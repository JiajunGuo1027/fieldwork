# Phase 2A 交付与验收

Phase 1 已验收，基线提交为 `a395af3`。开发分支为 `codex/phase-2a`。本机已实现 Supabase 数据路径，真实 Auth 双账户联测和用户云项目启用仍待验证。Phase 2B 等待独立验收。

## 当前行为

打开应用后进入账户入口，配置 Supabase 后可用已有邮箱和密码登录。SDK 在当前浏览器持久化会话、刷新令牌，应用按登录用户重新挂载工作区；退出后清除当前会话。页面读取一次由数据库生成的一致快照，每次成功写入后重新读取。页面报告保存错误，重新读取可确认服务端实际状态。再次打开或登录会重新取数。其他设备在刷新后读取最新数据，本版未启用实时推送。

新账户以零项目、零任务和空日历开始。Research 支持创建项目，Tasks 可创建独立任务或关联项目，并切换完成状态。项目、任务、日程、建议及偏好均由五张关系表承载。当前日程与建议可从备份迁入；交互式日程编辑归入 2B，真实邮件采集另行授权。接受建议通过数据库事务同时创建任务和记录处理结果，重复接受不会增加任务。

主动点击「体验 Demo」进入临时示例工作区。Demo 编辑仅保存在内存中，无法写入云账户。首页按香港当前日期和工作区记录计算时间块、研究及写作时长、项目数、完成数和七个自然日内的截止数（含今天）。逾期与近期截止分开，优先级相同按日期、最后按 ID 排序，空日期放到同优先级末尾。

## 本次验证

| 检查 | 结果 |
|---|---|
| 依赖与构建 | Node 24、pnpm 11，沿用 Next 16、React 19、TypeScript、Tailwind 与 Webpack。新增 Supabase JS 2.119.2；PGlite、Playwright 仅作为开发依赖。生产构建和类型检查通过。 |
| PostgreSQL | 空 PostgreSQL 测试引擎顺序执行两份真实迁移。模拟 Supabase 平台提供的 auth.users、auth.uid 和角色，两种身份交叉测试真实 RLS 策略、跨用户读写、伪造所有者、跨用户外键。验证项目/任务/时段写入与修改、删除、约束、重复审核、五类数据备份恢复、无效恢复回滚、重新打开数据镜像。 |
| 日期与排序 | 香港跨午夜日期、无日期优先级、等日期的稳定排序通过。以上数据库与日期套件合计 5 个通过项（含子测试）。 |
| Chrome | 无云配置生产构建的入口、主动 Demo、任务创建、窄屏菜单、切换中文和退出演示通过。390 × 844 的设置页未出现横向溢出。 |
| 真实身份认证 | Docker Desktop 日志报告 Virtual Machine Platform not enabled，测试服务未就绪。未连接私人云项目。两账户 Auth→PostgREST 测试、登录后浏览器刷新及重新登录用例已入库，尚待实际栈通过。 |
| 后续功能 | 2B 的可编辑任务树、依赖循环、周/月日历、拖动及其回归测试尚未开展。真机 iOS、第三方部署和生产恢复演练待验证。 |

本机真实运行截图如下，使用无云配置构建与虚构演示数据。

![未配置云服务时的入口](screenshots/phase-2a/01-entry.png)

![主动进入的 Demo](screenshots/phase-2a/02-demo.png)

## 配置私有工作区

1. 在自己的 Supabase 控制台创建或选择免费项目，确认组织、区域及免费配额。使用密码管理器保管数据库密码。在 Authentication 启用 Email/Password。在 Users 中为自己创建已确认用户，在认证设置中关闭公开注册，保留单人使用。为后续恢复访问保存控制台管理权限。
2. 对新建空项目，在项目目录运行 `pnpm dlx supabase@3.4.0 login`，按本机授权流程登录，然后 `pnpm dlx supabase@3.4.0 link --project-ref <你的项目标识>`。先运行 `pnpm dlx supabase@3.4.0 db push --dry-run` 核对目标与两份迁移，再运行 `pnpm dlx supabase@3.4.0 db push`。CLI 以迁移历史跟踪应用次数。已有业务项目请先备份并核对同名表。云端不要使用 db reset。
3. 将根目录 `.env.example` 复制为 `.env.local` 并用本地编辑器填写 Project URL 和 **publishable key**。检查项目已启用 Data API 且包含 public schema。数据库密码、secret key、service_role key 均无需交给浏览器或发到聊天。NEXT_PUBLIC 变量会在构建时嵌入浏览器包，修改后需重新构建或重启开发服务。[Supabase API keys](https://supabase.com/docs/guides/getting-started/api-keys)
4. 运行 `pnpm dev`，在本机登录。新建项目与任务，刷新、退出并重新登录，核对同一条记录与偏好。日常应用可以只在电脑回环地址运行，云端数据库独立保存记录。
5. GitHub 上使用自己的账户创建空的 **Private** 仓库，保留 GitHub Credential Manager 或 SSH 的本机授权。核对仓库可见性和 URL 后，运行 `git remote add origin <该私有仓库的地址>`，再运行 `git push -u origin codex/phase-2a`。该分支包含 Phase 1 基线。仓库若已有历史，请先检查分支关系。不要强推。当前尚未指定远端。

## 可重复测试

```powershell
pnpm install --frozen-lockfile
pnpm check
pnpm test
pnpm build
pnpm test:ui
```

UI 测试使用本机 Chrome，由 Playwright 在 3137 端口启动测试服务器。数据库单元套件创建全新的 PGlite 实例，完全在本机执行。SQL 权限测试模拟平台的身份上下文；真实登录使用另一组测试。

**真实 Auth 验收。** 在 Windows 的「启用或关闭 Windows 功能」中启用「虚拟机平台」，按系统提示重启，确认 Docker Desktop 的 Linux 引擎显示 Running。也可使用另一台已安装 Docker 的开发机。用本仓库的配置启动专用测试项目（API 端口 55431、数据库 55432）。CLI 的本地状态输出可能含敏感值，请只在自己终端查看。留意 Docker 的端口发布规则，仅在可信本地开发环境中运行；本地测试栈允许注册并关闭邮箱确认。

```powershell
pnpm dlx supabase@3.4.0 start -x realtime,storage-api,imgproxy,mailpit,postgres-meta,studio,edge-runtime,logflare,vector,supavisor
pnpm dlx supabase@3.4.0 migration up --local
```

在当前终端将 `FIELDWORK_TEST_PUBLIC_KEY` 设为**本地测试栈**提供的 publishable 或兼容 anon key。将 `NEXT_PUBLIC_SUPABASE_URL` 设为 `http://127.0.0.1:55431`、`NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` 设为相同的公开客户端 key，再执行：

```powershell
pnpm test:auth
pnpm build
pnpm test:ui
```

两账户脚本只连接固定回环端口，使用随机生成的虚构账号测试登录、跨所有者隔离和重新登录。已配置浏览器用例另建一个虚构账户，验证创建、刷新、退出和重新登录。没有测试 key 时，该用例明确跳过。测试账号保存在专用栈；结束后可用 `pnpm dlx supabase@3.4.0 stop` 停止服务。切回个人配置后重新构建。

## 备份、恢复与迁移

个人工作区的 Settings 提供版本 1 JSON 下载。它从单次数据库快照导出全部五类记录和稳定 ID，去掉 owner_id，排除 Auth 身份、密码和会话。备份为明文，存放到自己控制的加密位置。Demo 不提供云备份。

在新项目应用所有迁移，创建并登录目标账户；在尚无业务记录的工作区选择原备份文件，确认导入。已存在的偏好会采用备份中的值。恢复事务按项目、任务、时段、建议、偏好的顺序重建关系，任何约束失败整体回滚，已有业务数据时拒绝导入。验证记录数、任务关联、接受状态、偏好及重新登录。保留源项目与备份，确认恢复成功后再切换配置。JSON 不迁移 Auth 用户、云服务配置或迁移历史，数据库级备份需由所有者独立保存。

## 部署选择

| 平台 | 适用方式 | 上线前需要验证 |
|---|---|---|
| Vercel | 使用标准 Next.js 项目与 pnpm 构建，沿用当前 App Router。账户审核通过后可选。 | 构建时环境变量、私有仓库授权、登录与 RLS 回归。[Vercel Next.js](https://vercel.com/docs/frameworks/full-stack/nextjs) |
| Netlify | 平台的 Next.js/OpenNext 适配支持当前结构，可作为优先备选。 | 固定 Node/pnpm 版本与公开配置，验证预览和生产使用正确数据库。[Netlify Next.js](https://docs.netlify.com/build/frameworks/framework-setup-guides/nextjs/overview/) |
| Cloudflare Workers | 评估 Next 适配器和 Worker runtime 后再发布。当前应用未引入平台 SDK。 | 验证锁定版本、运行时兼容配置、资源与构建限制；本阶段未实部署。[Workers 适配说明](https://developers.cloudflare.com/workers/framework-guides/web-apps/opennext/) |

本阶段以本机部署验收为准，三个托管平台均未部署。请在真实双账户测试通过后再使用正式数据，并在验收 2A 后决定 2B 的开发顺序。
