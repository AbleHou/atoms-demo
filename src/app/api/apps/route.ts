import { NextResponse } from "next/server";
import { desc, eq } from "drizzle-orm";
import { nanoid } from "nanoid";
import { z } from "zod";
import { db } from "@/lib/db";
import { appArtifacts, publishedApps } from "@/lib/db/schema";
import { toPublishedAppDTO } from "@/lib/db/mappers";

const publishSchema = z.object({
  artifactId: z.string().min(1, "缺少 artifactId"),
  title: z.string().trim().min(1).max(100).optional(),
  description: z.string().trim().max(400).optional(),
});

export async function GET() {
  try {
    const rows = await db
      .select()
      .from(publishedApps)
      .orderBy(desc(publishedApps.publishedAt));

    return NextResponse.json({
      apps: rows.map(toPublishedAppDTO),
    });
  } catch (error) {
    console.error("GET /api/apps error:", error);
    return NextResponse.json(
      { error: "加载已发布应用列表失败" },
      { status: 500 }
    );
  }
}

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const parsed = publishSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "参数校验失败" },
        { status: 400 }
      );
    }

    const [artifact] = await db
      .select()
      .from(appArtifacts)
      .where(eq(appArtifacts.id, parsed.data.artifactId))
      .limit(1);

    if (!artifact) {
      return NextResponse.json(
        { error: "未找到对应的应用版本记录" },
        { status: 404 }
      );
    }

    const now = Date.now();
    // If this exact artifact was already published, update its timestamp/metadata instead of duplicating
    const [existing] = await db
      .select()
      .from(publishedApps)
      .where(eq(publishedApps.artifactId, artifact.id))
      .limit(1);

    if (existing) {
      const updated = {
        title: parsed.data.title || artifact.title,
        description: parsed.data.description ?? artifact.description,
        filesJson: artifact.filesJson,
        publishedAt: now,
      };
      await db
        .update(publishedApps)
        .set(updated)
        .where(eq(publishedApps.id, existing.id));

      return NextResponse.json({
        app: toPublishedAppDTO({ ...existing, ...updated }),
        alreadyPublished: true,
      });
    }

    const newRow = {
      id: nanoid(10),
      artifactId: artifact.id,
      sessionId: artifact.sessionId,
      title: parsed.data.title || artifact.title,
      description: parsed.data.description ?? artifact.description,
      version: artifact.version,
      filesJson: artifact.filesJson,
      publishedAt: now,
    };

    await db.insert(publishedApps).values(newRow);

    return NextResponse.json(
      { app: toPublishedAppDTO(newRow), alreadyPublished: false },
      { status: 201 }
    );
  } catch (error) {
    console.error("POST /api/apps error:", error);
    return NextResponse.json(
      { error: "发布应用失败" },
      { status: 500 }
    );
  }
}
