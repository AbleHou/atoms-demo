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
  `);

  // Idempotent column migrations for existing local SQLite databases
  const sessionCols = sqlite
    .prepare("PRAGMA table_info(sessions)")
    .all() as Array<{ name: string }>;
  if (!sessionCols.some((c) => c.name === "is_demo")) {
    sqlite.exec(
      "ALTER TABLE sessions ADD COLUMN is_demo INTEGER NOT NULL DEFAULT 0;"
    );
  }
  if (!sessionCols.some((c) => c.name === "plan_json")) {
    sqlite.exec(
      "ALTER TABLE sessions ADD COLUMN plan_json TEXT NOT NULL DEFAULT '[]';"
    );
  }

  return sqlite;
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
