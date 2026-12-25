# My Atoms — Web AI Agent Workbench (Demo)

**My Atoms** 是一个面向开发场景的 Web AI Agent Demo（Web 版 Antigravity），基于 **Next.js (App Router) + TypeScript + Tailwind CSS + SQLite (Drizzle ORM)** 构建，开箱即用、无需用户体系。

## 核心特性

- **任意 OpenAI 兼容模型配置**：支持通过 Base URL、API Key、Model、Temperature、Max Tokens 与系统提示词配置多个模型服务（内置 OpenAI / DeepSeek / OpenRouter / Ollama / SiliconFlow / 自定义预设），支持一键连通性测试与思考过程流式展示（`reasoning_content` / `<think>`）。
- **完整会话管理**：新建、搜索、置顶、重命名、删除、独立绑定 GitHub 仓库与模型配置，本地 SQLite 持久化。
- **纯 GitHub API 远程模式**：无需在本地落盘或执行终端命令，Agent 通过 GitHub REST & Git Data API 直接探索仓库文件树、全文检索代码、读取 Issues & PRs Diff。
- **虚拟暂存层 + 原子化提交 PR**：Agent 编辑代码时先写入会话虚拟暂存区，右侧 `Changes` 面板即时展示 Unified Diff；审查确认后通过 Git Data API（Blob → Tree → Commit → Ref）将多文件改动打包为单次 Commit 并创建 Pull Request。
- **高风险写操作人工审批（HITL）**：提交 Commit / 创建 PR / 发表评论默认暂停等待人工审批，支持一键批准或附反馈拒绝，也可按会话切换自动批准。
- **可扩展连接器架构**：统一 `Connector Registry` 抽象，首期落地 GitHub，预留 Linear / Notion / Figma 等第三方研发平台接入位。

## 快速启动

```bash
pnpm install
pnpm dev
```

访问 `http://localhost:3000` 即可开始使用。本地数据库会自动初始化在 `data/my-atoms.db`。
