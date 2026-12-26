"use client";

import React, { useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Circle,
  ListChecks,
  Loader2,
} from "lucide-react";
import type { SessionPlanStep } from "@/lib/types";
import { cn } from "@/lib/utils";

export function LivePlanBar({ plan }: { plan: SessionPlanStep[] }) {
  const [expanded, setExpanded] = useState(true);

  if (!plan || plan.length === 0) return null;

  const doneCount = plan.filter((s) => s.status === "done").length;
  const activeStep = plan.find((s) => s.status === "in_progress");
  const allDone = doneCount === plan.length;
  const pct = Math.round((doneCount / plan.length) * 100);

  return (
    <div className="shrink-0 border-b border-[var(--border-subtle)] bg-[var(--bg-inset)] px-5 py-2 backdrop-blur-sm">
      <div className="mx-auto max-w-3xl overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="flex w-full items-center justify-between gap-3 px-3.5 py-2 text-left hover:bg-slate-900/[0.03] dark:hover:bg-white/[0.02] transition-colors"
        >
          <div className="flex min-w-0 items-center gap-2.5">
            {allDone ? (
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
            ) : activeStep ? (
              <Loader2 className="h-4 w-4 shrink-0 animate-spin text-indigo-400" />
            ) : (
              <ListChecks className="h-4 w-4 shrink-0 text-indigo-400" />
            )}

            <span className="shrink-0 text-xs font-semibold text-slate-900 dark:text-slate-100">
              执行计划
            </span>

            <span className="shrink-0 rounded-full bg-[var(--bg-elevated)] px-2 py-0.5 font-mono text-[10.5px] text-indigo-600 dark:text-indigo-300 border border-[var(--border-strong)]">
              {doneCount}/{plan.length}
            </span>

            {!expanded && activeStep && (
              <span className="truncate text-xs text-slate-600 dark:text-slate-400">
                · 正在进行：{activeStep.title}
              </span>
            )}
            {!expanded && allDone && (
              <span className="truncate text-xs text-emerald-700 dark:text-emerald-300/90">
                · 全部步骤已完成
              </span>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-3">
            <div className="hidden sm:block h-1.5 w-24 overflow-hidden rounded-full bg-[var(--bg-elevated)]">
              <div
                className={cn(
                  "h-full rounded-full transition-all duration-500",
                  allDone ? "bg-emerald-400" : "bg-indigo-500"
                )}
                style={{ width: `${pct}%` }}
              />
            </div>
            {expanded ? (
              <ChevronDown className="h-3.5 w-3.5 text-slate-600 dark:text-slate-400" />
            ) : (
              <ChevronRight className="h-3.5 w-3.5 text-slate-600 dark:text-slate-400" />
            )}
          </div>
        </button>

        {expanded && (
          <div className="border-t border-[var(--border-subtle)] bg-[var(--bg-inset)] px-3.5 py-2 space-y-1.5">
            {plan.map((step, idx) => (
              <div
                key={step.id || idx}
                className={cn(
                  "flex items-start gap-2.5 rounded-lg px-2 py-1 text-xs transition-colors",
                  step.status === "in_progress" && "bg-indigo-500/10"
                )}
              >
                <span className="mt-0.5 shrink-0">
                  {step.status === "done" ? (
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                  ) : step.status === "in_progress" ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-indigo-400" />
                  ) : step.status === "blocked" ? (
                    <AlertTriangle className="h-3.5 w-3.5 text-rose-400" />
                  ) : (
                    <Circle className="h-3.5 w-3.5 text-slate-600" />
                  )}
                </span>

                <div className="min-w-0 flex-1">
                  <div
                    className={cn(
                      "leading-snug",
                      step.status === "done"
                        ? "text-slate-600 dark:text-slate-400 line-through decoration-slate-600"
                        : step.status === "in_progress"
                        ? "font-medium text-indigo-900 dark:text-indigo-100"
                        : step.status === "blocked"
                        ? "font-medium text-rose-700 dark:text-rose-300"
                        : "text-slate-700 dark:text-slate-300"
                    )}
                  >
                    {step.title}
                  </div>
                  {step.detail && (
                    <div className="mt-0.5 text-[11px] text-slate-500">
                      {step.detail}
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
