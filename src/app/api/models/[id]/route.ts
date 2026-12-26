import { NextResponse } from "next/server";
import { desc, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/lib/db";
import { modelConfigs } from "@/lib/db/schema";
import { toPublicModelConfig } from "@/lib/db/mappers";
import { normalizeBaseUrl } from "@/lib/utils";

const updateModelSchema = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  providerPreset: z.string().trim().optional(),
  baseUrl: z.string().trim().url().optional(),
  apiKey: z.string().trim().optional(),
  model: z.string().trim().min(1).max(160).optional(),
  temperature: z.number().min(0).max(2).optional(),
  maxTokens: z.number().int().min(0).max(128000).optional(),
  maxSteps: z.number().int().min(1).max(100).optional(),
  systemPrompt: z.string().max(12000).optional(),
  isDefault: z.boolean().optional(),
});

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const [existing] = await db
      .select()
      .from(modelConfigs)
      .where(eq(modelConfigs.id, id));

    if (!existing) {
      return NextResponse.json({ error: "模型配置不存在" }, { status: 404 });
    }

    const body = await req.json();
    const parsed = updateModelSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "参数校验失败" },
        { status: 400 }
      );
    }

    if (parsed.data.isDefault) {
      await db
        .update(modelConfigs)
        .set({ isDefault: false })
        .where(eq(modelConfigs.isDefault, true));
    }

    const updated = {
      name: parsed.data.name ?? existing.name,
      providerPreset: parsed.data.providerPreset ?? existing.providerPreset,
      baseUrl: parsed.data.baseUrl
        ? normalizeBaseUrl(parsed.data.baseUrl)
        : existing.baseUrl,
      apiKey:
        parsed.data.apiKey && parsed.data.apiKey.length > 0
          ? parsed.data.apiKey
          : existing.apiKey,
      model: parsed.data.model ?? existing.model,
      temperature: parsed.data.temperature ?? existing.temperature,
      maxTokens: parsed.data.maxTokens ?? existing.maxTokens,
      maxSteps: parsed.data.maxSteps ?? existing.maxSteps ?? 50,
      systemPrompt: parsed.data.systemPrompt ?? existing.systemPrompt,
      isDefault: parsed.data.isDefault ?? existing.isDefault,
      updatedAt: Date.now(),
    };

    await db
      .update(modelConfigs)
      .set(updated)
      .where(eq(modelConfigs.id, id));

    return NextResponse.json({
      model: toPublicModelConfig({ ...existing, ...updated }),
    });
  } catch (error) {
    console.error("PATCH /api/models/[id] error:", error);
    return NextResponse.json(
      { error: "更新模型配置失败" },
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
      .from(modelConfigs)
      .where(eq(modelConfigs.id, id));

    if (!existing) {
      return NextResponse.json({ error: "模型配置不存在" }, { status: 404 });
    }

    await db.delete(modelConfigs).where(eq(modelConfigs.id, id));

    if (existing.isDefault) {
      const [nextDefault] = await db
        .select()
        .from(modelConfigs)
        .orderBy(desc(modelConfigs.updatedAt))
        .limit(1);
      if (nextDefault) {
        await db
          .update(modelConfigs)
          .set({ isDefault: true })
          .where(eq(modelConfigs.id, nextDefault.id));
      }
    }

    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("DELETE /api/models/[id] error:", error);
    return NextResponse.json(
      { error: "删除模型配置失败" },
      { status: 500 }
    );
  }
}
