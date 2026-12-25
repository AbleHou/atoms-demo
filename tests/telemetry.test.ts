import { describe, expect, it } from "vitest";
import {
  buildFallbackUsage,
  estimateMessagesPromptTokens,
  estimateTextTokens,
} from "@/lib/agent/telemetry";

describe("agent telemetry estimators", () => {
  it("estimates zero tokens for empty string and positive tokens for mixed text", () => {
    expect(estimateTextTokens("")).toBe(0);
    expect(estimateTextTokens("hello world")).toBeGreaterThan(0);
    expect(estimateTextTokens("高并发任务队列状态机设计")).toBeGreaterThan(0);
  });

  it("estimates prompt tokens across system, user, assistant tool_calls, and tool messages", () => {
    const tokens = estimateMessagesPromptTokens([
      { role: "system", content: "You are My Atoms." },
      { role: "user", content: "Inspect src/queue.ts" },
      {
        role: "assistant",
        content: null,
        tool_calls: [
          {
            id: "call_1",
            type: "function",
            function: {
              name: "github_read_file",
              arguments: JSON.stringify({ path: "src/queue.ts" }),
            },
          },
        ],
      },
      { role: "tool", tool_call_id: "call_1", content: "export class Queue {}" },
    ]);
    expect(tokens).toBeGreaterThan(40);
  });

  it("builds fallback usage including reasoning tokens when present", () => {
    const usage = buildFallbackUsage({
      promptTokens: 500,
      content: "Here is the final answer.",
      reasoning: "Step 1: analyze queue concurrency. Step 2: check lease expiry.",
    });

    expect(usage.estimated).toBe(true);
    expect(usage.promptTokens).toBe(500);
    expect(usage.reasoningTokens).toBeGreaterThan(0);
    expect(usage.completionTokens).toBeGreaterThan(usage.reasoningTokens!);
    expect(usage.totalTokens).toBe(usage.promptTokens + usage.completionTokens);
  });
});
