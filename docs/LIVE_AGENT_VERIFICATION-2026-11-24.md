# 真实中文 Agent 联调 — 2026-11-24

已通过 OpenRouter 连接 `openai/gpt-4.1-mini`，在 Chrome 的同一段中文对话中完成查询、冲突追问和数据库课程分房。模型实际选择并调用服务器工具；课程事实、冲突证据与分房结果仍来自数据库和确定性算法。

## 授权与费用

账户所有者明确批准创建专用测试密钥并完成不超过 $1 的真实联调。密钥总限额 $1，不自动重置；保存在 macOS Keychain 的 `COMP523 OpenRouter` service、`comp523-agent` account。密钥内容没有写入项目、日志或文档。

三项场景完成后的 OpenRouter 只读额度检查报告：累计使用 **$0.0042368**，剩余 **$0.9957632**。这包含首次失败响应和一次排查请求。到期时间为 `2026-11-26T02:53:59.999Z`，即美东时间 **11 月 25 日 21:53:59**。这是临时本机测试凭据；到期后需另行配置有效且获准的凭据。

## 实际浏览器结果

| 中文请求 | 实际结果 |
| --- | --- |
| 查 2026 年秋季 COMP 211 的时间、房间、人数及来源 | 返回 `2026FA COMP211.001`、70 人、FB009、周一/三/五 10:10–11:00、25Live 周循环来源；Class Number 未登记时明确显示缺失 |
| 连续追问同学期 COMP 110 的 conflict | 沿用 2026FA；展示 25Live `R-1001` 与 Google Calendar `gcal-colloquium`，SN014，09:05–09:55 与 09:00–10:00，实际重叠日 2026-10-05 |
| 给 2027 春季两门 Fictional Agent Seminar 按偏好和历史分房，不用 CSV | 模型调用 `list_terms`、`search_courses`、`preview_stored_courses`；2/2 分配，A → FB009，B → FB008；A 有一次历史偏好未满足，本次获得首选；44 个搜索状态，当前约束下搜索完整完成 |

三个请求均未提交 CSV。页面显示真实模型名称、响应状态、工具活动和权威结果。分房只生成可解释草案，没有预订教室或写入真实日历。

所有课程和教师例子来自独立本机 demo 数据库，不代表真实大学课程或教师安排。Google/25Live 为本机演示数据源，实时 25Live 接口和生产数据权限仍需单独接入。

## 修复及复现

真实 OpenRouter 非流式工具调用带有 `index: 0`，原严格 schema 因此拒绝有效响应。适配器现在仅接受范围受限的可选整数 `index`，在进入执行器前去除；工具名称、参数和其他未知字段的检查保持严格。新增回归测试使用该真实响应形状。

`web/scripts/seed-agent-example.ts` 可重复准备两门明确标注的虚构课程（2027SP，Class Number `01111`、`02222`），读取或创建对应虚构教师的偏好及示例历史。它只接受显式的 loopback PostgreSQL `_demo` 数据库 URL，拒绝碰撞身份；事务执行，不重置数据库，不改真实来源资料。本次复用了已有虚构教师与历史，仅新增两门课程及课次；前后快照确认其他记录不变，重复执行未增加重复课程。

在已有并完成迁移的独立 demo 数据库中，设置 `COMP523_DEMO_DATABASE_URL` 后：

```sh
cd web
npx tsx scripts/seed-agent-example.ts
```

真实模型启动需设置上述 demo URL、`OPENROUTER_MODEL=openai/gpt-4.1-mini`、`COMP523_AGENT_BUDGET_USD=1`，并在环境变量或 Keychain 中配置获准凭据，然后执行 `npm run dev:agent -- --port 3016`。启动入口先只读核对专用 key 额度。完整配置见 [中文 Agent 指南](CONVERSATIONAL_AGENT.md)。

## 检查

- Vitest：385 项通过；2 项 opt-in 数据库测试默认跳过。此前受控模型与真实数据库联调、26 项 Chromium 回归另见 [自动化记录](VERIFICATION-2026-11-24-CHAT.md)。
- ESLint 通过。
- 真实模型：以上三项 Chrome 场景通过，分别检查事实、上下文和工具调用。
- 最终生产构建及 TypeScript 通过；构建期间关闭模型调用。`git diff --check` 通过。

代码保留在本地 `feature/agent-workbench`，未推送团队仓库或发布生产站点。
