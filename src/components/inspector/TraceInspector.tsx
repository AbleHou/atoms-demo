"use client";

import React, { useMemo, useState } from "react";
import {
  Activity,
  ChevronDown,
  ChevronRight,
  Clock,
  Cpu,
  Download,
  Loader2,
  Minimize2,
  Sparkles,
  Wrench,
  XCircle,
  CheckCircle2,
} from "lucide-react";
import type {
  ChatMessageDTO,
  SandboxInstanceDTO,
  SandboxRunDTO,
  SessionSummary,
} from "@/lib/types";
import { cn } from "@/lib/utils";

interface TraceInspectorProps {
  session: SessionSummary | null;
  messages: ChatMessageDTO[];
  sandboxInstance: SandboxInstanceDTO | null;
  sandboxRuns: SandboxRunDTO[];
  isStreaming: boolean;
  compacting: boolean;
  onCompact: () => Promise<void>;
}

interface TraceSpan {
  id: string;
  kind: "llm" | "tool" | "compact";
  label: string;
  sublabel?: string;
  riskLevel?: "read" | "stage" | "write";
  startedAt: number;
  endedAt: number;
  durationMs: number;
  firstTokenMs?: number;
  promptTokens?: number;
  completionTokens?: number;
  reasoningTokens?: number;
  totalTokens?: number;
  estimated?: boolean;
  isError?: boolean;
  detailText?: string;
}

const CONTEXT_WINDOW_TARGET = 128_000;

function formatDuration(ms: number): string {
  if (ms < 1000) return `${Math.round(ms)}ms`;
  return `${(ms / 1000).toFixed(2)}s`;
}

function formatNumber(n: number): string {
  if (n >= 1000) return `${(n / 1000).toFixed(1)}k`;
  return String(n);
}

export function TraceInspector({
  session,
  messages,
  sandboxInstance,
  sandboxRuns,
  isStreaming,
  compacting,
  onCompact,
}: TraceInspectorProps) {
  const [expandedSpanId, setExpandedSpanId] = useState<string | null>(null);

  const { spans, stats, timelineStart, timelineRange } = useMemo(() => {
    const out: TraceSpan[] = [];
    let promptSum = 0;
    let completionSum = 0;
    let reasoningSum = 0;
    let totalDurationMs = 0;
    let ttftSum = 0;
    let ttftCount = 0;
    let llmCalls = 0;
    let toolCalls = 0;
    let toolErrors = 0;
    let hasEstimated = false;
    let latestContextTokens = 0;

    for (const msg of messages) {
      const t = msg.metadata?.trace;
      if (msg.role === "assistant" && t?.compacted) {
        out.push({
          id: msg.id,
          kind: "compact",
          label: `Context Checkpoint`,
          sublabel: `压缩 ${t.compactedMessageCount || 0} 条消息 · 省 ~${formatNumber(
            t.savedTokensEstimate || 0
          )} tok`,
          startedAt: t.startedAt,
          endedAt: t.endedAt,
          durationMs: t.durationMs,
          detailText: msg.content,
        });
        continue;
      }

      if (msg.role === "assistant" && (t || msg.content || msg.toolCalls?.length)) {
        llmCalls++;
        const startedAt = t?.startedAt ?? msg.createdAt;
        const durationMs = t?.durationMs ?? 0;
        const endedAt = t?.endedAt ?? startedAt + durationMs;
        const usage = t?.usage;
        if (usage) {
          promptSum += usage.promptTokens;
          completionSum += usage.completionTokens;
          reasoningSum += usage.reasoningTokens ?? 0;
          latestContextTokens = usage.totalTokens;
          if (usage.estimated) hasEstimated = true;
        }
        totalDurationMs += durationMs;
        if (t?.firstTokenMs) {
          ttftSum += t.firstTokenMs;
          ttftCount++;
        }

        out.push({
          id: msg.id,
          kind: "llm",
          label: t?.step ? `LLM Step #${t.step}` : "LLM Call",
          sublabel: t?.model,
          startedAt,
          endedAt,
          durationMs,
          firstTokenMs: t?.firstTokenMs,
          promptTokens: usage?.promptTokens,
          completionTokens: usage?.completionTokens,
          reasoningTokens: usage?.reasoningTokens,
          totalTokens: usage?.totalTokens,
          estimated: usage?.estimated,
          isError: msg.status === "error",
          detailText:
            msg.content?.slice(0, 500) ||
            (msg.toolCalls?.length
              ? `Triggered ${msg.toolCalls
                  .map((tc) => tc.function.name)
                  .join(", ")}`
              : "(no text)"),
        });
      } else if (msg.role === "tool") {
        toolCalls++;
        const isError = Boolean(msg.metadata?.isError || msg.status === "error");
        if (isError) toolErrors++;
        const startedAt = t?.startedAt ?? msg.createdAt;
        const durationMs = t?.durationMs ?? 1;
        const endedAt = t?.endedAt ?? startedAt + durationMs;
        totalDurationMs += durationMs;

        out.push({
          id: msg.id,
          kind: "tool",
          label: msg.toolName || "tool",
          riskLevel: msg.metadata?.riskLevel,
          startedAt,
          endedAt,
          durationMs,
          isError,
          detailText: msg.content.slice(0, 600),
        });
      }
    }

    // Fallback context estimate from current message chars if no usage recorded
    if (latestContextTokens === 0 && messages.length > 0) {
      const chars = messages.reduce(
        (acc, m) => acc + m.content.length + m.reasoning.length,
        0
      );
      latestContextTokens = Math.ceil(chars / 3.2);
      hasEstimated = true;
    }

    const minStart =
      out.length > 0 ? Math.min(...out.map((s) => s.startedAt)) : 0;
    const maxEnd =
      out.length > 0 ? Math.max(...out.map((s) => s.endedAt)) : 1;

    return {
      spans: out,
      timelineStart: minStart,
      timelineRange: Math.max(1, maxEnd - minStart),
      stats: {
        promptSum,
        completionSum,
        reasoningSum,
        totalTokens: promptSum + completionSum,
        latestContextTokens,
        hasEstimated,
        totalDurationMs,
        avgTtftMs: ttftCount > 0 ? Math.round(ttftSum / ttftCount) : 0,
        llmCalls,
        toolCalls,
        toolErrors,
      },
    };
  }, [messages]);

  const contextPct = Math.min(
    100,
    Math.round((stats.latestContextTokens / CONTEXT_WINDOW_TARGET) * 100)
  );

  function handleExportTrace() {
    if (!session) return;
    const payload = {
      exportedAt: new Date().toISOString(),
      session: {
        id: session.id,
        title: session.title,
        repo:
          session.repoOwner && session.repoName
            ? `${session.repoOwner}/${session.repoName}`
            : null,
        mode: session.mode,
        isDemo: session.isDemo,
        plan: session.plan,
      },
      summary: stats,
      sandbox: {
        instance: sandboxInstance,
        runs: sandboxRuns,
      },
      spans,
      messages,
    };

    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `my-atoms-trace-${session.id}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="flex flex-1 flex-col overflow-hidden">
      {/* KPI Metrics Grid */}
      <div className="border-b border-[var(--border-subtle)] p-3 space-y-2.5 bg-[var(--bg-inset)]">
        <div className="grid grid-cols-2 gap-2">
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2.5">
            <div className="flex items-center justify-between text-[10.5px] text-slate-600 dark:text-slate-400">
              <span className="flex items-center gap-1">
                <Sparkles className="h-3 w-3 text-indigo-400" />
                累计 Tokens
              </span>
              {stats.hasEstimated && (
                <span className="text-[9.5px] text-slate-500">估算</span>
              )}
            </div>
            <div className="mt-1 font-mono text-base font-semibold text-slate-900 dark:text-white">
              {stats.totalTokens.toLocaleString()}
            </div>
            <div className="mt-0.5 font-mono text-[10px] text-slate-500">
              In {formatNumber(stats.promptSum)} · Out{" "}
              {formatNumber(stats.completionSum)}
              {stats.reasoningSum > 0
                ? ` · Think ${formatNumber(stats.reasoningSum)}`
                : ""}
            </div>
          </div>

          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2.5">
            <div className="flex items-center gap-1 text-[10.5px] text-slate-600 dark:text-slate-400">
              <Clock className="h-3 w-3 text-cyan-400" />
              执行耗时 / TTFT
            </div>
            <div className="mt-1 font-mono text-base font-semibold text-slate-900 dark:text-white">
              {formatDuration(stats.totalDurationMs)}
            </div>
            <div className="mt-0.5 font-mono text-[10px] text-slate-500">
              平均首字 {stats.avgTtftMs > 0 ? formatDuration(stats.avgTtftMs) : "—"}
            </div>
          </div>

          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2.5">
            <div className="flex items-center gap-1 text-[10.5px] text-slate-600 dark:text-slate-400">
              <Cpu className="h-3 w-3 text-violet-400" />
              LLM 轮次
            </div>
            <div className="mt-1 font-mono text-sm font-semibold text-slate-900 dark:text-white">
              {stats.llmCalls} steps
            </div>
          </div>

          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2.5">
            <div className="flex items-center gap-1 text-[10.5px] text-slate-600 dark:text-slate-400">
              <Wrench className="h-3 w-3 text-emerald-400" />
              工具调用
            </div>
            <div className="mt-1 flex items-center gap-1.5 font-mono text-sm font-semibold text-slate-900 dark:text-white">
              <span>{stats.toolCalls} calls</span>
              {stats.toolErrors > 0 && (
                <span className="rounded bg-rose-500/20 px-1 text-[10px] text-rose-700 dark:text-rose-300">
                  {stats.toolErrors} err
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Backend Isolated Sandbox Audit Summary */}
        {sandboxInstance && (
          <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/8 p-2.5 text-[11px]">
            <div className="flex items-center justify-between font-medium text-emerald-800 dark:text-emerald-200">
              <span>
                后端隔离沙箱 ·{" "}
                {sandboxInstance.runtimeMode === "docker"
                  ? "Docker 容器"
                  : "独立子进程"}
              </span>
              <span className="font-mono text-[10px]">
                #{sandboxInstance.containerId || "—"}
              </span>
            </div>
            <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 font-mono text-[10px] text-emerald-700/80 dark:text-emerald-300/80">
              <span>状态: {sandboxInstance.status}</span>
              <span>版本: v{sandboxInstance.activeVersion ?? "—"}</span>
              <span>执行记录: {sandboxRuns.length} 条</span>
              <span>故障恢复: {sandboxInstance.recoveryCount} 次</span>
            </div>
          </div>
        )}

        {/* Context Budget Progress Bar & Actions */}
        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2.5 space-y-2">
          <div className="flex items-center justify-between text-[11px]">
            <span className="text-slate-700 dark:text-slate-300 font-medium">上下文窗口占用</span>
            <span className="font-mono text-slate-600 dark:text-slate-400">
              {formatNumber(stats.latestContextTokens)} / 128k ({contextPct}%)
            </span>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-elevated)]">
            <div
              className={cn(
                "h-full rounded-full transition-all duration-500",
                contextPct > 75
                  ? "bg-rose-500"
                  : contextPct > 45
                  ? "bg-amber-400"
                  : "bg-indigo-500"
              )}
              style={{ width: `${Math.max(contextPct, messages.length > 0 ? 3 : 0)}%` }}
            />
          </div>
          <div className="flex items-center gap-2 pt-0.5">
            <button
              type="button"
              disabled={compacting || isStreaming || messages.length < 3}
              onClick={() => void onCompact()}
              className="flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-indigo-500/35 bg-indigo-500/12 px-2.5 py-1.5 text-[11px] font-medium text-indigo-700 dark:text-indigo-200 hover:bg-indigo-500/22 disabled:opacity-45 transition-colors"
            >
              {compacting ? (
                <Loader2 className="h-3 w-3 animate-spin" />
              ) : (
                <Minimize2 className="h-3 w-3" />
              )}
              压缩上下文 (/compact)
            </button>

            <button
              type="button"
              disabled={spans.length === 0}
              onClick={handleExportTrace}
              title="导出完整 Trace JSON 用于离线分析与评测"
              className="flex items-center gap-1 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2.5 py-1.5 text-[11px] text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white disabled:opacity-40 transition-colors"
            >
              <Download className="h-3 w-3" />
              导出
            </button>
          </div>
        </div>
      </div>

      {/* Execution Waterfall Spans */}
      <div className="flex-1 overflow-y-auto p-3 space-y-1.5">
        <div className="mb-2 flex items-center justify-between text-[11px] text-slate-600 dark:text-slate-400">
          <span className="flex items-center gap-1.5 font-semibold text-slate-700 dark:text-slate-300">
            <Activity className="h-3.5 w-3.5 text-indigo-400" />
            执行轨迹瀑布图 ({spans.length})
          </span>
          <span className="font-mono text-[10px] text-slate-500">
            点击条目查看详情
          </span>
        </div>

        {spans.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-12 text-center">
            <Activity className="h-8 w-8 text-slate-600" />
            <p className="mt-2.5 text-xs font-medium text-slate-700 dark:text-slate-300">
              暂无执行轨迹
            </p>
            <p className="mt-1 max-w-[260px] text-[11px] leading-relaxed text-slate-500">
              发起任意对话或运行 Demo 沙箱后，此处将实时记录每轮 LLM 推理耗时、首字延迟（TTFT）、Token 用量与工具调用瀑布图。
            </p>
          </div>
        ) : (
          spans.map((span) => {
            const isExpanded = expandedSpanId === span.id;
            const leftPct = Math.min(
              92,
              Math.max(
                0,
                ((span.startedAt - timelineStart) / timelineRange) * 100
              )
            );
            const rawWidthPct = (span.durationMs / timelineRange) * 100;
            const widthPct = Math.min(100 - leftPct, Math.max(4, rawWidthPct));

            const barColor =
              span.isError
                ? "bg-rose-500"
                : span.kind === "compact"
                ? "bg-emerald-400"
                : span.kind === "llm"
                ? "bg-indigo-500"
                : span.riskLevel === "write"
                ? "bg-amber-400"
                : span.riskLevel === "stage"
                ? "bg-violet-400"
                : "bg-cyan-400";

            return (
              <div
                key={span.id}
                className="overflow-hidden rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)]"
              >
                <button
                  type="button"
                  onClick={() =>
                    setExpandedSpanId(isExpanded ? null : span.id)
                  }
                  className="w-full px-2.5 py-2 text-left hover:bg-slate-900/[0.03] dark:hover:bg-white/[0.02] transition-colors"
                >
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <div className="flex min-w-0 items-center gap-1.5">
                      {span.isError ? (
                        <XCircle className="h-3 w-3 shrink-0 text-rose-400" />
                      ) : (
                        <CheckCircle2 className="h-3 w-3 shrink-0 text-emerald-400/80" />
                      )}
                      <span
                        className={cn(
                          "shrink-0 rounded px-1 py-0.2 font-mono text-[9.5px] font-semibold uppercase",
                          span.kind === "llm"
                            ? "bg-indigo-500/20 text-indigo-600 dark:text-indigo-300"
                            : span.kind === "compact"
                            ? "bg-emerald-500/20 text-emerald-700 dark:text-emerald-300"
                            : span.riskLevel === "write"
                            ? "bg-amber-500/20 text-amber-700 dark:text-amber-300"
                            : span.riskLevel === "stage"
                            ? "bg-violet-500/20 text-violet-700 dark:text-violet-300"
                            : "bg-cyan-500/15 text-cyan-700 dark:text-cyan-300"
                        )}
                      >
                        {span.kind === "llm"
                          ? "LLM"
                          : span.kind === "compact"
                          ? "COMPACT"
                          : span.riskLevel || "TOOL"}
                      </span>
                      <span className="truncate font-mono text-slate-800 dark:text-slate-200">
                        {span.label}
                      </span>
                    </div>

                    <div className="flex shrink-0 items-center gap-1.5 font-mono text-[10px] text-slate-600 dark:text-slate-400">
                      <span>{formatDuration(span.durationMs)}</span>
                      {isExpanded ? (
                        <ChevronDown className="h-3 w-3 text-slate-500" />
                      ) : (
                        <ChevronRight className="h-3 w-3 text-slate-500" />
                      )}
                    </div>
                  </div>

                  {/* Waterfall Bar */}
                  <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-elevated)] relative">
                    <div
                      className={cn("absolute top-0 bottom-0 rounded-full", barColor)}
                      style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                    />
                  </div>

                  {/* Secondary pills */}
                  {(span.sublabel || span.firstTokenMs || span.totalTokens) && (
                    <div className="mt-1.5 flex flex-wrap items-center gap-2 font-mono text-[10px] text-slate-500">
                      {span.sublabel && (
                        <span className="truncate max-w-[160px]">
                          {span.sublabel}
                        </span>
                      )}
                      {span.firstTokenMs !== undefined && (
                        <span>TTFT {formatDuration(span.firstTokenMs)}</span>
                      )}
                      {span.totalTokens !== undefined && (
                        <span className="text-indigo-600/80 dark:text-indigo-300/80">
                          {span.estimated ? "~" : ""}
                          {span.totalTokens.toLocaleString()} tok
                        </span>
                      )}
                    </div>
                  )}
                </button>

                {isExpanded && (
                  <div className="border-t border-[var(--border-subtle)] bg-[var(--bg-inset)] p-2.5 text-[11px] font-mono text-slate-600 dark:text-slate-400 space-y-1.5">
                    {span.kind === "llm" && span.totalTokens !== undefined && (
                      <div className="flex flex-wrap gap-2 text-[10.5px]">
                        <span>Prompt: {span.promptTokens}</span>
                        <span>Completion: {span.completionTokens}</span>
                        {span.reasoningTokens ? (
                          <span className="text-indigo-600 dark:text-indigo-300">
                            Reasoning: {span.reasoningTokens}
                          </span>
                        ) : null}
                      </div>
                    )}
                    {span.detailText && (
                      <pre className="max-h-36 overflow-auto whitespace-pre-wrap break-all rounded bg-[var(--bg-surface)] p-2 text-[10.5px] text-slate-700 dark:text-slate-300">
                        {span.detailText}
                      </pre>
                    )}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
