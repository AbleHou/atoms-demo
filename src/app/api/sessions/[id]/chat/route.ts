import { eq } from "drizzle-orm";
import { nanoid } from "nanoid";
import { z } from "zod";
import { db } from "@/lib/db";
import { messages, sessions } from "@/lib/db/schema";
import { runAgentLoop } from "@/lib/agent/runner";
import type { AgentSSEEvent } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const chatRequestSchema = z.object({
  content: z.string().trim().min(1, "消息不能为空").max(30000),
  attachedContext: z
    .array(
      z.object({
        type: z.enum(["file", "issue", "pr"]),
        label: z.string(),
        ref: z.string(),
      })
    )
    .optional(),
});

function deriveSessionTitle(prompt: string): string {
  const singleLine = prompt.replace(/\s+/g, " ").trim();
  if (singleLine.length <= 36) return singleLine;
  return `${singleLine.slice(0, 36)}...`;
}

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
  const parsed = chatRequestSchema.safeParse(body);
  if (!parsed.success) {
    return new Response(
      JSON.stringify({
        error: parsed.error.issues[0]?.message || "请求参数无效",
      }),
      { status: 400, headers: { "Content-Type": "application/json" } }
    );
  }

  const now = Date.now();
  await db.insert(messages).values({
    id: nanoid(12),
    sessionId,
    role: "user",
    content: parsed.data.content,
    reasoning: "",
    toolCallsJson: null,
    toolCallId: null,
    toolName: null,
    status: "completed",
    metadataJson: JSON.stringify(
      parsed.data.attachedContext?.length
        ? { attachedContext: parsed.data.attachedContext }
        : {}
    ),
    createdAt: now,
  });

  let updatedTitle: string | null = null;
  if (session.title === "New Session" || session.title === "新会话") {
    updatedTitle = deriveSessionTitle(parsed.data.content);
    await db
      .update(sessions)
      .set({ title: updatedTitle, updatedAt: now })
      .where(eq(sessions.id, sessionId));
  } else {
    await db
      .update(sessions)
      .set({ updatedAt: now })
      .where(eq(sessions.id, sessionId));
  }

  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    async start(controller) {
      const send = (event: AgentSSEEvent) => {
        try {
          controller.enqueue(
            encoder.encode(`data: ${JSON.stringify(event)}\n\n`)
          );
        } catch {
          // Stream closed by client
        }
      };

      if (updatedTitle) {
        send({ type: "session_updated", session: { title: updatedTitle } });
      }

      try {
        await runAgentLoop({
          sessionId,
          signal: req.signal,
          emit: send,
        });
      } catch (err) {
        send({
          type: "error",
          message: err instanceof Error ? err.message : "Agent 执行异常",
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
