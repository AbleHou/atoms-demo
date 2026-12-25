import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { nanoid } from "nanoid";
import { z } from "zod";
import { db } from "@/lib/db";
import { integrations } from "@/lib/db/schema";
import { toPublicIntegration } from "@/lib/db/mappers";
import {
  getStoredGitHubConfig,
  testGitHubConnection,
} from "@/lib/connectors/github/client";
import { normalizeBaseUrl } from "@/lib/utils";

const saveGitHubSchema = z.object({
  token: z.string().trim().optional(),
  apiBaseUrl: z
    .string()
    .trim()
    .url("请输入有效的 GitHub API 地址")
    .default("https://api.github.com"),
});

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const parsed = saveGitHubSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "参数错误" },
        { status: 400 }
      );
    }

    const existingCfg = await getStoredGitHubConfig();
    const resolvedToken = parsed.data.token?.trim() || existingCfg?.token || "";
    if (!resolvedToken) {
      return NextResponse.json(
        { error: "请输入 GitHub Personal Access Token (PAT)" },
        { status: 400 }
      );
    }

    const apiBaseUrl = normalizeBaseUrl(
      parsed.data.apiBaseUrl || "https://api.github.com"
    );

    let metadata;
    try {
      metadata = await testGitHubConnection(resolvedToken, apiBaseUrl);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : "GitHub Token 校验失败";
      return NextResponse.json(
        { error: `GitHub 连接验证失败：${msg}` },
        { status: 400 }
      );
    }

    const now = Date.now();
    const [existingRow] = await db
      .select()
      .from(integrations)
      .where(eq(integrations.provider, "github"))
      .limit(1);

    const payload = {
      provider: "github",
      name: "GitHub",
      configJson: JSON.stringify({ token: resolvedToken, apiBaseUrl }),
      status: "connected",
      metadataJson: JSON.stringify(metadata),
      updatedAt: now,
    };

    if (existingRow) {
      await db
        .update(integrations)
        .set(payload)
        .where(eq(integrations.id, existingRow.id));
      return NextResponse.json({
        integration: toPublicIntegration({ ...existingRow, ...payload }),
      });
    }

    const newRow = { id: nanoid(12), ...payload };
    await db.insert(integrations).values(newRow);

    return NextResponse.json(
      { integration: toPublicIntegration(newRow) },
      { status: 201 }
    );
  } catch (error) {
    console.error("POST /api/integrations/github error:", error);
    return NextResponse.json(
      { error: "保存 GitHub 连接失败" },
      { status: 500 }
    );
  }
}

export async function DELETE() {
  try {
    await db
      .delete(integrations)
      .where(eq(integrations.provider, "github"));
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("DELETE /api/integrations/github error:", error);
    return NextResponse.json(
      { error: "断开 GitHub 连接失败" },
      { status: 500 }
    );
  }
}
