import { getStoredGitHubConfig } from "./github/client";
import { buildGitHubTools } from "./github/tools";
import { buildCoreWorkspaceTools } from "./workspace-tools";
import { isDemoRepo } from "@/lib/demo/sandbox-repo";
import type {
  AgentTool,
  Connector,
  ConnectorDescriptor,
  ToolExecutionContext,
} from "./types";

const githubConnector: Connector = {
  descriptor: {
    id: "github",
    name: "GitHub",
    description:
      "纯远程 API 模式连接 GitHub：读取仓库代码树、全文检索、分析 Issues/PRs、虚拟暂存 Diff 与原子化建分支提 PR。",
    category: "vcs",
    implemented: true,
    capabilities: [
      "代码树浏览与检索",
      "Issues / PRs 深度阅读与评论",
      "虚拟暂存 Diff 审查",
      "Git Data API 原子多文件提交与 PR",
    ],
  },
  getTools: async (ctx: ToolExecutionContext) => {
    if (!ctx.repoOwner || !ctx.repoName) {
      return [];
    }
    if (isDemoRepo(ctx.repoOwner, ctx.repoName)) {
      return buildGitHubTools(ctx);
    }
    const cfg = await getStoredGitHubConfig();
    if (!cfg) {
      return [];
    }
    return buildGitHubTools(ctx);
  },
};

export const CONNECTOR_CATALOG: ConnectorDescriptor[] = [
  githubConnector.descriptor,
  {
    id: "linear",
    name: "Linear",
    description: "同步研发任务与 Sprint 看板，自动关联 Issue 与 PR 状态（扩展预留）。",
    category: "issue_tracker",
    implemented: false,
    capabilities: ["Issue 读取", "状态流转", "PR 自动关联"],
  },
  {
    id: "notion",
    name: "Notion",
    description: "检索 PRD、架构文档与 RFC 设计方案作为开发上下文（扩展预留）。",
    category: "docs",
    implemented: false,
    capabilities: ["文档检索", "需求上下文注入"],
  },
  {
    id: "figma",
    name: "Figma",
    description: "读取设计稿节点与 Token，辅助前端组件还原（扩展预留）。",
    category: "design",
    implemented: false,
    capabilities: ["设计 Token 读取", "图层规格检查"],
  },
];

const ACTIVE_CONNECTORS: Connector[] = [githubConnector];

export async function getActiveToolsForSession(
  ctx: ToolExecutionContext
): Promise<AgentTool[]> {
  const coreTools = ctx.mode === "agent" ? buildCoreWorkspaceTools() : [];
  const toolArrays = await Promise.all(
    ACTIVE_CONNECTORS.map((connector) => connector.getTools(ctx))
  );
  return [...coreTools, ...toolArrays.flat()];
}
