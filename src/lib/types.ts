export interface PublicModelConfig {
  id: string;
  name: string;
  providerPreset: string;
  baseUrl: string;
  maskedApiKey: string;
  hasApiKey: boolean;
  model: string;
  temperature: number;
  maxTokens: number;
  maxSteps: number;
  systemPrompt: string;
  isDefault: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface GitHubIntegrationMetadata {
  login?: string;
  name?: string;
  avatarUrl?: string;
  htmlUrl?: string;
  scopes?: string[];
  error?: string;
}

export interface PublicIntegration {
  id: string;
  provider: string;
  name: string;
  status: "connected" | "disconnected" | "error";
  apiBaseUrl: string;
  maskedToken: string;
  hasToken: boolean;
  metadata: GitHubIntegrationMetadata;
  updatedAt: number;
}

export interface SessionPlanStep {
  id: string;
  title: string;
  status: "pending" | "in_progress" | "done" | "blocked";
  detail?: string;
}

export interface SessionSummary {
  id: string;
  title: string;
  modelConfigId: string | null;
  repoOwner: string | null;
  repoName: string | null;
  baseBranch: string | null;
  workingBranch: string | null;
  mode: "ask" | "agent";
  autoApproveWrites: boolean;
  isDemo: boolean;
  plan: SessionPlanStep[];
  pinned: boolean;
  stagedCount: number;
  createdAt: number;
  updatedAt: number;
}

export interface StoredToolCall {
  id: string;
  type: "function";
  function: {
    name: string;
    arguments: string;
  };
}

export interface PendingApproval {
  toolCallId: string;
  toolName: string;
  arguments: Record<string, unknown>;
  riskLevel: "write";
  summary: string;
  status: "pending" | "approved" | "rejected";
  rejectionReason?: string;
}

export interface TokenUsageStats {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  reasoningTokens?: number;
  estimated?: boolean;
}

export interface MessageTraceMetrics {
  step?: number;
  startedAt: number;
  endedAt: number;
  durationMs: number;
  firstTokenMs?: number;
  model?: string;
  usage?: TokenUsageStats;
  compacted?: boolean;
  compactedMessageCount?: number;
  savedTokensEstimate?: number;
}

export interface MessageMetadata {
  pendingApprovals?: PendingApproval[];
  error?: string;
  finishReason?: string;
  maxTokensConfigured?: number;
  trace?: MessageTraceMetrics;
  attachedContext?: Array<{
    type: "file" | "issue" | "pr";
    label: string;
    ref: string;
  }>;
  riskLevel?: "read" | "stage" | "write";
  isError?: boolean;
}

export interface ChatMessageDTO {
  id: string;
  sessionId: string;
  role: "user" | "assistant" | "tool" | "system";
  content: string;
  reasoning: string;
  toolCalls: StoredToolCall[] | null;
  toolCallId: string | null;
  toolName: string | null;
  status: "streaming" | "completed" | "awaiting_approval" | "error" | "aborted";
  metadata: MessageMetadata;
  createdAt: number;
}

export interface AppArtifactFile {
  path: string;
  content: string;
}

export interface AppArtifactDTO {
  id: string;
  sessionId: string;
  version: number;
  title: string;
  description: string;
  files: AppArtifactFile[];
  runtimeType: "backend-sandbox" | "static-html";
  entryCommand: string;
  createdAt: number;
}

export interface SandboxInstanceDTO {
  sessionId: string;
  runtimeMode: "docker" | "local-process";
  containerId: string | null;
  containerName: string;
  image: string;
  status: "running" | "stopped" | "crashed" | "recovering";
  port: number;
  entryCommand: string;
  activeArtifactId: string | null;
  activeVersion: number | null;
  recoveryCount: number;
  lastError: string | null;
  previewUrl: string;
  updatedAt: number;
}

export interface SandboxRunDTO {
  id: string;
  sessionId: string;
  action:
    | "create_container"
    | "write_files"
    | "exec"
    | "start_server"
    | "healthcheck"
    | "rollback"
    | "fault_inject"
    | "fault_recovery"
    | "stop";
  runtimeMode: "docker" | "local-process";
  containerId: string | null;
  containerName: string | null;
  command: string;
  exitCode: number | null;
  stdout: string;
  stderr: string;
  durationMs: number;
  metadata: Record<string, unknown>;
  createdAt: number;
}

export interface PublishedAppDTO {
  id: string;
  artifactId: string | null;
  sessionId: string | null;
  title: string;
  description: string;
  version: number;
  files: AppArtifactFile[];
  publishedAt: number;
}

export interface StagedChangeDTO {
  id: string;
  sessionId: string;
  path: string;
  action: "create" | "update" | "delete";
  originalSha: string | null;
  originalContent: string;
  proposedContent: string;
  summary: string;
  status: "staged" | "committed" | "discarded";
  createdAt: number;
  updatedAt: number;
}

export interface GitHubRepoSummary {
  id: number;
  owner: string;
  name: string;
  fullName: string;
  description: string | null;
  private: boolean;
  defaultBranch: string;
  language: string | null;
  stargazersCount: number;
  updatedAt: string;
  htmlUrl: string;
}

export interface GitHubTreeItem {
  path: string;
  name: string;
  type: "blob" | "tree";
  sha: string;
  size?: number;
}

export interface GitHubIssueSummary {
  number: number;
  title: string;
  state: string;
  author: string;
  labels: Array<{ name: string; color: string }>;
  comments: number;
  updatedAt: string;
  htmlUrl: string;
  isPullRequest: boolean;
  body?: string | null;
}

export type AgentSSEEvent =
  | { type: "session_updated"; session: Partial<SessionSummary> }
  | { type: "assistant_start"; messageId: string; step: number }
  | { type: "reasoning_delta"; messageId: string; delta: string }
  | { type: "text_delta"; messageId: string; delta: string }
  | {
      type: "tool_call_start";
      messageId: string;
      toolCallId: string;
      toolName: string;
      arguments: Record<string, unknown>;
      riskLevel: "read" | "stage" | "write";
    }
  | {
      type: "tool_call_result";
      messageId: string;
      toolCallId: string;
      toolName: string;
      result: string;
      isError: boolean;
      trace?: MessageTraceMetrics;
    }
  | {
      type: "message_trace";
      messageId: string;
      trace: MessageTraceMetrics;
    }
  | {
      type: "approval_required";
      messageId: string;
      approvals: PendingApproval[];
    }
  | { type: "staged_changes_updated"; changes: StagedChangeDTO[] }
  | { type: "plan_updated"; plan: SessionPlanStep[] }
  | { type: "app_artifact_created"; artifact: AppArtifactDTO }
  | {
      type: "sandbox_updated";
      instance: SandboxInstanceDTO | null;
      latestRun?: SandboxRunDTO;
    }
  | { type: "error"; message: string }
  | { type: "done"; status: "completed" | "awaiting_approval" | "aborted" | "error" };
