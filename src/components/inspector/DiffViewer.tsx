"use client";

import React, { useMemo } from "react";
import { diffLines } from "diff";

export function DiffViewer({
  original,
  proposed,
  action,
}: {
  original: string;
  proposed: string;
  action: "create" | "update" | "delete";
}) {
  const { rows, addedCount, removedCount } = useMemo(() => {
    const parts = diffLines(
      action === "create" ? "" : original,
      action === "delete" ? "" : proposed
    );
    const out: Array<{
      type: "added" | "removed" | "context";
      line: string;
      oldNum: number | null;
      newNum: number | null;
    }> = [];

    let oldLine = 1;
    let newLine = 1;
    let added = 0;
    let removed = 0;

    for (const part of parts) {
      const splitLines = part.value.split("\n");
      if (splitLines[splitLines.length - 1] === "") {
        splitLines.pop();
      }
      for (const line of splitLines) {
        if (part.added) {
          added++;
          out.push({ type: "added", line, oldNum: null, newNum: newLine++ });
        } else if (part.removed) {
          removed++;
          out.push({ type: "removed", line, oldNum: oldLine++, newNum: null });
        } else {
          out.push({
            type: "context",
            line,
            oldNum: oldLine++,
            newNum: newLine++,
          });
        }
      }
    }

    return { rows: out, addedCount: added, removedCount: removed };
  }, [original, proposed, action]);

  return (
    <div className="overflow-hidden rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-inset)]">
      <div className="flex items-center justify-between border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1.5 text-[11px]">
        <span className="font-mono text-slate-600 dark:text-slate-400">Unified Diff</span>
        <div className="flex items-center gap-2 font-mono">
          <span className="text-emerald-400">+{addedCount}</span>
          <span className="text-rose-400">-{removedCount}</span>
        </div>
      </div>
      <div className="max-h-[360px] overflow-auto font-mono text-[11.5px] leading-5">
        {rows.length === 0 ? (
          <div className="p-3 text-slate-500">无内容差异</div>
        ) : (
          rows.map((row, idx) => (
            <div
              key={idx}
              className={
                row.type === "added"
                  ? "flex bg-emerald-500/12 text-emerald-800 dark:text-emerald-200"
                  : row.type === "removed"
                  ? "flex bg-rose-500/12 text-rose-800 dark:text-rose-200"
                  : "flex text-slate-600 dark:text-slate-400"
              }
            >
              <span className="w-9 shrink-0 select-none border-r border-[var(--border-subtle)] px-1.5 text-right text-[10px] text-slate-600">
                {row.oldNum ?? ""}
              </span>
              <span className="w-9 shrink-0 select-none border-r border-[var(--border-subtle)] px-1.5 text-right text-[10px] text-slate-600">
                {row.newNum ?? ""}
              </span>
              <span className="w-5 shrink-0 select-none text-center">
                {row.type === "added" ? "+" : row.type === "removed" ? "-" : " "}
              </span>
              <span className="whitespace-pre pr-3">{row.line}</span>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
