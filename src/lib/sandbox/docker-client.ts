import http from "node:http";
import fs from "node:fs";

export interface DockerEndpoint {
  socketPath?: string;
  host?: string;
  port?: number;
}

export function resolveDockerEndpoint(): DockerEndpoint | null {
  const dockerHost = process.env.DOCKER_HOST?.trim();
  if (dockerHost) {
    if (dockerHost.startsWith("unix://")) {
      const sock = dockerHost.slice("unix://".length);
      return fs.existsSync(sock) ? { socketPath: sock } : null;
    }
    try {
      const parsed = new URL(
        dockerHost.startsWith("tcp://")
          ? dockerHost.replace("tcp://", "http://")
          : dockerHost
      );
      return {
        host: parsed.hostname,
        port: Number(parsed.port) || 2375,
      };
    } catch {
      return null;
    }
  }

  if (fs.existsSync("/var/run/docker.sock")) {
    return { socketPath: "/var/run/docker.sock" };
  }

  return null;
}

interface DockerResponse {
  status: number;
  body: Buffer;
}

function dockerRequest(
  method: string,
  path: string,
  options: {
    body?: Buffer | string;
    contentType?: string;
    timeoutMs?: number;
  } = {}
): Promise<DockerResponse> {
  const endpoint = resolveDockerEndpoint();
  if (!endpoint) {
    return Promise.reject(new Error("Docker Engine endpoint unavailable"));
  }

  return new Promise((resolve, reject) => {
    const bodyBuf =
      options.body === undefined
        ? undefined
        : Buffer.isBuffer(options.body)
        ? options.body
        : Buffer.from(options.body, "utf8");

    const headers: Record<string, string | number> = {};
    if (options.contentType) headers["Content-Type"] = options.contentType;
    if (bodyBuf) headers["Content-Length"] = bodyBuf.length;

    const req = http.request(
      {
        socketPath: endpoint.socketPath,
        host: endpoint.host,
        port: endpoint.port,
        method,
        path,
        headers,
        timeout: options.timeoutMs ?? 20000,
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (chunk: Buffer) => chunks.push(chunk));
        res.on("end", () => {
          resolve({
            status: res.statusCode ?? 0,
            body: Buffer.concat(chunks),
          });
        });
      }
    );

    req.on("timeout", () => {
      req.destroy(new Error(`Docker API timeout: ${method} ${path}`));
    });
    req.on("error", reject);

    if (bodyBuf) req.write(bodyBuf);
    req.end();
  });
}

let cachedDockerReachable: { value: boolean; checkedAt: number } | null = null;

export async function isDockerEngineReachable(): Promise<boolean> {
  if (
    cachedDockerReachable &&
    Date.now() - cachedDockerReachable.checkedAt < 15_000
  ) {
    return cachedDockerReachable.value;
  }

  try {
    const res = await dockerRequest("GET", "/_ping", { timeoutMs: 1800 });
    const ok = res.status === 200;
    cachedDockerReachable = { value: ok, checkedAt: Date.now() };
    return ok;
  } catch {
    cachedDockerReachable = { value: false, checkedAt: Date.now() };
    return false;
  }
}

export async function ensureDockerImage(image: string): Promise<void> {
  const check = await dockerRequest(
    "GET",
    `/images/${encodeURIComponent(image)}/json`,
    { timeoutMs: 5000 }
  );
  if (check.status === 200) return;

  const [fromImage, tag = "latest"] = image.split(":");
  const pull = await dockerRequest(
    "POST",
    `/images/create?fromImage=${encodeURIComponent(
      fromImage
    )}&tag=${encodeURIComponent(tag)}`,
    { timeoutMs: 120_000 }
  );
  if (pull.status >= 400) {
    throw new Error(
      `Failed to pull sandbox image ${image}: ${pull.body.toString("utf8")}`
    );
  }
}

export interface DockerContainerInspect {
  Id: string;
  Name: string;
  State: {
    Status: string;
    Running: boolean;
    OOMKilled?: boolean;
    ExitCode?: number;
  };
}

export async function inspectContainer(
  idOrName: string
): Promise<DockerContainerInspect | null> {
  const res = await dockerRequest(
    "GET",
    `/containers/${encodeURIComponent(idOrName)}/json`,
    { timeoutMs: 5000 }
  );
  if (res.status === 404) return null;
  if (res.status >= 400) {
    throw new Error(
      `Docker inspect failed (${res.status}): ${res.body.toString("utf8")}`
    );
  }
  return JSON.parse(res.body.toString("utf8")) as DockerContainerInspect;
}

export async function removeContainerForce(idOrName: string): Promise<void> {
  const res = await dockerRequest(
    "DELETE",
    `/containers/${encodeURIComponent(idOrName)}?force=true&v=true`,
    { timeoutMs: 10000 }
  );
  if (res.status >= 400 && res.status !== 404) {
    throw new Error(
      `Docker remove failed (${res.status}): ${res.body.toString("utf8")}`
    );
  }
}

export async function createAndStartIsolatedContainer(params: {
  name: string;
  sessionId: string;
  image: string;
  networkName: string;
  port: number;
  memoryMb?: number;
  cpus?: number;
  pidsLimit?: number;
}): Promise<{ containerId: string }> {
  const {
    name,
    sessionId,
    image,
    networkName,
    port,
    memoryMb = 256,
    cpus = 0.5,
    pidsLimit = 64,
  } = params;

  await ensureDockerImage(image);
  // Remove any stale container with the same name first
  await removeContainerForce(name).catch(() => {});

  const memoryBytes = memoryMb * 1024 * 1024;
  const payload = {
    Image: image,
    User: "1000:1000",
    WorkingDir: "/home/node",
    Env: [
      "NODE_ENV=production",
      `PORT=${port}`,
      "HOST=0.0.0.0",
      `SANDBOX_SESSION_ID=${sessionId}`,
    ],
    ExposedPorts: {
      [`${port}/tcp`]: {},
    },
    Cmd: ["sh", "-c", "mkdir -p /home/node/workspace && sleep infinity"],
    Labels: {
      "my-atoms.sandbox": "true",
      "my-atoms.session-id": sessionId,
    },
    HostConfig: {
      Memory: memoryBytes,
      MemorySwap: memoryBytes,
      NanoCpus: Math.round(cpus * 1_000_000_000),
      PidsLimit: pidsLimit,
      CapDrop: ["ALL"],
      SecurityOpt: ["no-new-privileges:true"],
      NetworkMode: networkName,
    },
  };

  const created = await dockerRequest(
    "POST",
    `/containers/create?name=${encodeURIComponent(name)}`,
    {
      body: JSON.stringify(payload),
      contentType: "application/json",
      timeoutMs: 15000,
    }
  );

  if (created.status >= 400) {
    throw new Error(
      `Docker create container failed (${created.status}): ${created.body.toString(
        "utf8"
      )}`
    );
  }

  const { Id } = JSON.parse(created.body.toString("utf8")) as { Id: string };
  const started = await dockerRequest(
    "POST",
    `/containers/${encodeURIComponent(Id)}/start`,
    { timeoutMs: 15000 }
  );

  if (started.status >= 400 && started.status !== 304) {
    throw new Error(
      `Docker start container failed (${started.status}): ${started.body.toString(
        "utf8"
      )}`
    );
  }

  // Wait briefly for mkdir -p /home/node/workspace
  await new Promise((r) => setTimeout(r, 150));

  return { containerId: Id.slice(0, 12) };
}

export async function putTarArchive(
  containerId: string,
  targetPath: string,
  tarBuffer: Buffer
): Promise<void> {
  const res = await dockerRequest(
    "PUT",
    `/containers/${encodeURIComponent(
      containerId
    )}/archive?path=${encodeURIComponent(targetPath)}`,
    {
      body: tarBuffer,
      contentType: "application/x-tar",
      timeoutMs: 20000,
    }
  );
  if (res.status >= 400) {
    throw new Error(
      `Docker archive upload failed (${res.status}): ${res.body.toString("utf8")}`
    );
  }
}

function demuxDockerStream(buffer: Buffer): { stdout: string; stderr: string } {
  let offset = 0;
  const outChunks: Buffer[] = [];
  const errChunks: Buffer[] = [];

  while (offset + 8 <= buffer.length) {
    const streamType = buffer[offset];
    const size = buffer.readUInt32BE(offset + 4);
    offset += 8;
    if (offset + size > buffer.length) {
      outChunks.push(buffer.subarray(offset));
      break;
    }
    const payload = buffer.subarray(offset, offset + size);
    if (streamType === 2) {
      errChunks.push(payload);
    } else {
      outChunks.push(payload);
    }
    offset += size;
  }

  // If payload was not multiplexed (raw output), return as stdout
  if (outChunks.length === 0 && errChunks.length === 0 && buffer.length > 0) {
    return { stdout: buffer.toString("utf8"), stderr: "" };
  }

  return {
    stdout: Buffer.concat(outChunks).toString("utf8"),
    stderr: Buffer.concat(errChunks).toString("utf8"),
  };
}

export async function execInContainer(
  containerId: string,
  command: string,
  options: { timeoutMs?: number; workingDir?: string } = {}
): Promise<{ exitCode: number; stdout: string; stderr: string }> {
  const createRes = await dockerRequest(
    "POST",
    `/containers/${encodeURIComponent(containerId)}/exec`,
    {
      body: JSON.stringify({
        AttachStdout: true,
        AttachStderr: true,
        Tty: false,
        User: "1000:1000",
        WorkingDir: options.workingDir || "/home/node/workspace",
        Cmd: ["sh", "-c", command],
      }),
      contentType: "application/json",
      timeoutMs: 10000,
    }
  );

  if (createRes.status >= 400) {
    throw new Error(
      `Docker exec create failed (${createRes.status}): ${createRes.body.toString(
        "utf8"
      )}`
    );
  }

  const { Id: execId } = JSON.parse(createRes.body.toString("utf8")) as {
    Id: string;
  };

  const startRes = await dockerRequest(
    "POST",
    `/exec/${encodeURIComponent(execId)}/start`,
    {
      body: JSON.stringify({ Detach: false, Tty: false }),
      contentType: "application/json",
      timeoutMs: options.timeoutMs ?? 20000,
    }
  );

  if (startRes.status >= 400) {
    throw new Error(
      `Docker exec start failed (${startRes.status}): ${startRes.body.toString(
        "utf8"
      )}`
    );
  }

  const { stdout, stderr } = demuxDockerStream(startRes.body);

  const inspectRes = await dockerRequest(
    "GET",
    `/exec/${encodeURIComponent(execId)}/json`,
    { timeoutMs: 5000 }
  );
  let exitCode = 0;
  if (inspectRes.status === 200) {
    const info = JSON.parse(inspectRes.body.toString("utf8")) as {
      ExitCode?: number;
    };
    exitCode = info.ExitCode ?? 0;
  }

  return {
    exitCode,
    stdout: stdout.slice(0, 12000),
    stderr: stderr.slice(0, 12000),
  };
}
