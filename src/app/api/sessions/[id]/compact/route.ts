import { NextResponse } from "next/server";
import { asc, eq, inArray } from "drizzle-orm";
import { nanoid } from "nanoid";
import OpenAI from "openai";
import { db } from "@/lib/db";
import { messages, sessions } from "@/lib/db/schema";
import { toChatMessageDTO } from "@/lib/db/mappers";
import { resolveModelConfig } from "@/lib/agent/runner";
import { estimateTextTokens } from "@/lib/agent/telemetry";
import { listStagedChanges } from "@/lib/workspace/staging";
import type { MessageMetadata } from "@/lib/types";

function buildHeuristicSummary(
  rows: Array<typeof messages.$inferSelect>,
  stagedPaths: string[]
): string {
  const userPrompts = rows
    .filter((r) => r.role === "user")
    .map((r) => `- ${r.content.replace(/\s+/g, " ").slice(0, 140)}`);
  const toolsUsed = Array.from(
    new Set(rows.filter((r) => r.role === "tool" && r.toolName).map((r) => r.toolName!))
  );
  const lastAssistant = [...rows]
    .reverse()
    .find((r) => r.role === "assistant" && r.content.trim());

  const sections: string[] = [
    "### 上下文压缩摘要（Context Checkpoint）",
    "",
    "**历史用户诉求**",
    ...(userPrompts.length > 0 ? userPrompts : ["- （无）"]),
  ];

  if (toolsUsed.length > 0) {
    sections.push(
      "",
      "**已调用工具**",
      `- ${toolsUsed.map((t) => `\`${t}\``).join("、")}`
    );
  }

  if (stagedPaths.length > 0) {
    sections.push(
      "",
      "**当前虚拟暂存改动**",
      ...stagedPaths.map((p) => `- \`${p}\``)
    );
  }

  if (lastAssistant) {
    sections.push(
      "",
      "**最近阶段结论**",
      lastAssistant.content.slice(0, 700)
    );
  }

  return sections.join("\n");
}

export async function POST(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id: sessionId } = await context.params;
    const [session] = await db
      .select()
      .from(sessions)
      .where(eq(sessions.id, sessionId))
      .limit(1);

    if (!session) {
      return NextResponse.json({ error: "会话不存在" }, { status: 404 });
    }

    const allRows = await db
      .select()
      .from(messages)
      .where(eq(messages.sessionId, sessionId))
      .orderBy(asc(messages.createdAt));

    if (allRows.length < 3) {
      return NextResponse.json(
        { error: "当前会话消息较少，暂无需压缩（至少需要 3 条消息）" },
        { status: 400 }
      );
    }

    // Choose a safe split boundary so tool_calls <-> tool message pairs are never severed
    const userIndices = allRows
      .map((r, idx) => (r.role === "user" ? idx : -1))
      .filter((idx) => idx >= 0);

    let splitIndex = allRows.length;
    if (userIndices.length >= 2) {
      const lastUserIdx = userIndices[userIndices.length - 1];
      if (lastUserIdx >= 2) {
        splitIndex = lastUserIdx;
      }
    }

    const toCompact = allRows.slice(0, splitIndex);
    const toKeep = allRows.slice(splitIndex);

    if (toCompact.length < 2) {
      return NextResponse.json(
        { error: "暂无足够可压缩的早期上下文" },
        { status: 400 }
      );
    }

    const beforeTokens = toCompact.reduce(
      (acc, r) =>
        acc +
        estimateTextTokens(r.content) +
        estimateTextTokens(r.reasoning) +
        estimateTextTokens(r.toolCallsJson || ""),
      0
    );

    const staged = await listStagedChanges(sessionId);
    const stagedPaths = staged.map((s) => `${s.path} (${s.action})`);

    const startedAt = Date.now();
    let summaryText = "";
    let usedModel = "heuristic-compactor";

    const useRealModel = !(session.isDemo && !session.modelConfigId);
    const modelConfig = useRealModel
      ? await resolveModelConfig(session.modelConfigId)
      : null;

    if (modelConfig) {
      try {
        const transcript = toCompact
          .map((r) => {
            const body =
              r.role === "tool"
                ? `[Tool ${r.toolName}]: ${r.content.slice(0, 600)}`
                : r.content.slice(0, 1200);
            return `[${r.role.toUpperCase()}] ${body}`;
          })
          .join("\n\n")
          .slice(0, 24000);

        const client = new OpenAI({
          baseURL: modelConfig.baseUrl,
          apiKey: modelConfig.apiKey || "ollama",
          timeout: 30000,
          maxRetries: 0,
        });

        const completion = await client.chat.completions.create({
          model: modelConfig.model,
          temperature: 0.2,
          messages: [
            {
              role: "system",
              content:
                "你是上下文压缩器。请将以下软件工程 Agent 对话历史浓缩为简洁、高密度的中文 Markdown 摘要（Context Checkpoint），包含：1) 核心目标；2) 已阅读/定位的关键文件与结论；3) 已完成修改或 PR 状态；4) 待办事项与约束。禁止编造未出现的信息，控制在 500 字以内。",
            },
            {
              role: "user",
              content: transcript,
            },
          ],
        });

        summaryText = completion.choices[0]?.message?.content?.trim() || "";
        usedModel = modelConfig.model;
      } catch {
        // Gracefully fallback to heuristic compaction if LLM call fails
      }
    }

    if (!summaryText) {
      summaryText = buildHeuristicSummary(toCompact, stagedPaths);
    }

    const endedAt = Date.now();
    const afterTokens = estimateTextTokens(summaryText);
    const savedTokensEstimate = Math.max(0, beforeTokens - afterTokens);

    const checkpointCreatedAt = toCompact[0].createdAt;
    const compactIds = toCompact.map((r) => r.id);

    await db.delete(messages).where(inArray(messages.id, compactIds));

    const checkpointId = nanoid(12);
    const checkpointRow = {
      id: checkpointId,
      sessionId,
      role: "assistant",
      content: summaryText,
      reasoning: "",
      toolCallsJson: null,
      toolCallId: null,
      toolName: null,
      status: "completed",
      metadataJson: JSON.stringify({
        trace: {
          startedAt,
          endedAt,
          durationMs: Math.max(1, endedAt - startedAt),
          model: usedModel,
          compacted: true,
          compactedMessageCount: toCompact.length,
          savedTokensEstimate,
          usage: {
            promptTokens: beforeTokens,
            completionTokens: afterTokens,
            totalTokens: beforeTokens + afterTokens,
            estimated: true,
          },
        },
      } satisfies MessageMetadata),
      createdAt: checkpointCreatedAt,
    };

    await db.insert(messages).values(checkpointRow);
    await db
      .update(sessions)
      .set({ updatedAt: endedAt })
      .where(eq(sessions.id, sessionId));

    const refreshed = [checkpointRow, ...toKeep].map(toChatMessageDTO);

    return NextResponse.json({
      ok: true,
      compactedCount: toCompact.length,
      savedTokensEstimate,
      messages: refreshed,
    });
  } catch (error) {
    console.error("POST /api/sessions/[id]/compact error:", error);
    return NextResponse.json(
      { error: "压缩上下文失败" },
      { status: 500 }
    );
  }
}
