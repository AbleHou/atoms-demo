"use client";

import React, { useEffect, useState } from "react";
import {
  Check,
  GitBranch,
  Globe,
  Loader2,
  Lock,
  Search,
  Star,
  X,
} from "lucide-react";
import type { GitHubRepoSummary } from "@/lib/types";
import { cn } from "@/lib/utils";

interface RepoBindingModalProps {
  open: boolean;
  onClose: () => void;
  currentOwner: string | null;
  currentRepo: string | null;
  currentBranch: string | null;
  onBind: (repo: {
    owner: string;
    name: string;
    baseBranch: string;
  }) => Promise<void>;
  onUnbind: () => Promise<void>;
}

export function RepoBindingModal({
  open,
  onClose,
  currentOwner,
  currentRepo,
  currentBranch,
  onBind,
  onUnbind,
}: RepoBindingModalProps) {
  const [repos, setRepos] = useState<GitHubRepoSummary[]>([]);
  const [loadingRepos, setLoadingRepos] = useState(false);
  const [search, setSearch] = useState("");
  const [manualInput, setManualInput] = useState("");
  const [selectedRepo, setSelectedRepo] = useState<{
    owner: string;
    name: string;
    defaultBranch: string;
  } | null>(null);
  const [branches, setBranches] = useState<string[]>([]);
  const [loadingBranches, setLoadingBranches] = useState(false);
  const [selectedBranch, setSelectedBranch] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setSearch("");
    setManualInput("");
    if (currentOwner && currentRepo) {
      setSelectedRepo({
        owner: currentOwner,
        name: currentRepo,
        defaultBranch: currentBranch || "main",
      });
      setSelectedBranch(currentBranch || "main");
    } else {
      setSelectedRepo(null);
      setSelectedBranch("");
    }
    fetchRepos();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (!open || !selectedRepo) {
      setBranches([]);
      return;
    }
    fetchBranches(selectedRepo.owner, selectedRepo.name, selectedRepo.defaultBranch);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, selectedRepo?.owner, selectedRepo?.name]);

  async function fetchRepos() {
    setLoadingRepos(true);
    setError(null);
    try {
      const res = await fetch("/api/integrations/github/repos");
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "无法拉取仓库列表");
        return;
      }
      setRepos(data.repos || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "网络错误");
    } finally {
      setLoadingRepos(false);
    }
  }

  async function fetchBranches(owner: string, name: string, fallback: string) {
    setLoadingBranches(true);
    try {
      const res = await fetch(
        `/api/integrations/github/branches?owner=${encodeURIComponent(
          owner
        )}&repo=${encodeURIComponent(name)}`
      );
      const data = await res.json();
      if (res.ok && Array.isArray(data.branches)) {
        const names = data.branches.map((b: { name: string }) => b.name);
        setBranches(names);
        setSelectedBranch((prev) =>
          prev && names.includes(prev) ? prev : names.includes(fallback) ? fallback : names[0] || fallback
        );
      } else {
        setBranches([fallback]);
        setSelectedBranch(fallback);
      }
    } finally {
      setLoadingBranches(false);
    }
  }

  function handleSelectManual() {
    const cleaned = manualInput
      .trim()
      .replace(/^https?:\/\/github\.com\//, "")
      .replace(/\.git$/, "");
    const parts = cleaned.split("/").filter(Boolean);
    if (parts.length < 2) {
      setError("请输入 owner/repo 格式，例如 vercel/next.js");
      return;
    }
    setError(null);
    setSelectedRepo({
      owner: parts[0],
      name: parts[1],
      defaultBranch: "main",
    });
  }

  async function handleConfirm() {
    if (!selectedRepo) return;
    setSaving(true);
    try {
      await onBind({
        owner: selectedRepo.owner,
        name: selectedRepo.name,
        baseBranch: selectedBranch || selectedRepo.defaultBranch || "main",
      });
      onClose();
    } finally {
      setSaving(false);
    }
  }

  if (!open) return null;

  const filtered = repos.filter((r) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      r.fullName.toLowerCase().includes(q) ||
      (r.description && r.description.toLowerCase().includes(q))
    );
  });

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
      <div className="flex max-h-[82vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-panel)] shadow-2xl">
        <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-5 py-3.5">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              绑定 GitHub 远程仓库到当前会话
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              绑定后 Agent 可实时探索代码树、检索代码、处理 Issue/PR 并暂存 Diff
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-600 dark:text-slate-400 hover:bg-[var(--bg-hover)] hover:text-slate-900 dark:hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {/* Manual owner/repo input */}
          <div className="flex gap-2">
            <input
              type="text"
              value={manualInput}
              onChange={(e) => setManualInput(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && handleSelectManual()}
              placeholder="也可直接输入任意仓库 owner/repo（如 octocat/Hello-World）"
              className="flex-1 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-2 font-mono text-xs text-slate-900 dark:text-slate-100 outline-none focus:border-indigo-500"
            />
            <button
              type="button"
              onClick={handleSelectManual}
              className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3 py-2 text-xs text-slate-800 dark:text-slate-200 hover:bg-[var(--bg-hover)]"
            >
              定位仓库
            </button>
          </div>

          {/* Search own repos */}
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-500" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="筛选你的 GitHub 仓库..."
              className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] py-2 pl-8 pr-3 text-xs text-slate-800 dark:text-slate-200 outline-none focus:border-indigo-500"
            />
          </div>

          {error && (
            <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
              {error}
            </div>
          )}

          {/* Repo list */}
          <div className="max-h-60 overflow-y-auto rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-inset)] divide-y divide-[var(--border-subtle)]">
            {loadingRepos ? (
              <div className="flex items-center justify-center gap-2 py-10 text-xs text-slate-600 dark:text-slate-400">
                <Loader2 className="h-4 w-4 animate-spin text-indigo-400" />
                正在从 GitHub 拉取仓库列表...
              </div>
            ) : filtered.length === 0 ? (
              <div className="py-8 text-center text-xs text-slate-500">
                未找到匹配的仓库
              </div>
            ) : (
              filtered.map((repo) => {
                const isSelected =
                  selectedRepo?.owner === repo.owner &&
                  selectedRepo?.name === repo.name;
                return (
                  <button
                    key={repo.id}
                    type="button"
                    onClick={() =>
                      setSelectedRepo({
                        owner: repo.owner,
                        name: repo.name,
                        defaultBranch: repo.defaultBranch,
                      })
                    }
                    className={cn(
                      "flex w-full items-center justify-between px-3.5 py-2.5 text-left transition-colors",
                      isSelected
                        ? "bg-indigo-500/15"
                        : "hover:bg-[var(--bg-hover)]"
                    )}
                  >
                    <div className="min-w-0 flex-1 pr-3">
                      <div className="flex items-center gap-2">
                        {repo.private ? (
                          <Lock className="h-3.5 w-3.5 shrink-0 text-amber-400" />
                        ) : (
                          <Globe className="h-3.5 w-3.5 shrink-0 text-slate-600 dark:text-slate-400" />
                        )}
                        <span className="truncate font-mono text-xs font-medium text-slate-900 dark:text-slate-100">
                          {repo.fullName}
                        </span>
                        {repo.language && (
                          <span className="rounded bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[10px] text-slate-600 dark:text-slate-400">
                            {repo.language}
                          </span>
                        )}
                      </div>
                      {repo.description && (
                        <p className="mt-0.5 truncate text-[11px] text-slate-500">
                          {repo.description}
                        </p>
                      )}
                    </div>
                    <div className="flex shrink-0 items-center gap-3 text-[11px] text-slate-500">
                      <span className="flex items-center gap-0.5">
                        <Star className="h-3 w-3" />
                        {repo.stargazersCount}
                      </span>
                      {isSelected && (
                        <Check className="h-4 w-4 text-indigo-400" />
                      )}
                    </div>
                  </button>
                );
              })
            )}
          </div>

          {/* Branch Picker */}
          {selectedRepo && (
            <div className="rounded-xl border border-indigo-500/30 bg-indigo-500/8 p-3.5">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <div className="text-xs font-semibold text-indigo-700 dark:text-indigo-200">
                    已选仓库：{selectedRepo.owner}/{selectedRepo.name}
                  </div>
                  <div className="text-[11px] text-slate-600 dark:text-slate-400">
                    选择基线分支（Agent 读取代码和创建 PR 的目标基线）
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <GitBranch className="h-3.5 w-3.5 text-indigo-400" />
                  {loadingBranches ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-indigo-400" />
                  ) : (
                    <select
                      value={selectedBranch}
                      onChange={(e) => setSelectedBranch(e.target.value)}
                      className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg-inset)] px-2.5 py-1.5 font-mono text-xs text-slate-900 dark:text-slate-100 outline-none focus:border-indigo-500"
                    >
                      {(branches.length > 0
                        ? branches
                        : [selectedRepo.defaultBranch || "main"]
                      ).map((b) => (
                        <option key={b} value={b}>
                          {b}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>

        <div className="flex items-center justify-between border-t border-[var(--border-subtle)] px-5 py-3.5">
          {currentOwner && currentRepo ? (
            <button
              type="button"
              onClick={async () => {
                await onUnbind();
                onClose();
              }}
              className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-1.5 text-xs text-rose-700 dark:text-rose-300 hover:bg-rose-500/20"
            >
              解绑当前仓库
            </button>
          ) : (
            <span />
          )}

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg px-3 py-1.5 text-xs text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200"
            >
              取消
            </button>
            <button
              type="button"
              disabled={!selectedRepo || saving}
              onClick={handleConfirm}
              className="flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-1.5 text-xs font-medium text-white hover:bg-indigo-500 disabled:opacity-50"
            >
              {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              绑定仓库
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
