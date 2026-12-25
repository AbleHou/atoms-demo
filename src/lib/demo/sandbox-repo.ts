import type {
  GitHubIssueSummary,
  GitHubTreeItem,
} from "@/lib/types";

export const DEMO_REPO_OWNER = "my-atoms-demo";
export const DEMO_REPO_NAME = "task-queue-engine";
export const DEMO_BASE_BRANCH = "main";

export function isDemoRepo(
  owner: string | null | undefined,
  repo: string | null | undefined
): boolean {
  return owner === DEMO_REPO_OWNER && repo === DEMO_REPO_NAME;
}

export const DEMO_FILES: Record<string, string> = {
  "README.md": `# task-queue-engine

轻量级高并发分布式任务队列引擎（TypeScript）。

## 核心特性
- 基于 Lease 租约的任务抢占与心跳续期
- 状态机驱动的任务生命周期管理（\`pending\` → \`running\` → \`succeeded\` / \`failed\` / \`dead_letter\`）
- 指数退避重试与死信队列支持

## 目录结构
- \`src/types.ts\` — 核心领域模型与错误码定义
- \`src/state-machine.ts\` — 状态机转移表与守卫校验
- \`src/queue.ts\` — 队列调度、抢占与 ACK/NACK 实现
- \`src/worker.ts\` — 消费者 Worker 池与心跳循环
- \`tests/queue.test.ts\` — 并发与超时场景单元测试
`,

  "package.json": `{
  "name": "task-queue-engine",
  "version": "1.2.0",
  "type": "module",
  "scripts": {
    "test": "vitest run",
    "typecheck": "tsc --noEmit"
  },
  "dependencies": {
    "nanoid": "^5.1.5"
  },
  "devDependencies": {
    "typescript": "^5.8.0",
    "vitest": "^3.1.0"
  }
}
`,

  "src/types.ts": `export type TaskStatus =
  | "delayed"
  | "pending"
  | "running"
  | "succeeded"
  | "failed"
  | "dead_letter";

export interface TaskRecord<TPayload = Record<string, unknown>> {
  id: string;
  queue: string;
  payload: TPayload;
  status: TaskStatus;
  attempts: number;
  maxAttempts: number;
  leaseOwner: string | null;
  leaseExpiresAt: number | null;
  scheduledAt: number;
  createdAt: number;
  updatedAt: number;
  lastError?: string;
}

export interface ClaimOptions {
  workerId: string;
  leaseDurationMs: number;
  now?: number;
}

export interface CompleteOptions {
  workerId: string;
  now?: number;
}
`,

  "src/state-machine.ts": `import type { TaskStatus } from "./types";

export type TaskEvent =
  | "SCHEDULE_REACHED"
  | "CLAIM"
  | "COMPLETE"
  | "FAIL_RETRYABLE"
  | "FAIL_FATAL"
  | "LEASE_EXPIRED";

const TRANSITIONS: Record<TaskStatus, Partial<Record<TaskEvent, TaskStatus>>> = {
  delayed: {
    SCHEDULE_REACHED: "pending",
  },
  pending: {
    CLAIM: "running",
  },
  running: {
    COMPLETE: "succeeded",
    FAIL_RETRYABLE: "delayed",
    FAIL_FATAL: "dead_letter",
    LEASE_EXPIRED: "pending",
  },
  failed: {
    FAIL_RETRYABLE: "delayed",
  },
  succeeded: {},
  dead_letter: {},
};

export function assertTransition(
  current: TaskStatus,
  event: TaskEvent
): TaskStatus {
  const next = TRANSITIONS[current]?.[event];
  if (!next) {
    throw new Error(
      \`Invalid task state transition: \${current} --(\${event})--> ?\`
    );
  }
  return next;
}
`,

  "src/queue.ts": `import { assertTransition } from "./state-machine";
import type { ClaimOptions, CompleteOptions, TaskRecord } from "./types";

export class InMemoryTaskQueue {
  private readonly tasks = new Map<string, TaskRecord>();

  enqueue(task: TaskRecord): void {
    this.tasks.set(task.id, { ...task });
  }

  get(taskId: string): TaskRecord | undefined {
    return this.tasks.get(taskId);
  }

  claimNext(options: ClaimOptions): TaskRecord | null {
    const now = options.now ?? Date.now();

    for (const task of this.tasks.values()) {
      // Reclaim expired leases
      if (
        task.status === "running" &&
        task.leaseExpiresAt !== null &&
        task.leaseExpiresAt <= now
      ) {
        task.status = assertTransition(task.status, "LEASE_EXPIRED");
        task.leaseOwner = null;
        task.leaseExpiresAt = null;
      }

      if (task.status === "pending" && task.scheduledAt <= now) {
        task.status = assertTransition(task.status, "CLAIM");
        task.attempts += 1;
        task.leaseOwner = options.workerId;
        task.leaseExpiresAt = now + options.leaseDurationMs;
        task.updatedAt = now;
        return { ...task };
      }
    }

    return null;
  }

  complete(taskId: string, options: CompleteOptions): TaskRecord {
    const now = options.now ?? Date.now();
    const task = this.tasks.get(taskId);
    if (!task) {
      throw new Error(\`Task not found: \${taskId}\`);
    }

    // BUG(#12): Only checks workerId without verifying leaseToken / expiration.
    // A slow worker returning after lease reclamation can overwrite a newer attempt!
    if (task.leaseOwner !== options.workerId) {
      throw new Error(\`Worker \${options.workerId} does not own task \${taskId}\`);
    }

    task.status = assertTransition(task.status, "COMPLETE");
    task.leaseOwner = null;
    task.leaseExpiresAt = null;
    task.updatedAt = now;
    return { ...task };
  }
}
`,

  "src/worker.ts": `import type { InMemoryTaskQueue } from "./queue";
import type { TaskRecord } from "./types";

export interface WorkerPoolOptions {
  workerId: string;
  concurrency: number;
  leaseDurationMs: number;
  handler: (task: TaskRecord) => Promise<void>;
}

export class TaskWorker {
  private running = false;

  constructor(
    private readonly queue: InMemoryTaskQueue,
    private readonly opts: WorkerPoolOptions
  ) {}

  async runOnce(): Promise<boolean> {
    const task = this.queue.claimNext({
      workerId: this.opts.workerId,
      leaseDurationMs: this.opts.leaseDurationMs,
    });
    if (!task) return false;

    await this.opts.handler(task);
    this.queue.complete(task.id, { workerId: this.opts.workerId });
    return true;
  }

  stop() {
    this.running = false;
  }

  isRunning() {
    return this.running;
  }
}
`,

  "tests/queue.test.ts": `import { describe, expect, it } from "vitest";
import { InMemoryTaskQueue } from "../src/queue";

describe("InMemoryTaskQueue", () => {
  it("claims and completes a pending task", () => {
    const q = new InMemoryTaskQueue();
    q.enqueue({
      id: "job-1",
      queue: "default",
      payload: { email: "test@example.com" },
      status: "pending",
      attempts: 0,
      maxAttempts: 3,
      leaseOwner: null,
      leaseExpiresAt: null,
      scheduledAt: 1000,
      createdAt: 1000,
      updatedAt: 1000,
    });

    const claimed = q.claimNext({
      workerId: "worker-a",
      leaseDurationMs: 5000,
      now: 1000,
    });
    expect(claimed?.status).toBe("running");

    const done = q.complete("job-1", { workerId: "worker-a", now: 2000 });
    expect(done.status).toBe("succeeded");
  });
});
`,
};

export const DEMO_ISSUES: GitHubIssueSummary[] = [
  {
    number: 12,
    title: "高并发场景下任务超时重试会触发重复完成（缺少 leaseToken 幂等校验）",
    state: "open",
    author: "ablehou",
    labels: [
      { name: "bug", color: "e11d48" },
      { name: "concurrency", color: "6366f1" },
      { name: "P0", color: "f59e0b" },
    ],
    comments: 2,
    updatedAt: new Date(Date.now() - 1000 * 60 * 45).toISOString(),
    htmlUrl: "https://github.com/my-atoms-demo/task-queue-engine/issues/12",
    isPullRequest: false,
    body: `### 问题描述
当同一个 Worker（或进程重启后的同名 Worker）在租约过期后被重新分配了任务，旧的慢执行协程如果此时调用 \`complete()\`，当前只校验了 \`leaseOwner === options.workerId\`，没有校验 **租约令牌（leaseToken）** 和 **租约是否已过期**，会导致旧执行结果误把新一次尝试标记为 \`succeeded\`。

### 期望修复
1. 在 \`TaskRecord\` 中新增 \`leaseToken: string | null\`（每次 \`claimNext\` 生成唯一 token）；
2. \`CompleteOptions\` 支持传入 \`leaseToken\`；
3. \`complete()\` 中校验 \`leaseToken\` 一致性以及 \`leaseExpiresAt > now\`，不匹配或已过期时抛出明确错误。`,
  },
  {
    number: 15,
    title: "支持死信队列（DLQ）回调钩子与可观测性指标统计",
    state: "open",
    author: "architecture-bot",
    labels: [
      { name: "enhancement", color: "10b981" },
      { name: "observability", color: "06b6d4" },
    ],
    comments: 1,
    updatedAt: new Date(Date.now() - 1000 * 60 * 60 * 5).toISOString(),
    htmlUrl: "https://github.com/my-atoms-demo/task-queue-engine/issues/15",
    isPullRequest: false,
    body: `希望在任务进入 \`dead_letter\` 状态时触发 \`onDeadLetter(task, error)\` 钩子，并暴露队列各状态的计数快照方法 \`getMetrics()\`。`,
  },
];

export const DEMO_PRS: GitHubIssueSummary[] = [
  {
    number: 18,
    title: "feat: add exponential backoff with jitter for retries",
    state: "open",
    author: "contrib-dev",
    labels: [
      { name: "feature", color: "6366f1" },
      { name: "needs-review", color: "f59e0b" },
    ],
    comments: 1,
    updatedAt: new Date(Date.now() - 1000 * 60 * 90).toISOString(),
    htmlUrl: "https://github.com/my-atoms-demo/task-queue-engine/pull/18",
    isPullRequest: true,
    body: `为重试调度增加指数退避与抖动计算工具函数 \`computeBackoffMs\`，避免下游恢复瞬间产生惊群效应。`,
  },
];

export function getDemoRepoOverview() {
  return {
    fullName: `${DEMO_REPO_OWNER}/${DEMO_REPO_NAME}`,
    description:
      "内置 Demo 沙箱仓库：高并发 TypeScript 任务队列引擎（免 GitHub PAT，支持完整 Diff 暂存与模拟 PR 流程）",
    defaultBranch: DEMO_BASE_BRANCH,
    private: false,
    stars: 128,
    openIssues: DEMO_ISSUES.length,
    htmlUrl: `https://github.com/${DEMO_REPO_OWNER}/${DEMO_REPO_NAME}`,
    languages: { TypeScript: 9640, JSON: 420, Markdown: 580 },
    recentCommits: [
      {
        sha: "a91f3c2",
        message: "feat: add TaskWorker runOnce skeleton",
        author: "ablehou",
        date: new Date(Date.now() - 1000 * 60 * 180).toISOString(),
      },
      {
        sha: "7d4e1b0",
        message: "feat: implement task state machine transition table",
        author: "ablehou",
        date: new Date(Date.now() - 1000 * 60 * 360).toISOString(),
      },
    ],
  };
}

export function getDemoRepoTree(pathPrefix?: string): {
  items: GitHubTreeItem[];
  truncated: boolean;
} {
  const dirs = new Set<string>();
  const items: GitHubTreeItem[] = [];

  for (const filePath of Object.keys(DEMO_FILES)) {
    const parts = filePath.split("/");
    let cur = "";
    for (let i = 0; i < parts.length - 1; i++) {
      cur = cur ? `${cur}/${parts[i]}` : parts[i];
      if (!dirs.has(cur)) {
        dirs.add(cur);
        items.push({
          path: cur,
          name: parts[i],
          type: "tree",
          sha: `demo-tree-${cur}`,
        });
      }
    }
    items.push({
      path: filePath,
      name: parts[parts.length - 1],
      type: "blob",
      sha: `demo-blob-${filePath}`,
      size: Buffer.byteLength(DEMO_FILES[filePath], "utf8"),
    });
  }

  const normalizedPrefix = pathPrefix
    ? pathPrefix.replace(/^\/+|\/+$/g, "")
    : "";

  const filtered = normalizedPrefix
    ? items.filter(
        (i) =>
          i.path === normalizedPrefix ||
          i.path.startsWith(`${normalizedPrefix}/`)
      )
    : items;

  return { items: filtered, truncated: false };
}

export function getDemoRemoteFile(filePath: string): {
  exists: boolean;
  sha: string | null;
  content: string;
  size: number;
} {
  const cleanPath = filePath.replace(/^\/+/, "");
  const content = DEMO_FILES[cleanPath];
  if (content === undefined) {
    return { exists: false, sha: null, content: "", size: 0 };
  }
  return {
    exists: true,
    sha: `demo-blob-${cleanPath}`,
    content,
    size: Buffer.byteLength(content, "utf8"),
  };
}

export function searchDemoRepoCode(query: string) {
  const q = query.trim().toLowerCase();
  const matches: Array<{
    path: string;
    sha: string;
    htmlUrl: string;
    fragments: string[];
  }> = [];

  for (const [filePath, content] of Object.entries(DEMO_FILES)) {
    const lines = content.split("\n");
    const hitLines: string[] = [];
    for (let i = 0; i < lines.length; i++) {
      if (lines[i].toLowerCase().includes(q)) {
        const snippet = lines.slice(Math.max(0, i - 1), i + 2).join("\n");
        hitLines.push(snippet);
      }
    }
    if (hitLines.length > 0) {
      matches.push({
        path: filePath,
        sha: `demo-blob-${filePath}`,
        htmlUrl: `https://github.com/${DEMO_REPO_OWNER}/${DEMO_REPO_NAME}/blob/main/${filePath}`,
        fragments: hitLines.slice(0, 2),
      });
    }
  }

  return { totalCount: matches.length, items: matches };
}

export function getDemoIssueDetail(issueNumber: number) {
  const issue = DEMO_ISSUES.find((i) => i.number === issueNumber);
  if (!issue) {
    throw new Error(`Demo 仓库中不存在 Issue #${issueNumber}`);
  }
  return {
    number: issue.number,
    title: issue.title,
    state: issue.state,
    author: issue.author,
    body: issue.body || "",
    htmlUrl: issue.htmlUrl,
    labels: issue.labels.map((l) => l.name),
    comments:
      issueNumber === 12
        ? [
            {
              id: 1001,
              author: "sre-oncall",
              createdAt: new Date(Date.now() - 1000 * 60 * 30).toISOString(),
              body: "线上压测复现了：当 GC 停顿超过 leaseDurationMs 后，旧协程恢复调用 complete() 直接把第二次重试的任务给覆盖完成了。",
            },
          ]
        : [],
  };
}

export function getDemoPrDetailWithFiles(prNumber: number) {
  if (prNumber !== 18) {
    throw new Error(`Demo 仓库中不存在 PR #${prNumber}`);
  }
  return {
    number: 18,
    title: "feat: add exponential backoff with jitter for retries",
    state: "open",
    author: "contrib-dev",
    headBranch: "feat/retry-backoff",
    baseBranch: "main",
    body: "新增指数退避计算逻辑，用于任务重试调度。",
    htmlUrl: "https://github.com/my-atoms-demo/task-queue-engine/pull/18",
    additions: 24,
    deletions: 0,
    changedFiles: 1,
    files: [
      {
        filename: "src/backoff.ts",
        status: "added",
        additions: 24,
        deletions: 0,
        patch: `@@ -0,0 +1,24 @@
+export interface BackoffOptions {
+  baseDelayMs?: number;
+  maxDelayMs?: number;
+}
+
+export function computeBackoffMs(
+  attempt: number,
+  opts: BackoffOptions = {}
+): number {
+  const base = opts.baseDelayMs ?? 1000;
+  const max = opts.maxDelayMs ?? 60_000;
+  // Potential issues for review:
+  // 1. attempt <= 0 yields fractional exponent or negative shift
+  // 2. 2 ** attempt can overflow to Infinity for large attempt before Math.min
+  // 3. jitter is added AFTER capping at maxDelayMs, exceeding maxDelayMs
+  const exp = Math.min(base * Math.pow(2, attempt), max);
+  const jitter = Math.random() * 1000;
+  return exp + jitter;
+}`,
      },
    ],
    comments: [],
  };
}
