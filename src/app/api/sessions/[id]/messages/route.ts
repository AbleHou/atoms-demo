import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { messages, sessions } from "@/lib/db/schema";

export async function DELETE(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const [existing] = await db
      .select()
      .from(sessions)
      .where(eq(sessions.id, id))
      .limit(1);

    if (!existing) {
      return NextResponse.json({ error: "会话不存在" }, { status: 404 });
    }

    await db.delete(messages).where(eq(messages.sessionId, id));
    await db
      .update(sessions)
      .set({ planJson: "[]", updatedAt: Date.now() })
      .where(eq(sessions.id, id));

    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("DELETE /api/sessions/[id]/messages error:", error);
    return NextResponse.json(
      { error: "清空会话消息失败" },
      { status: 500 }
    );
  }
}
