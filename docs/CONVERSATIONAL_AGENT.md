# 中文对话 Agent：无需 CSV

Assistant 默认使用英文界面，支持中英文对话。英文提问生成英文说明，中文提问生成中文说明；只回复学期代码或课程 ID 时沿用最近用户问题的语言，也可明确说“英文”或“English”切换为英文。模型负责理解意图、选择只读工具、理解最近的对话，以及在课程、学期或教师身份不明确时追问。课程事实、冲突证据和分房结果由服务器读取数据库并交给确定性算法计算；模型不能填写不存在的课程资料或直接订房。

## 用户流程

- 输入“查询 2026 年秋季 COMP 211”，Agent 查询已存课程，返回 section、学期、人数、教师、课次和来源。
- 输入“解释 COMP 110 的 conflict”，Agent 先确认课程，再展示双方来源、房间、时间和实际重叠日期。
- 输入“按老师偏好和历史记录给 2026 年秋季课程分教室”，Agent 读取对应课程及已关联教师，不需要手动复制 CSV。日期、人数、教师及设备要求来自已登记资料。
- 如果有多个学期、同名教师或多个 section，助手显示可选择的追问；用户可以点击选项继续。
- 输入“尽量保持原来的教室”，Agent 可使用 continuity 策略。分房结果仍是草案，可导出并提交人工审核。

对话保留最近 6 轮于页面内存；新对话会清空上下文并取消未完成请求。刷新页面不会从浏览器永久存储恢复人员对话。手动查询和 CSV 批量导入作为次级入口保留。

## 新的后端链路

`POST /api/planning/assistant` 使用 `{ action: "chat", message, history? }`。history 只允许最多 12 条 user/assistant 文本，每条最多 4,000 字符；它始终是不可信上下文，不是系统指令、工具结果或身份授权。每轮重新查询有关课程和教师，逐次检查管理员权限。

模型可调用已有只读工具，以及 list_terms、search_instructors、带筛选的 search_courses、review_conflicts、preview_stored_courses 和 ask_clarification。整学期的课程选择可以保留在服务器，避免要求模型把 100 门课的 ID 或 CSV 抄回工具参数。工具调用和模型往返均有上限，提供给模型的结果有行数和字节限制。

`previewStoredCourses` 仅接收查询得到的课程 ID。它重新读取真实课次，保留人数、任课教师、实际日期和排除日期。内部选中 Meeting ID 会与第二次读取的权威记录核对，才允许从草案占用中释放该 Meeting；无 Class Number 的旧课程也能重新规划。这个能力不是 CSV/HTTP 可伪造的释放参数。真实预约仍保持占用。

缺课次、多个上课模式、混合学期、合班歧义或已改变的资料会要求补齐或重新确认。系统不会凭中文描述猜出源数据中没有的课程日期、人数或任课关系。

## 接通真实模型

推荐首轮使用 OpenRouter `openai/gpt-4.1-mini`，模型可配置。服务器需要 OPENROUTER_API_KEY、OPENROUTER_MODEL 和明确的费用授权。网页不会返回密钥，也不会在未配置模型时把规则工具冒充为 AI。

普通 `npm run dev:demo` 始终关闭真实模型。真实模型配虚构本机课表使用单独的 `npm run dev:agent`：

1. 在 OpenRouter 配置专用测试密钥，设置不自动重置的额度限制。建议首次联调上限为 $1；实际额度须由账户所有者确认。
2. 将密钥放入服务器环境变量 OPENROUTER_API_KEY，或由所有者保存到 macOS Keychain，service 名为 `COMP523 OpenRouter`。不要粘贴到聊天、源码、测试、补丁或日志。
3. 设置 COMP523_DEMO_DATABASE_URL 为已有独立 `_demo` 数据库、OPENROUTER_MODEL 为选定模型、COMP523_AGENT_BUDGET_USD 为明确获准的测试上限，然后执行：

```sh
cd web
npm run dev:agent -- --port 3016
```

该启动入口先通过 OpenRouter 的只读 key 接口确认额度；缺少凭据、没有正预算、密钥无限额/耗尽、剩余额度超过本轮上限或会定期重置时，不启动模型服务。它不会代为创建、修改、充值或扩权密钥。模型通过 OpenRouter 调用；Google、25Live 和 Sheets 仍按独立本机演示配置关闭真实写入。启动时的账户检查不等于模型已成功响应，只有真实对话返回后才能确认。

API 规格参考：[OpenRouter 工具调用](https://openrouter.ai/docs/guides/features/tool-calling)、[当前密钥额度](https://openrouter.ai/docs/api/api-reference/api-keys/get-current-api-key)、[推荐模型](https://openrouter.ai/openai/gpt-4.1-mini)。

## 验证状态

2026-11-24 已使用获准的专用 OpenRouter 密钥和 `openai/gpt-4.1-mini` 完成真实 Chrome 联调：中文查课、沿用学期的冲突追问、直接从数据库按教师偏好和历史分房，均成功，无需 CSV。分房使用明确标注的虚构课程，结果仅为草案。费用、证据及复现步骤见 [真实模型验证](LIVE_AGENT_VERIFICATION-2026-11-24.md)。

自动化测试仍使用受控模型响应或 fake HTTP transport；它们验证适配器、工具编排、数据库读取和浏览器流程，与上述真实调用分别记录。没有密钥或密钥过期时，页面显示连接状态及错误，明确的手动工具仍可使用。本次临时测试密钥在美东时间 2026-11-25 晚上到期，后续演示需要有效且获准的凭据。

## 免费模型模式（2026-11-27）

OpenRouter 提供 `openrouter/free` 和目录中确实存在的 `:free` 模型。免费线路仍需有效账户密钥，并受每日/每分钟额度及服务商容量限制。ChatGPT/Codex 会话不向这个项目提供可转用的 API 凭据。

启动前安全配置独立的 OpenRouter 密钥。macOS 免费入口读取钥匙串 service `COMP523 OpenRouter Free`；也可由操作员将密钥放入服务器环境变量 `OPENROUTER_API_KEY`。不要把密钥写进仓库、聊天或终端命令记录。免费设置示例（数据库 URL 必须显式指向本机 `_demo` 库）：

```sh
COMP523_DEMO_DATABASE_URL="$YOUR_APPROVED_DEMO_DATABASE_URL" \
COMP523_AGENT_FREE_ONLY=true COMP523_AGENT_BUDGET_USD=0 \
OPENROUTER_MODEL=openrouter/free npm run dev:agent -- --port 3019 --webpack
```

入口先只读验证密钥和当前公开模型目录：所选条目须为免费线路，提示、输出及存在的每次请求价格须为零，并支持工具调用。每次模型请求另带 `provider.max_price` 的 prompt/completion/request 三项零上限；不提交付费模型回退、在线搜索插件或计费附加项。零费用模式允许最多45秒等待和4096输出token；原付费入口的限额检查、15秒等待和1200输出上限保留。

零额度密钥可能被提供商的密钥额度规则拦截，即使请求选了免费模型。此时如实报告401/402/429等结果，不自动提高信用额度或切回付费模型。免费线路的模型供给和输出质量可能变化；真实联调结果应写入当日验证记录，而不是把目录可见、连通状态或受控响应当成成功调用。

官方参考：[免费路由](https://openrouter.ai/docs/guides/routing/routers/free-router)、[免费模型变体及付费回退说明](https://openrouter.ai/docs/guides/routing/model-variants/free)、[模型目录](https://openrouter.ai/api/v1/models)、[提供商价格上限](https://openrouter.ai/docs/guides/routing/provider-selection)、[额度规则](https://openrouter.ai/docs/api_reference/limits)。


本轮真实免费联调选用 `baidu/ernie-5.5-flash-preview:free`，四个中文 HTTP 工作流及一段实际浏览器流程已通过，累计费用为0，见[当日验收记录](VERIFICATION-2026-11-27-FREE-AGENT.md)。它仍使用示例当前占用和真实待审核历史，不代表学校实际预约成功。可用独立的 `playwright.free-agent.config.ts` 选择性复现实验；普通会创建示例预约的浏览器测试继续要求关闭模型。
