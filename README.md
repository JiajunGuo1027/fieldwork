# Fieldwork

## 任务放在哪里

「研究项目」按项目和里程碑展示任务及子任务。「任务」只展示没有所属项目的独立任务及其子任务。搜索整个工作区时，点任务会打开对应页面。需要更改归属时，用「移动子树」把任务和下级一起移到项目、里程碑或「独立任务」。今日、日历、截止日期和周计划仍统筹两类任务。

应用迁移 26 后，米苏按提交顺序把新任务追加到同级末尾。例如在同一父任务下依次提交 A、B、C，刷新后「研究项目」仍显示 A、B、C。手动调整的顺序保留。「任务」页选优先级排序时仍优先看优先级和期限。显示顺序不会新增前置依赖。

## Phase 5A.3 · 云端助手与首次整理

已单独获准长期使用的米苏浏览器每次成功查询工作区后，授权从查询时起有效 30 天。可在 [AI 收件箱](https://fieldwork-personal-beta.netlify.app/assistant)的「云端浏览器授权」随时撤销。新设备仍需本人配对。只更新授权时长，不改变低风险写入和人工审核范围。

2026-12-22 已发布。本人在[私人主站的 AI 收件箱](https://fieldwork-personal-beta.netlify.app/assistant)选择「全部预览」，可直接在「批量整理」选择文件，也可给[独立助手入口](https://fieldwork-assistant.netlify.app/)配对。首次只预览一整批，确认前不会创建任务。请勿将个人资料输入 QA。参见[首次整理](docs/ASSISTANT_INITIAL_IMPORT.md)与[授权和撤销](docs/ASSISTANT_RUNBOOK.md)。

[关机联测与进度](docs/PHASE_5A_3.md) · [部署与回滚](docs/ASSISTANT_RELEASE.md) · [首次整理](docs/ASSISTANT_INITIAL_IMPORT.md) · [来源接入与定时运行](docs/ASSISTANT_RUNBOOK.md)

## Phase 5A.2 · 用一份计划更新工作区（QA）

网页「AI 收件箱」支持复制整理指令、查询已有资料、粘贴或选择一份 JSON、预览和确认整批。明确项可先应用，疑问继续保留。双击 [Fieldwork-QA.cmd](Fieldwork-QA.cmd) 可在本机独立窗口使用合成资料。不要在 QA 填入个人信息。

[独立 QA 登录站](https://fieldwork-qa-assistant.netlify.app/)已由个人 Plus 账号的 Dot 与 Work 分别完成云端查询和待审提交。[两份回执与收件箱截图](docs/PHASE_5A_2.md)均已核实。按[接管和复测指南](docs/ASSISTANT_QA_PORTAL.md)使用本机 [Fieldwork-QA-Login.cmd](Fieldwork-QA-Login.cmd) 查看测试账号。不要把密码发到聊天。正式站仍为 v0.3.0，没有启用助手、真实导入或无人值守写入。

[验收记录](docs/PHASE_5A_2.md) · [Plus 能力和后台成本](docs/PHASE_5A_2_FEASIBILITY.md) · [初始化指南](docs/ASSISTANT_INITIAL_IMPORT.md) · [生产清单](docs/ASSISTANT_RELEASE.md)

## Phase 5A · ChatGPT 整理任务（仅限 QA）

在这台 Windows 电脑双击 [Fieldwork-QA.cmd](Fieldwork-QA.cmd)，保持测试窗口打开。使用当前本机对话，或在支持本地工具的 ChatGPT Work / Codex 里选择 [fieldwork-qa](plugins/fieldwork-qa/) 文件夹。可以直接说“帮我检查模拟课题海岸观测还有多少时间没排，先不要改”。在 QA 的「研究项目」「日历」「AI 收件箱」核对、审核或撤销。只用合成内容，不把个人资料交给 QA。

[桌面操作与排障](ASSISTANT_QA.md) · [实测及边界](docs/PHASE_5A.md) · [可行性和成本](docs/PHASE_5A_FEASIBILITY.md)。正式站仍为下述 v0.3.0。本次未接入邮箱、开通付费 API 或启用 AI 定时写入。

## v0.3.0 · Connected Calendar

[打开正式站](https://fieldwork-personal-beta.netlify.app/) · [跨设备使用](docs/PERSONAL_CALENDAR.md) · [发布与验收记录](docs/RELEASE_0_3_0.md)。[v0.3.0](https://github.com/JiajunGuo1027/fieldwork/releases/tag/v0.3.0) 于 2026-12-13 正式上线。已绑定的设备直接登录，其他设备使用同一个 Fieldwork 账户，无需重复授权或另建日历。首次启用时，在设置 → 集成中授权 Personal 项目，创建独立的 Fieldwork 日历。首次预览默认零选中，确认范围后手动同步，再按需开启自动同步。原 External QA 项目独立运行。以下早期阶段的版本号和状态为历史记录。

[4D 准备报告](docs/PHASE_4D.md) · [Personal 设置](docs/GOOGLE_PERSONAL_MODE.md) · [QA 和 Personal 跨周观察](docs/GOOGLE_LONG_TERM_CHECK.md) · [设备提醒](docs/REMINDER_RETEST.md) · [升级与回滚](docs/CONNECTED_CALENDAR_RELEASE.md) · [Phase 5 调研](docs/PHASE_5_PROPOSAL.md)

## Connected Calendar · Phase 4C QA 存档

日程和重复例外支持默认、无提醒及多条自定义通知。Settings → Integrations 可控制手动与自动同步，并查看授权期限和后台作业状态。QA 使用 Supabase Cron 与 Edge Function，每 15 分钟检查到期作业。正式个人工作区继续使用 v0.2.0。[阶段报告](docs/PHASE_4C.md) · [Google 与 Apple 配置](docs/CONNECTED_CALENDAR_GUIDE.md) · [v0.3.0 发布清单](docs/CONNECTED_CALENDAR_RELEASE.md)

Fieldwork 是私人研究与日程管理应用，使用 Next.js App Router、React、TypeScript、Tailwind 和 Supabase。[打开 Fieldwork 正式站](https://fieldwork-personal-beta.netlify.app/)

正式站已于 2026 年 12 月 3 日 10:23（香港时间）从 `production` 分支的 `59bb69d` 部署至 Netlify Free。先通过 Netlify 团队登录，再使用本人的 Fieldwork 账户。12 月 4 日，所有者确认在 Windows、MacBook 和 iPhone 上均可正常登录和使用。已从该生产提交发布 [v0.2.0 Personal Beta](https://github.com/JiajunGuo1027/fieldwork/releases/tag/v0.2.0)。[正式部署记录](docs/PHASE_3.md) · [个人使用及设备清单](docs/PERSONAL_BETA.md)

Research 可按项目和里程碑展开任务树，Tasks 可快速录入、筛选及编辑同一批任务。所有者登录后保存至其工作区，Demo 更改仅在当前会话生效。详见 [2B.1 交付报告](docs/PHASE_2B_1.md)。

Calendar 支持香港时区的日、周、月视图、重复日程、拖动改期和从待排程面板安排任务。真实双账户结果及六张运行截图见 [日历交付报告](docs/PHASE_2B_2.md)。

Today 可保存每日核心任务和周目标，Deadlines 可核对截止前排程与工时风险。规则说明和运行证据见 [2B.3 交付报告](docs/PHASE_2B_3.md)。

全局快速添加支持任务、研究想法和日程（Alt+N），跨页搜索支持 Ctrl/⌘+K。设置页提供 CSV、ICS、科研 JSON 与完整工作区备份。Research 可以拖动同级记录、使用上下箭头，或一次移动任务及其所有后代。[本阶段交付](docs/PHASE_2B_4.md) · [部署及回滚清单](docs/PHASE_3_DEPLOYMENT.md)

## 本地运行

在 `codex/phase-4b` 的 QA 工作区，打开「设置 → 集成 → 双向同步」可查看专属日历、立即同步和逐条处理冲突。科研任务创建时间块后可同步，普通日程可在编辑框勾选。恢复 JSON 后需重新启用同步并选择日程。[4B 阶段记录](docs/PHASE_4B.md) · [本机 QA 授权](docs/GOOGLE_CALENDAR_SETUP.md)

`codex/phase-4a` 包含 QA 专用的 Google Calendar 只读集成。12 月 8 日已通过真实授权、读取独立测试日历、忙闲计算与撤权测试，等待所有者验收。QA 连接已按测试步骤断开。再次试用时，从本机 Fieldwork 的「设置 → 集成」连接 Google，自行选择要显示和参与规划的日历。正式个人工作区继续运行 v0.2.0。[配置指南](docs/GOOGLE_CALENDAR_SETUP.md) · [真实运行截图及验收记录](docs/PHASE_4A.md)

使用 Node 24、pnpm 11，在项目根目录执行：

```powershell
pnpm install --frozen-lockfile
pnpm dev
```

访问 [本机开发地址](http://127.0.0.1:3000/)。接入个人账户前，在本机复制 `.env.example` 为 `.env.local`，配置 Supabase 项目 URL、publishable key 并应用版本化迁移。浏览器只需公开客户端配置。私有仓库、云项目、创建用户与迁移步骤见 [2A 配置与验收手册](docs/PHASE_2A.md)。

## 验证

```powershell
pnpm check
pnpm test
pnpm build
pnpm test:ui
```

已配置的本地专用测试栈另外运行 `pnpm test:auth`。个人生产库不参与测试。独立 Cloud QA 的 `pnpm test:cloud` 已通过真实双账户与浏览器验收。测试限制和备份恢复演练记录见 [2A 报告](docs/PHASE_2A.md)。

## 代码与文档

- `app/workspace-entry.tsx` 管理认证边界、用户切换、读取与保存状态；`app/dashboard.tsx` 保留七个视图。
- `lib/supabase.ts` 提供客户端及数据库读写；`lib/workspace.ts` 定义行类型和显式 Demo，`lib/planning.ts` 处理香港日期与排序。
- `supabase/migrations/` 是当前数据库定义；`tests/` 包含数据库、真实 Auth 和浏览器测试。
- [需求](docs/REQUIREMENTS.md) · [架构](docs/ARCHITECTURE.md) · [数据库](docs/DATABASE_SCHEMA.md) · [路线图](docs/ROADMAP.md) · [变更](docs/CHANGELOG.md)
- [已验收的阶段 1 历史报告](docs/DEVELOPMENT_STATUS.md) 与截图对应 Git 基线 a395af3。
