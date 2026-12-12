# v0.3.0 Connected Calendar 发布与回滚清单

当前稳定版本为 `v0.2.0 / 59bb69d`，生产分支为 `production`。Phase 4C 候选来自 `codex/phase-4c`。独立公开的 QA 品牌说明站只托管两页静态说明。

## 正式变更前

- [ ] 所有者验收 QA 报告、重新授权后的刷新记录、关闭网页后的云端记录及 Mac/iPhone 真机提醒。记录候选 SHA、稳定标签、Netlify 已发布部署 ID 与正式迁移历史。
- [ ] 从正式账户导出版本化 JSON，在私密位置保存日期、大小和 SHA-256。另做可恢复的数据库备份，按受控方式单独保管授权加密密钥及恢复流程；在隔离环境演练恢复。便携 JSON 有意排除 OAuth 凭据、作业、租约和专属日历映射。避免将正式研究数据复制进共享 QA。
- [ ] 对照正式项目和 QA 的迁移清单，先做只读清点与 dry run。当前 QA 的 19 条迁移与仓库逐一匹配，v0.2.0 原验收基线为 7 条。按文件时间顺序应用 4A 两条、4B 三条、4C 七条新增迁移。若实际历史不同须核对差异。备份、迁移、托管发布及启用作业均由所有者分别确认。
- [ ] 所有者确认只有创建项目的一个 Google 账户使用时，在独立正式项目中选择 [Personal 模式](https://support.google.com/cloud/answer/15544987?hl=en) 和 Web application 客户端。此模式免应用验证和测试用户七天期限，仅创建者可授权，创建后不能切换受众类型。若需其他账户，先另行评估 External 的验证要求。保持 QA 项目和授权独立。
- [ ] 启用正式项目的 Google Calendar API。仅登记正式精确回调 `https://fieldwork-personal-beta.netlify.app/api/google/callback`。QA 的回环回调留在 QA 客户端。正式隐私说明应包含正式应用名、域名、实际数据实践及联系方法。
- [ ] Netlify 使用标准 Next.js 和 Node Route Handlers。Production 环境单独设置正式的 `NEXT_PUBLIC_SUPABASE_URL` 和 `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`。仅在服务端设置 `FIELDWORK_GOOGLE_ENV=production`、正式 `GOOGLE_REDIRECT_URI`、`GOOGLE_CLIENT_ID`、`GOOGLE_CLIENT_SECRET`、独立 32 字节 base64 `GOOGLE_TOKEN_ENCRYPTION_KEY` 和 `SUPABASE_SECRET_KEY`。核对日志及代理对 callback 查询字符串的处理。Preview 保持 QA 变量和隔离域名；随机 Preview 不接受正式回调。
- [ ] 发布前审查依赖公告、运行完整构建和回归。进行候选提交与已验收提交的逐项核对。用户确认后才更新稳定分支和正式站。上线先验证原有工作区数据、登录、退出、直接访问和会话恢复，再由所有者连接其正式 Google 账户。
- [ ] 后台作业单独上线。正式 Supabase 的 Edge Secrets 使用本环境的 Google 客户端和加密密钥，并设置 `FIELDWORK_WORKER_ENV=production`。函数使用所在项目自动注入的服务端凭据。正式调度 SQL 须经评审，使用正式 URL、独立 job 名和对应的一次性票据函数。QA 脚本内固定了 QA 地址，仅适用于 QA。
- [ ] 保持全部用户的自动同步初始关闭。所有者核对新建的独立正式辅助日历，进行一次受控手动同步，再启用每 15 分钟后台执行。记录第一个后台成功时间、Google 用量、Supabase 调用及 Netlify 配额。完成全部正式验收后才打 `v0.3.0` 标签。

## 停用与回滚

1. **暂停写入**。Settings 可关闭自动同步、保留手动功能。需要暂停整本日历时，点「暂停同步」。集群停机先在 Supabase Cron 停用准确名称的 job，观察已在途租约结束；撤权时使用 Fieldwork「断开」。切换到旧网页版本本身不会停止独立的服务端调度。
2. **应用回滚**。保留失败部署的标识和脱敏错误码，选择已验收的稳定提交，使用其兼容环境变量重新构建并从稳定分支发布。核对正式站实际服务的提交、HTTPS、登录和数据读取。
3. **数据库恢复**。先核对完成的迁移、约束、权限和事务状态。优先通过新的向前修复迁移解决问题。在隔离数据库里演练备份还原或迁移修复并比对真实记录数量；生产操作须另行确认。严禁删除或清空正式表以回滚。
4. **恢复服务**。恢复或重建令牌加密密钥须遵循密钥轮换流程；遗失时由用户重新授权。导入便携 JSON 后先核对本地日程，恢复原绑定时手动全量比对，再决定是否逐项启用同步。该文件不会触发外部批量创建或删除。
