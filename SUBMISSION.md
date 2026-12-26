# My Atoms — 项目交付说明（实现思路、关键取舍与完成程度）

- **在线体验地址**：https://atoms.yblhxqh.top
- **代码仓库地址**：https://github.com/AbleHou/atoms-demo

> **15 秒免配置快速体验**：打开在线地址后，点击左侧边栏 **「体验内置 Demo 沙箱（免 Key）」**，可任选两个核心场景立即体验：
> 1. **「生成并预览交互式 Web 应用（可视化成品）」**：观察 Agent 自主拆解计划 → 生成 `index.html` / `styles.css` / `app.js` 多文件应用 → 在隔离沙箱中直接交互预览、切换桌面/移动视口、查看源码、全屏运行与导出单文件 HTML；点击 **「发布应用」** 后即可上架至左上角 **「应用展示」** 广场，并生成独立访问链接（`/apps/[id]`）；
> 2. **「排查并修复 Issue #12（完整闭环）」**：体验实时任务规划、Trace 瀑布图、虚拟暂存 Diff 审查、HITL 人工审批与原子提 PR 全流程；随后输入 `/compact` 体验上下文压缩。

---

## 一、当前完成程度

### 1. 基础核心能力（已完整实现并上线验证）
- **OpenAI 兼容模型配置**：支持任意 OpenAI 协议服务（内置 OpenAI / DeepSeek / OpenRouter / Ollama / SiliconFlow / 自定义预设），支持多配置切换、一键连通性测试与 `/models` 探测、修改后关闭自动保存、服务端脱敏存储，以及推理模型思考流（`reasoning_content` / `<think>`）和 `Max Tokens` 自动模式与截断告警。
- **完整会话管理**：支持新建、搜索、置顶、重命名、删除、独立模型与仓库绑定、模式切换（`Ask 只读` / `Agent 协作`）、SQLite 持久化存储，以及流式智能贴底滚动（回看历史时不抢滚动条）。
- **智能体驱动应用生成、发布与展示**：**`workspace_publish_app` + 隔离实时预览 + 「应用展示」广场 + 独立链接 `/apps/[id]` + 报错自愈**。
- **三栏 Web IDE 工作台与主题系统**：左侧工作台/应用展示导航与会话栏、中间流式对话与执行流、右侧可折叠多功能检查器；支持**浅色 / 深色 / 跟随系统**三态无闪烁主题切换。

### 2. 延展与衍生能力（已落地 5 项核心能力）
| 延展方向 | 落地能力 | 解决的真实 Agent 痛点 |
| :--- | :--- | :--- |
| **第三方平台研发闭环** | **GitHub 纯远程 API 协作 + 虚拟暂存 Diff + 原子提 PR + HITL 审批** | 不在服务端落盘或开本地 Shell，通过虚拟暂存 Overlay 层支持多文件修改审查，并经人工审批门禁后用 Git Data API 打包为单次原子 Commit 并发起 PR |
| **可观测性与上下文工程** | **`Trace` 执行瀑布图 + Token/TTFT 监控 + Trace 导出 + `/compact` 压缩** | 实时量化每轮 LLM 首字延迟（TTFT）、工具耗时与上下文窗口占用；长对话支持安全边界上下文压缩，释放 Token 预算 |
| **自主规划与快捷交互** | **`workspace_update_plan` 实时任务清单 + 键盘交互式斜杠指令** | 复杂任务自动拆解并在对话顶部常驻进度条；支持 `/clear`、`/compact`、`/new`、`/mode`、`/repo`、`/review`、`/trace`、`/preview`、`/apps`、`/demo` 等 14 条斜杠指令 |
| **评审与演示体验衍生** | **零 Key 内置 Demo 沙箱** | 并非静态 Mock UI，而是真实复用工具链、SQLite 虚拟暂存层、Diff 渲染、HITL 审批与 Trace 遥测，降低体验门槛并可随时切换真实模型实测 |

### 3. 工程化与部署交付
- **自动化测试**：Vitest 零外部依赖核心单测套件（`pnpm test`，5 组 15 条用例，覆盖虚拟暂存 Overlay/Patch 边界、多文件 Web 应用打包器、斜杠指令解析、Token 遥测与仿真仓库）。
- **生产部署与 CI/CD**：Next.js `standalone` + 多阶段 Docker 构建 + Nginx HTTPS 反向代理（含 SSE 专属路由关闭缓冲与长超时配置）+ GitHub Actions 自动测试、构建并双 Tag（`vX.Y.Z` + `latest`）推送至 GHCR。

---

## 二、实现思路与关键架构取舍

### 1. 为什么选用 Next.js App Router + SQLite + 自研轻量 ReAct 执行器？
- **取舍**：放弃拆分成多服务 + 外部数据库 + 重型 Agent 框架（如 LangChain），选择 Next.js 全栈 + SQLite（WAL 模式 + Drizzle ORM）+ 基于官方 `openai` SDK 自研轻量 Agent Loop。
- **原因**：
  1. 对 Demo 而言，单进程单文件持久化极大降低部署和评审成本；
  2. 自研 SSE 执行循环能精细掌控 **流式 `reasoning_content` / `<think>` 解析、分步 TTFT/Token 埋点、Abort 中断恢复，以及高风险工具调用的暂停/审批恢复（HITL）**，并兼容各类 OpenAI 协议网关的细微差异（如 `stream_options` 不支持时自动降级）。

### 2. 纯 GitHub API 远程模式为什么必须引入「虚拟暂存层」？
- **痛点**：纯远程 API 模式下，若 Agent 每改一个文件就直接调用 GitHub Contents API，会产生大量零碎 commit、触发限流，且用户无法在写入前审查完整改动。
- **方案**：在本地 SQLite 建立会话级 `staged_changes` 虚拟暂存表：
  - `github_read_file` 自动做 **Overlay 叠加读取**（优先返回当前会话已暂存版本），保证 Agent 连续修改同一文件时读到的永远是最新状态；
  - `workspace_patch_file` 强制校验匹配片段唯一性，避免误替换；
  - 用户在右侧 `Changes` 面板审查 Unified Diff 后，通过 **GitHub Git Data API（Blob → Tree → Commit → Ref）** 将多文件改动一次性打包为单个原子 Commit 并创建 PR。

### 3. 高风险写操作为什么设计成「可切换的 HITL 审批门禁」？
- **取舍**：将工具按风险显式划分为三层：`read`（只读探索）、`stage`（仅影响本地虚拟暂存区）、`write`（修改远端 GitHub 仓库/评论）。
- **方案**：`read` 与 `stage` 自动执行保持流畅；`write` 默认在服务端持久化挂起为 `awaiting_approval` 状态并推送审批卡片，用户批准后执行并无缝续跑下一轮 ReAct，拒绝时将修改意见注入 `role: "tool"` 结果让 Agent 调整方案（顶栏亦支持按会话切换自动批准）。

### 4. `/compact` 上下文压缩为何要强调「安全切分边界」？
- **工程细节**：OpenAI 协议要求 `role: "tool"` 消息必须紧跟对应的 `assistant.tool_calls` 消息，若简单按“保留最后 N 条消息”截断，极易拆断工具调用对引发上游 400 报错。
- **方案**：压缩接口严格沿 `user` 轮次边界切分，将早期对话压缩为结构化 `Context Checkpoint` 并记录节省的 Token 估算，保证压缩后对话历史始终协议合法。

### 5. 为什么在连接器设计上抽象 `Connector Registry` 并预留扩展位？
- 将外部平台封装为统一 `Connector` 接口（鉴权测试 + 动态暴露 OpenAI Function Calling 工具），首期深度落地 GitHub，同时保持核心 Agent Loop 与具体平台解耦；后续扩展 Linear / Notion / 通用远程 MCP Server 只需注册新的 Connector 实现即可接入同一套审批与 Trace 管道。

### 6. 应用预览与「应用展示」的运行环境是如何维护的？
- **取舍**：不在轻量云服务器上为每个生成应用拉起 Node/Docker 子进程，而是采用 **「多文件动态内联 + 浏览器端零构建隔离沙箱（Client-side Sandboxed Runtime）」**。
- **实现机制**：
  1. Agent 通过 `workspace_publish_app` 生成自包含的多文件前端源码（`index.html`、`styles.css`、`app.js`），按版本持久化在 `app_artifacts`；点击「发布应用」后将不可变快照写入 `published_apps`，支撑左上角「应用展示」广场实时缩略图与 `/apps/[id]` 独立访问页；
  2. 预览与独立页渲染时动态内联 CSS/JS，放入 **不带 `allow-same-origin` 的 `<iframe sandbox="allow-scripts allow-forms allow-modals allow-popups">`** 中，在用户浏览器独立不透明源内执行——实现**零服务端算力开销、毫秒级热预览、无 RCE/XSS 越权风险**，同时在预览态注入 `window.onerror` 捕获桥支持一键回调 Agent 修复运行时报错。
- **与 GitHub 仓库的协作关系**：
  - 若目标是在平台内直接预览与发布，Agent 产出纯静态前端应用，并可按需通过 `workspace_write_file` 同步提交到已初始化的 GitHub 仓库（可直接开启 GitHub Pages）；
  - 若目标是在 GitHub 仓库中构建完整工程脚手架（如 Next.js / FastAPI），Agent 同样可生成全套工程代码并提 PR（注：GitHub 彻底 0 Commit 的空仓库无 `main` 分支引用，建议建仓时勾选初始化 README 以直接启用分支与 PR 流程）。

---

## 三、已知边界与后续演进方向

因定位为单人笔试 Demo，以下能力做了有意识的范围收敛，后续可按需平滑演进：
1. **多租户与鉴权隔离**：当前无用户体系、单实例共享 SQLite（密钥已做服务端隔离与接口脱敏）；生产化可接入 OAuth + 用户维度隔离与 KMS 加密。
2. **动态 MCP Server 接入**：当前连接器抽象已就绪，下一步可将预留扩展位升级为通用 Streamable HTTP/SSE MCP 客户端，实现工具热发现。
3. **两级应用运行时与代码执行沙箱演进**：
   - **第一级（前端框架编译型，如 React / Vite / Tailwind）**：在浏览器侧引入 **Sandpack / esbuild-wasm** 或 **WebContainers**，仍在客户端完成依赖安装与打包热更新，延续零服务端算力成本与高安全性；
   - **第二级（全栈应用与真实终端验证）**：服务端对接按会话隔离的 **MicroVM / 容器沙箱**（如 **E2B / Firecracker / 无特权独立网络容器**），分配临时预览子域名、资源配额与空闲自动休眠回收，打通「改代码 → 跑测试 → 修报错 → 全栈预览 → 提 PR」闭环。
