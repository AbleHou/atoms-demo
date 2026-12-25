import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { integrations } from "@/lib/db/schema";
import { toPublicIntegration } from "@/lib/db/mappers";
import { CONNECTOR_CATALOG } from "@/lib/connectors/registry";

export async function GET() {
  try {
    const rows = await db.select().from(integrations);
    return NextResponse.json({
      integrations: rows.map(toPublicIntegration),
      catalog: CONNECTOR_CATALOG,
    });
  } catch (error) {
    console.error("GET /api/integrations error:", error);
    return NextResponse.json(
      { error: "无法加载第三方连接器状态" },
      { status: 500 }
    );
  }
}
