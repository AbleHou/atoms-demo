import type {
  AppArtifactRow,
  IntegrationRow,
  MessageRow,
  ModelConfigRow,
  PublishedAppRow,
  SessionRow,
  StagedChangeRow,
} from "./schema";
import type {
  AppArtifactDTO,
  AppArtifactFile,
  ChatMessageDTO,
  GitHubIntegrationMetadata,
  MessageMetadata,
  PublicIntegration,
  PublicModelConfig,
  PublishedAppDTO,
  SessionPlanStep,
  SessionSummary,
  StagedChangeDTO,
  StoredToolCall,
} from "@/lib/types";
import { maskSecret, safeJsonParse } from "@/lib/utils";

export function toPublicModelConfig(row: ModelConfigRow): PublicModelConfig {
  return {
    id: row.id,
    name: row.name,
    providerPreset: row.providerPreset,
    baseUrl: row.baseUrl,
    maskedApiKey: maskSecret(row.apiKey),
    hasApiKey: Boolean(row.apiKey?.trim()),
    model: row.model,
    temperature: row.temperature,
    maxTokens: row.maxTokens,
    maxSteps: row.maxSteps ?? 50,
    systemPrompt: row.systemPrompt,
    isDefault: row.isDefault,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export function toPublicIntegration(row: IntegrationRow): PublicIntegration {
  const cfg = safeJsonParse<{ token?: string; apiBaseUrl?: string }>(
    row.configJson,
    {}
  );
  const metadata = safeJsonParse<GitHubIntegrationMetadata>(
    row.metadataJson,
    {}
  );
  return {
    id: row.id,
    provider: row.provider,
    name: row.name,
    status: (row.status as PublicIntegration["status"]) || "disconnected",
    apiBaseUrl: cfg.apiBaseUrl || "https://api.github.com",
    maskedToken: maskSecret(cfg.token),
    hasToken: Boolean(cfg.token?.trim()),
    metadata,
    updatedAt: row.updatedAt,
  };
}

export function toSessionSummary(
  row: SessionRow,
  stagedCount = 0
): SessionSummary {
  return {
    id: row.id,
    title: row.title,
    modelConfigId: row.modelConfigId ?? null,
    repoOwner: row.repoOwner ?? null,
    repoName: row.repoName ?? null,
    baseBranch: row.baseBranch ?? null,
    workingBranch: row.workingBranch ?? null,
    mode: row.mode === "ask" ? "ask" : "agent",
    autoApproveWrites: row.autoApproveWrites,
    isDemo: Boolean(row.isDemo),
    plan: safeJsonParse<SessionPlanStep[]>(row.planJson, []),
    pinned: row.pinned,
    stagedCount,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export function toChatMessageDTO(row: MessageRow): ChatMessageDTO {
  return {
    id: row.id,
    sessionId: row.sessionId,
    role: row.role as ChatMessageDTO["role"],
    content: row.content,
    reasoning: row.reasoning,
    toolCalls: row.toolCallsJson
      ? safeJsonParse<StoredToolCall[] | null>(row.toolCallsJson, null)
      : null,
    toolCallId: row.toolCallId ?? null,
    toolName: row.toolName ?? null,
    status: row.status as ChatMessageDTO["status"],
    metadata: safeJsonParse<MessageMetadata>(row.metadataJson, {}),
    createdAt: row.createdAt,
  };
}

export function toStagedChangeDTO(row: StagedChangeRow): StagedChangeDTO {
  return {
    id: row.id,
    sessionId: row.sessionId,
    path: row.path,
    action: row.action as StagedChangeDTO["action"],
    originalSha: row.originalSha ?? null,
    originalContent: row.originalContent,
    proposedContent: row.proposedContent,
    summary: row.summary,
    status: row.status as StagedChangeDTO["status"],
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export function toAppArtifactDTO(row: AppArtifactRow): AppArtifactDTO {
  return {
    id: row.id,
    sessionId: row.sessionId,
    version: row.version,
    title: row.title,
    description: row.description,
    files: safeJsonParse<AppArtifactFile[]>(row.filesJson, []),
    createdAt: row.createdAt,
  };
}

export function toPublishedAppDTO(row: PublishedAppRow): PublishedAppDTO {
  return {
    id: row.id,
    artifactId: row.artifactId ?? null,
    sessionId: row.sessionId ?? null,
    title: row.title,
    description: row.description,
    version: row.version,
    files: safeJsonParse<AppArtifactFile[]>(row.filesJson, []),
    publishedAt: row.publishedAt,
  };
}
