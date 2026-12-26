import { NextResponse } from "next/server";
import { desc, eq } from "drizzle-orm";
import { nanoid } from "nanoid";
import { z } from "zod";
import { db } from "@/lib/db";
import { modelConfigs } from "@/lib/db/schema";
import { toPublicModelConfig } from "@/lib/db/mappers";
import { normalizeBaseUrl } from "@/lib/utils";

const createModelSchema = z.object({
  name: z.string().trim().min(1, "请填写配置名称").max(80),
  providerPreset: z.string().trim().default("custom"),
  baseUrl: z.string().trim().url("请填写合法的 API Base URL"),
  apiKey: z.string().trim().default("ollama"),
  model: z.string().trim().min(1, "请填写模型名称").max(160),
  temperature: z.number().min(0).max(2).default(0.3),
  maxTokens: z.number().int().min(0).max(128000).default(0),
  maxSteps: z.number().int().min(1).max(100).default(50),
  systemPrompt: z.string().max(12000).default(""),
  isDefault: z.boolean().default(false),
});

export async function GET() {
  try {
    const rows = await db
      .select()
      .from(modelConfigs)
      .orderBy(desc(modelConfigs.isDefault), desc(modelConfigs.updatedAt));

    return NextResponse.json({
      models: rows.map(toPublicModelConfig),
    });
  } catch (error) {
    console.error("GET /api/models error:", error);
    return NextResponse.json(
      { error: "无法加载模型配置" },
      { status: 500 }
    );
  }
}

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const parsed = createModelSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "参数校验失败" },
        { status: 400 }
      );
    }

    const existing = await db.select().from(modelConfigs);
    const shouldBeDefault = parsed.data.isDefault || existing.length === 0;
    const now = Date.now();
    const id = nanoid(12);

    if (shouldBeDefault) {
      await db
        .update(modelConfigs)
        .set({ isDefault: false })
        .where(eq(modelConfigs.isDefault, true));
    }

    const newRow = {
      id,
      name: parsed.data.name,
      providerPreset: parsed.data.providerPreset,
      baseUrl: normalizeBaseUrl(parsed.data.baseUrl),
      apiKey: parsed.data.apiKey || "ollama",
      model: parsed.data.model,
      temperature: parsed.data.temperature,
      maxTokens: parsed.data.maxTokens,
      maxSteps: parsed.data.maxSteps,
      systemPrompt: parsed.data.systemPrompt,
      isDefault: shouldBeDefault,
      createdAt: now,
      updatedAt: now,
    };

    await db.insert(modelConfigs).values(newRow);

    return NextResponse.json(
      { model: toPublicModelConfig(newRow) },
      { status: 201 }
    );
  } catch (error) {
    console.error("POST /api/models error:", error);
    return NextResponse.json(
      { error: "创建模型配置失败" },
      { status: 500 }
    );
  }
}
