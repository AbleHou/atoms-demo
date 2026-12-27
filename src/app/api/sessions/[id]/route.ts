import { NextResponse } from "next/server";
import { and, asc, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/lib/db";
import { appArtifacts, messages, sessions, stagedChanges } from "@/lib/db/schema";
import {
  toAppArtifactDTO,
  toChatMessageDTO,
  toSessionSummary,
  toStagedChangeDTO,
} from "@/lib/db/mappers";
import {
  getSessionSandboxState,
  stopAndDestroyTaskSandbox,
} from "@/lib/sandbox/manager";

const updateSessionSchema = z.object({
  title: z.string().trim().min(1).max(120).optional(),
  modelConfigId: z.string().nullable().optional(),
  repoOwner: z.string().trim().nullable().optional(),
  repoName: z.string().trim().nullable().optional(),
  baseBranch: z.string().trim().nullable().optional(),
  workingBranch: z.string().trim().nullable().optional(),
  mode: z.enum(["ask", "agent"]).optional(),
  autoApproveWrites: z.boolean().optional(),
  pinned: z.boolean().optional(),
});

export async function GET(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const [session] = await db
      .select()
      .from(sessions)
      .where(eq(sessions.id, id));

    if (!session) {
      return NextResponse.json({ error: "会话不存在" }, { status: 404 });
    }

    const sessionMessages = await db
      .select()
      .from(messages)
      .where(eq(messages.sessionId, id))
      .orderBy(asc(messages.createdAt));

    const changes = await db
      .select()
      .from(stagedChanges)
      .where(
        and(
          eq(stagedChanges.sessionId, id),
          eq(stagedChanges.status, "staged")
        )
      )
      .orderBy(asc(stagedChanges.path));

    const artifacts = await db
      .select()
      .from(appArtifacts)
      .where(eq(appArtifacts.sessionId, id))
      .orderBy(asc(appArtifacts.version));

    const sandboxState = await getSessionSandboxState(id);

    return NextResponse.json({
      session: toSessionSummary(session, changes.length),
      messages: sessionMessages.map(toChatMessageDTO),
      stagedChanges: changes.map(toStagedChangeDTO),
      appArtifacts: artifacts.map(toAppArtifactDTO),
      sandboxInstance: sandboxState.instance,
      sandboxRuns: sandboxState.runs,
    });
  } catch (error) {
    console.error("GET /api/sessions/[id] error:", error);
    return NextResponse.json(
      { error: "加载会话详情失败" },
      { status: 500 }
    );
  }
}

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const [existing] = await db
      .select()
      .from(sessions)
      .where(eq(sessions.id, id));

    if (!existing) {
      return NextResponse.json({ error: "会话不存在" }, { status: 404 });
    }

    const body = await req.json();
    const parsed = updateSessionSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "参数错误" },
        { status: 400 }
      );
    }

    const repoChanged =
      (parsed.data.repoOwner !== undefined &&
        parsed.data.repoOwner !== existing.repoOwner) ||
      (parsed.data.repoName !== undefined &&
        parsed.data.repoName !== existing.repoName);

    const updated = {
      title: parsed.data.title ?? existing.title,
      modelConfigId:
        parsed.data.modelConfigId !== undefined
          ? parsed.data.modelConfigId
          : existing.modelConfigId,
      repoOwner:
        parsed.data.repoOwner !== undefined
          ? parsed.data.repoOwner
          : existing.repoOwner,
      repoName:
        parsed.data.repoName !== undefined
          ? parsed.data.repoName
          : existing.repoName,
      baseBranch:
        parsed.data.baseBranch !== undefined
          ? parsed.data.baseBranch
          : existing.baseBranch,
      workingBranch:
        parsed.data.workingBranch !== undefined
          ? parsed.data.workingBranch
          : repoChanged
          ? null
          : existing.workingBranch,
      mode: parsed.data.mode ?? existing.mode,
      autoApproveWrites:
        parsed.data.autoApproveWrites ?? existing.autoApproveWrites,
      pinned: parsed.data.pinned ?? existing.pinned,
      updatedAt: Date.now(),
    };

    await db.update(sessions).set(updated).where(eq(sessions.id, id));

    const staged = await db
      .select()
      .from(stagedChanges)
      .where(
        and(
          eq(stagedChanges.sessionId, id),
          eq(stagedChanges.status, "staged")
        )
      );

    return NextResponse.json({
      session: toSessionSummary({ ...existing, ...updated }, staged.length),
    });
  } catch (error) {
    console.error("PATCH /api/sessions/[id] error:", error);
    return NextResponse.json(
      { error: "更新会话失败" },
      { status: 500 }
    );
  }
}

export async function DELETE(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const [existing] = await db
      .select()
      .from(sessions)
      .where(eq(sessions.id, id));

    if (!existing) {
      return NextResponse.json({ error: "会话不存在" }, { status: 404 });
    }

    await stopAndDestroyTaskSandbox(id).catch(() => {});
    await db.delete(sessions).where(eq(sessions.id, id));
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("DELETE /api/sessions/[id] error:", error);
    return NextResponse.json(
      { error: "删除会话失败" },
      { status: 500 }
    );
  }
}
