# Scheduling Agent：11 月 24 日实施与交接

后续中文对话增量已实现，见 [无需 CSV 的 Agent](CONVERSATIONAL_AGENT.md)、[自动化验证](VERIFICATION-2026-11-24-CHAT.md) 和 [真实 GPT-4.1 Mini 联调](LIVE_AGENT_VERIFICATION-2026-11-24.md)。获准的临时密钥已完成中文查课、冲突追问和免 CSV 分房验证。下文保留较早的功能交接记录。

本轮在独立分支 `feature/agent-workbench` 完成代码、数据库迁移、管理界面及本机演示。团队原始工作目录保持原样。以下是当前已实现的行为及后续发布所需条件。

## 已完成的功能

| 功能 | 当前行为 | 演示入口 |
| --- | --- | --- |
| 课程身份与搜索 | 使用学期 + 文本 Class Number，保留前导零；支持 combined-section 别名，区分特殊主题课程；按号码、课程代码或主题检索 | Assistant → Search courses |
| 导入与改房 | 源预约号改变后，只有映射唯一才沿用原课程与 Meeting ID；歧义整批回滚 | 25Live 导入服务及数据库回归测试 |
| 课次和冲突证据 | 优先使用源文件的真实课次；支持明确停课日期；显示重叠日期、来源、源 ID、房间及时间；区分重叠、疑似重复、来源不一致 | Assistant → Review conflicts |
| 教师资料 | 保存明确偏好、所需设备、备注；关联课程；录入和更正历史安排 | Courses → Instructor preferences, room records and history |
| 房间资料与统计 | 维护容量、楼宇、位置和已确认设备；人工确认值不会被后续同步覆盖；统一 FB/Brooks 与 SN/Sitterson 名称 | Courses → Room metadata；Assistant → Room statistics |
| 排课算法 | 检查容量、教学房间类别、设备、每个实际日期和教师同时授课；使用有上限的全局搜索；返回两个策略、解释和教师结果 | Semester；Assistant → Plan courses |
| Agent 工具 | 5 个只读工具；明确任务直接调用服务器工具；可选自动 Agent 决定调用工具；回答和结果来自工具证据 | Assistant |
| 导出及手机界面 | CSV/JSON 保留课程身份、策略、未分配原因和来源；390px 手机界面可操作 | Semester / Assistant |

## 分配规则与可解释性

先满足硬约束：容量、设备、教学房间类别、实际日期占用、同一教师不能同时上两门课。已有课程只在学期和 Class Number 或其唯一可靠别名明确匹配时允许在草案中替换。未映射的日历占用继续保留。

单条请求不能改排已有多个上课模式的课程，系统会要求先确认全部模式。已有课程关联的教师会被保留；更换教师需要在课程资料中单独确认。

`balanced` 按以下顺序比较完整方案：分配课程数最多 → 最大教师不满意负担最小 → 总偏好未满足数最少 → 改房次数最少 → 空余座位最少。

`continuity` 同样首先保证可分配课程数，再优先减少改房，其后比较教师负担、偏好和座位。教师负担包含明确记录且早于目标学期的历史偏好未满足事实，以及本轮未排上或未满足偏好的课程。每门课只计一次负担。

同一历史事实按教师、学期及 Class Number 去重；缺号时按规范化课程主题。新记录重复保存会更新原事实；旧重复记录只使用最新可验证事实，冲突且无法确定先后时排除并提示。没有提供偏好的教师保持中性；系统不会从姓名、年龄、资历或历史教室猜测特权。若部门要明确实施资历优先，仍需部门确认规则并另行加入可审计政策。

搜索默认最多检查 20,000 个状态。搜索完整完成才报告在所提供约束下最优；达到上限就显示最佳已找到的有效草案及未证明最优提示。系统不能保证有限房间下每个人都得到首选教室。

## 演示步骤

1. 打开本机 `http://127.0.0.1:3016`。演示使用独立数据库、虚构资料、mock 数据源。
2. 在 Assistant 选择 Search courses，输入 `COMP211`，再展示课程学期、Class Number、来源别名和课次。
3. 选择 Review conflicts，展开一对冲突，查看双方源 ID、各自日期及重叠日期。
4. 选择 Room statistics，展示楼宇、容量区间及尚未记录的设备/位置。
5. 到 Courses 打开资料管理，录入明确的教师偏好和历史记录。把显示的教师 ID 用于课程 CSV。
6. 到 Semester 粘贴请求，比较 Balanced preferences 与 Preserve room continuity；查看教师结果和未分配原因，再导出 CSV/JSON。

CSV 使用的房间 ID 可在 Room metadata 选中房间后查看；设备、房间 ID、排除日期使用 `|` 分隔。示例和 API 细节见 [排课说明](semester-planning-assistant.md) 与 [Agent 说明](agent-backend.md)。

## 数据库升级与交付

新增迁移 `20261124000100_course_identity_and_preferences` 与 `20261124000200_record_identity_and_room_overrides`，均为增量迁移。已有历史记录不会被迁移自动删除。

在获准环境设置数据库连接，先备份，再执行 `cd web && npx prisma migrate deploy`。现有数据库不要运行 seed；seed 会重置应用资料。完整本机演示设置见 [工作台说明](agent-workbench.md)。

验证详情见 [本轮验证](VERIFICATION-2026-11-24.md)。本轮没有调用付费模型、写真实日历、推送团队分支或更新公开网站。

## 团队现状与发布待办

11 月 24 日只读核对团队 [main](https://github.com/Taeyoon-J/COMP523-TeamH/commit/f09d7468b6f2b9abf1ccc78058ab683d8c40622a)：仍为 11 月 11 日的 `f09d746`，没有比已合并基线更新的提交或 PR。[团队周报](https://tarheels.live/comp523-tk/meeting-journal/)最新可见覆盖期为 11/12–11/18，仍记录客户演示待约、源数据快照和假期日期问题。

发布前还需要：

- 将本地实现交给团队审查、集成，并据实际验收结果更新周报。
- 获取学校批准的 25Live 认证、接口及房间范围，接入和验证实时查询；当前文件是快照，覆盖仍为 unknown。
- 收集真实教师偏好、历史安排、设备、位置及房间表现观察；当前系统支持记录和统计，但不会生成不存在的事实。房间位置目前是文字记录，不是已验证的步行时间模型。
- 由部门确认分配政策，使用真实学期和假期规则验收。无精确课次的老数据仍是周循环，不能自动推断假期。
- 确认生产主机、登录、维护责任、备份恢复，以及模型使用额度；真实服务和生产写入单独验收。
- 完成课程要求的报告、交接视频和最终发布材料；课程交付清单见 [COURSE_HANDOFF.md](COURSE_HANDOFF.md)。

## 界面验证截图

以下为虚构 demo 数据的实际浏览器截图：

![桌面排课与教师结果](agent-screenshots/2026-11-24/fairness-desktop.png)

![手机房间统计](agent-screenshots/2026-11-24/rooms-mobile.png)
