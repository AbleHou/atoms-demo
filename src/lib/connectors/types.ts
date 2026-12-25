import type { ChatCompletionTool } from "openai/resources/chat/completions";
import type { SessionPlanStep } from "@/lib/types";

export type AgentToolRisk = "read" | "stage" | "write";

export interface ToolExecutionContext {
  sessionId: string;
  repoOwner: string | null;
  repoName: string | null;
  baseBranch: string | null;
  workingBranch: string | null;
  mode: "ask" | "agent";
}

export interface ToolExecutionResult {
  content: string;
  isError?: boolean;
  stagedChanged?: boolean;
  planUpdated?: SessionPlanStep[];
  sessionPatch?: {
    workingBranch?: string | null;
  };
}

export interface AgentTool {
  name: string;
  riskLevel: AgentToolRisk;
  schema: ChatCompletionTool;
  summarize: (args: Record<string, unknown>) => string;
  execute: (
    args: Record<string, unknown>,
    ctx: ToolExecutionContext
  ) => Promise<ToolExecutionResult>;
}

export interface ConnectorDescriptor {
  id: string;
  name: string;
  description: string;
  category: "vcs" | "issue_tracker" | "docs" | "design";
  implemented: boolean;
  capabilities: string[];
}

export interface Connector {
  descriptor: ConnectorDescriptor;
  getTools: (ctx: ToolExecutionContext) => Promise<AgentTool[]>;
}
