import { asc, eq } from "drizzle-orm";
import { nanoid } from "nanoid";
import { db } from "@/lib/db";
import { messages, sessions } from "@/lib/db/schema";
import { getActiveToolsForSession } from "@/lib/connectors/registry";
import type { AgentTool, ToolExecutionContext } from "@/lib/connectors/types";
import { executeToolAndPersist } from "@/lib/agent/runner";
import { buildFallbackUsage } from "@/lib/agent/telemetry";
import {
  DEMO_WEBAPP_DESCRIPTION,
  DEMO_WEBAPP_FILES,
  DEMO_WEBAPP_TITLE,
} from "./demo-webapp";
import { safeJsonParse } from "@/lib/utils";
import type {
  AgentSSEEvent,
  MessageMetadata,
  MessageTraceMetrics,
  PendingApproval,
  StoredToolCall,
} from "@/lib/types";

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) return resolve();
    const t = setTimeout(resolve, ms);
    signal.addEventListener(
      "abort",
      () => {
        clearTimeout(t);
        resolve();
      },
      { once: true }
    );
  });
}

async function streamText(
  text: string,
  eventType: "reasoning_delta" | "text_delta",
  messageId: string,
  signal: AbortSignal,
  emit: (event: AgentSSEEvent) => void,
  chunkSize = 14,
  delayMs = 14
) {
  for (let i = 0; i < text.length; i += chunkSize) {
    if (signal.aborted) return;
    const delta = text.slice(i, i + chunkSize);
    emit({ type: eventType, messageId, delta });
    await sleep(delayMs, signal);
  }
}

interface PlannedToolCall {
  name: string;
  args: Record<string, unknown>;
}

async function runDemoStep(params: {
  sessionId: string;
  step: number;
  reasoning?: string;
  content?: string;
  toolCalls?: PlannedToolCall[];
  toolMap: Map<string, AgentTool>;
  toolCtx: ToolExecutionContext;
  autoApproveWrites: boolean;
  signal: AbortSignal;
  emit: (event: AgentSSEEvent) => void;
}): Promise<"continue" | "awaiting_approval" | "aborted"> {
  const {
    sessionId,
    step,
    reasoning = "",
    content = "",
    toolCalls = [],
    toolMap,
    toolCtx,
    autoApproveWrites,
    signal,
    emit,
  } = params;

  if (signal.aborted) return "aborted";

  const assistantMessageId = nanoid(12);
  const createdAt = Date.now();
  const startedAt = createdAt;
  let firstTokenAt: number | null = null;
  emit({ type: "assistant_start", messageId: assistantMessageId, step });

  if (reasoning) {
    firstTokenAt = Date.now();
    await streamText(
      reasoning,
      "reasoning_delta",
      assistantMessageId,
      signal,
      emit,
      18,
      12
    );
  }

  if (content) {
    if (firstTokenAt === null) firstTokenAt = Date.now();
    await streamText(
      content,
      "text_delta",
      assistantMessageId,
      signal,
      emit,
      16,
      12
    );
  }

  const endedAt = Date.now();
  const demoTrace: MessageTraceMetrics = {
    step,
    startedAt,
    endedAt,
    durationMs: Math.max(1, endedAt - startedAt),
    firstTokenMs:
      firstTokenAt !== null
        ? Math.max(40, firstTokenAt - startedAt + 65)
        : 85,
    model: "my-atoms-demo-sim",
    usage: buildFallbackUsage({
      promptTokens: 820 + step * 460,
      content,
      reasoning,
      toolCallsJson: toolCalls.length ? JSON.stringify(toolCalls) : "",
    }),
  };

  emit({
    type: "message_trace",
    messageId: assistantMessageId,
    trace: demoTrace,
  });

  if (signal.aborted) {
    await db.insert(messages).values({
      id: assistantMessageId,
      sessionId,
      role: "assistant",
      content,
      reasoning,
      toolCallsJson: null,
      toolCallId: null,
      toolName: null,
      status: "aborted",
      metadataJson: "{}",
      createdAt,
    });
    return "aborted";
  }

  if (toolCalls.length === 0) {
    await db.insert(messages).values({
      id: assistantMessageId,
      sessionId,
      role: "assistant",
      content,
      reasoning,
      toolCallsJson: null,
      toolCallId: null,
      toolName: null,
      status: "completed",
      metadataJson: JSON.stringify({
        finishReason: "stop",
        trace: demoTrace,
      } satisfies MessageMetadata),
      createdAt,
    });
    return "continue";
  }

  const storedCalls: StoredToolCall[] = toolCalls.map((tc) => ({
    id: `call_${nanoid(10)}`,
    type: "function",
    function: {
      name: tc.name,
      arguments: JSON.stringify(tc.args),
    },
  }));

  const autoExec: Array<{
    tc: StoredToolCall;
    tool: AgentTool;
    args: Record<string, unknown>;
  }> = [];
  const pendingApprovals: PendingApproval[] = [];

  for (let i = 0; i < storedCalls.length; i++) {
    const tc = storedCalls[i];
    const args = toolCalls[i].args;
    const tool = toolMap.get(tc.function.name);
    if (!tool) continue;

    if (tool.riskLevel === "write" && !autoApproveWrites) {
      pendingApprovals.push({
        toolCallId: tc.id,
        toolName: tool.name,
        arguments: args,
        riskLevel: "write",
        summary: tool.summarize(args),
        status: "pending",
      });
    } else {
      autoExec.push({ tc, tool, args });
    }
  }

  await db.insert(messages).values({
    id: assistantMessageId,
    sessionId,
    role: "assistant",
    content,
    reasoning,
    toolCallsJson: JSON.stringify(storedCalls),
    toolCallId: null,
    toolName: null,
    status: pendingApprovals.length > 0 ? "awaiting_approval" : "completed",
    metadataJson: JSON.stringify(
      pendingApprovals.length > 0
        ? ({ pendingApprovals, trace: demoTrace } satisfies MessageMetadata)
        : ({ trace: demoTrace } satisfies MessageMetadata)
    ),
    createdAt,
  });

  for (const item of autoExec) {
    if (signal.aborted) return "aborted";
    emit({
      type: "tool_call_start",
      messageId: assistantMessageId,
      toolCallId: item.tc.id,
      toolName: item.tool.name,
      arguments: item.args,
      riskLevel: item.tool.riskLevel,
    });
    await sleep(220, signal);
    await executeToolAndPersist({
      sessionId,
      assistantMessageId,
      tool: item.tool,
      toolCallId: item.tc.id,
      args: item.args,
      ctx: toolCtx,
      emit,
    });
  }

  if (pendingApprovals.length > 0) {
    emit({
      type: "approval_required",
      messageId: assistantMessageId,
      approvals: pendingApprovals,
    });
    return "awaiting_approval";
  }

  return "continue";
}

export async function runDemoAgentLoop(params: {
  sessionId: string;
  signal: AbortSignal;
  emit: (event: AgentSSEEvent) => void;
}) {
  const { sessionId, signal, emit } = params;

  const [session] = await db
    .select()
    .from(sessions)
    .where(eq(sessions.id, sessionId))
    .limit(1);

  if (!session) {
    emit({ type: "error", message: "会话不存在" });
    emit({ type: "done", status: "error" });
    return;
  }

  const toolCtx: ToolExecutionContext = {
    sessionId,
    repoOwner: session.repoOwner ?? null,
    repoName: session.repoName ?? null,
    baseBranch: session.baseBranch ?? "main",
    workingBranch: session.workingBranch ?? null,
    mode: session.mode === "ask" ? "ask" : "agent",
  };

  const activeTools = await getActiveToolsForSession(toolCtx);
  const toolMap = new Map(activeTools.map((t) => [t.name, t]));

  const history = await db
    .select()
    .from(messages)
    .where(eq(messages.sessionId, sessionId))
    .orderBy(asc(messages.createdAt));

  const lastMsg = history[history.length - 1];

  // Case 1: Resuming right after a HITL approval or rejection
  if (lastMsg && lastMsg.role === "tool") {
    const meta = safeJsonParse<MessageMetadata>(lastMsg.metadataJson, {});
    const isRejectedOrErr = Boolean(meta.isError || lastMsg.status === "error");

    if (isRejectedOrErr) {
      await runDemoStep({
        sessionId,
        step: 1,
        reasoning:
          "用户拒绝了远程写入操作。我需要尊重用户的决定，说明虚拟暂存区的修改仍然安全保留，并询问是否需要按意见继续调整代码。",
        content: `已收到你的反馈，本次远程写入操作（\`${lastMsg.toolName}\`）已取消，没有对远程仓库产生任何变更。\n\n- 你之前审查的代码修改仍安全保留在右侧 **Changes** 虚拟暂存区中；\n- 你可以直接告诉我需要调整的细节，或稍后在 **Changes** 面板手动点击「提交到 GitHub」。`,
        toolMap,
        toolCtx,
        autoApproveWrites: session.autoApproveWrites,
        signal,
        emit,
      });
      emit({ type: "done", status: "completed" });
      return;
    }

    if (lastMsg.toolName === "github_commit_and_pr") {
      const parsed = safeJsonParse<{
        commit?: { branch?: string; commitSha?: string; commitUrl?: string; filesCount?: number };
        pullRequest?: { number?: number; title?: string; htmlUrl?: string } | null;
      }>(lastMsg.content, {});

      const branch = parsed.commit?.branch || "fix/issue-12-lease-token";
      const sha = (parsed.commit?.commitSha || "demo9f2").slice(0, 7);
      const prNum = parsed.pullRequest?.number || 19;
      const prUrl =
        parsed.pullRequest?.htmlUrl ||
        "https://github.com/my-atoms-demo/task-queue-engine/pull/19";

      await runDemoStep({
        sessionId,
        step: 1,
        reasoning:
          "原子提交与 Pull Request 均已成功创建，将任务清单最后一步标记为已完成，并汇总本次修复的分支、Commit SHA、PR 链接与改动要点交付给用户。",
        toolCalls: toolMap.has("workspace_update_plan")
          ? [
              {
                name: "workspace_update_plan",
                args: {
                  steps: [
                    { id: "p1", title: "读取 Issue #12 详情与仓库目录结构", status: "done" },
                    { id: "p2", title: "审查 types / queue / worker 并发租约实现", status: "done" },
                    { id: "p3", title: "在虚拟暂存区生成 leaseToken 幂等修复 Diff", status: "done" },
                    {
                      id: "p4",
                      title: "原子提交至修复分支并创建 Pull Request",
                      status: "done",
                      detail: `已创建 PR #${prNum} (${branch})`,
                    },
                  ],
                },
              },
            ]
          : undefined,
        content: `### 修复已提交并创建 Pull Request\n\n本次虚拟暂存区中的 **${parsed.commit?.filesCount ?? 3} 个文件**已通过 Git Data API 原子化打包为单次 Commit 并发起 PR：\n\n- **目标分支**：\`${branch}\`\n- **Commit SHA**：\`${sha}\`\n- **Pull Request**：[#${prNum} — fix: enforce leaseToken & expiry guard (#12)](${prUrl})\n\n#### 改动总结\n1. \`src/types.ts\`：在 \`TaskRecord\` 与 \`CompleteOptions\` 中补充 \`leaseToken\` 字段；\n2. \`src/queue.ts\`：在 \`claimNext()\` 中签发唯一 \`leaseToken\`，在 \`complete()\` 中增加 **租约令牌一致性 + 租约有效期** 双重守卫，根治慢 Worker 覆盖新重试任务的并发竞态；\n3. \`src/worker.ts\`：完成任务时透传当前租约的 \`leaseToken\`。\n\n> 当前为 **My Atoms 内置 Demo 沙箱** 演示结果；连接真实 OpenAI 兼容模型与 GitHub PAT 后，上述流程将在你的真实仓库上执行完全一致的 GitHub API 操作。`,
        toolMap,
        toolCtx,
        autoApproveWrites: session.autoApproveWrites,
        signal,
        emit,
      });
      emit({ type: "done", status: "completed" });
      return;
    }

    if (lastMsg.toolName === "github_comment_issue_or_pr") {
      await runDemoStep({
        sessionId,
        step: 1,
        reasoning: "PR Review 评论已成功发布，向用户确认结果。",
        content: `已将结构化 Code Review 意见发布至 **PR #18**。\n\n如果你希望我顺手基于这 3 点审查建议直接修复 \`src/backoff.ts\` 并生成 Diff 预览，随时告诉我即可！`,
        toolMap,
        toolCtx,
        autoApproveWrites: session.autoApproveWrites,
        signal,
        emit,
      });
      emit({ type: "done", status: "completed" });
      return;
    }
  }

  // Case 2: Fresh user prompt
  const prompt = (lastMsg?.content || "").toLowerCase();
  const isWebAppScenario =
    prompt.includes("看板") ||
    prompt.includes("应用") ||
    prompt.includes("可视化") ||
    prompt.includes("预览") ||
    prompt.includes("番茄") ||
    prompt.includes("仪表盘") ||
    prompt.includes("网页") ||
    prompt.includes("webapp") ||
    prompt.includes("web app") ||
    prompt.includes("kanban");
  const isReviewScenario =
    prompt.includes("18") ||
    prompt.includes("review") ||
    prompt.includes("审查") ||
    prompt.includes("pr");
  const isOverviewScenario =
    !prompt.includes("12") &&
    !prompt.includes("修复") &&
    !prompt.includes("fix") &&
    (prompt.includes("架构") ||
      prompt.includes("概览") ||
      prompt.includes("目录") ||
      prompt.includes("overview") ||
      prompt.includes("structure"));

  // Scenario 0: Agent-driven Interactive Web App Generation -> Live Preview Sandbox
  if (isWebAppScenario) {
    const s1 = await runDemoStep({
      sessionId,
      step: 1,
      reasoning:
        "用户希望通过智能体驱动生成一个可交互的 Web 应用并实时可视化预览。先规划 3 步实施计划，然后生成结构清晰的 index.html、styles.css、app.js 多文件源码并通过 workspace_publish_app 发布至沙箱。",
      toolCalls: [
        ...(toolMap.has("workspace_update_plan")
          ? [
              {
                name: "workspace_update_plan",
                args: {
                  steps: [
                    { id: "a1", title: "设计 AtomBoard 看板与番茄专注交互结构", status: "done" },
                    {
                      id: "a2",
                      title: "生成多文件前端源码（HTML / CSS / JS）并发布可视化预览",
                      status: "in_progress",
                    },
                    { id: "a3", title: "交付交互预览与源码导出入口", status: "pending" },
                  ],
                },
              },
            ]
          : []),
        ...(toolMap.has("workspace_publish_app")
          ? [
              {
                name: "workspace_publish_app",
                args: {
                  title: DEMO_WEBAPP_TITLE,
                  description: DEMO_WEBAPP_DESCRIPTION,
                  files: DEMO_WEBAPP_FILES,
                },
              },
            ]
          : []),
      ],
      toolMap,
      toolCtx,
      autoApproveWrites: session.autoApproveWrites,
      signal,
      emit,
    });
    if (s1 !== "continue") {
      emit({ type: "done", status: s1 === "aborted" ? "aborted" : "awaiting_approval" });
      return;
    }

    await runDemoStep({
      sessionId,
      step: 2,
      reasoning: "应用已成功发布到 Preview 沙箱，更新计划清单为全部完成，并向用户介绍交互功能与二次迭代方式。",
      toolCalls: toolMap.has("workspace_update_plan")
        ? [
            {
              name: "workspace_update_plan",
              args: {
                steps: [
                  { id: "a1", title: "设计 AtomBoard 看板与番茄专注交互结构", status: "done" },
                  { id: "a2", title: "生成多文件前端源码（HTML / CSS / JS）并发布可视化预览", status: "done" },
                  { id: "a3", title: "交付交互预览与源码导出入口", status: "done", detail: "已发布 v1 可视化成品" },
                ],
              },
            },
          ]
        : undefined,
      content: `已为你生成并发布交互式 Web 应用 **${DEMO_WEBAPP_TITLE}**（包含 \`index.html\`、\`styles.css\`、\`app.js\` 三个独立源码文件）：

### 核心可交互能力
- **三列研发看板**：支持新建任务、选择 \`P0 / P1 / P2\` 优先级、一键在 **待处理 / 进行中 / 已完成** 列之间流转与删除；
- **实时统计仪表盘**：顶部自动计算总任务数、进行中数量与迭代完成率进度条；
- **内置番茄专注计时器**：支持 \`25:00\` 倒计时开始、暂停、继续与重置；
- **沙箱安全隔离与导出**：在隔离 iframe 中安全运行，支持 **桌面/移动端视口切换、源码查看、全屏预览与单文件 HTML 下载**。

点击下方应用卡片中的 **「打开可视化预览」** 或 **「全屏运行」** 即可直接上手体验！`,
      toolMap,
      toolCtx,
      autoApproveWrites: session.autoApproveWrites,
      signal,
      emit,
    });
    emit({ type: "done", status: "completed" });
    return;
  }

  // Scenario A: PR #18 Code Review
  if (isReviewScenario && !prompt.includes("12") && !prompt.includes("修复")) {
    const s1 = await runDemoStep({
      sessionId,
      step: 1,
      reasoning:
        "用户希望审查 PR #18。先调用 github_get_pr_diff 获取 PR 的元信息与变更补丁，再逐行分析边界条件和数值稳定性问题。",
      toolCalls: [{ name: "github_get_pr_diff", args: { prNumber: 18 } }],
      toolMap,
      toolCtx,
      autoApproveWrites: session.autoApproveWrites,
      signal,
      emit,
    });
    if (s1 !== "continue") {
      emit({ type: "done", status: s1 === "aborted" ? "aborted" : "awaiting_approval" });
      return;
    }

    const reviewMarkdown = `### PR #18 Code Review — \`src/backoff.ts\`

整体思路清晰，但在高并发重试场景下发现 **3 个需要修复的边界缺陷**：

1. **\`attempt <= 0\` 未做下界防御**
   - 当 \`attempt\` 为 \`0\` 或负数时，\`Math.pow(2, attempt)\` 会产生非预期的小数退避。建议归一化为 \`const safeAttempt = Math.max(0, Math.floor(attempt));\`。
2. **大重试次数下的指数溢出风险**
   - 直接计算 \`base * Math.pow(2, attempt)\` 在超大 \`attempt\`（如 \`> 1024\`）时会先溢出为 \`Infinity\`，应先限制指数上限（如 \`Math.min(safeAttempt, 30)\`）。
3. **Jitter 叠加在 \`maxDelayMs\` 上限之后，突破最大延迟约束**
   - 当前 \`exp + jitter\` 会让返回值超过 \`maxDelayMs\`（最多超出 \`1000ms\`），且固定 \`1000ms\` 抖动在 \`baseDelayMs = 100ms\` 时比例失衡。建议改为 AWS 推荐的 **Full Jitter** 或 **Equal Jitter** 并在 \`maxDelayMs\` 内约束：
   \`\`\`ts
   const capped = Math.min(base * 2 ** Math.min(safeAttempt, 30), max);
   return Math.floor(capped / 2 + Math.random() * (capped / 2));
   \`\`\`
`;

    if (toolCtx.mode === "agent" && toolMap.has("github_comment_issue_or_pr")) {
      const s2 = await runDemoStep({
        sessionId,
        step: 2,
        reasoning:
          "已定位到 PR #18 中的 3 个关键问题（非法 attempt、指数溢出、jitter 突破 maxDelayMs 上限）。先输出审查结论，并请求调用 github_comment_issue_or_pr 将 Review 意见发布到 PR #18（该操作属于远程写入，会触发人工审批确认）。",
        content: reviewMarkdown,
        toolCalls: [
          {
            name: "github_comment_issue_or_pr",
            args: {
              issueNumber: 18,
              body: reviewMarkdown,
            },
          },
        ],
        toolMap,
        toolCtx,
        autoApproveWrites: session.autoApproveWrites,
        signal,
        emit,
      });
      emit({
        type: "done",
        status: s2 === "awaiting_approval" ? "awaiting_approval" : s2 === "aborted" ? "aborted" : "completed",
      });
      return;
    }

    await runDemoStep({
      sessionId,
      step: 2,
      reasoning: "当前为只读模式，直接输出完整 Code Review 报告即可。",
      content: reviewMarkdown,
      toolMap,
      toolCtx,
      autoApproveWrites: session.autoApproveWrites,
      signal,
      emit,
    });
    emit({ type: "done", status: "completed" });
    return;
  }

  // Scenario B: Architecture Overview
  if (isOverviewScenario) {
    const s1 = await runDemoStep({
      sessionId,
      step: 1,
      reasoning:
        "先拉取仓库概览、完整文件树并读取核心状态机模块 src/state-machine.ts，以便输出准确的项目架构分析。",
      toolCalls: [
        { name: "github_get_repo_overview", args: {} },
        { name: "github_list_tree", args: {} },
        { name: "github_read_file", args: { path: "src/state-machine.ts" } },
      ],
      toolMap,
      toolCtx,
      autoApproveWrites: session.autoApproveWrites,
      signal,
      emit,
    });
    if (s1 !== "continue") {
      emit({ type: "done", status: s1 === "aborted" ? "aborted" : "awaiting_approval" });
      return;
    }

    await runDemoStep({
      sessionId,
      step: 2,
      reasoning:
        "已经掌握项目模块划分与状态机转移表，整理一份清晰的架构说明并提示存在 P0 并发缺陷 Issue #12。",
      content: `### \`my-atoms-demo/task-queue-engine\` 架构概览

这是一个轻量级 TypeScript 分布式任务队列引擎，模块职责清晰：

| 模块 | 职责 |
| :--- | :--- |
| \`src/types.ts\` | 定义 \`TaskStatus\`、\`TaskRecord\`、\`ClaimOptions\`、\`CompleteOptions\` 等领域模型 |
| \`src/state-machine.ts\` | 基于显式转移表 \`TRANSITIONS\` 校验任务状态流转（\`delayed\` / \`pending\` / \`running\` / \`succeeded\` / \`failed\` / \`dead_letter\`） |
| \`src/queue.ts\` | \`InMemoryTaskQueue\` 核心调度器，负责租约过期回收、任务抢占（\`claimNext\`）与完成确认（\`complete\`） |
| \`src/worker.ts\` | 消费者 \`TaskWorker\` 封装单次拉取与执行闭环 |
| \`tests/queue.test.ts\` | 基于 Vitest 的基础队列单测 |

#### 当前关注风险
仓库存在一个 P0 并发缺陷 **Issue #12**（缺少 \`leaseToken\` 与租约过期校验）。你可以直接输入 **「帮我排查并修复 Issue #12」** 体验完整的 Diff 虚拟暂存、人工审批与原子提 PR 闭环！`,
      toolMap,
      toolCtx,
      autoApproveWrites: session.autoApproveWrites,
      signal,
      emit,
    });
    emit({ type: "done", status: "completed" });
    return;
  }

  // Scenario C (Flagship Demo): Diagnose & Fix Issue #12 -> Real Virtual Staging Diffs -> HITL Approval -> Atomic PR
  const step1 = await runDemoStep({
    sessionId,
    step: 1,
    reasoning:
      "收到任务，首先拆解 4 步工程计划写入实时任务清单，同时读取 Issue #12 的详细描述与仓库目录树。",
    toolCalls: [
      ...(toolMap.has("workspace_update_plan")
        ? [
            {
              name: "workspace_update_plan",
              args: {
                steps: [
                  { id: "p1", title: "读取 Issue #12 详情与仓库目录结构", status: "in_progress" },
                  { id: "p2", title: "审查 types / queue / worker 并发租约实现", status: "pending" },
                  { id: "p3", title: "在虚拟暂存区生成 leaseToken 幂等修复 Diff", status: "pending" },
                  { id: "p4", title: "原子提交至修复分支并创建 Pull Request", status: "pending" },
                ],
              },
            },
          ]
        : []),
      { name: "github_get_issue", args: { issueNumber: 12 } },
      { name: "github_list_tree", args: {} },
    ],
    toolMap,
    toolCtx,
    autoApproveWrites: session.autoApproveWrites,
    signal,
    emit,
  });
  if (step1 !== "continue") {
    emit({ type: "done", status: step1 === "aborted" ? "aborted" : "awaiting_approval" });
    return;
  }

  const step2 = await runDemoStep({
    sessionId,
    step: 2,
    reasoning:
      "Issue #12 指出在租约过期重分配后，旧 Worker 调用 complete() 仅校验了 workerId 导致并发覆写。更新计划进度并读取 src/types.ts、src/queue.ts 和 src/worker.ts 检查具体实现。",
    toolCalls: [
      ...(toolMap.has("workspace_update_plan")
        ? [
            {
              name: "workspace_update_plan",
              args: {
                steps: [
                  { id: "p1", title: "读取 Issue #12 详情与仓库目录结构", status: "done" },
                  { id: "p2", title: "审查 types / queue / worker 并发租约实现", status: "in_progress" },
                  { id: "p3", title: "在虚拟暂存区生成 leaseToken 幂等修复 Diff", status: "pending" },
                  { id: "p4", title: "原子提交至修复分支并创建 Pull Request", status: "pending" },
                ],
              },
            },
          ]
        : []),
      { name: "github_read_file", args: { path: "src/types.ts" } },
      { name: "github_read_file", args: { path: "src/queue.ts" } },
      { name: "github_read_file", args: { path: "src/worker.ts" } },
    ],
    toolMap,
    toolCtx,
    autoApproveWrites: session.autoApproveWrites,
    signal,
    emit,
  });
  if (step2 !== "continue") {
    emit({ type: "done", status: step2 === "aborted" ? "aborted" : "awaiting_approval" });
    return;
  }

  if (toolCtx.mode === "ask") {
    await runDemoStep({
      sessionId,
      step: 3,
      reasoning: "当前处于 Ask 只读模式，输出详细根因分析与修复方案，不执行虚拟暂存写入。",
      content: `### Issue #12 根因分析（只读模式）\n\n在 \`src/queue.ts\` 的 \`complete()\` 中，目前只校验了 \`task.leaseOwner !== options.workerId\`，存在两个并发漏洞：\n1. 同名 Worker 发生 GC 停顿或重启后重新抢占到同一任务时，旧协程仍持有相同的 \`workerId\`，能绕过归属校验；\n2. 未校验 \`task.leaseExpiresAt <= now\`，已过期的租约仍可提交完成。\n\n> 切换到顶部 **Agent 协作** 模式后，我可以直接为你生成 \`src/types.ts\`、\`src/queue.ts\` 和 \`src/worker.ts\` 的虚拟暂存 Diff 并创建修复 PR。`,
      toolMap,
      toolCtx,
      autoApproveWrites: session.autoApproveWrites,
      signal,
      emit,
    });
    emit({ type: "done", status: "completed" });
    return;
  }

  const step3 = await runDemoStep({
    sessionId,
    step: 3,
    reasoning:
      "根因已完全定位！推进计划到第 3 步，通过 workspace_patch_file 将修复分 3 个文件写入会话虚拟暂存区，方便用户在右侧 Changes 面板直接审查 Unified Diff：\n1. src/types.ts：新增 leaseToken 字段与 CompleteOptions.leaseToken；\n2. src/queue.ts：在 claimNext() 中签发唯一 leaseToken，并在 complete() 中同时校验 leaseToken 与 leaseExpiresAt > now；\n3. src/worker.ts：调用 complete() 时透传 task.leaseToken。",
    toolCalls: [
      ...(toolMap.has("workspace_update_plan")
        ? [
            {
              name: "workspace_update_plan",
              args: {
                steps: [
                  { id: "p1", title: "读取 Issue #12 详情与仓库目录结构", status: "done" },
                  { id: "p2", title: "审查 types / queue / worker 并发租约实现", status: "done" },
                  {
                    id: "p3",
                    title: "在虚拟暂存区生成 leaseToken 幂等修复 Diff",
                    status: "in_progress",
                    detail: "修改 src/types.ts、src/queue.ts、src/worker.ts",
                  },
                  { id: "p4", title: "原子提交至修复分支并创建 Pull Request", status: "pending" },
                ],
              },
            },
          ]
        : []),
      {
        name: "workspace_patch_file",
        args: {
          path: "src/types.ts",
          target: `  leaseOwner: string | null;
  leaseExpiresAt: number | null;`,
          replacement: `  leaseOwner: string | null;
  leaseToken: string | null;
  leaseExpiresAt: number | null;`,
          summary: "在 TaskRecord 中新增 leaseToken 字段以标识单次租约实例",
        },
      },
      {
        name: "workspace_patch_file",
        args: {
          path: "src/types.ts",
          target: `export interface CompleteOptions {
  workerId: string;
  now?: number;
}`,
          replacement: `export interface CompleteOptions {
  workerId: string;
  leaseToken: string;
  now?: number;
}`,
          summary: "要求 CompleteOptions 显式传递 leaseToken 进行幂等校验",
        },
      },
      {
        name: "workspace_patch_file",
        args: {
          path: "src/queue.ts",
          target: `        task.status = assertTransition(task.status, "LEASE_EXPIRED");
        task.leaseOwner = null;
        task.leaseExpiresAt = null;
      }

      if (task.status === "pending" && task.scheduledAt <= now) {
        task.status = assertTransition(task.status, "CLAIM");
        task.attempts += 1;
        task.leaseOwner = options.workerId;
        task.leaseExpiresAt = now + options.leaseDurationMs;`,
          replacement: `        task.status = assertTransition(task.status, "LEASE_EXPIRED");
        task.leaseOwner = null;
        task.leaseToken = null;
        task.leaseExpiresAt = null;
      }

      if (task.status === "pending" && task.scheduledAt <= now) {
        task.status = assertTransition(task.status, "CLAIM");
        task.attempts += 1;
        task.leaseOwner = options.workerId;
        task.leaseToken = \`lease_\${task.id}_\${task.attempts}_\${now}\`;
        task.leaseExpiresAt = now + options.leaseDurationMs;`,
          summary: "claimNext 时签发唯一 leaseToken，过期回收时重置",
        },
      },
      {
        name: "workspace_patch_file",
        args: {
          path: "src/queue.ts",
          target: `    // BUG(#12): Only checks workerId without verifying leaseToken / expiration.
    // A slow worker returning after lease reclamation can overwrite a newer attempt!
    if (task.leaseOwner !== options.workerId) {
      throw new Error(\`Worker \${options.workerId} does not own task \${taskId}\`);
    }

    task.status = assertTransition(task.status, "COMPLETE");
    task.leaseOwner = null;
    task.leaseExpiresAt = null;`,
          replacement: `    if (
      task.leaseOwner !== options.workerId ||
      task.leaseToken !== options.leaseToken
    ) {
      throw new Error(
        \`Stale or invalid lease token for task \${taskId} (worker=\${options.workerId})\`
      );
    }

    if (task.leaseExpiresAt !== null && task.leaseExpiresAt <= now) {
      throw new Error(\`Lease expired for task \${taskId}, completion rejected\`);
    }

    task.status = assertTransition(task.status, "COMPLETE");
    task.leaseOwner = null;
    task.leaseToken = null;
    task.leaseExpiresAt = null;`,
          summary: "在 complete() 中校验 leaseToken 一致性与租约有效期",
        },
      },
      {
        name: "workspace_patch_file",
        args: {
          path: "src/worker.ts",
          target: `    await this.opts.handler(task);
    this.queue.complete(task.id, { workerId: this.opts.workerId });`,
          replacement: `    await this.opts.handler(task);
    this.queue.complete(task.id, {
      workerId: this.opts.workerId,
      leaseToken: task.leaseToken ?? "",
    });`,
          summary: "TaskWorker 完成任务时透传 task.leaseToken",
        },
      },
    ],
    toolMap,
    toolCtx,
    autoApproveWrites: session.autoApproveWrites,
    signal,
    emit,
  });
  if (step3 !== "continue") {
    emit({ type: "done", status: step3 === "aborted" ? "aborted" : "awaiting_approval" });
    return;
  }

  const step4 = await runDemoStep({
    sessionId,
    step: 4,
    reasoning:
      "3 个文件的修改均已写入虚拟暂存区，右侧 Changes 面板已实时展示 Unified Diff。接下来调用 github_commit_and_pr 准备将所有改动原子化提交至新分支 fix/issue-12-lease-token 并创建 PR（将触发人工审批门禁等待用户确认）。",
    content: `已完成 **Issue #12** 的根因排查，并将 3 个文件的修复改动写入右侧 **Changes** 虚拟暂存区（可点击查看逐行 Unified Diff）：

1. \`src/types.ts\`：新增 \`TaskRecord.leaseToken\` 与 \`CompleteOptions.leaseToken\`；
2. \`src/queue.ts\`：在 \`claimNext()\` 签发单次租约令牌，在 \`complete()\` 中增加 **令牌匹配 + 租约未过期** 双重守卫；
3. \`src/worker.ts\`：完成回调时透传 \`task.leaseToken\`。

现在我已准备好将这 3 个文件原子打包为单次 Commit 提交到 \`fix/issue-12-lease-token\` 分支并发起 Pull Request，请在下方审批卡片中确认：`,
    toolCalls: [
      ...(toolMap.has("workspace_update_plan")
        ? [
            {
              name: "workspace_update_plan",
              args: {
                steps: [
                  { id: "p1", title: "读取 Issue #12 详情与仓库目录结构", status: "done" },
                  { id: "p2", title: "审查 types / queue / worker 并发租约实现", status: "done" },
                  { id: "p3", title: "在虚拟暂存区生成 leaseToken 幂等修复 Diff", status: "done", detail: "已暂存 3 个文件" },
                  {
                    id: "p4",
                    title: "原子提交至修复分支并创建 Pull Request",
                    status: "in_progress",
                    detail: "等待人工审批确认",
                  },
                ],
              },
            },
          ]
        : []),
      {
        name: "github_commit_and_pr",
        args: {
          branchName: "fix/issue-12-lease-token",
          commitMessage:
            "fix(queue): enforce leaseToken and expiration guard on task completion",
          createPr: true,
          prTitle:
            "fix: enforce leaseToken & expiry guard to prevent stale task completion (#12)",
          prBody:
            "Fixes #12.\n\n- Add `leaseToken` to `TaskRecord` and `CompleteOptions`\n- Issue unique `leaseToken` on `claimNext()` and clear on expiry/completion\n- Reject `complete()` when `leaseToken` mismatches or lease has expired\n- Propagate `leaseToken` in `TaskWorker.runOnce()`",
        },
      },
    ],
    toolMap,
    toolCtx,
    autoApproveWrites: session.autoApproveWrites,
    signal,
    emit,
  });

  if (step4 === "awaiting_approval") {
    emit({ type: "done", status: "awaiting_approval" });
    return;
  }

  // If autoApproveWrites was enabled, follow up with the final summary!
  if (step4 === "continue") {
    await runDemoStep({
      sessionId,
      step: 5,
      reasoning: "由于会话开启了自动批准写入，原子提交与 PR 已自动完成，向用户汇报结果。",
      content: `已自动批准并完成原子提交！分支 \`fix/issue-12-lease-token\` 与 Pull Request **#19** 已创建完毕。`,
      toolMap,
      toolCtx,
      autoApproveWrites: session.autoApproveWrites,
      signal,
      emit,
    });
  }

  emit({ type: "done", status: step4 === "aborted" ? "aborted" : "completed" });
}
