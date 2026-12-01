# Phase 2A 交付与验收

Phase 1 已验收，基线提交为 `a395af3`。开发分支为 `codex/phase-2a`。本机已实现 Supabase 数据路径，真实 Auth 双账户联测和用户云项目启用仍待验证。Phase 2B 等待独立验收。

## 最终验收记录（更新于 2026-12-01）

**结论：待验收。** 已认可的 2A 应用提交为 `99d4a7a`，包含 Phase 1 提交历史。本次只调整验收脚本和说明。

| 验收项 | 本轮实测或阻塞点 |
|---|---|
| Git | **通过（2026-12-01）。** 已通过 GitHub API 核实 JiajunGuo1027/fieldwork 的可见性为 private，账户具备写入权限。首次推送后，git ls-remote 返回的 codex/phase-2a 提交与本机一致，为 `141087d4a2d1ce364484c399cce139a0e7497409`。已核对其祖先包含 `a395af3` 和 `99d4a7a`。 |
| 凭据 | 检查已有全部可达提交的 58 个不同文件对象及暂存区。常见私钥、令牌、带密码连接串及环境赋值扫描只命中空模板和测试代码动态生成的随机密码。未发现真实凭据。已验证本地 QA 配置、个人配置和备份命中忽略规则。模式扫描不能识别所有任意字符串。 |
| 本机测试 | 本轮 `pnpm test` 的 5 项数据库、隔离、恢复及日期测试通过。新增云端验收用例通过 TypeScript 检查。空 QA 配置在网络调用前被拒绝。 |
| 真实服务 | 2026-12-01：已配置独立 QA 项目的公开客户端连接。携带 publishable key 请求 Auth 的 health 和 settings 均返回 HTTP 200，Email 登录已启用，自动确认关闭。PostgREST 对 projects 表的零行查询返回 HTTP 404 / PGRST205，当前 API schema cache 中未找到此表。迁移历史尚待有权限的连接核对。双账户首次登录的后续验证见下段。云端 CRUD、刷新与重新登录、备份恢复待实测。 |

项目级 MCP 已完成 OAuth 登录。2026-12-01 使用两组专用 QA 凭据分别调用真实 Supabase Auth 的密码登录端点，均返回 HTTP 200。两个邮箱已确认，用户 ID 不同。随后用各自的会话读取 workspace_snapshot，两次均返回 HTTP 404 / PGRST202。数据库迁移历史、云端隔离、刷新与重新登录、备份恢复仍待验证。

### 环境选择

优先创建 **fieldwork-qa**。它使用独立 PostgreSQL、Auth 用户池、URL 和 publishable key，只放合成数据。另一个项目 **fieldwork-personal** 在 QA 通过后启用，专用于个人科研记录。两者使用相同的版本化迁移。测试配置放在被 Git 忽略的 `.env.fieldwork-qa`；日常运行的公开客户端配置放在 `.env.local`。每次 CLI link 或迁移前在控制台核对项目标识，个人项目不运行测试。

Docker 路线已有固定在回环端口的测试，不占用 Cloud 项目额度，但需要可运行的 Linux 引擎。独立 Cloud 路线能实测托管 Auth、网络、PostgREST 和 RLS，也需要空闲的免费名额。官方免费项目上限为两个，跨本人作为 Owner 或 Administrator 的组织合计；实际可用名额请以本人控制台为准。名额不足时保留现有数据，改用 Docker 或先只启用 QA。[免费项目规则](https://supabase.com/docs/guides/platform/billing-on-supabase)

### 本人授权与独立云端测试

1. GitHub 登录授权、私有仓库连接及首次推送已完成。后续验收记录沿用本机已配置的 origin。
2. 在 [Supabase 控制台](https://supabase.com/dashboard) 选择 **Free** 组织并新建 **fieldwork-qa**。数据库密码存入自己的密码管理器。确认这是无个人记录的专用测试项目。在 Connect / Settings 中找到 Project URL、Project Reference 和 publishable key。新建的本地 QA 文件已预填字段名；新检出时按下表创建同名文件。
3. 在该项目启用 Email 登录，关闭公开注册。在 Authentication → Users → Add user → Create new user 创建 `fieldwork-qa-a@example.test`、`fieldwork-qa-b@example.test`，分别设置随机密码并勾选 Auto Confirm。选创建用户即可，无需寄邀请邮件。测试使用普通用户权限。
4. 在**本机编辑器**填写下表，密码只用于这两个测试用户。含特殊字符的值可按 dotenv 语法加引号。修改前用 `git check-ignore .env.fieldwork-qa` 核对文件已被排除。浏览器包中只出现测试项目的 URL 与公开 key。请勿填入管理员 key、数据库密码或 GitHub token。

| 本地 QA 变量 | 填写内容 |
|---|---|
| FIELDWORK_QA_PROJECT_REF | 本人核对过的 fieldwork-qa 项目标识 |
| FIELDWORK_QA_URL | 该项目的 https://项目标识.supabase.co |
| FIELDWORK_QA_PUBLIC_KEY | 该项目以 sb_publishable_ 开头的公开客户端 key |
| FIELDWORK_QA_EMAIL_A / FIELDWORK_QA_PASSWORD_A | 第一个已确认 QA 用户与密码 |
| FIELDWORK_QA_EMAIL_B / FIELDWORK_QA_PASSWORD_B | 第二个已确认 QA 用户与密码 |

5. 登录 Supabase CLI 并按下文的 link、db push --dry-run、db push 顺序，仅向已核对的 QA 项目应用两份迁移。然后执行 `pnpm test:cloud`。该命令启动独立的 3141 回环开发服务器，显式指定 QA URL 和公开 key，浏览器只允许请求此服务器与指定 QA origin。无须覆盖日常账户配置或现有预览。
6. 用例先检查两个身份不同、两者业务记录为空且偏好为默认值。A 创建关联项目、任务、时段、建议和偏好，修改任务，验证 B 无法跨账户读取、修改、删除或关联。浏览器用 A 登录、完成任务、刷新、重新登录、下载实际 JSON，再用 B 上传恢复，比较五类快照并验证非空恢复遭拒。删除只针对本次生成的 UUID 和指定所有者，随后再次登录验证删除持久性及另一账户的副本完整性。成功后仅清理本次合成记录，留下测试身份。若中途失败，保留现场供诊断，不整库清空。
7. 真实运行后在本节补充远端提交 SHA、QA 测试时间、用例结果及遗留项。仓库连接、真实数据隔离和恢复全部通过，再出最终验收结论。个人项目单独配置在后，不参与这些写入或删除。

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
5. 本项目已关联私有仓库，开发分支跟踪 origin/codex/phase-2a。[GitHub 分支](https://github.com/JiajunGuo1027/fieldwork/tree/codex/phase-2a)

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
