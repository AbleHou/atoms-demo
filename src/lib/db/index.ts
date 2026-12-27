import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import * as schema from "./schema";

const DATA_DIR = process.env.DATA_DIR || path.join(process.cwd(), "data");
const DB_PATH = path.join(DATA_DIR, "my-atoms.db");

function initializeSqlite(): Database.Database {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }

  const sqlite = new Database(DB_PATH);
  sqlite.pragma("busy_timeout = 5000");
  sqlite.pragma("journal_mode = WAL");
  sqlite.pragma("foreign_keys = ON");

  sqlite.exec(`
    CREATE TABLE IF NOT EXISTS model_configs (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      provider_preset TEXT NOT NULL DEFAULT 'custom',
      base_url TEXT NOT NULL,
      api_key TEXT NOT NULL,
      model TEXT NOT NULL,
      temperature REAL NOT NULL DEFAULT 0.3,
      max_tokens INTEGER NOT NULL DEFAULT 0,
      max_steps INTEGER NOT NULL DEFAULT 50,
      system_prompt TEXT NOT NULL DEFAULT '',
      is_default INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS integrations (
      id TEXT PRIMARY KEY,
      provider TEXT NOT NULL,
      name TEXT NOT NULL,
      config_json TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'disconnected',
      metadata_json TEXT NOT NULL DEFAULT '{}',
      updated_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL DEFAULT 'New Session',
      model_config_id TEXT REFERENCES model_configs(id) ON DELETE SET NULL,
      repo_owner TEXT,
      repo_name TEXT,
      base_branch TEXT,
      working_branch TEXT,
      mode TEXT NOT NULL DEFAULT 'agent',
      auto_approve_writes INTEGER NOT NULL DEFAULT 0,
      is_demo INTEGER NOT NULL DEFAULT 0,
      plan_json TEXT NOT NULL DEFAULT '[]',
      pinned INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS messages (
      id TEXT PRIMARY KEY,
      session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
      role TEXT NOT NULL,
      content TEXT NOT NULL DEFAULT '',
      reasoning TEXT NOT NULL DEFAULT '',
      tool_calls_json TEXT,
      tool_call_id TEXT,
      tool_name TEXT,
      status TEXT NOT NULL DEFAULT 'completed',
      metadata_json TEXT NOT NULL DEFAULT '{}',
      created_at INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_messages_session_created
      ON messages(session_id, created_at);

    CREATE TABLE IF NOT EXISTS staged_changes (
      id TEXT PRIMARY KEY,
      session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
      path TEXT NOT NULL,
      action TEXT NOT NULL,
      original_sha TEXT,
      original_content TEXT NOT NULL DEFAULT '',
      proposed_content TEXT NOT NULL DEFAULT '',
      summary TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'staged',
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_staged_changes_session_status
      ON staged_changes(session_id, status);

    CREATE TABLE IF NOT EXISTS app_artifacts (
      id TEXT PRIMARY KEY,
      session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
      version INTEGER NOT NULL DEFAULT 1,
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      files_json TEXT NOT NULL,
      runtime_type TEXT NOT NULL DEFAULT 'backend-sandbox',
      entry_command TEXT NOT NULL DEFAULT '',
      created_at INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_app_artifacts_session_version
      ON app_artifacts(session_id, version);

    CREATE TABLE IF NOT EXISTS sandbox_instances (
      session_id TEXT PRIMARY KEY REFERENCES sessions(id) ON DELETE CASCADE,
      runtime_mode TEXT NOT NULL DEFAULT 'local-process',
      container_id TEXT,
      container_name TEXT NOT NULL,
      image TEXT NOT NULL DEFAULT 'node:22-alpine',
      status TEXT NOT NULL DEFAULT 'stopped',
      port INTEGER NOT NULL DEFAULT 4000,
      entry_command TEXT NOT NULL DEFAULT '',
      active_artifact_id TEXT,
      active_version INTEGER,
      recovery_count INTEGER NOT NULL DEFAULT 0,
      last_error TEXT,
      updated_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sandbox_runs (
      id TEXT PRIMARY KEY,
      session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
      action TEXT NOT NULL,
      runtime_mode TEXT NOT NULL DEFAULT 'local-process',
      container_id TEXT,
      container_name TEXT,
      command TEXT NOT NULL DEFAULT '',
      exit_code INTEGER,
      stdout TEXT NOT NULL DEFAULT '',
      stderr TEXT NOT NULL DEFAULT '',
      duration_ms INTEGER NOT NULL DEFAULT 0,
      metadata_json TEXT NOT NULL DEFAULT '{}',
      created_at INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_sandbox_runs_session_created
      ON sandbox_runs(session_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS published_apps (
      id TEXT PRIMARY KEY,
      artifact_id TEXT REFERENCES app_artifacts(id) ON DELETE SET NULL,
      session_id TEXT REFERENCES sessions(id) ON DELETE SET NULL,
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      version INTEGER NOT NULL DEFAULT 1,
      files_json TEXT NOT NULL,
      published_at INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_published_apps_published_at
      ON published_apps(published_at DESC);
  `);

  // Idempotent column migrations for existing local SQLite databases (race-safe across parallel workers)
  const ensureColumn = (table: string, col: string, definition: string) => {
    const cols = sqlite
      .prepare(`PRAGMA table_info(${table})`)
      .all() as Array<{ name: string }>;
    if (!cols.some((c) => c.name === col)) {
      try {
        sqlite.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${definition};`);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (!msg.includes("duplicate column name")) {
          throw err;
        }
      }
    }
  };

  ensureColumn("model_configs", "max_steps", "INTEGER NOT NULL DEFAULT 50");
  ensureColumn("sessions", "is_demo", "INTEGER NOT NULL DEFAULT 0");
  ensureColumn("sessions", "plan_json", "TEXT NOT NULL DEFAULT '[]'");
  ensureColumn(
    "app_artifacts",
    "runtime_type",
    "TEXT NOT NULL DEFAULT 'static-html'"
  );
  ensureColumn("app_artifacts", "entry_command", "TEXT NOT NULL DEFAULT ''");

  // Startup fault recovery: mark any orphaned streaming turns left by an abrupt server restart
  sqlite
    .prepare(
      `UPDATE messages
       SET status = 'aborted',
           metadata_json = json_set(COALESCE(NULLIF(metadata_json, ''), '{}'), '$.error', '服务重启导致上轮生成中断，可直接发送「继续」推进任务')
       WHERE status = 'streaming'`
    )
    .run();

  // Optional zero-config default model seeding from server environment variables (.env)
  seedDefaultModelFromEnv(sqlite);

  return sqlite;
}

function seedDefaultModelFromEnv(sqlite: Database.Database) {
  const baseUrl = process.env.DEFAULT_MODEL_BASE_URL?.trim().replace(/\/+$/, "");
  const apiKey = process.env.DEFAULT_MODEL_API_KEY?.trim();
  const model = process.env.DEFAULT_MODEL_NAME?.trim();
  if (!baseUrl || !apiKey || !model) return;

  const id = "env-default";
  const name =
    process.env.DEFAULT_MODEL_LABEL?.trim() || `${model} (已预置测试模型)`;
  const preset = process.env.DEFAULT_MODEL_PRESET?.trim() || "custom";
  const maxSteps = Math.min(
    100,
    Math.max(1, Number(process.env.DEFAULT_MODEL_MAX_STEPS) || 50)
  );
  const maxTokens = Math.max(0, Number(process.env.DEFAULT_MODEL_MAX_TOKENS) || 0);
  const now = Date.now();

  const existingDefault = sqlite
    .prepare("SELECT id FROM model_configs WHERE is_default = 1 AND id != ?")
    .get(id) as { id: string } | undefined;

  const isDefault = existingDefault ? 0 : 1;

  const existingEnvRow = sqlite
    .prepare("SELECT id FROM model_configs WHERE id = ?")
    .get(id) as { id: string } | undefined;

  if (existingEnvRow) {
    sqlite
      .prepare(
        `UPDATE model_configs
         SET name = ?, provider_preset = ?, base_url = ?, api_key = ?, model = ?, max_tokens = ?, max_steps = ?, updated_at = ?
         WHERE id = ?`
      )
      .run(name, preset, baseUrl, apiKey, model, maxTokens, maxSteps, now, id);
  } else {
    sqlite
      .prepare(
        `INSERT INTO model_configs
         (id, name, provider_preset, base_url, api_key, model, temperature, max_tokens, max_steps, system_prompt, is_default, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, 0.3, ?, ?, '', ?, ?, ?)`
      )
      .run(
        id,
        name,
        preset,
        baseUrl,
        apiKey,
        model,
        maxTokens,
        maxSteps,
        isDefault,
        now,
        now
      );
  }
}

const globalForDb = globalThis as unknown as {
  __myAtomsSqlite?: Database.Database;
};

const sqlite = globalForDb.__myAtomsSqlite ?? initializeSqlite();
if (process.env.NODE_ENV !== "production") {
  globalForDb.__myAtomsSqlite = sqlite;
}

export const db = drizzle(sqlite, { schema });
export { sqlite };
