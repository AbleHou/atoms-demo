import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import OpenAI from "openai";
import { z } from "zod";
import { db } from "@/lib/db";
import { modelConfigs } from "@/lib/db/schema";
import { normalizeBaseUrl } from "@/lib/utils";

const testModelSchema = z.object({
  id: z.string().optional(),
  baseUrl: z.string().trim().url("请输入有效的 Base URL"),
  apiKey: z.string().trim().optional(),
  model: z.string().trim().min(1, "请输入模型名"),
});

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const parsed = testModelSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { ok: false, error: parsed.error.issues[0]?.message || "参数错误" },
        { status: 400 }
      );
    }

    let resolvedApiKey = parsed.data.apiKey?.trim() || "";
    if (!resolvedApiKey && parsed.data.id) {
      const [existing] = await db
        .select()
        .from(modelConfigs)
        .where(eq(modelConfigs.id, parsed.data.id));
      if (existing) {
        resolvedApiKey = existing.apiKey;
      }
    }

    const client = new OpenAI({
      baseURL: normalizeBaseUrl(parsed.data.baseUrl),
      apiKey: resolvedApiKey || "ollama",
      timeout: 15000,
      maxRetries: 0,
    });

    const start = Date.now();
    let availableModels: string[] = [];
    try {
      const list = await client.models.list();
      availableModels = list.data.slice(0, 30).map((m) => m.id);
    } catch {
      // Some OpenAI-compatible gateways do not implement GET /models
    }

    const completion = await client.chat.completions.create({
      model: parsed.data.model,
      messages: [{ role: "user", content: "Reply with only: OK" }],
      max_tokens: 16,
      temperature: 0,
    });

    const latencyMs = Date.now() - start;
    const reply = completion.choices[0]?.message?.content?.trim() || "OK";

    return NextResponse.json({
      ok: true,
      latencyMs,
      reply,
      resolvedModel: completion.model || parsed.data.model,
      availableModels,
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "连接模型服务失败";
    return NextResponse.json(
      { ok: false, error: message },
      { status: 200 }
    );
  }
}
