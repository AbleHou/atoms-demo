import { integer, real, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const modelConfigs = sqliteTable("model_configs", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  providerPreset: text("provider_preset").notNull().default("custom"),
  baseUrl: text("base_url").notNull(),
  apiKey: text("api_key").notNull(),
  model: text("model").notNull(),
  temperature: real("temperature").notNull().default(0.3),
  maxTokens: integer("max_tokens").notNull().default(0),
  maxSteps: integer("max_steps").notNull().default(50),
  systemPrompt: text("system_prompt").notNull().default(""),
  isDefault: integer("is_default", { mode: "boolean" }).notNull().default(false),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull(),
});

export const integrations = sqliteTable("integrations", {
  id: text("id").primaryKey(),
  provider: text("provider").notNull(), // e.g., "github"
  name: text("name").notNull(),
  configJson: text("config_json").notNull(), // JSON containing token, apiBaseUrl, etc.
  status: text("status").notNull().default("disconnected"), // "connected" | "disconnected" | "error"
  metadataJson: text("metadata_json").notNull().default("{}"), // login, avatarUrl, scopes, etc.
  updatedAt: integer("updated_at").notNull(),
});

export const sessions = sqliteTable("sessions", {
  id: text("id").primaryKey(),
  title: text("title").notNull().default("New Session"),
  modelConfigId: text("model_config_id").references(() => modelConfigs.id, {
    onDelete: "set null",
  }),
  repoOwner: text("repo_owner"),
  repoName: text("repo_name"),
  baseBranch: text("base_branch"),
  workingBranch: text("working_branch"),
  mode: text("mode").notNull().default("agent"), // "ask" | "agent"
  autoApproveWrites: integer("auto_approve_writes", { mode: "boolean" })
    .notNull()
    .default(false),
  isDemo: integer("is_demo", { mode: "boolean" }).notNull().default(false),
  planJson: text("plan_json").notNull().default("[]"),
  pinned: integer("pinned", { mode: "boolean" }).notNull().default(false),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull(),
});

export const messages = sqliteTable("messages", {
  id: text("id").primaryKey(),
  sessionId: text("session_id")
    .notNull()
    .references(() => sessions.id, { onDelete: "cascade" }),
  role: text("role").notNull(), // "user" | "assistant" | "tool" | "system"
  content: text("content").notNull().default(""),
  reasoning: text("reasoning").notNull().default(""),
  toolCallsJson: text("tool_calls_json"), // JSON array of OpenAI tool_calls
  toolCallId: text("tool_call_id"), // set when role === "tool"
  toolName: text("tool_name"), // set when role === "tool"
  status: text("status").notNull().default("completed"), // "streaming" | "completed" | "awaiting_approval" | "error" | "aborted"
  metadataJson: text("metadata_json").notNull().default("{}"), // pending approvals, usage, attached contexts, etc.
  createdAt: integer("created_at").notNull(),
});

export const stagedChanges = sqliteTable("staged_changes", {
  id: text("id").primaryKey(),
  sessionId: text("session_id")
    .notNull()
    .references(() => sessions.id, { onDelete: "cascade" }),
  path: text("path").notNull(),
  action: text("action").notNull(), // "create" | "update" | "delete"
  originalSha: text("original_sha"),
  originalContent: text("original_content").notNull().default(""),
  proposedContent: text("proposed_content").notNull().default(""),
  summary: text("summary").notNull().default(""),
  status: text("status").notNull().default("staged"), // "staged" | "committed" | "discarded"
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull(),
});

export const appArtifacts = sqliteTable("app_artifacts", {
  id: text("id").primaryKey(),
  sessionId: text("session_id")
    .notNull()
    .references(() => sessions.id, { onDelete: "cascade" }),
  version: integer("version").notNull().default(1),
  title: text("title").notNull(),
  description: text("description").notNull().default(""),
  filesJson: text("files_json").notNull(), // JSON array of { path, content }
  runtimeType: text("runtime_type").notNull().default("backend-sandbox"), // "backend-sandbox" | "static-html"
  entryCommand: text("entry_command").notNull().default(""),
  createdAt: integer("created_at").notNull(),
});

export const sandboxInstances = sqliteTable("sandbox_instances", {
  sessionId: text("session_id")
    .primaryKey()
    .references(() => sessions.id, { onDelete: "cascade" }),
  runtimeMode: text("runtime_mode").notNull().default("local-process"), // "docker" | "local-process"
  containerId: text("container_id"),
  containerName: text("container_name").notNull(),
  image: text("image").notNull().default("node:22-alpine"),
  status: text("status").notNull().default("stopped"), // "running" | "stopped" | "crashed" | "recovering"
  port: integer("port").notNull().default(4000),
  entryCommand: text("entry_command").notNull().default(""),
  activeArtifactId: text("active_artifact_id"),
  activeVersion: integer("active_version"),
  recoveryCount: integer("recovery_count").notNull().default(0),
  lastError: text("last_error"),
  updatedAt: integer("updated_at").notNull(),
});

export const sandboxRuns = sqliteTable("sandbox_runs", {
  id: text("id").primaryKey(),
  sessionId: text("session_id")
    .notNull()
    .references(() => sessions.id, { onDelete: "cascade" }),
  action: text("action").notNull(), // "create_container" | "write_files" | "exec" | "start_server" | "healthcheck" | "rollback" | "fault_inject" | "fault_recovery" | "stop"
  runtimeMode: text("runtime_mode").notNull().default("local-process"),
  containerId: text("container_id"),
  containerName: text("container_name"),
  command: text("command").notNull().default(""),
  exitCode: integer("exit_code"),
  stdout: text("stdout").notNull().default(""),
  stderr: text("stderr").notNull().default(""),
  durationMs: integer("duration_ms").notNull().default(0),
  metadataJson: text("metadata_json").notNull().default("{}"),
  createdAt: integer("created_at").notNull(),
});

export const publishedApps = sqliteTable("published_apps", {
  id: text("id").primaryKey(),
  artifactId: text("artifact_id").references(() => appArtifacts.id, {
    onDelete: "set null",
  }),
  sessionId: text("session_id").references(() => sessions.id, {
    onDelete: "set null",
  }),
  title: text("title").notNull(),
  description: text("description").notNull().default(""),
  version: integer("version").notNull().default(1),
  filesJson: text("files_json").notNull(),
  publishedAt: integer("published_at").notNull(),
});

export type ModelConfigRow = typeof modelConfigs.$inferSelect;
export type IntegrationRow = typeof integrations.$inferSelect;
export type SessionRow = typeof sessions.$inferSelect;
export type MessageRow = typeof messages.$inferSelect;
export type StagedChangeRow = typeof stagedChanges.$inferSelect;
export type AppArtifactRow = typeof appArtifacts.$inferSelect;
export type SandboxInstanceRow = typeof sandboxInstances.$inferSelect;
export type SandboxRunRow = typeof sandboxRuns.$inferSelect;
export type PublishedAppRow = typeof publishedApps.$inferSelect;
