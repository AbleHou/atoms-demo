"use client";

import React, { useMemo, useState } from "react";
import {
  Atom,
  Cpu,
  Edit3,
  FlaskConical,
  GitBranch,
  LayoutGrid,
  MessageSquare,
  MessageSquarePlus,
  Pin,
  Plug,
  Search,
  Trash2,
  Check,
  X,
} from "lucide-react";
import type {
  PublicIntegration,
  PublicModelConfig,
  SessionSummary,
} from "@/lib/types";
import { cn, formatRelativeTime } from "@/lib/utils";
import { ThemeSwitcher } from "@/components/theme/ThemeSwitcher";

interface SessionSidebarProps {
  activeNav: "workbench" | "apps";
  onChangeNav: (nav: "workbench" | "apps") => void;
  publishedAppsCount: number;
  sessions: SessionSummary[];
  activeSessionId: string | null;
  models: PublicModelConfig[];
  githubIntegration: PublicIntegration | null;
  onSelectSession: (id: string) => void;
  onCreateSession: () => void;
  onLaunchDemo: () => void;
  onRenameSession: (id: string, title: string) => Promise<void>;
  onTogglePinSession: (id: string, pinned: boolean) => Promise<void>;
  onDeleteSession: (id: string) => Promise<void>;
  onOpenModels: () => void;
  onOpenIntegrations: () => void;
}

export function SessionSidebar({
  activeNav,
  onChangeNav,
  publishedAppsCount,
  sessions,
  activeSessionId,
  models,
  githubIntegration,
  onSelectSession,
  onCreateSession,
  onLaunchDemo,
  onRenameSession,
  onTogglePinSession,
  onDeleteSession,
  onOpenModels,
  onOpenIntegrations,
}: SessionSidebarProps) {
  const [search, setSearch] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftTitle, setDraftTitle] = useState("");

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return sessions;
    return sessions.filter(
      (s) =>
        s.title.toLowerCase().includes(q) ||
        `${s.repoOwner || ""}/${s.repoName || ""}`.toLowerCase().includes(q)
    );
  }, [sessions, search]);

  const defaultModel = models.find((m) => m.isDefault) || models[0] || null;
  const ghConnected = githubIntegration?.status === "connected";

  async function commitRename(id: string) {
    const trimmed = draftTitle.trim();
    setEditingId(null);
    if (trimmed) {
      await onRenameSession(id, trimmed);
    }
  }

  return (
    <aside className="flex h-full w-[272px] shrink-0 flex-col border-r border-[var(--border-subtle)] bg-[var(--bg-panel)]">
      {/* Brand Header */}
      <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-4 py-3.5">
        <div className="flex items-center gap-2.5">
          <div className="relative flex h-8 w-8 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-500 via-violet-500 to-cyan-400 shadow-lg shadow-indigo-500/20">
            <Atom className="h-4.5 w-4.5 text-white" />
          </div>
          <div>
            <div className="flex items-center gap-1.5">
              <span className="text-sm font-bold tracking-tight text-slate-900 dark:text-white">
                My Atoms
              </span>
              <span className="rounded bg-indigo-500/20 px-1.5 py-0.5 font-mono text-[9px] font-semibold uppercase tracking-wider text-indigo-600 dark:text-indigo-300 border border-indigo-500/30">
                Demo
              </span>
            </div>
            <p className="text-[10px] text-slate-500">Web AI Agent Workbench</p>
          </div>
        </div>
      </div>

      {/* Top-Left Primary Navigation Menu: Workbench vs App Gallery */}
      <div className="border-b border-[var(--border-subtle)] px-3 py-2">
        <div className="grid grid-cols-2 gap-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-inset)] p-1">
          <button
            type="button"
            onClick={() => onChangeNav("workbench")}
            className={cn(
              "flex items-center justify-center gap-1.5 rounded-lg px-2 py-1.5 text-xs font-medium transition-all",
              activeNav === "workbench"
                ? "bg-[var(--bg-elevated)] text-slate-900 dark:text-white shadow-sm"
                : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200"
            )}
          >
            <MessageSquare className="h-3.5 w-3.5 text-indigo-400" />
            <span>工作台</span>
          </button>
          <button
            type="button"
            onClick={() => onChangeNav("apps")}
            className={cn(
              "flex items-center justify-center gap-1.5 rounded-lg px-2 py-1.5 text-xs font-medium transition-all",
              activeNav === "apps"
                ? "bg-[var(--bg-elevated)] text-slate-900 dark:text-white shadow-sm"
                : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200"
            )}
          >
            <LayoutGrid className="h-3.5 w-3.5 text-emerald-400" />
            <span>应用展示</span>
            {publishedAppsCount > 0 && (
              <span className="rounded-full bg-emerald-500/20 px-1.5 py-0.2 font-mono text-[9.5px] text-emerald-700 dark:text-emerald-300">
                {publishedAppsCount}
              </span>
            )}
          </button>
        </div>
      </div>

      {/* New Session & Search */}
      <div className="p-3 space-y-2">
        <button
          type="button"
          onClick={onCreateSession}
          className="flex w-full items-center justify-center gap-2 rounded-lg bg-indigo-600 px-3 py-2 text-xs font-medium text-white shadow-sm shadow-indigo-950/50 hover:bg-indigo-500 active:scale-[0.99] transition-all"
        >
          <MessageSquarePlus className="h-4 w-4" />
          新建 Agent 会话
        </button>

        <button
          type="button"
          onClick={onLaunchDemo}
          className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-cyan-500/35 bg-cyan-500/10 px-3 py-1.5 text-[11.5px] font-medium text-cyan-800 dark:text-cyan-200 hover:border-cyan-400/60 hover:bg-cyan-500/18 active:scale-[0.99] transition-all"
        >
          <FlaskConical className="h-3.5 w-3.5 text-cyan-400" />
          体验内置 Demo 沙箱（免 Key）
        </button>

        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-500" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="搜索会话或仓库..."
            className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] py-1.5 pl-8 pr-3 text-xs text-slate-800 dark:text-slate-200 placeholder:text-slate-500 outline-none focus:border-indigo-500/70"
          />
        </div>
      </div>

      {/* Sessions List */}
      <div className="flex-1 overflow-y-auto px-2 pb-3 space-y-1">
        {filtered.length === 0 ? (
          <div className="px-3 py-8 text-center text-xs text-slate-500">
            {sessions.length === 0 ? "点击上方按钮创建第一个会话" : "未找到匹配的会话"}
          </div>
        ) : (
          filtered.map((session) => {
            const isActive = session.id === activeSessionId;
            const isEditing = editingId === session.id;

            return (
              <div
                key={session.id}
                onClick={() => !isEditing && onSelectSession(session.id)}
                className={cn(
                  "group relative cursor-pointer rounded-lg border px-2.5 py-2 transition-all",
                  isActive
                    ? "border-indigo-500/40 bg-indigo-500/12"
                    : "border-transparent hover:bg-[var(--bg-hover)]"
                )}
              >
                {isEditing ? (
                  <div
                    className="flex items-center gap-1"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <input
                      autoFocus
                      type="text"
                      value={draftTitle}
                      onChange={(e) => setDraftTitle(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") commitRename(session.id);
                        if (e.key === "Escape") setEditingId(null);
                      }}
                      className="min-w-0 flex-1 rounded border border-indigo-500 bg-[var(--bg-inset)] px-1.5 py-0.5 text-xs text-slate-900 dark:text-white outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => commitRename(session.id)}
                      className="rounded p-1 text-emerald-400 hover:bg-emerald-500/15"
                    >
                      <Check className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingId(null)}
                      className="rounded p-1 text-slate-600 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-700"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </div>
                ) : (
                  <>
                    <div className="flex items-start justify-between gap-1.5">
                      <div className="flex min-w-0 items-center gap-1.5">
                        {session.pinned && (
                          <Pin className="h-3 w-3 shrink-0 fill-amber-400 text-amber-400" />
                        )}
                        {session.isDemo && (
                          <span className="shrink-0 rounded bg-cyan-500/20 px-1 py-0.2 font-mono text-[9px] font-semibold uppercase text-cyan-700 dark:text-cyan-300 border border-cyan-500/30">
                            Demo
                          </span>
                        )}
                        <span
                          className={cn(
                            "truncate text-xs font-medium",
                            isActive ? "text-slate-900 dark:text-white" : "text-slate-800 dark:text-slate-200"
                          )}
                        >
                          {session.title}
                        </span>
                      </div>
                      <div className="flex shrink-0 items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onTogglePinSession(session.id, !session.pinned);
                          }}
                          title={session.pinned ? "取消置顶" : "置顶"}
                          className="rounded p-1 text-slate-600 dark:text-slate-400 hover:bg-[var(--bg-hover)] hover:text-amber-300"
                        >
                          <Pin className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setEditingId(session.id);
                            setDraftTitle(session.title);
                          }}
                          title="重命名"
                          className="rounded p-1 text-slate-600 dark:text-slate-400 hover:bg-[var(--bg-hover)] hover:text-slate-900 dark:hover:text-slate-100"
                        >
                          <Edit3 className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onDeleteSession(session.id);
                          }}
                          title="删除会话"
                          className="rounded p-1 text-slate-600 dark:text-slate-400 hover:bg-rose-500/15 hover:text-rose-400"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    </div>

                    <div className="mt-1.5 flex items-center justify-between gap-2 text-[10.5px] text-slate-500">
                      <div className="flex min-w-0 items-center gap-1.5">
                        {session.repoOwner && session.repoName ? (
                          <span className="inline-flex max-w-[140px] items-center gap-1 truncate rounded bg-[var(--bg-elevated)] px-1.5 py-0.5 font-mono text-[10px] text-slate-700 dark:text-slate-300 border border-[var(--border-subtle)]">
                            <GitBranch className="h-2.5 w-2.5 shrink-0 text-indigo-400" />
                            <span className="truncate">{session.repoName}</span>
                          </span>
                        ) : (
                          <span className="text-[10px] text-slate-600">
                            未绑定仓库
                          </span>
                        )}
                        {session.stagedCount > 0 && (
                          <span className="rounded bg-violet-500/20 px-1.5 py-0.5 font-mono text-[9.5px] font-medium text-violet-700 dark:text-violet-300 border border-violet-500/30">
                            {session.stagedCount} diff
                          </span>
                        )}
                      </div>
                      <span className="shrink-0 text-[10px]">
                        {formatRelativeTime(session.updatedAt)}
                      </span>
                    </div>
                  </>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Bottom Dock: Theme Switcher, Model Config & Integrations */}
      <div className="border-t border-[var(--border-subtle)] bg-[var(--bg-inset)] p-2.5 space-y-2">
        <ThemeSwitcher />

        <button
          type="button"
          onClick={onOpenModels}
          className="flex w-full items-center justify-between rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-left hover:border-indigo-500/40 hover:bg-[var(--bg-hover)] transition-colors"
        >
          <div className="flex min-w-0 items-center gap-2.5">
            <Cpu className="h-4 w-4 shrink-0 text-indigo-400" />
            <div className="min-w-0">
              <div className="text-xs font-medium text-slate-800 dark:text-slate-200">
                模型服务配置
              </div>
              <div className="truncate font-mono text-[10px] text-slate-600 dark:text-slate-400">
                {defaultModel ? defaultModel.model : "未配置 · 点击添加"}
              </div>
            </div>
          </div>
          <span
            className={cn(
              "h-2 w-2 shrink-0 rounded-full",
              defaultModel ? "bg-emerald-400" : "bg-amber-400 animate-pulse"
            )}
          />
        </button>

        <button
          type="button"
          onClick={onOpenIntegrations}
          className="flex w-full items-center justify-between rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-left hover:border-indigo-500/40 hover:bg-[var(--bg-hover)] transition-colors"
        >
          <div className="flex min-w-0 items-center gap-2.5">
            <Plug className="h-4 w-4 shrink-0 text-cyan-400" />
            <div className="min-w-0">
              <div className="text-xs font-medium text-slate-800 dark:text-slate-200">
                第三方连接器
              </div>
              <div className="truncate text-[10px] text-slate-600 dark:text-slate-400">
                {ghConnected
                  ? `GitHub · @${githubIntegration?.metadata?.login}`
                  : "GitHub 未连接"}
              </div>
            </div>
          </div>
          <span
            className={cn(
              "h-2 w-2 shrink-0 rounded-full",
              ghConnected ? "bg-emerald-400" : "bg-slate-600"
            )}
          />
        </button>
      </div>
    </aside>
  );
}
