import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { publishedApps } from "@/lib/db/schema";
import { toPublishedAppDTO } from "@/lib/db/mappers";

export async function GET(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const [row] = await db
      .select()
      .from(publishedApps)
      .where(eq(publishedApps.id, id))
      .limit(1);

    if (!row) {
      return NextResponse.json({ error: "应用不存在" }, { status: 404 });
    }

    return NextResponse.json({ app: toPublishedAppDTO(row) });
  } catch (error) {
    console.error("GET /api/apps/[id] error:", error);
    return NextResponse.json({ error: "加载应用失败" }, { status: 500 });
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
      .from(publishedApps)
      .where(eq(publishedApps.id, id))
      .limit(1);

    if (!existing) {
      return NextResponse.json({ error: "应用不存在" }, { status: 404 });
    }

    await db.delete(publishedApps).where(eq(publishedApps.id, id));
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("DELETE /api/apps/[id] error:", error);
    return NextResponse.json({ error: "下架应用失败" }, { status: 500 });
  }
}
