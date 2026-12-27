# My Atoms — 项目交付说明（实现思路、关键取舍与完成程度）

- **在线体验地址**：https://atoms.yblhxqh.top
- **代码仓库地址**：https://github.com/AbleHou/atoms-demo

> **开箱即用复测指引（已预置真实限额模型 + 逐任务后端 Docker 隔离沙箱）**：
> 1. **真实生成（任意自定义需求）**：打开在线地址无需任何配置，直接输入任意需求（如「帮我开发一个贪吃蛇小游戏」或「开发一个带后端数据持久化的待办应用」），系统将调用真实预置大模型生成多文件代码、在当前会话专属的 **后端 Docker 隔离容器** 中执行 `node --check` 校验并启动服务，右侧 `Preview` 直接渲染后端反向代理地址（`/api/sandbox/<sessionId>/proxy/`），切换 **「日志」** Tab 可直接查验真实容器 ID、隔离参数、启动命令与退出码；
> 2. **数据恢复**：在生成的带后端存储应用中添加数据后刷新页面，或重启主服务，会话历史、版本快照、沙箱运行日志与持久化数据均可完整恢复；
> 3. **回退续改**：继续提出二轮修改生成 `v2` 后，在 `Preview` 顶部版本下拉框切回 `v1` 并点击 **「回退至 v1 并续改」**，系统将后端容器工作区回滚到 `v1` 重启生效，并注入回退上下文，随后可直接基于 `v1` 继续提出新需求迭代出 `v3`；
> 4. **故障后恢复**：点击 `Preview` 沙箱状态栏的 **「故障恢复演练」**（或在宿主机直接 `docker rm -f my-atoms-sbx-...`），系统会记录 `SIGKILL (137)` 故障日志并自动从 SQLite 快照重建全新隔离容器、拉起服务并递增恢复计数，可在「日志」Tab 与 `Trace` JSON 中完整查验。

---

## 一、当前完成程度

### 1. 基础核心能力（已完整实现并上线验证）
- **开箱即用真实模型 + OpenAI 兼容多模型配置**：支持服务端 `.env` 预置临时限额模型（`DEFAULT_MODEL_*`，零配置直连真实生成），同时支持界面配置任意 OpenAI 协议服务（内置 OpenAI / DeepSeek / OpenRouter / Ollama / SiliconFlow / 自定义预设）、连通性测试、自动保存、密钥服务端脱敏、推理思考流（`reasoning_content` / `<think>`）、`Max Tokens` 自动模式与单轮最大工具步数（默认 50 步可调）。
- **逐任务后端隔离沙箱运行时（Per-Task Isolated Backend Sandbox）**：
  - 生产环境通过最小权限 `docker-socket-proxy` 调用 Docker Engine API，为每个会话按需创建独立隔离容器 `my-atoms-sbx-<sessionId>`（`node:22-alpine`、非 root `1000:1000`、`256MB` 内存、`0.5 CPU`、`pids=64`、`cap-drop=ALL`、`no-new-privileges`、接入 `internal: true` 断外网隔离网络 `atoms-sandbox-net`）；
  - Agent 具备 `workspace_publish_app`（写文件 → 容器内 `node --check` 语法校验 → 启动后端 HTTP 服务 → 健康检查）、`sandbox_exec`（容器内执行命令/单测）与 `workspace_read_latest_app`（按当前激活版本回读源码，兼容版本回退）；
  - 通过 `/api/sandbox/[sessionId]/proxy/[[...path]]` 反向代理直连任务容器，所有容器创建、文件写入、命令执行、版本回退与故障恢复均写入 SQLite `sandbox_runs` 审计表供可验证查验。
- **应用预览、发布与「应用展示」广场**：支持实时后端代理预览、多版本历史切换与 **回退续改**、桌面/移动视口、多文件源码查看、全屏运行、运行时报错自愈、一键 **「发布应用」** 上架至左上角 **「应用展示」** 广场（含实时缩略图与 `/apps/[id]` 独立分享页）。
- **完整会话管理与双主题工作台**：支持新建、搜索、置顶、重命名、删除（同步回收对应沙箱容器）、`Ask / Agent` 模式切换、智能贴底滚动、浅色/深色/跟随系统三态无闪烁主题。

### 2. 延展与衍生能力
| 延展方向 | 落地能力 | 解决的真实 Agent 痛点 |
| :--- | :--- | :--- |
| **故障自愈与版本回退续改** | **代理层自动故障重建 + 一键故障恢复演练 + 版本回退上下文接续** | 容器意外被杀、崩溃或主服务重启后，代理请求或健康检查自动从 SQLite 快照重建新容器并留存 `fault_recovery` 审计日志；回退历史版本时同步重启容器并写入上下文交接记录，避免 Agent 续改错版本 |
| **第三方平台研发闭环** | **GitHub 纯远程 API 协作 + 虚拟暂存 Diff + 原子提 PR + HITL 审批** | 通过会话级虚拟暂存 Overlay 层支持多文件 Diff 审查，经人工审批门禁后用 Git Data API 打包为单次原子 Commit 并发起 PR |
| **可观测性与上下文工程** | **`Trace` 执行瀑布图 + 沙箱审计汇总 + JSON 导出 + `/compact` 压缩** | 实时量化 LLM 首字延迟（TTFT）、Token 预算、工具耗时与后端沙箱运行记录；长对话支持沿 `user` 安全边界压缩上下文 |
| **自主规划与斜杠指令** | **`workspace_update_plan` 实时任务清单 + 14 条键盘交互式斜杠指令** | 复杂任务自动拆解并常驻进度条；支持 `/clear`、`/compact`、`/new`、`/mode`、`/repo`、`/preview`、`/apps`、`/trace` 等快捷指令 |

### 3. 工程化与部署交付
- **自动化测试**：Vitest 核心单测与沙箱集成测试套件（`pnpm test`，6 组 17 条用例，覆盖 **逐任务后端沙箱部署、真实 HTTP 数据持久化、版本回退续改、SIGKILL 故障自动恢复**、POSIX tar 打包、虚拟暂存 Overlay/Patch、斜杠指令与遥测估算）。
- **生产部署与 CI/CD**：Next.js `standalone` + 多阶段 Docker 构建 + `docker-socket-proxy` 最小权限边车 + `atoms-sandbox-net` 断外网隔离网络 + Nginx HTTPS/SSE 反向代理 + GitHub Actions 自动测试与双 Tag 推送 GHCR。

---

## 二、实现思路与关键架构取舍

### 1. 逐任务后端沙箱为何采用「Docker Engine REST API + `docker-socket-proxy` + `internal` 隔离网」？
- **安全与权限取舍**：主服务 `atoms` 保持非 root 用户运行，不直接裸挂 `/var/run/docker.sock` 给 root，而是通过只开放 `CONTAINERS / EXEC / IMAGES / NETWORKS` 的只读代理边车通信；每个任务容器仅挂载至 `internal: true` 的 `atoms-sandbox-net`（彻底断外网），无法访问宿主机或互联网，同时通过 `PUT /containers/{id}/archive` 按任务写入独立文件系统，杜绝跨任务文件串扰。
- **跨平台开发体验**：自动探测 Docker Engine，云端 Linux 环境启用真实 Docker 容器硬隔离，本地无 Docker 开发环境（如 macOS）平滑降级为逐任务隔离目录与脱敏环境变量子进程，同一套业务逻辑与审计接口无缝复用。

### 2. 数据持久化、版本回退与故障恢复如何协同工作？
- 每次 `workspace_publish_app` 都会在 SQLite `app_artifacts` 中生成不可变版本快照（`v1`/`v2`…），同时将应用运行期数据目录 `./data` 与代码文件分离（部署与回退时仅清理代码文件、保留 `./data`）；
- 当容器崩溃或主服务重启时，[manager.ts](file:///Users/able/github/atoms-demo/src/lib/sandbox/manager.ts) 与代理路由 `/api/sandbox/[sessionId]/proxy/` 自动检测失活状态，从 SQLite 激活版本快照重建隔离容器并拉起服务，写入 `fault_recovery` 审计记录；同时主服务启动时自动将因崩溃滞留的 `streaming` 消息恢复为可续跑状态。

### 3. 纯 GitHub API 远程模式下的「虚拟暂存层 + HITL 审批门禁」
- 将工具按风险划分为 `read` / `stage` / `write` 三层；代码编辑先写入会话级 `staged_changes`（读取时自动 Overlay 叠加），用户审查 Unified Diff 并在审批卡片放行后，通过 Git Data API 原子化打包为单个 Commit 并发起 PR。

### 4. `/compact` 上下文压缩为何强调「安全切分边界」？
- 严格沿 `user` 轮次边界切分历史记录，确保永不拆断 `assistant.tool_calls ↔ role: "tool"` 配对引发 OpenAI 协议 400 报错，将早期对话浓缩为高密度 `Context Checkpoint`。

---

## 三、已知边界与后续演进方向

1. **多租户鉴权与配额**：当前定位无用户体系评测环境，生产化可接入用户鉴权、容器并发上限与空闲 TTL 自动休眠清理（GC）。
2. **重型构建与包安装**：当前任务容器处于断外网隔离网络，内置 Node 22 原生零依赖全栈运行时；若需支持 `npm install` 任意第三方包，可在构建阶段引入独立受控代理/离线镜像缓存或升级至 Firecracker / E2B MicroVM 沙箱。
3. **动态 MCP 生态**：`Connector Registry` 已完成抽象解耦，后续可平滑扩展 Streamable HTTP / SSE 远程 MCP Server 动态工具发现。
