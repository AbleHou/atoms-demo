import { and, eq } from "drizzle-orm";
import { nanoid } from "nanoid";
import { z } from "zod";
import { db } from "@/lib/db";
import { messages, sessions } from "@/lib/db/schema";
import { getActiveToolsForSession } from "@/lib/connectors/registry";
import { executeToolAndPersist, runAgentLoop } from "@/lib/agent/runner";
import { safeJsonParse } from "@/lib/utils";
import type { AgentSSEEvent, MessageMetadata } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const approveSchema = z.object({
  messageId: z.string().min(1),
  decisions: z
    .array(
      z.object({
        toolCallId: z.string().min(1),
        approved: z.boolean(),
        reason: z.string().max(1000).optional(),
      })
    )
    .min(1),
});

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id: sessionId } = await context.params;
  const [session] = await db
    .select()
    .from(sessions)
    .where(eq(sessions.id, sessionId))
    .limit(1);

  if (!session) {
    return new Response(JSON.stringify({ error: "会话不存在" }), {
      status: 404,
      headers: { "Content-Type": "application/json" },
    });
  }

  const body = await req.json().catch(() => null);
  const parsed = approveSchema.safeParse(body);
  if (!parsed.success) {
    return new Response(
      JSON.stringify({
        error: parsed.error.issues[0]?.message || "审批参数无效",
      }),
      { status: 400, headers: { "Content-Type": "application/json" } }
    );
  }

  const [targetMsg] = await db
    .select()
    .from(messages)
    .where(
      and(
        eq(messages.id, parsed.data.messageId),
        eq(messages.sessionId, sessionId)
      )
    )
    .limit(1);

  if (!targetMsg) {
    return new Response(JSON.stringify({ error: "目标消息不存在" }), {
      status: 404,
      headers: { "Content-Type": "application/json" },
    });
  }

  const meta = safeJsonParse<MessageMetadata>(targetMsg.metadataJson, {});
  const pending = meta.pendingApprovals || [];
  if (pending.length === 0) {
    return new Response(JSON.stringify({ error: "没有待审批的工具调用" }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  }

  const decisionMap = new Map(
    parsed.data.decisions.map((d) => [d.toolCallId, d])
  );

  const toolCtx = {
    sessionId,
    repoOwner: session.repoOwner ?? null,
    repoName: session.repoName ?? null,
    baseBranch: session.baseBranch ?? null,
    workingBranch: session.workingBranch ?? null,
    mode: (session.mode === "ask" ? "ask" : "agent") as "ask" | "agent",
  };
  const activeTools = await getActiveToolsForSession(toolCtx);
  const toolMap = new Map(activeTools.map((t) => [t.name, t]));

  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    async start(controller) {
      const send = (event: AgentSSEEvent) => {
        try {
          controller.enqueue(
            encoder.encode(`data: ${JSON.stringify(event)}\n\n`)
          );
        } catch {
          // ignore closed stream
        }
      };

      try {
        const updatedApprovals = pending.map((item) => {
          const d = decisionMap.get(item.toolCallId);
          if (!d) return item;
          return {
            ...item,
            status: d.approved ? ("approved" as const) : ("rejected" as const),
            rejectionReason: d.reason,
          };
        });

        // Update assistant message approval metadata immediately
        await db
          .update(messages)
          .set({
            status: "completed",
            metadataJson: JSON.stringify({
              ...meta,
              pendingApprovals: updatedApprovals,
            } satisfies MessageMetadata),
          })
          .where(eq(messages.id, targetMsg.id));

        for (const item of updatedApprovals) {
          if (item.status === "approved") {
            const tool = toolMap.get(item.toolName);
            if (!tool) {
              const errMsg = `工具 "${item.toolName}" 当前不可用。`;
              await db.insert(messages).values({
                id: nanoid(12),
                sessionId,
                role: "tool",
                content: errMsg,
                reasoning: "",
                toolCallsJson: null,
                toolCallId: item.toolCallId,
                toolName: item.toolName,
                status: "error",
                metadataJson: JSON.stringify({ isError: true }),
                createdAt: Date.now(),
              });
              send({
                type: "tool_call_result",
                messageId: targetMsg.id,
                toolCallId: item.toolCallId,
                toolName: item.toolName,
                result: errMsg,
                isError: true,
              });
              continue;
            }

            send({
              type: "tool_call_start",
              messageId: targetMsg.id,
              toolCallId: item.toolCallId,
              toolName: item.toolName,
              arguments: item.arguments,
              riskLevel: tool.riskLevel,
            });

            await executeToolAndPersist({
              sessionId,
              assistantMessageId: targetMsg.id,
              tool,
              toolCallId: item.toolCallId,
              args: item.arguments,
              ctx: toolCtx,
              emit: send,
            });
          } else if (item.status === "rejected") {
            const rejectionText = item.rejectionReason
              ? `用户拒绝执行操作 "${item.toolName}"。用户反馈：${item.rejectionReason}`
              : `用户拒绝执行操作 "${item.toolName}"。请不要重试相同写入，改为询问用户下一步意图或调整方案。`;

            await db.insert(messages).values({
              id: nanoid(12),
              sessionId,
              role: "tool",
              content: rejectionText,
              reasoning: "",
              toolCallsJson: null,
              toolCallId: item.toolCallId,
              toolName: item.toolName,
              status: "error",
              metadataJson: JSON.stringify({
                riskLevel: "write",
                isError: true,
              }),
              createdAt: Date.now(),
            });

            send({
              type: "tool_call_result",
              messageId: targetMsg.id,
              toolCallId: item.toolCallId,
              toolName: item.toolName,
              result: rejectionText,
              isError: true,
            });
          }
        }

        // Resume agent loop to react to the approved/rejected tool results
        await runAgentLoop({
          sessionId,
          signal: req.signal,
          emit: send,
        });
      } catch (err) {
        send({
          type: "error",
          message: err instanceof Error ? err.message : "审批恢复执行异常",
        });
        send({ type: "done", status: "error" });
      } finally {
        try {
          controller.close();
        } catch {
          // ignore
        }
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
    },
  });
}
