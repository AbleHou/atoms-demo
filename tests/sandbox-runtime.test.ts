import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { nanoid } from "nanoid";
import { db } from "@/lib/db";
import { appArtifacts, messages, sessions } from "@/lib/db/schema";
import { buildTarBuffer } from "@/lib/sandbox/tar";
import {
  deployFilesToTaskSandbox,
  execInTaskSandbox,
  getSessionSandboxState,
  rollbackTaskSandbox,
  simulateFaultAndRecover,
  stopAndDestroyTaskSandbox,
} from "@/lib/sandbox/manager";

const SERVER_V1 = `import http from "node:http";
import fs from "node:fs";
import path from "node:path";

const PORT = Number(process.env.PORT) || 4000;
const HOST = process.env.HOST || "127.0.0.1";
const DATA_FILE = path.join(process.cwd(), "data", "todos.json");

function loadTodos() {
  try { return JSON.parse(fs.readFileSync(DATA_FILE, "utf8")); } catch { return []; }
}
function saveTodos(list) {
  fs.mkdirSync(path.dirname(DATA_FILE), { recursive: true });
  fs.writeFileSync(DATA_FILE, JSON.stringify(list), "utf8");
}

http.createServer((req, res) => {
  if (req.url === "/api/todos" && req.method === "GET") {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ version: "v1", todos: loadTodos() }));
    return;
  }
  if (req.url === "/api/todos" && req.method === "POST") {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      const item = JSON.parse(body || "{}");
      const list = [...loadTodos(), { title: item.title || "untitled" }];
      saveTodos(list);
      res.writeHead(201, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: true, count: list.length }));
    });
    return;
  }
  res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
  res.end("<html><body><h1>Todo v1</h1></body></html>");
}).listen(PORT, HOST);
`;

const SERVER_V2 = SERVER_V1.replaceAll("v1", "v2");

describe("per-task backend isolated sandbox runtime", () => {
  let sessionId: string;

  beforeEach(async () => {
    process.env.SANDBOX_MODE = "local-process";
    sessionId = `sbxtest_${nanoid(8)}`;
    const now = Date.now();
    await db.insert(sessions).values({
      id: sessionId,
      title: "Sandbox Lifecycle Test",
      modelConfigId: null,
      repoOwner: null,
      repoName: null,
      baseBranch: null,
      workingBranch: null,
      mode: "agent",
      autoApproveWrites: false,
      isDemo: false,
      planJson: "[]",
      pinned: false,
      createdAt: now,
      updatedAt: now,
    });
  });

  afterEach(async () => {
    await stopAndDestroyTaskSandbox(sessionId);
    await db.delete(sessions).where(eq(sessions.id, sessionId));
    delete process.env.SANDBOX_MODE;
  });

  it("builds valid 512-byte aligned POSIX ustar tar archives for Docker upload", () => {
    const tar = buildTarBuffer([
      { path: "server.js", content: "console.log('ok');\n" },
      { path: "public/index.html", content: "<h1>Hello</h1>" },
    ]);
    expect(tar.length % 512).toBe(0);
    expect(tar.toString("utf8")).toContain("ustar");
    expect(tar.toString("utf8")).toContain("public/index.html");
  });

  it("executes backend app, persists data, rolls back to v1, and auto-recovers after fault injection", async () => {
    const artV1Id = nanoid(10);
    const artV2Id = nanoid(10);
    const now = Date.now();

    await db.insert(appArtifacts).values([
      {
        id: artV1Id,
        sessionId,
        version: 1,
        title: "Todo App",
        description: "v1 backend todo",
        filesJson: JSON.stringify([{ path: "server.js", content: SERVER_V1 }]),
        runtimeType: "backend-sandbox",
        entryCommand: "node server.js",
        createdAt: now,
      },
      {
        id: artV2Id,
        sessionId,
        version: 2,
        title: "Todo App",
        description: "v2 backend todo",
        filesJson: JSON.stringify([{ path: "server.js", content: SERVER_V2 }]),
        runtimeType: "backend-sandbox",
        entryCommand: "node server.js",
        createdAt: now + 10,
      },
    ]);

    // 1. Deploy v1 into isolated task backend sandbox
    const d1 = await deployFilesToTaskSandbox({
      sessionId,
      files: [{ path: "server.js", content: SERVER_V1 }],
      entryCommand: "node server.js",
      artifactId: artV1Id,
      version: 1,
    });
    expect(d1.verification.ok).toBe(true);
    expect(d1.health.ok).toBe(true);
    expect(d1.instance.status).toBe("running");

    // 2. Run an explicit command inside the isolated task sandbox
    const execRes = await execInTaskSandbox(sessionId, "node --version");
    expect(execRes.run.exitCode).toBe(0);
    expect(execRes.run.stdout).toContain("v");

    // 3. Persist data through the real running backend API
    const base1 = `http://127.0.0.1:${d1.instance.port}`;
    const postRes = await fetch(`${base1}/api/todos`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title: "Verify persistence" }),
    });
    expect(postRes.status).toBe(201);

    // 4. Deploy v2 and verify live version upgraded while data persisted
    const d2 = await deployFilesToTaskSandbox({
      sessionId,
      files: [{ path: "server.js", content: SERVER_V2 }],
      entryCommand: "node server.js",
      artifactId: artV2Id,
      version: 2,
      cleanExistingCode: true,
    });
    expect(d2.health.ok).toBe(true);
    const v2Data = await (
      await fetch(`http://127.0.0.1:${d2.instance.port}/api/todos`)
    ).json();
    expect(v2Data.version).toBe("v2");
    expect(v2Data.todos).toHaveLength(1);

    // 5. Rollback to v1 and verify v1 is live + data preserved + rollback message recorded
    const rb = await rollbackTaskSandbox(sessionId, artV1Id);
    expect(rb.instance.activeVersion).toBe(1);
    const v1AfterRollback = await (
      await fetch(`http://127.0.0.1:${rb.instance.port}/api/todos`)
    ).json();
    expect(v1AfterRollback.version).toBe("v1");
    expect(v1AfterRollback.todos[0].title).toBe("Verify persistence");

    const sessionMsgs = await db
      .select()
      .from(messages)
      .where(eq(messages.sessionId, sessionId));
    expect(sessionMsgs.some((m) => m.content.includes("回退至 **v1"))).toBe(true);

    // 6. Simulate fatal crash (SIGKILL) and verify automatic fault recovery into new instance
    const oldPid = rb.instance.containerId;
    const recovered = await simulateFaultAndRecover(sessionId);
    expect(recovered.faultRun.exitCode).toBe(137);
    expect(recovered.recoveryRun.exitCode).toBe(0);
    expect(recovered.instance.status).toBe("running");
    expect(recovered.instance.recoveryCount).toBe(1);
    expect(recovered.instance.containerId).not.toBe(oldPid);

    const state = await getSessionSandboxState(sessionId);
    expect(state.runs.some((r) => r.action === "fault_inject")).toBe(true);
    expect(state.runs.some((r) => r.action === "fault_recovery")).toBe(true);
    expect(state.runs.some((r) => r.action === "rollback")).toBe(true);
  }, 15000);
});
