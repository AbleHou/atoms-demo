import fs from "node:fs";
import path from "node:path";
import net from "node:net";
import { spawn, execFile, type ChildProcess } from "node:child_process";
import { and, desc, eq } from "drizzle-orm";
import { nanoid } from "nanoid";
import { db } from "@/lib/db";
import {
  appArtifacts,
  messages,
  sandboxInstances,
  sandboxRuns,
} from "@/lib/db/schema";
import {
  toAppArtifactDTO,
  toSandboxInstanceDTO,
  toSandboxRunDTO,
} from "@/lib/db/mappers";
import type {
  AppArtifactDTO,
  AppArtifactFile,
  SandboxInstanceDTO,
  SandboxRunDTO,
} from "@/lib/types";
import { buildTarBuffer } from "./tar";
import {
  createAndStartIsolatedContainer,
  execInContainer,
  inspectContainer,
  isDockerEngineReachable,
  putTarArchive,
  removeContainerForce,
} from "./docker-client";
import {
  DEFAULT_STATIC_SERVER_FILENAME,
  DEFAULT_STATIC_SERVER_SOURCE,
} from "./static-server";

const SANDBOX_IMAGE = process.env.SANDBOX_IMAGE?.trim() || "node:22-alpine";
const SANDBOX_NETWORK =
  process.env.SANDBOX_NETWORK?.trim() || "atoms-sandbox-net";
const SANDBOX_DOCKER_PORT = 4000;
const LOCAL_SANDBOX_ROOT = path.join(
  process.env.DATA_DIR || path.join(process.cwd(), "data"),
  "sandboxes"
);

// In-memory registry of local fallback child processes (used only when Docker Engine is unavailable, e.g. macOS dev)
const globalForSandbox = globalThis as unknown as {
  __myAtomsLocalProcs?: Map<string, { proc: ChildProcess; port: number }>;
};
const localProcs =
  globalForSandbox.__myAtomsLocalProcs ??
  new Map<string, { proc: ChildProcess; port: number }>();
if (process.env.NODE_ENV !== "production") {
  globalForSandbox.__myAtomsLocalProcs = localProcs;
}

export function getSandboxContainerName(sessionId: string): string {
  const safe = sessionId.toLowerCase().replace(/[^a-z0-9_-]/g, "");
  return `my-atoms-sbx-${safe}`;
}

export function getIsolationPolicy(runtimeMode: "docker" | "local-process") {
  if (runtimeMode === "docker") {
    return {
      runtimeMode: "docker" as const,
      image: SANDBOX_IMAGE,
      memoryMb: 256,
      cpus: 0.5,
      pidsLimit: 64,
      nonRootUser: "1000:1000 (node)",
      capDropAll: true,
      noNewPrivileges: true,
      network: `${SANDBOX_NETWORK} (internal, no outbound internet)`,
    };
  }
  return {
    runtimeMode: "local-process" as const,
    image: "host-node-isolated-dir",
    isolatedWorkspace: true,
    strippedEnv: true,
    timeoutEnforced: true,
    note: "Docker Engine 未检测到，当前降级为逐任务隔离目录子进程模式；部署至 Docker 环境自动启用独立容器硬隔离。",
  };
}

async function detectRuntimeMode(): Promise<"docker" | "local-process"> {
  if (process.env.SANDBOX_MODE === "local-process") return "local-process";
  const dockerOk = await isDockerEngineReachable();
  return dockerOk ? "docker" : "local-process";
}

function getFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, "127.0.0.1", () => {
      const addr = srv.address();
      if (addr && typeof addr === "object") {
        const port = addr.port;
        srv.close(() => resolve(port));
      } else {
        srv.close(() => reject(new Error("Could not allocate local port")));
      }
    });
    srv.on("error", reject);
  });
}

async function recordSandboxRun(params: {
  sessionId: string;
  action: SandboxRunDTO["action"];
  runtimeMode: "docker" | "local-process";
  containerId: string | null;
  containerName: string;
  command: string;
  exitCode?: number | null;
  stdout?: string;
  stderr?: string;
  durationMs: number;
  metadata?: Record<string, unknown>;
}): Promise<SandboxRunDTO> {
  const row = {
    id: nanoid(12),
    sessionId: params.sessionId,
    action: params.action,
    runtimeMode: params.runtimeMode,
    containerId: params.containerId,
    containerName: params.containerName,
    command: params.command,
    exitCode: params.exitCode ?? null,
    stdout: (params.stdout || "").slice(0, 12000),
    stderr: (params.stderr || "").slice(0, 12000),
    durationMs: Math.max(1, Math.round(params.durationMs)),
    metadataJson: JSON.stringify(params.metadata || {}),
    createdAt: Date.now(),
  };
  await db.insert(sandboxRuns).values(row);
  return toSandboxRunDTO(row);
}

async function upsertSandboxInstance(
  row: typeof sandboxInstances.$inferInsert
): Promise<SandboxInstanceDTO> {
  const [existing] = await db
    .select()
    .from(sandboxInstances)
    .where(eq(sandboxInstances.sessionId, row.sessionId))
    .limit(1);

  if (existing) {
    await db
      .update(sandboxInstances)
      .set(row)
      .where(eq(sandboxInstances.sessionId, row.sessionId));
    return toSandboxInstanceDTO({ ...existing, ...row });
  }

  await db.insert(sandboxInstances).values(row);
  return toSandboxInstanceDTO(row as typeof sandboxInstances.$inferSelect);
}

export async function getSessionSandboxState(sessionId: string): Promise<{
  instance: SandboxInstanceDTO | null;
  runs: SandboxRunDTO[];
  isolationPolicy: ReturnType<typeof getIsolationPolicy>;
}> {
  const [instRow] = await db
    .select()
    .from(sandboxInstances)
    .where(eq(sandboxInstances.sessionId, sessionId))
    .limit(1);

  const runRows = await db
    .select()
    .from(sandboxRuns)
    .where(eq(sandboxRuns.sessionId, sessionId))
    .orderBy(desc(sandboxRuns.createdAt))
    .limit(40);

  const mode = instRow
    ? instRow.runtimeMode === "docker"
      ? "docker"
      : "local-process"
    : await detectRuntimeMode();

  return {
    instance: instRow ? toSandboxInstanceDTO(instRow) : null,
    runs: runRows.map(toSandboxRunDTO),
    isolationPolicy: getIsolationPolicy(mode),
  };
}

function resolveEntryCommand(
  files: AppArtifactFile[],
  explicitEntry?: string
): { entryCommand: string; filesWithRuntime: AppArtifactFile[] } {
  const normalized = files.map((f) => ({
    path: f.path.trim().replace(/^\/+/, "").replace(/^\.\//, ""),
    content: f.content,
  }));

  if (explicitEntry && explicitEntry.trim()) {
    return { entryCommand: explicitEntry.trim(), filesWithRuntime: normalized };
  }

  const serverFile = normalized.find(
    (f) =>
      f.path === "server.js" ||
      f.path === "server.mjs" ||
      f.path === "src/server.js" ||
      f.path === "src/server.mjs"
  );

  if (serverFile) {
    return {
      entryCommand: `node ${serverFile.path}`,
      filesWithRuntime: normalized,
    };
  }

  // Static HTML/CSS/JS app: inject lightweight zero-dep Node HTTP server so it runs as a real backend process inside the isolated container!
  const hasHelper = normalized.some(
    (f) => f.path === DEFAULT_STATIC_SERVER_FILENAME
  );
  return {
    entryCommand: `node ${DEFAULT_STATIC_SERVER_FILENAME}`,
    filesWithRuntime: hasHelper
      ? normalized
      : [
          ...normalized,
          {
            path: DEFAULT_STATIC_SERVER_FILENAME,
            content: DEFAULT_STATIC_SERVER_SOURCE,
          },
        ],
  };
}

function getLocalWorkspaceDir(sessionId: string): string {
  const safe = sessionId.replace(/[^a-zA-Z0-9_-]/g, "");
  return path.join(LOCAL_SANDBOX_ROOT, safe);
}

function writeFilesToLocalDir(
  workspaceDir: string,
  files: AppArtifactFile[],
  cleanCodeFiles = false
) {
  fs.mkdirSync(workspaceDir, { recursive: true });
  if (cleanCodeFiles) {
    for (const entry of fs.readdirSync(workspaceDir)) {
      // Preserve runtime data/ directory across rollbacks/deploys for data persistence!
      if (entry === "data") continue;
      fs.rmSync(path.join(workspaceDir, entry), {
        recursive: true,
        force: true,
      });
    }
  }

  for (const file of files) {
    const cleanRel = file.path.trim().replace(/^\/+/, "").replace(/^\.\//, "");
    if (!cleanRel || cleanRel.includes("..")) continue;
    const target = path.resolve(workspaceDir, cleanRel);
    if (!target.startsWith(workspaceDir)) continue;
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, file.content, "utf8");
  }
}

async function execInLocalDir(
  workspaceDir: string,
  command: string,
  timeoutMs = 15000
): Promise<{ exitCode: number; stdout: string; stderr: string }> {
  fs.mkdirSync(workspaceDir, { recursive: true });
  return new Promise((resolve) => {
    execFile(
      "/bin/sh",
      ["-c", command],
      {
        cwd: workspaceDir,
        timeout: timeoutMs,
        maxBuffer: 1024 * 1024,
        // Strip host secrets from sandbox child process!
        env: {
          PATH: process.env.PATH || "/usr/local/bin:/usr/bin:/bin",
          NODE_ENV: "production",
          HOME: workspaceDir,
        },
      },
      (error, stdout, stderr) => {
        const code =
          error && typeof (error as { code?: number }).code === "number"
            ? (error as { code: number }).code
            : error
            ? 1
            : 0;
        resolve({
          exitCode: code,
          stdout: String(stdout || "").slice(0, 12000),
          stderr: String(stderr || (error?.message ?? "")).slice(0, 12000),
        });
      }
    );
  });
}

async function waitForHttpReady(
  url: string,
  timeoutMs = 6000
): Promise<{ ok: boolean; status: number; error?: string }> {
  const deadline = Date.now() + timeoutMs;
  let lastErr = "Connection refused";
  while (Date.now() < deadline) {
    try {
      const controller = new AbortController();
      const t = setTimeout(() => controller.abort(), 1200);
      const res = await fetch(url, {
        method: "GET",
        signal: controller.signal,
      });
      clearTimeout(t);
      if (res.status >= 200 && res.status < 500) {
        return { ok: true, status: res.status };
      }
      lastErr = `HTTP ${res.status}`;
    } catch (err) {
      lastErr = err instanceof Error ? err.message : String(err);
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  return { ok: false, status: 0, error: lastErr };
}

export async function ensureTaskSandbox(
  sessionId: string
): Promise<{ instance: SandboxInstanceDTO; run?: SandboxRunDTO }> {
  const mode = await detectRuntimeMode();
  const containerName = getSandboxContainerName(sessionId);

  const [existing] = await db
    .select()
    .from(sandboxInstances)
    .where(eq(sandboxInstances.sessionId, sessionId))
    .limit(1);

  if (mode === "docker") {
    const inspected = await inspectContainer(containerName).catch(() => null);
    if (inspected && inspected.State.Running) {
      const inst = await upsertSandboxInstance({
        sessionId,
        runtimeMode: "docker",
        containerId: inspected.Id.slice(0, 12),
        containerName,
        image: SANDBOX_IMAGE,
        status: existing?.status === "running" ? "running" : "stopped",
        port: SANDBOX_DOCKER_PORT,
        entryCommand: existing?.entryCommand || "",
        activeArtifactId: existing?.activeArtifactId ?? null,
        activeVersion: existing?.activeVersion ?? null,
        recoveryCount: existing?.recoveryCount ?? 0,
        lastError: null,
        updatedAt: Date.now(),
      });
      return { instance: inst };
    }

    const start = Date.now();
    const { containerId } = await createAndStartIsolatedContainer({
      name: containerName,
      sessionId,
      image: SANDBOX_IMAGE,
      networkName: SANDBOX_NETWORK,
      port: SANDBOX_DOCKER_PORT,
    });
    const durationMs = Date.now() - start;

    const inst = await upsertSandboxInstance({
      sessionId,
      runtimeMode: "docker",
      containerId,
      containerName,
      image: SANDBOX_IMAGE,
      status: "stopped",
      port: SANDBOX_DOCKER_PORT,
      entryCommand: existing?.entryCommand || "",
      activeArtifactId: existing?.activeArtifactId ?? null,
      activeVersion: existing?.activeVersion ?? null,
      recoveryCount: existing?.recoveryCount ?? 0,
      lastError: null,
      updatedAt: Date.now(),
    });

    const run = await recordSandboxRun({
      sessionId,
      action: "create_container",
      runtimeMode: "docker",
      containerId,
      containerName,
      command: `docker run -d --name ${containerName} --memory=256m --cpus=0.5 --pids-limit=64 --cap-drop=ALL --user=1000:1000 --network=${SANDBOX_NETWORK} ${SANDBOX_IMAGE}`,
      exitCode: 0,
      stdout: `Isolated task container created: ${containerId} (${containerName})`,
      durationMs,
      metadata: getIsolationPolicy("docker"),
    });

    return { instance: inst, run };
  }

  // Local isolated process fallback (macOS dev without Docker)
  const workspaceDir = getLocalWorkspaceDir(sessionId);
  const start = Date.now();
  fs.mkdirSync(workspaceDir, { recursive: true });
  const runningEntry = localProcs.get(sessionId);
  const port = runningEntry?.port || existing?.port || (await getFreePort());
  const isAlive = Boolean(runningEntry && runningEntry.proc.exitCode === null);

  const inst = await upsertSandboxInstance({
    sessionId,
    runtimeMode: "local-process",
    containerId: isAlive ? `proc-${runningEntry!.proc.pid}` : existing?.containerId ?? `dir-${sessionId.slice(0, 8)}`,
    containerName,
    image: "host-node-isolated-dir",
    status: isAlive ? "running" : "stopped",
    port,
    entryCommand: existing?.entryCommand || "",
    activeArtifactId: existing?.activeArtifactId ?? null,
    activeVersion: existing?.activeVersion ?? null,
    recoveryCount: existing?.recoveryCount ?? 0,
    lastError: null,
    updatedAt: Date.now(),
  });

  if (!existing) {
    const run = await recordSandboxRun({
      sessionId,
      action: "create_container",
      runtimeMode: "local-process",
      containerId: inst.containerId,
      containerName,
      command: `init isolated workspace ${workspaceDir}`,
      exitCode: 0,
      stdout: `Isolated local workspace ready: ${workspaceDir}`,
      durationMs: Date.now() - start,
      metadata: getIsolationPolicy("local-process"),
    });
    return { instance: inst, run };
  }

  return { instance: inst };
}

export async function execInTaskSandbox(
  sessionId: string,
  command: string,
  timeoutMs = 20000
): Promise<{ run: SandboxRunDTO; instance: SandboxInstanceDTO }> {
  const { instance } = await ensureTaskSandbox(sessionId);
  const start = Date.now();

  let result: { exitCode: number; stdout: string; stderr: string };
  if (instance.runtimeMode === "docker" && instance.containerId) {
    result = await execInContainer(instance.containerId, command, {
      timeoutMs,
    });
  } else {
    result = await execInLocalDir(
      getLocalWorkspaceDir(sessionId),
      command,
      timeoutMs
    );
  }

  const run = await recordSandboxRun({
    sessionId,
    action: "exec",
    runtimeMode: instance.runtimeMode,
    containerId: instance.containerId,
    containerName: instance.containerName,
    command,
    exitCode: result.exitCode,
    stdout: result.stdout,
    stderr: result.stderr,
    durationMs: Date.now() - start,
  });

  return { run, instance };
}

export async function deployFilesToTaskSandbox(params: {
  sessionId: string;
  files: AppArtifactFile[];
  entryCommand?: string;
  artifactId: string;
  version: number;
  cleanExistingCode?: boolean;
  actionTag?: "write_files" | "rollback" | "fault_recovery";
}): Promise<{
  instance: SandboxInstanceDTO;
  verification: { ok: boolean; stdout: string; stderr: string; exitCode: number };
  health: { ok: boolean; status: number; error?: string };
  latestRun: SandboxRunDTO;
}> {
  const {
    sessionId,
    files,
    entryCommand: explicitEntry,
    artifactId,
    version,
    cleanExistingCode = false,
  } = params;

  const { instance: baseInst } = await ensureTaskSandbox(sessionId);
  const { entryCommand, filesWithRuntime } = resolveEntryCommand(
    files,
    explicitEntry
  );

  // 1. Write files into isolated task filesystem
  const writeStart = Date.now();
  if (baseInst.runtimeMode === "docker" && baseInst.containerId) {
    if (cleanExistingCode) {
      await execInContainer(
        baseInst.containerId,
        "find /home/node/workspace -mindepth 1 -maxdepth 1 ! -name 'data' -exec rm -rf {} +"
      );
    }
    const tar = buildTarBuffer(filesWithRuntime);
    await putTarArchive(baseInst.containerId, "/home/node/workspace", tar);
  } else {
    writeFilesToLocalDir(
      getLocalWorkspaceDir(sessionId),
      filesWithRuntime,
      cleanExistingCode
    );
  }

  await recordSandboxRun({
    sessionId,
    action: "write_files",
    runtimeMode: baseInst.runtimeMode,
    containerId: baseInst.containerId,
    containerName: baseInst.containerName,
    command: `write ${filesWithRuntime.length} file(s) -> /workspace (v${version})`,
    exitCode: 0,
    stdout: filesWithRuntime.map((f) => f.path).join("\n"),
    durationMs: Date.now() - writeStart,
    metadata: { version, artifactId, fileCount: filesWithRuntime.length },
  });

  // 2. Run syntax check on all backend/server JS files inside the isolated sandbox
  const jsFiles = filesWithRuntime
    .map((f) => f.path)
    .filter((p) => p.endsWith(".js") || p.endsWith(".mjs"));

  let verification = { ok: true, stdout: "Syntax check passed", stderr: "", exitCode: 0 };
  if (jsFiles.length > 0) {
    const checkCmd = jsFiles
      .map((p) => `node --check '${p.replace(/'/g, "'\\''")}'`)
      .join(" && ");
    const { run: checkRun } = await execInTaskSandbox(sessionId, checkCmd, 10000);
    verification = {
      ok: checkRun.exitCode === 0,
      stdout: checkRun.stdout || `node --check OK (${jsFiles.join(", ")})`,
      stderr: checkRun.stderr,
      exitCode: checkRun.exitCode ?? 0,
    };
  }

  // 3. Start/Restart HTTP server inside isolated sandbox
  const startServerAt = Date.now();
  let finalPort = baseInst.port;
  let finalContainerId = baseInst.containerId;
  let serverStartupLogs = "";

  if (baseInst.runtimeMode === "docker" && baseInst.containerId) {
    finalPort = SANDBOX_DOCKER_PORT;
    const escapedEntry = entryCommand.replace(/"/g, '\\"');
    const restartScript = [
      "if [ -f /tmp/atoms-app.pid ]; then kill $(cat /tmp/atoms-app.pid) 2>/dev/null || true; sleep 0.15; fi",
      `PORT=${finalPort} HOST=0.0.0.0 nohup sh -c "${escapedEntry}" > /tmp/atoms-app.log 2>&1 &`,
      "echo $! > /tmp/atoms-app.pid",
      "sleep 0.35",
      "cat /tmp/atoms-app.log 2>/dev/null || true",
    ].join("\n");

    const startRes = await execInContainer(baseInst.containerId, restartScript, {
      timeoutMs: 12000,
    });
    serverStartupLogs = [startRes.stdout, startRes.stderr]
      .filter(Boolean)
      .join("\n");
  } else {
    // Stop existing local server process if any
    const prev = localProcs.get(sessionId);
    if (prev) {
      try {
        prev.proc.kill("SIGKILL");
      } catch {
        // ignore
      }
      localProcs.delete(sessionId);
    }

    finalPort = await getFreePort();
    const workspaceDir = getLocalWorkspaceDir(sessionId);
    const child = spawn("/bin/sh", ["-c", entryCommand], {
      cwd: workspaceDir,
      stdio: ["ignore", "pipe", "pipe"],
      env: {
        PATH: process.env.PATH || "/usr/local/bin:/usr/bin:/bin",
        NODE_ENV: "production",
        PORT: String(finalPort),
        HOST: "127.0.0.1",
        HOME: workspaceDir,
      },
    });

    const logChunks: string[] = [];
    child.stdout?.on("data", (d: Buffer) => logChunks.push(d.toString("utf8")));
    child.stderr?.on("data", (d: Buffer) => logChunks.push(d.toString("utf8")));
    child.on("exit", () => {
      const cur = localProcs.get(sessionId);
      if (cur?.proc === child) {
        localProcs.delete(sessionId);
      }
    });

    localProcs.set(sessionId, { proc: child, port: finalPort });
    finalContainerId = `proc-${child.pid}`;
    await new Promise((r) => setTimeout(r, 350));
    serverStartupLogs = logChunks.join("").trim();
  }

  // 4. Verify live HTTP health against isolated sandbox upstream
  const upstreamBase =
    baseInst.runtimeMode === "docker"
      ? `http://${baseInst.containerName}:${finalPort}`
      : `http://127.0.0.1:${finalPort}`;

  const health = await waitForHttpReady(`${upstreamBase}/`, 6000);

  // Pull extra stderr logs if healthcheck failed in Docker
  if (!health.ok && baseInst.runtimeMode === "docker" && baseInst.containerId) {
    const logRes = await execInContainer(
      baseInst.containerId,
      "cat /tmp/atoms-app.log 2>/dev/null || true",
      { timeoutMs: 4000 }
    ).catch(() => ({ stdout: "", stderr: "", exitCode: 0 }));
    if (logRes.stdout) {
      serverStartupLogs = logRes.stdout;
    }
  }

  const startRun = await recordSandboxRun({
    sessionId,
    action: "start_server",
    runtimeMode: baseInst.runtimeMode,
    containerId: finalContainerId,
    containerName: baseInst.containerName,
    command: entryCommand,
    exitCode: health.ok ? 0 : 1,
    stdout:
      serverStartupLogs ||
      `Server listening on ${upstreamBase} (HTTP ${health.status})`,
    stderr: health.ok ? "" : health.error || "Health check failed",
    durationMs: Date.now() - startServerAt,
    metadata: {
      version,
      artifactId,
      upstream: upstreamBase,
      healthStatus: health.status,
    },
  });

  const updatedInstance = await upsertSandboxInstance({
    sessionId,
    runtimeMode: baseInst.runtimeMode,
    containerId: finalContainerId,
    containerName: baseInst.containerName,
    image: baseInst.image,
    status: health.ok ? "running" : "crashed",
    port: finalPort,
    entryCommand,
    activeArtifactId: artifactId,
    activeVersion: version,
    recoveryCount: baseInst.recoveryCount,
    lastError: health.ok ? null : health.error || "Server failed to start",
    updatedAt: Date.now(),
  });

  return {
    instance: updatedInstance,
    verification,
    health,
    latestRun: startRun,
  };
}

export async function recoverTaskSandbox(
  sessionId: string,
  reason = "Detected container/process fault"
): Promise<{ instance: SandboxInstanceDTO; run: SandboxRunDTO }> {
  const start = Date.now();
  const [instRow] = await db
    .select()
    .from(sandboxInstances)
    .where(eq(sandboxInstances.sessionId, sessionId))
    .limit(1);

  // Find target artifact snapshot (activeArtifactId or latest version)
  let targetArtifact: AppArtifactDTO | null = null;
  if (instRow?.activeArtifactId) {
    const [row] = await db
      .select()
      .from(appArtifacts)
      .where(eq(appArtifacts.id, instRow.activeArtifactId))
      .limit(1);
    if (row) targetArtifact = toAppArtifactDTO(row);
  }
  if (!targetArtifact) {
    const [latest] = await db
      .select()
      .from(appArtifacts)
      .where(eq(appArtifacts.sessionId, sessionId))
      .orderBy(desc(appArtifacts.version))
      .limit(1);
    if (latest) targetArtifact = toAppArtifactDTO(latest);
  }

  if (!targetArtifact) {
    throw new Error("没有可用于故障恢复的应用版本快照。");
  }

  const nextRecoveryCount = (instRow?.recoveryCount ?? 0) + 1;
  const oldContainerId = instRow?.containerId ?? "none";

  const deployed = await deployFilesToTaskSandbox({
    sessionId,
    files: targetArtifact.files,
    entryCommand: targetArtifact.entryCommand || undefined,
    artifactId: targetArtifact.id,
    version: targetArtifact.version,
    cleanExistingCode: true,
    actionTag: "fault_recovery",
  });

  const finalInstance = await upsertSandboxInstance({
    ...deployed.instance,
    recoveryCount: nextRecoveryCount,
    updatedAt: Date.now(),
  });

  const recoveryRun = await recordSandboxRun({
    sessionId,
    action: "fault_recovery",
    runtimeMode: finalInstance.runtimeMode,
    containerId: finalInstance.containerId,
    containerName: finalInstance.containerName,
    command: `auto-recover from snapshot v${targetArtifact.version}`,
    exitCode: deployed.health.ok ? 0 : 1,
    stdout: `原因: ${reason}\n旧实例: ${oldContainerId} → 新实例: ${finalInstance.containerId}\n已从 SQLite 快照 v${targetArtifact.version} 恢复 ${targetArtifact.files.length} 个文件并重启服务（HTTP ${deployed.health.status}，累计恢复 ${nextRecoveryCount} 次）`,
    stderr: deployed.health.ok ? "" : deployed.health.error || "",
    durationMs: Date.now() - start,
    metadata: {
      oldContainerId,
      newContainerId: finalInstance.containerId,
      restoredVersion: targetArtifact.version,
      recoveryCount: nextRecoveryCount,
    },
  });

  return { instance: finalInstance, run: recoveryRun };
}

export async function simulateFaultAndRecover(sessionId: string): Promise<{
  instance: SandboxInstanceDTO;
  faultRun: SandboxRunDTO;
  recoveryRun: SandboxRunDTO;
}> {
  const [instRow] = await db
    .select()
    .from(sandboxInstances)
    .where(eq(sandboxInstances.sessionId, sessionId))
    .limit(1);

  if (!instRow) {
    throw new Error("当前会话尚未启动后端沙箱实例，请先生成一个应用。");
  }

  const faultStart = Date.now();
  const killedId = instRow.containerId;

  if (instRow.runtimeMode === "docker") {
    await removeContainerForce(instRow.containerName).catch(() => {});
  } else {
    const entry = localProcs.get(sessionId);
    if (entry) {
      try {
        entry.proc.kill("SIGKILL");
      } catch {
        // ignore
      }
      localProcs.delete(sessionId);
    }
  }

  await db
    .update(sandboxInstances)
    .set({
      status: "crashed",
      lastError: "Simulated fatal crash (SIGKILL)",
      updatedAt: Date.now(),
    })
    .where(eq(sandboxInstances.sessionId, sessionId));

  const faultRun = await recordSandboxRun({
    sessionId,
    action: "fault_inject",
    runtimeMode: instRow.runtimeMode === "docker" ? "docker" : "local-process",
    containerId: killedId,
    containerName: instRow.containerName,
    command:
      instRow.runtimeMode === "docker"
        ? `docker rm -f ${instRow.containerName}`
        : `kill -9 ${killedId}`,
    exitCode: 137,
    stdout: "",
    stderr: `Simulated SIGKILL crash on ${killedId} (${instRow.containerName})`,
    durationMs: Date.now() - faultStart,
  });

  const { instance, run: recoveryRun } = await recoverTaskSandbox(
    sessionId,
    "模拟容器异常终止（SIGKILL 137）触发自动重建"
  );

  return { instance, faultRun, recoveryRun };
}

export async function rollbackTaskSandbox(
  sessionId: string,
  targetArtifactId: string
): Promise<{
  instance: SandboxInstanceDTO;
  artifact: AppArtifactDTO;
  run: SandboxRunDTO;
}> {
  const start = Date.now();
  const [artifactRow] = await db
    .select()
    .from(appArtifacts)
    .where(
      and(
        eq(appArtifacts.id, targetArtifactId),
        eq(appArtifacts.sessionId, sessionId)
      )
    )
    .limit(1);

  if (!artifactRow) {
    throw new Error("目标历史版本不存在。");
  }

  const artifact = toAppArtifactDTO(artifactRow);

  const deployed = await deployFilesToTaskSandbox({
    sessionId,
    files: artifact.files,
    entryCommand: artifact.entryCommand || undefined,
    artifactId: artifact.id,
    version: artifact.version,
    cleanExistingCode: true,
    actionTag: "rollback",
  });

  const run = await recordSandboxRun({
    sessionId,
    action: "rollback",
    runtimeMode: deployed.instance.runtimeMode,
    containerId: deployed.instance.containerId,
    containerName: deployed.instance.containerName,
    command: `rollback workspace -> v${artifact.version} (${artifact.title})`,
    exitCode: deployed.health.ok ? 0 : 1,
    stdout: `已将后端沙箱工作区回退至 v${artifact.version}（${artifact.files.length} 个文件）并重启服务（HTTP ${deployed.health.status}）。后续对话将基于 v${artifact.version} 继续迭代。`,
    stderr: deployed.health.ok ? "" : deployed.health.error || "",
    durationMs: Date.now() - start,
    metadata: { targetVersion: artifact.version, targetArtifactId: artifact.id },
  });

  // Persist a clear context handoff message so the Agent knows we rolled back and continues cleanly from vN
  await db.insert(messages).values({
    id: nanoid(12),
    sessionId,
    role: "assistant",
    content: `已将后端隔离沙箱与预览环境回退至 **v${artifact.version}（${artifact.title}）** 并重启服务。后续修改将直接基于 v${artifact.version} 的源码继续迭代。`,
    reasoning: "",
    toolCallsJson: null,
    toolCallId: null,
    toolName: null,
    status: "completed",
    metadataJson: JSON.stringify({
      trace: {
        startedAt: start,
        endedAt: Date.now(),
        durationMs: Math.max(1, Date.now() - start),
        model: "sandbox-rollback",
      },
    }),
    createdAt: Date.now(),
  });

  return { instance: deployed.instance, artifact, run };
}

export async function stopAndDestroyTaskSandbox(
  sessionId: string
): Promise<void> {
  const [instRow] = await db
    .select()
    .from(sandboxInstances)
    .where(eq(sandboxInstances.sessionId, sessionId))
    .limit(1);

  const containerName = instRow?.containerName || getSandboxContainerName(sessionId);

  if (instRow?.runtimeMode === "docker" || (await isDockerEngineReachable())) {
    await removeContainerForce(containerName).catch(() => {});
  }

  const localEntry = localProcs.get(sessionId);
  if (localEntry) {
    try {
      localEntry.proc.kill("SIGKILL");
    } catch {
      // ignore
    }
    localProcs.delete(sessionId);
  }

  if (instRow) {
    await db
      .update(sandboxInstances)
      .set({ status: "stopped", updatedAt: Date.now() })
      .where(eq(sandboxInstances.sessionId, sessionId));
  }
}

export async function resolveLiveSandboxUpstream(sessionId: string): Promise<{
  upstreamBase: string;
  instance: SandboxInstanceDTO;
}> {
  const [instRow] = await db
    .select()
    .from(sandboxInstances)
    .where(eq(sandboxInstances.sessionId, sessionId))
    .limit(1);

  if (!instRow) {
    // Check if session has any app_artifact we can auto-boot into a sandbox
    const [latest] = await db
      .select()
      .from(appArtifacts)
      .where(eq(appArtifacts.sessionId, sessionId))
      .orderBy(desc(appArtifacts.version))
      .limit(1);

    if (!latest) {
      throw new Error("当前会话暂无可运行的沙箱应用。");
    }
    const { instance } = await recoverTaskSandbox(
      sessionId,
      "首次访问代理，从持久化快照自动冷启动沙箱"
    );
    return {
      upstreamBase:
        instance.runtimeMode === "docker"
          ? `http://${instance.containerName}:${instance.port}`
          : `http://127.0.0.1:${instance.port}`,
      instance,
    };
  }

  const inst = toSandboxInstanceDTO(instRow);

  // Verify liveness; auto-recover transparently if container/process died or main server restarted!
  let alive = false;
  if (inst.runtimeMode === "docker") {
    const inspected = await inspectContainer(inst.containerName).catch(
      () => null
    );
    alive = Boolean(inspected?.State.Running);
  } else {
    const entry = localProcs.get(sessionId);
    alive = Boolean(entry && entry.proc.exitCode === null);
  }

  if (!alive || inst.status !== "running") {
    const { instance: recovered } = await recoverTaskSandbox(
      sessionId,
      inst.status === "crashed"
        ? "访问时检测到实例崩溃，自动触发故障恢复"
        : "服务重启或容器休眠后访问，自动从 SQLite 快照重建运行实例"
    );
    return {
      upstreamBase:
        recovered.runtimeMode === "docker"
          ? `http://${recovered.containerName}:${recovered.port}`
          : `http://127.0.0.1:${recovered.port}`,
      instance: recovered,
    };
  }

  return {
    upstreamBase:
      inst.runtimeMode === "docker"
        ? `http://${inst.containerName}:${inst.port}`
        : `http://127.0.0.1:${inst.port}`,
    instance: inst,
  };
}
