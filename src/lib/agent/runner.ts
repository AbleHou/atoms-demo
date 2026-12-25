import { asc, desc, eq } from "drizzle-orm";
import { nanoid } from "nanoid";
import OpenAI from "openai";
import type { ChatCompletionMessageParam } from "openai/resources/chat/completions";
import { db } from "@/lib/db";
import { messages, modelConfigs, sessions } from "@/lib/db/schema";
import { getActiveToolsForSession } from "@/lib/connectors/registry";
import { getStoredGitHubConfig } from "@/lib/connectors/github/client";
import type { AgentTool, ToolExecutionContext } from "@/lib/connectors/types";
import { listStagedChanges } from "@/lib/workspace/staging";
import { buildSystemPrompt } from "./prompt";
import { safeJsonParse } from "@/lib/utils";
import type {
  AgentSSEEvent,
  MessageMetadata,
  PendingApproval,
  StoredToolCall,
} from "@/lib/types";

const MAX_AGENT_STEPS = 12;

function parseToolArgs(raw: string): Record<string, unknown> {
  if (!raw || !raw.trim()) return {};
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
    return { value: parsed };
  } catch {
    return { _raw: raw };
  }
}

export async function resolveModelConfig(modelConfigId: string | null) {
  if (modelConfigId) {
    const [selected] = await db
      .select()
      .from(modelConfigs)
      .where(eq(modelConfigs.id, modelConfigId))
      .limit(1);
    if (selected) return selected;
  }

  const [fallback] = await db
    .select()
    .from(modelConfigs)
    .orderBy(desc(modelConfigs.isDefault), desc(modelConfigs.updatedAt))
    .limit(1);

  return fallback ?? null;
}

function buildOpenAIMessages(
  systemPrompt: string,
  dbMessages: Array<typeof messages.$inferSelect>
): ChatCompletionMessageParam[] {
  const result: ChatCompletionMessageParam[] = [
    { role: "system", content: systemPrompt },
  ];

  for (const msg of dbMessages) {
    if (msg.role === "user") {
      result.push({ role: "user", content: msg.content });
    } else if (msg.role === "assistant") {
      const toolCalls = safeJsonParse<StoredToolCall[] | null>(
        msg.toolCallsJson,
        null
      );
      if (toolCalls && toolCalls.length > 0) {
        result.push({
          role: "assistant",
          content: msg.content || null,
          tool_calls: toolCalls,
        });
      } else if (msg.content) {
        result.push({
          role: "assistant",
          content: msg.content,
        });
      }
    } else if (msg.role === "tool" && msg.toolCallId) {
      result.push({
        role: "tool",
        tool_call_id: msg.toolCallId,
        content: msg.content || "(empty result)",
      });
    }
  }

  return result;
}

export async function executeToolAndPersist(params: {
  sessionId: string;
  assistantMessageId: string;
  tool: AgentTool;
  toolCallId: string;
  args: Record<string, unknown>;
  ctx: ToolExecutionContext;
  emit: (event: AgentSSEEvent) => void;
}) {
  const { sessionId, assistantMessageId, tool, toolCallId, args, ctx, emit } =
    params;

  let output = "";
  let isError = false;
  let stagedChanged = false;

  try {
    const res = await tool.execute(args, ctx);
    output = res.content;
    isError = Boolean(res.isError);
    stagedChanged = Boolean(res.stagedChanged);

    if (res.sessionPatch?.workingBranch !== undefined) {
      await db
        .update(sessions)
        .set({
          workingBranch: res.sessionPatch.workingBranch,
          updatedAt: Date.now(),
        })
        .where(eq(sessions.id, sessionId));

      emit({
        type: "session_updated",
        session: { workingBranch: res.sessionPatch.workingBranch },
      });
    }
  } catch (error) {
    isError = true;
    output = `工具执行失败 (${tool.name}): ${
      error instanceof Error ? error.message : String(error)
    }`;
  }

  // Persist tool result message
  await db.insert(messages).values({
    id: nanoid(12),
    sessionId,
    role: "tool",
    content: output,
    reasoning: "",
    toolCallsJson: null,
    toolCallId,
    toolName: tool.name,
    status: isError ? "error" : "completed",
    metadataJson: JSON.stringify({
      riskLevel: tool.riskLevel,
      isError,
    } satisfies MessageMetadata),
    createdAt: Date.now(),
  });

  emit({
    type: "tool_call_result",
    messageId: assistantMessageId,
    toolCallId,
    toolName: tool.name,
    result: output,
    isError,
  });

  if (stagedChanged) {
    const changes = await listStagedChanges(sessionId);
    emit({ type: "staged_changes_updated", changes });
    emit({
      type: "session_updated",
      session: { stagedCount: changes.length },
    });
  }
}

export async function runAgentLoop(params: {
  sessionId: string;
  signal: AbortSignal;
  emit: (event: AgentSSEEvent) => void;
}) {
  const { sessionId, signal, emit } = params;

  const [session] = await db
    .select()
    .from(sessions)
    .where(eq(sessions.id, sessionId))
    .limit(1);

  if (!session) {
    emit({ type: "error", message: "会话不存在。" });
    emit({ type: "done", status: "error" });
    return;
  }

  const modelConfig = await resolveModelConfig(session.modelConfigId);
  if (!modelConfig) {
    emit({
      type: "error",
      message:
        "尚未配置 OpenAI 兼容模型服务。请先点击左下角「模型配置」添加一个可用模型。",
    });
    emit({ type: "done", status: "error" });
    return;
  }

  const githubCfg = await getStoredGitHubConfig();
  const client = new OpenAI({
    baseURL: modelConfig.baseUrl,
    apiKey: modelConfig.apiKey || "ollama",
    maxRetries: 1,
  });

  for (let step = 1; step <= MAX_AGENT_STEPS; step++) {
    if (signal.aborted) {
      emit({ type: "done", status: "aborted" });
      return;
    }

    // Re-read session & staged changes each step to stay fresh
    const [freshSession] = await db
      .select()
      .from(sessions)
      .where(eq(sessions.id, sessionId))
      .limit(1);
    if (!freshSession) break;

    const staged = await listStagedChanges(sessionId);
    const toolCtx: ToolExecutionContext = {
      sessionId,
      repoOwner: freshSession.repoOwner ?? null,
      repoName: freshSession.repoName ?? null,
      baseBranch: freshSession.baseBranch ?? null,
      workingBranch: freshSession.workingBranch ?? null,
      mode: freshSession.mode === "ask" ? "ask" : "agent",
    };

    const activeTools = await getActiveToolsForSession(toolCtx);
    const toolMap = new Map(activeTools.map((t) => [t.name, t]));

    const historyRows = await db
      .select()
      .from(messages)
      .where(eq(messages.sessionId, sessionId))
      .orderBy(asc(messages.createdAt));

    const systemPrompt = buildSystemPrompt({
      session: freshSession,
      customSystemPrompt: modelConfig.systemPrompt,
      hasGitHub: Boolean(githubCfg),
      stagedChanges: staged,
    });

    const openaiMessages = buildOpenAIMessages(systemPrompt, historyRows);
    const assistantMessageId = nanoid(12);
    const createdAt = Date.now();

    emit({ type: "assistant_start", messageId: assistantMessageId, step });

    let contentAcc = "";
    let reasoningAcc = "";
    let inThinkTag = false;
    let finishReason: string | null = null;
    const toolCallBuilders = new Map<
      number,
      { id: string; name: string; arguments: string }
    >();

    try {
      const stream = await client.chat.completions.create(
        {
          model: modelConfig.model,
          messages: openaiMessages,
          tools:
            activeTools.length > 0
              ? activeTools.map((t) => t.schema)
              : undefined,
          temperature: modelConfig.temperature,
          ...(modelConfig.maxTokens > 0
            ? { max_tokens: modelConfig.maxTokens }
            : {}),
          stream: true,
        },
        { signal }
      );

      for await (const chunk of stream) {
        if (signal.aborted) break;

        const choice = chunk.choices?.[0];
        if (!choice) continue;
        if (choice.finish_reason) {
          finishReason = choice.finish_reason;
        }

        const delta = choice.delta as {
          content?: string | null;
          reasoning_content?: string | null;
          reasoning?: string | null;
          tool_calls?: Array<{
            index: number;
            id?: string;
            function?: { name?: string; arguments?: string };
          }>;
        };

        const reasoningChunk = delta.reasoning_content || delta.reasoning;
        if (reasoningChunk) {
          reasoningAcc += reasoningChunk;
          emit({
            type: "reasoning_delta",
            messageId: assistantMessageId,
            delta: reasoningChunk,
          });
        }

        if (delta.content) {
          // Support models that wrap thinking in <think>...</think>
          let text = delta.content;
          while (text.length > 0) {
            if (!inThinkTag) {
              const openIdx = text.indexOf("<think>");
              if (openIdx === -1) {
                contentAcc += text;
                emit({
                  type: "text_delta",
                  messageId: assistantMessageId,
                  delta: text,
                });
                text = "";
              } else {
                const before = text.slice(0, openIdx);
                if (before) {
                  contentAcc += before;
                  emit({
                    type: "text_delta",
                    messageId: assistantMessageId,
                    delta: before,
                  });
                }
                inThinkTag = true;
                text = text.slice(openIdx + "<think>".length);
              }
            } else {
              const closeIdx = text.indexOf("</think>");
              if (closeIdx === -1) {
                reasoningAcc += text;
                emit({
                  type: "reasoning_delta",
                  messageId: assistantMessageId,
                  delta: text,
                });
                text = "";
              } else {
                const inside = text.slice(0, closeIdx);
                if (inside) {
                  reasoningAcc += inside;
                  emit({
                    type: "reasoning_delta",
                    messageId: assistantMessageId,
                    delta: inside,
                  });
                }
                inThinkTag = false;
                text = text.slice(closeIdx + "</think>".length);
              }
            }
          }
        }

        if (delta.tool_calls) {
          for (const tc of delta.tool_calls) {
            const existing = toolCallBuilders.get(tc.index) || {
              id: tc.id || `call_${nanoid(10)}`,
              name: "",
              arguments: "",
            };
            if (tc.id) existing.id = tc.id;
            if (tc.function?.name) existing.name += tc.function.name;
            if (tc.function?.arguments) {
              existing.arguments += tc.function.arguments;
            }
            toolCallBuilders.set(tc.index, existing);
          }
        }
      }
    } catch (error) {
      if (signal.aborted) {
        if (contentAcc || reasoningAcc) {
          await db.insert(messages).values({
            id: assistantMessageId,
            sessionId,
            role: "assistant",
            content: contentAcc,
            reasoning: reasoningAcc,
            toolCallsJson: null,
            toolCallId: null,
            toolName: null,
            status: "aborted",
            metadataJson: "{}",
            createdAt,
          });
        }
        emit({ type: "done", status: "aborted" });
        return;
      }

      const errMsg =
        error instanceof Error ? error.message : "调用模型服务失败";
      await db.insert(messages).values({
        id: assistantMessageId,
        sessionId,
        role: "assistant",
        content: contentAcc || `调用模型服务出错：${errMsg}`,
        reasoning: reasoningAcc,
        toolCallsJson: null,
        toolCallId: null,
        toolName: null,
        status: "error",
        metadataJson: JSON.stringify({ error: errMsg }),
        createdAt,
      });

      emit({ type: "error", message: errMsg });
      emit({ type: "done", status: "error" });
      return;
    }

    const assembledToolCalls: StoredToolCall[] = Array.from(
      toolCallBuilders.entries()
    )
      .sort(([a], [b]) => a - b)
      .map(([, builder]) => ({
        id: builder.id,
        type: "function" as const,
        function: {
          name: builder.name,
          arguments: builder.arguments || "{}",
        },
      }));

    if (assembledToolCalls.length === 0) {
      const metadata: MessageMetadata = {};
      if (finishReason) {
        metadata.finishReason = finishReason;
      }
      if (finishReason === "length") {
        metadata.maxTokensConfigured = modelConfig.maxTokens;
      }

      if (!contentAcc.trim() && finishReason === "length" && reasoningAcc.trim()) {
        const limitLabel =
          modelConfig.maxTokens > 0
            ? `当前配置为 \`${modelConfig.maxTokens}\``
            : "当前达到模型单次输出上限";
        emit({
          type: "error",
          message: `模型思考过程已耗尽本次 Max Tokens 额度（${limitLabel}），导致正式回答未能输出。请在「模型服务配置」中将 Max Tokens 设为「自动（不限制）」或调大至 16384+ 后重试。`,
        });
      }

      await db.insert(messages).values({
        id: assistantMessageId,
        sessionId,
        role: "assistant",
        content: contentAcc,
        reasoning: reasoningAcc,
        toolCallsJson: null,
        toolCallId: null,
        toolName: null,
        status: signal.aborted ? "aborted" : "completed",
        metadataJson: JSON.stringify(metadata),
        createdAt,
      });

      await db
        .update(sessions)
        .set({ updatedAt: Date.now() })
        .where(eq(sessions.id, sessionId));

      emit({ type: "done", status: signal.aborted ? "aborted" : "completed" });
      return;
    }

    // Separate auto-executable vs approval-required tool calls
    const autoCalls: Array<{
      tc: StoredToolCall;
      tool: AgentTool | undefined;
      args: Record<string, unknown>;
    }> = [];
    const pendingApprovals: PendingApproval[] = [];

    for (const tc of assembledToolCalls) {
      const tool = toolMap.get(tc.function.name);
      const args = parseToolArgs(tc.function.arguments);
      const risk = tool?.riskLevel ?? "read";

      if (tool && risk === "write" && !freshSession.autoApproveWrites) {
        pendingApprovals.push({
          toolCallId: tc.id,
          toolName: tc.function.name,
          arguments: args,
          riskLevel: "write",
          summary: tool.summarize(args),
          status: "pending",
        });
      } else {
        autoCalls.push({ tc, tool, args });
      }
    }

    const messageStatus =
      pendingApprovals.length > 0 ? "awaiting_approval" : "completed";

    await db.insert(messages).values({
      id: assistantMessageId,
      sessionId,
      role: "assistant",
      content: contentAcc,
      reasoning: reasoningAcc,
      toolCallsJson: JSON.stringify(assembledToolCalls),
      toolCallId: null,
      toolName: null,
      status: messageStatus,
      metadataJson: JSON.stringify(
        pendingApprovals.length > 0
          ? ({ pendingApprovals } satisfies MessageMetadata)
          : {}
      ),
      createdAt,
    });

    // Execute all auto-executable calls immediately
    for (const item of autoCalls) {
      if (signal.aborted) {
        emit({ type: "done", status: "aborted" });
        return;
      }

      if (!item.tool) {
        const missingMsg = `未知或当前模式不可用的工具: ${item.tc.function.name}`;
        await db.insert(messages).values({
          id: nanoid(12),
          sessionId,
          role: "tool",
          content: missingMsg,
          reasoning: "",
          toolCallsJson: null,
          toolCallId: item.tc.id,
          toolName: item.tc.function.name,
          status: "error",
          metadataJson: JSON.stringify({ isError: true }),
          createdAt: Date.now(),
        });
        emit({
          type: "tool_call_result",
          messageId: assistantMessageId,
          toolCallId: item.tc.id,
          toolName: item.tc.function.name,
          result: missingMsg,
          isError: true,
        });
        continue;
      }

      emit({
        type: "tool_call_start",
        messageId: assistantMessageId,
        toolCallId: item.tc.id,
        toolName: item.tool.name,
        arguments: item.args,
        riskLevel: item.tool.riskLevel,
      });

      await executeToolAndPersist({
        sessionId,
        assistantMessageId,
        tool: item.tool,
        toolCallId: item.tc.id,
        args: item.args,
        ctx: toolCtx,
        emit,
      });
    }

    // Pause for HITL approval if any write tool needs confirmation
    if (pendingApprovals.length > 0) {
      await db
        .update(sessions)
        .set({ updatedAt: Date.now() })
        .where(eq(sessions.id, sessionId));

      emit({
        type: "approval_required",
        messageId: assistantMessageId,
        approvals: pendingApprovals,
      });
      emit({ type: "done", status: "awaiting_approval" });
      return;
    }
  }

  emit({
    type: "error",
    message: `已达到单轮最大工具执行步数（${MAX_AGENT_STEPS} 步），请继续发送指令以推进任务。`,
  });
  emit({ type: "done", status: "completed" });
}
