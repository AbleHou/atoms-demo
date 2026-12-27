import { NextResponse } from "next/server";
import { asc, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/lib/db";
import { messages, sessions } from "@/lib/db/schema";
import { toChatMessageDTO } from "@/lib/db/mappers";
import {
  getSessionSandboxState,
  recoverTaskSandbox,
  rollbackTaskSandbox,
  simulateFaultAndRecover,
  stopAndDestroyTaskSandbox,
} from "@/lib/sandbox/manager";

const actionSchema = z.object({
  action: z.enum([
    "restart",
    "stop",
    "simulate_fault_recovery",
    "rollback",
  ]),
  artifactId: z.string().optional(),
});

export async function GET(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const state = await getSessionSandboxState(id);
    return NextResponse.json(state);
  } catch (error) {
    console.error("GET /api/sessions/[id]/sandbox error:", error);
    return NextResponse.json(
      { error: "无法获取沙箱运行状态" },
      { status: 500 }
    );
  }
}

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const [session] = await db
      .select()
      .from(sessions)
      .where(eq(sessions.id, id))
      .limit(1);

    if (!session) {
      return NextResponse.json({ error: "会话不存在" }, { status: 404 });
    }

    const body = await req.json().catch(() => null);
    const parsed = actionSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "无效的沙箱操作" },
        { status: 400 }
      );
    }

    if (parsed.data.action === "stop") {
      await stopAndDestroyTaskSandbox(id);
      const state = await getSessionSandboxState(id);
      return NextResponse.json({ ok: true, ...state });
    }

    if (parsed.data.action === "restart") {
      await recoverTaskSandbox(id, "用户手动重启后端沙箱实例");
      const state = await getSessionSandboxState(id);
      return NextResponse.json({ ok: true, ...state });
    }

    if (parsed.data.action === "simulate_fault_recovery") {
      const result = await simulateFaultAndRecover(id);
      const state = await getSessionSandboxState(id);
      return NextResponse.json({
        ok: true,
        faultRun: result.faultRun,
        recoveryRun: result.recoveryRun,
        ...state,
      });
    }

    if (parsed.data.action === "rollback") {
      if (!parsed.data.artifactId) {
        return NextResponse.json(
          { error: "回退操作必须提供目标版本 artifactId" },
          { status: 400 }
        );
      }
      const result = await rollbackTaskSandbox(id, parsed.data.artifactId);
      const state = await getSessionSandboxState(id);
      const refreshedMessages = await db
        .select()
        .from(messages)
        .where(eq(messages.sessionId, id))
        .orderBy(asc(messages.createdAt));

      return NextResponse.json({
        ok: true,
        rolledBackTo: result.artifact,
        messages: refreshedMessages.map(toChatMessageDTO),
        ...state,
      });
    }

    return NextResponse.json({ error: "不支持的操作" }, { status: 400 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "沙箱操作失败";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
