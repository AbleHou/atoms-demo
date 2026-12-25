# My Atoms — Web AI Agent Workbench

**My Atoms** 是一个面向软件研发场景的 **Web 版 AI Agent 工作台**。项目基于 **Next.js (App Router) + TypeScript + Tailwind CSS + SQLite (Drizzle ORM)** 全栈一体化构建，Demo 版无用户体系，开箱即用。

它聚焦于展示生产级 Agent Harness 的核心设计：**OpenAI 兼容多模型调度、纯 GitHub API 远程代码协作、虚拟暂存 Diff 审查、Git Data API 原子化提交 PR、高风险写入人工审批（HITL）、实时任务规划、全链路 Trace 瀑布图可观测性与安全上下文压缩**。

---

## 本地启动

```bash
pnpm install
pnpm dev
```

打开 [http://localhost:3000](http://localhost:3000)。

## 15 秒快速体验（无需任何 API Key / GitHub PAT）

点击左侧边栏 **「体验内置 Demo 沙箱（免 Key）」**（或在输入框输入 `/demo`）：
1. 系统自动挂载内置 TypeScript 仿真仓库 `my-atoms-demo/task-queue-engine`；
2. 点击 **「排查并修复 Issue #12（完整闭环）」**；
3. 观察完整 Agent 闭环：
   - 对话顶部实时弹出 **自主任务规划清单** 并逐步打勾；
   - 右侧首次对话自动切至 **Trace** 面板，实时渲染 LLM 步进耗时、TTFT 首字延迟与 Token 瀑布图；
   - Agent 读取源码并将 3 个文件的修复 Patch 写入本地 **虚拟暂存区**，点击右侧 **Changes** 可逐行审查 Unified Diff；
   - Agent 准备建分支提 PR 时自动暂停并弹出 **HITL 人工审批卡片**，批准后通过原子提交逻辑完成分支与 PR 创建；
   - 输入 `/compact` 即可体验上下文压缩并查看节省的 Token 数量。

---

## 核心特性一览

| 维度 | 核心能力 |
| :--- | :--- |
| **多模型服务配置** | 支持任意 OpenAI 兼容协议端点（内置 OpenAI / DeepSeek / OpenRouter / Ollama / SiliconFlow / 自定义预设），支持一键连通性测试、自动探测 `/models`、自动保存、流式思考过程展示（兼容 `reasoning_content` 与 `<think>`）及 Max Tokens 自动模式与截断告警 |
| **会话管理与斜杠指令** | 新建、搜索、置顶、重命名、删除、独立切换模型与绑定仓库；支持 `/clear`、`/compact`、`/new`、`/mode`、`/repo`、`/model`、`/files`、`/changes`、`/issues`、`/review`、`/trace`、`/demo`、`/help` 键盘交互式斜杠指令 |
| **纯 GitHub API 远程协作** | 无需本地 Clone 或执行 Shell 命令，通过 Octokit 直接探索远程目录树、代码全文检索、阅读与评论 Issues/PRs，支持 GitHub.com 与 GitHub Enterprise Base URL |
| **虚拟暂存层 + 原子提 PR** | 代码编辑先落本地 SQLite 虚拟暂存层（支持 Overlay 叠加读取与精确 Patch 替换），用户可在 `Changes` 面板审查红绿 Unified Diff、单文件撤销或一键手动提交；提交时使用 **GitHub Git Data API（Blob → Tree → Commit → Ref）** 将多文件打包为单次原子 Commit 并创建 Pull Request |
| **自主规划与 HITL 审批** | 内置 `workspace_update_plan` 工具驱动顶部常驻任务清单；远程写操作（提交 PR / 发表评论）默认触发人工审批门禁（支持批准、附反馈拒绝，或按会话切换自动批准） |
| **Agent 可观测性与上下文工程** | 全链路记录 LLM 耗时、TTFT、Token 用量与工具调用状态，提供 **Trace 执行瀑布图**、128k 上下文预算条、**Trace JSON 导出** 以及安全边界切分的 **`/compact` 上下文压缩** |

---

## 系统架构

```mermaid
flowchart TB
    subgraph Client["Web IDE 三栏工作台 (React 19 + Tailwind CSS)"]
        Sidebar["左侧边栏：会话管理 / 模型配置 / 连接器 / Demo 沙箱"]
        Chat["中间主舞台：常驻任务清单 / 流式思考与对话 / 工具卡片 / HITL 审批 / 斜杠指令"]
        Inspector["右侧检查器：Files 文件树 / Changes Diff / Issues & PRs / Trace 瀑布图"]
    end

    subgraph Server["Agent Runtime & BFF (Next.js App Router)"]
        AgentLoop["ReAct SSE 执行引擎 (流式解析 + 遥测埋点 + HITL 暂停恢复)"]
        Compactor["上下文压缩器 (/compact 安全边界摘要)"]
        Registry["可扩展连接器注册中心 (Connector Registry)"]
        GitHubConn["GitHub Connector (Octokit + Git Data 原子提交)"]
        VirtualFS["虚拟暂存 Overlay 层 (读取叠加 + Patch/Diff 管理)"]
        DemoSim["零 Key 演示沙箱引擎 (仿真仓库 + 真实工具链复用)"]
    end

    subgraph Storage["本地持久化"]
        SQLite["SQLite (Drizzle ORM, WAL): model_configs / integrations / sessions / messages / staged_changes"]
    end

    Client <-->|"REST / SSE"| Server
    AgentLoop --> Registry
    Registry --> GitHubConn
    AgentLoop <--> VirtualFS
    AgentLoop <--> DemoSim
    AgentLoop <--> SQLite
    Compactor <--> SQLite
    VirtualFS <--> SQLite
```

### ReAct 执行与 HITL 审批时序

```mermaid
sequenceDiagram
    participant U as 用户工作台
    participant API as Agent SSE API
    participant LLM as OpenAI 兼容模型
    participant VFS as 虚拟暂存层 / GitHub API

    U->>API: POST /api/sessions/:id/chat
    loop ReAct Loop (maxSteps = 12)
        API->>LLM: chat.completions.create(stream=true, include_usage=true)
        LLM-->>API: reasoning_delta / text_delta / tool_calls / usage
        API-->>U: SSE 实时推送正文、任务计划与 Trace 指标
        alt 风险等级 read 或 stage
            API->>VFS: 自动执行读取 / 写入虚拟暂存区 / 更新任务清单
            VFS-->>API: 返回工具结果与执行耗时
        else 风险等级 write 且未开启自动批准
            API-->>U: 推送 approval_required 并持久化挂起状态
            U->>API: POST /api/sessions/:id/approve (批准 / 附反馈拒绝)
            API->>VFS: 批准则通过 Git Data API 原子提交并创建 PR
        end
    end
    API-->>U: SSE done
```

---

## 关键架构取舍（Architecture Decisions）

1. **为什么引入「虚拟暂存层 + Git Data API 原子提交」？**
   纯 GitHub API 远程模式如果每修改一个文件就调用一次 Contents API，不仅会在分支上留下大量零碎 commit、触发限流，也无法让用户在推送前审查完整改动。My Atoms 将编辑操作先写入会话级 `staged_changes` 表，并在 `github_read_file` 时自动做 **Overlay 叠加读取**（确保 Agent 始终读到自己最新修改的版本）；用户确认 Diff 后，再通过 Git Data API 一次性打包为单次 Commit 并创建 PR。
2. **为什么 `/compact` 需要寻找安全切分边界？**
   OpenAI 兼容协议要求 `role: "tool"` 消息必须紧跟对应的 `assistant.tool_calls` 消息，若按固定条数硬截断历史记录会导致协议报错（HTTP 400）。`POST /api/sessions/[id]/compact` 严格按 `user` 轮次边界切分，将早期对话浓缩为结构化 `Context Checkpoint`，保证压缩后上下文合法且高密度。
3. **为什么做「零 Key Demo 沙箱」？**
   沙箱引擎并非硬编码假 UI，而是**真实复用完整的工具执行器、SQLite 虚拟暂存层、Unified Diff 渲染、HITL 审批流与 Trace 遥测管道**，既方便评审者在无密钥环境下 15 秒体验全部能力，也可在顶栏随时切换为真实模型针对沙箱仓库做实测。
4. **为什么做本地服务端凭据隔离？**
   虽然定位为无用户体系 Demo，但模型 API Key 与 GitHub PAT 仅保存在服务端 SQLite，前端查询接口仅返回脱敏掩码（如 `sk-1••••cdef`），避免明文密钥暴露于浏览器状态。

---

## 常用斜杠指令

| 指令 | 作用 |
| :--- | :--- |
| `/clear` | 清空当前会话消息与任务计划（保留仓库绑定与暂存改动） |
| `/compact` | 压缩早期上下文为摘要检查点，释放 Token 预算 |
| `/new [标题]` | 快速新建空白会话 |
| `/mode [ask\|agent]` | 切换只读分析 / Agent 协作模式 |
| `/repo` / `/model` | 快捷打开仓库绑定或模型配置弹窗 |
| `/files` / `/changes` / `/issues` / `/trace` | 快捷切换右侧检查器对应面板 |
| `/review [PR编号]` | 快速发起 PR 或暂存 Diff 的 Code Review |
| `/demo` | 一键启动免 Key 演示沙箱 |
| `/help` | 显示全部斜杠指令速查卡片 |

---

## 开发与测试命令

```bash
# 安装依赖
pnpm install

# 启动本地开发服务 (http://localhost:3000)
pnpm dev

# 运行核心单元测试套件（Vitest，零外部网络依赖）
pnpm test

# TypeScript 静态类型检查
pnpm typecheck

# 生产构建
pnpm build
```

---

## 核心目录结构

```text
src/
├── app/api/
│   ├── demo/launch/                # 一键启动免 Key Demo 沙箱
│   ├── models/                     # OpenAI 兼容模型 CRUD 与连通性测试
│   ├── integrations/github/        # GitHub PAT 验证、仓库/分支/树/文件/Issues/PRs 代理
│   └── sessions/[id]/              # 会话详情、SSE Chat、HITL Approve、Changes 提交、Compact 压缩、Messages 清空
├── components/
│   ├── workbench/                  # MyAtomsWorkbench 主工作台编排与斜杠指令系统
│   ├── sidebar/                    # 会话列表与设置入口
│   ├── chat/                       # LivePlanBar 实时任务清单、MessageTimeline（智能自动滚动）、Markdown 渲染
│   ├── inspector/                  # WorkspaceInspector（Files / Changes Diff / Issues & PRs / Trace 瀑布图）
│   └── settings/                   # ModelConfigModal（自动保存）、IntegrationsModal
└── lib/
    ├── db/                         # Drizzle schema、SQLite 初始化与幂等迁移
    ├── agent/                      # ReAct 流式执行器、系统提示词、Token 遥测估算
    ├── workspace/                  # 虚拟暂存 Overlay 读写与 Patch 引擎
    ├── connectors/                 # Connector Registry、核心工作区工具、GitHub 工具集与 Octokit 封装
    └── demo/                       # 内置仿真仓库与流式演示引擎
tests/                              # Vitest 核心单元测试套件
```
