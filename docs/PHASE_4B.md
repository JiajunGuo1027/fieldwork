# Phase 4B · Google Calendar 双向同步

## 当前验收状态

开发基线为 `e0f39e4`，开发分支为 `codex/phase-4b`。本地应用只接受 `fieldwork-qa` 及已登记的回环回调，正式分支为 `production`（`59bb69d`）。本报告随 QA 验证更新。

## Google 授权与写入目标

只读连接继续请求 Calendar 列表和事件的两项只读权限。只有选择「授权专属日历同步」才会加上 `https://www.googleapis.com/auth/calendar.app.created`。这项权限允许应用创建辅助日历，并查看、创建、修改和删除应用创建的日历内的活动。Google 的授权范围可涵盖同一应用创建的多个日历。Fieldwork 另需按已验证的 Fieldwork 用户、Google 账户及已确认的单个日历 ID 限制写入。由用户在 Google 网页中手工建立的 4A 日历继续用作只读样本。[Google 作用域定义](https://developers.google.com/workspace/calendar/api/auth) · [创建辅助日历](https://developers.google.com/workspace/calendar/api/v3/reference/calendars/insert)

所有者已确认在 QA 项目的 Data Access 中保存了新增范围。应用把所选授权模式写入加密的 OAuth state，回调验证完整授权集，换发时沿用原授权模式。PKCE、一次性浏览器绑定和令牌加密继续沿用 4A 实现。Google OAuth 同意与确认创建目标日历是两个独立步骤。

本机标准 Next 构建提供了两个授权入口。类型检查和构建通过，本地测试 42/42 通过。独立浏览器回归 4 项通过，1 项依赖可选本机 Auth 栈的用例跳过。通过真实 Supabase QA 双账户复核了私有存储访问隔离。QA B 在独立 Chrome 会话触发新入口，验证了 Google 授权目标、三项精确权限、S256 和回调地址。该次浏览器测试在发往 Google 前拦截请求。37 个客户端静态文件均未匹配检查的三项服务器私密值。

## 映射与冲突的设计约定

每个源事件用账户、专属日历 ID 和 Google event ID 定位。重复实例还保留系列 ID 和原开始时间。Fieldwork 用独立的时间块 ID 关联科研任务。同步载荷只应包含日历需要的标题、时间、重复规则、地点与日程描述。任务笔记、文献、优先级、截止日和实际耗时属于本地工作区。

对已同步的字段与双方当前值作三方比较。分别修改的字段可合并，时间范围作为一组处理。同字段竞争、删除与修改并发以及系列结构变化可能影响的单次例外需要用户裁决。Google 更新和删除使用 ETag 条件写入。增量游标仅在相应变更持久保存后推进，失效游标触发重新获取基线。[Google 条件请求](https://developers.google.com/workspace/calendar/api/guides/version-resources) · [增量同步](https://developers.google.com/workspace/calendar/api/guides/sync)

## 从 4A 延续的事项

- Google External / Testing 对这组范围签发的刷新令牌通常在七天后到期。过期后需要本人重新同意。长期授权配置保留至 4C。[Google 令牌期限说明](https://developers.google.com/identity/protocols/oauth2#expiration)
- 4A 在 Windows 临时目录留下了一份隔离构建副本。依赖目录的连接已移除，递归清理被运行环境拦截。该副本不参与本期构建。
