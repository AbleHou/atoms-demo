"use client";

import React, { useEffect, useState } from "react";
import {
  CheckCircle2,
  ExternalLink,
  GitBranch,
  KeyRound,
  Loader2,
  Plug,
  ShieldCheck,
  Unplug,
  X,
  XCircle,
} from "lucide-react";
import type { PublicIntegration } from "@/lib/types";
import type { ConnectorDescriptor } from "@/lib/connectors/types";
import { cn } from "@/lib/utils";

interface IntegrationsModalProps {
  open: boolean;
  onClose: () => void;
  githubIntegration: PublicIntegration | null;
  catalog: ConnectorDescriptor[];
  onIntegrationsChanged: () => Promise<void>;
}

export function IntegrationsModal({
  open,
  onClose,
  githubIntegration,
  catalog,
  onIntegrationsChanged,
}: IntegrationsModalProps) {
  const [token, setToken] = useState("");
  const [apiBaseUrl, setApiBaseUrl] = useState("https://api.github.com");
  const [saving, setSaving] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  useEffect(() => {
    if (!open) return;
    setToken("");
    setApiBaseUrl(githubIntegration?.apiBaseUrl || "https://api.github.com");
    setFeedback(null);
  }, [open, githubIntegration]);

  if (!open) return null;

  async function handleConnect(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);
    setSaving(true);
    try {
      const res = await fetch("/api/integrations/github", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          token: token.trim() || undefined,
          apiBaseUrl: apiBaseUrl.trim() || "https://api.github.com",
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({ type: "error", text: data.error || "连接失败" });
        return;
      }
      await onIntegrationsChanged();
      setToken("");
      setFeedback({
        type: "success",
        text: `已成功连接 GitHub 账号 @${data.integration?.metadata?.login || "authenticated"}`,
      });
    } catch (err) {
      setFeedback({
        type: "error",
        text: err instanceof Error ? err.message : "网络请求失败",
      });
    } finally {
      setSaving(false);
    }
  }

  async function handleDisconnect() {
    setDisconnecting(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/integrations/github", {
        method: "DELETE",
      });
      if (res.ok) {
        await onIntegrationsChanged();
        setFeedback({ type: "success", text: "已断开 GitHub 连接" });
      }
    } finally {
      setDisconnecting(false);
    }
  }

  const isConnected = githubIntegration?.status === "connected";

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
      <div className="flex max-h-[85vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-panel)] shadow-2xl">
        <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-500/15 text-indigo-400">
              <Plug className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                第三方开发平台连接器
              </h2>
              <p className="text-xs text-slate-600 dark:text-slate-400">
                基于统一 Connector Registry 架构，首期原生支持纯 GitHub API 远程协作
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-600 dark:text-slate-400 hover:bg-[var(--bg-hover)] hover:text-slate-900 dark:hover:text-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {/* GitHub Primary Connector Card */}
          <div className="rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-200/80 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white">
                  <GitBranch className="h-5 w-5" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-white">GitHub</h3>
                    <span
                      className={cn(
                        "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium",
                        isConnected
                          ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30"
                          : "bg-slate-200/80 dark:bg-slate-800 text-slate-600 dark:text-slate-400 border border-slate-300 dark:border-slate-700"
                      )}
                    >
                      <span
                        className={cn(
                          "h-1.5 w-1.5 rounded-full",
                          isConnected ? "bg-emerald-400" : "bg-slate-500"
                        )}
                      />
                      {isConnected ? "已连接" : "未连接"}
                    </span>
                  </div>
                  <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">
                    纯远程 API 模式：代码树探索、全文检索、Issues/PRs 分析、虚拟暂存 Diff 与原子化提 PR
                  </p>
                </div>
              </div>

              {isConnected && githubIntegration?.metadata?.login && (
                <div className="flex items-center gap-2.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-inset)] px-3 py-1.5">
                  {githubIntegration.metadata.avatarUrl && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={githubIntegration.metadata.avatarUrl}
                      alt={githubIntegration.metadata.login}
                      className="h-6 w-6 rounded-full"
                    />
                  )}
                  <div className="text-xs">
                    <a
                      href={githubIntegration.metadata.htmlUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="flex items-center gap-1 font-medium text-slate-900 dark:text-slate-100 hover:text-indigo-300"
                    >
                      @{githubIntegration.metadata.login}
                      <ExternalLink className="h-3 w-3" />
                    </a>
                    <div className="text-[10px] text-slate-500">
                      Token: {githubIntegration.maskedToken}
                    </div>
                  </div>
                </div>
              )}
            </div>

            <form onSubmit={handleConnect} className="mt-4 space-y-3.5">
              <div>
                <label className="mb-1 flex items-center justify-between text-xs font-medium text-slate-700 dark:text-slate-300">
                  <span className="flex items-center gap-1.5">
                    <KeyRound className="h-3.5 w-3.5 text-indigo-400" />
                    Personal Access Token (PAT)
                  </span>
                  <a
                    href="https://github.com/settings/tokens/new?scopes=repo&description=My%20Atoms%20Demo"
                    target="_blank"
                    rel="noreferrer"
                    className="flex items-center gap-1 text-[11px] text-indigo-400 hover:text-indigo-300"
                  >
                    生成 GitHub PAT (需 repo 权限)
                    <ExternalLink className="h-3 w-3" />
                  </a>
                </label>
                <input
                  type="password"
                  value={token}
                  onChange={(e) => setToken(e.target.value)}
                  placeholder={
                    isConnected
                      ? "已保存 Token（输入新 Token 可更新，留空直接重新校验）"
                      : "ghp_... 或 github_pat_..."
                  }
                  className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-inset)] px-3 py-2 font-mono text-xs text-slate-900 dark:text-slate-100 outline-none focus:border-indigo-500"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                  GitHub API Base URL（支持 GitHub Enterprise）
                </label>
                <input
                  type="url"
                  value={apiBaseUrl}
                  onChange={(e) => setApiBaseUrl(e.target.value)}
                  placeholder="https://api.github.com"
                  className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-inset)] px-3 py-2 font-mono text-xs text-slate-900 dark:text-slate-100 outline-none focus:border-indigo-500"
                />
              </div>

              <div className="flex items-center gap-2 rounded-lg bg-[var(--bg-inset)] px-3 py-2 text-[11px] text-slate-600 dark:text-slate-400 border border-[var(--border-subtle)]">
                <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-400" />
                <span>
                  Token 仅安全存储在服务端，不会向浏览器明文回传；Agent 执行提交/PR/评论默认需人工审批确认。
                </span>
              </div>

              {feedback && (
                <div
                  className={cn(
                    "flex items-center gap-2 rounded-lg border px-3 py-2 text-xs",
                    feedback.type === "success"
                      ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                      : "border-rose-500/40 bg-rose-500/10 text-rose-700 dark:text-rose-300"
                  )}
                >
                  {feedback.type === "success" ? (
                    <CheckCircle2 className="h-4 w-4 shrink-0" />
                  ) : (
                    <XCircle className="h-4 w-4 shrink-0" />
                  )}
                  <span>{feedback.text}</span>
                </div>
              )}

              <div className="flex items-center justify-between pt-1">
                {isConnected ? (
                  <button
                    type="button"
                    disabled={disconnecting}
                    onClick={handleDisconnect}
                    className="flex items-center gap-1.5 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-1.5 text-xs text-rose-700 dark:text-rose-300 hover:bg-rose-500/20 disabled:opacity-50"
                  >
                    {disconnecting ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Unplug className="h-3.5 w-3.5" />
                    )}
                    断开连接
                  </button>
                ) : (
                  <span />
                )}

                <button
                  type="submit"
                  disabled={saving || (!token.trim() && !isConnected)}
                  className="flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-medium text-white hover:bg-indigo-500 disabled:opacity-50 transition-colors"
                >
                  {saving ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Plug className="h-3.5 w-3.5" />
                  )}
                  {isConnected ? "验证并更新连接" : "验证并连接 GitHub"}
                </button>
              </div>
            </form>
          </div>

          {/* Extensible Connector Roadmap */}
          <div>
            <h3 className="mb-2.5 text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-400">
              可扩展连接器生态（预留接口）
            </h3>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              {catalog
                .filter((c) => !c.implemented)
                .map((item) => (
                  <div
                    key={item.id}
                    className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3.5 opacity-80"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                        {item.name}
                      </span>
                      <span className="rounded bg-slate-200/80 dark:bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-600 dark:text-slate-400">
                        Coming Soon
                      </span>
                    </div>
                    <p className="mt-1.5 text-[11px] leading-relaxed text-slate-600 dark:text-slate-400">
                      {item.description}
                    </p>
                    <div className="mt-2.5 flex flex-wrap gap-1">
                      {item.capabilities.map((cap) => (
                        <span
                          key={cap}
                          className="rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[10px] text-slate-600 dark:text-slate-400"
                        >
                          {cap}
                        </span>
                      ))}
                    </div>
                  </div>
                ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
