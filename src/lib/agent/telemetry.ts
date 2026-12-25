import type { ChatCompletionMessageParam } from "openai/resources/chat/completions";
import type { TokenUsageStats } from "@/lib/types";

/**
 * Lightweight token estimator (~3 chars per token across mixed CJK/English/code)
 * used as a graceful fallback when an OpenAI-compatible endpoint does not return usage chunks.
 */
export function estimateTextTokens(text: string): number {
  if (!text) return 0;
  return Math.max(1, Math.ceil(text.length / 3.2));
}

export function estimateMessagesPromptTokens(
  msgs: ChatCompletionMessageParam[]
): number {
  let total = 0;
  for (const m of msgs) {
    total += 6;
    if (typeof m.content === "string") {
      total += estimateTextTokens(m.content);
    } else if (Array.isArray(m.content)) {
      total += estimateTextTokens(JSON.stringify(m.content));
    }
    if ("tool_calls" in m && m.tool_calls) {
      total += estimateTextTokens(JSON.stringify(m.tool_calls));
    }
  }
  return total;
}

export function buildFallbackUsage(params: {
  promptTokens: number;
  content: string;
  reasoning: string;
  toolCallsJson?: string;
}): TokenUsageStats {
  const reasoningTokens = estimateTextTokens(params.reasoning);
  const answerTokens =
    estimateTextTokens(params.content) +
    estimateTextTokens(params.toolCallsJson || "");
  const completionTokens = reasoningTokens + answerTokens;
  return {
    promptTokens: params.promptTokens,
    completionTokens,
    reasoningTokens: reasoningTokens > 0 ? reasoningTokens : undefined,
    totalTokens: params.promptTokens + completionTokens,
    estimated: true,
  };
}
