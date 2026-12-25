import { NextResponse } from "next/server";
import { and, desc, eq, sql } from "drizzle-orm";
import { nanoid } from "nanoid";
import { z } from "zod";
import { db } from "@/lib/db";
import { modelConfigs, sessions, stagedChanges } from "@/lib/db/schema";
import { toSessionSummary } from "@/lib/db/mappers";

const createSessionSchema = z.object({
  title: z.string().trim().min(1).max(120).optional(),
  modelConfigId: z.string().nullable().optional(),
  repoOwner: z.string().trim().nullable().optional(),
  repoName: z.string().trim().nullable().optional(),
  baseBranch: z.string().trim().nullable().optional(),
  mode: z.enum(["ask", "agent"]).optional(),
});

export async function GET() {
  try {
    const rows = await db
      .select()
      .from(sessions)
      .orderBy(desc(sessions.pinned), desc(sessions.updatedAt));

    const stagedCounts = await db
      .select({
        sessionId: stagedChanges.sessionId,
        count: sql<number>`count(*)`,
      })
      .from(stagedChanges)
      .where(eq(stagedChanges.status, "staged"))
      .groupBy(stagedChanges.sessionId);

    const countMap = new Map(
      stagedCounts.map((item) => [item.sessionId, Number(item.count)])
    );

    return NextResponse.json({
      sessions: rows.map((row) =>
        toSessionSummary(row, countMap.get(row.id) ?? 0)
      ),
    });
  } catch (error) {
    console.error("GET /api/sessions error:", error);
    return NextResponse.json(
      { error: "无法加载会话列表" },
      { status: 500 }
    );
  }
}

export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => ({}));
    const parsed = createSessionSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "参数错误" },
        { status: 400 }
      );
    }

    let modelConfigId = parsed.data.modelConfigId ?? null;
    if (!modelConfigId) {
      const [defaultModel] = await db
        .select()
        .from(modelConfigs)
        .where(eq(modelConfigs.isDefault, true))
        .limit(1);
      modelConfigId = defaultModel?.id ?? null;
    }

    const now = Date.now();
    const id = nanoid(12);
    const newSession = {
      id,
      title: parsed.data.title || "New Session",
      modelConfigId,
      repoOwner: parsed.data.repoOwner ?? null,
      repoName: parsed.data.repoName ?? null,
      baseBranch: parsed.data.baseBranch ?? null,
      workingBranch: null,
      mode: parsed.data.mode || "agent",
      autoApproveWrites: false,
      isDemo: false,
      planJson: "[]",
      pinned: false,
      createdAt: now,
      updatedAt: now,
    };

    await db.insert(sessions).values(newSession);

    return NextResponse.json(
      { session: toSessionSummary(newSession, 0) },
      { status: 201 }
    );
  } catch (error) {
    console.error("POST /api/sessions error:", error);
    return NextResponse.json(
      { error: "创建会话失败" },
      { status: 500 }
    );
  }
}
