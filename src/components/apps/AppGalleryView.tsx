"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  Check,
  Code2,
  Copy,
  Download,
  ExternalLink,
  Eye,
  FlaskConical,
  LayoutGrid,
  Link2,
  MessageSquare,
  Monitor,
  Play,
  RotateCw,
  Search,
  Smartphone,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import type { PublishedAppDTO } from "@/lib/types";
import { bundleAppFilesToHtml } from "@/lib/preview/bundle";
import { cn, formatRelativeTime } from "@/lib/utils";

interface AppGalleryViewProps {
  apps: PublishedAppDTO[];
  onDeleteApp: (id: string) => Promise<void>;
  onJumpToSession: (sessionId: string) => void;
  onGoToWorkbench: () => void;
  onLaunchDemo: () => void;
}

function PublishedAppCard({
  app,
  onPlay,
  onDelete,
  onJumpToSession,
}: {
  app: PublishedAppDTO;
  onPlay: () => void;
  onDelete: () => void;
  onJumpToSession: (sessionId: string) => void;
}) {
  const [copiedLink, setCopiedLink] = useState(false);

  const previewDoc = useMemo(
    () =>
      bundleAppFilesToHtml(app.files, {
        includeErrorBridge: false,
        title: app.title,
      }),
    [app.files, app.title]
  );

  function handleCopyShareUrl(e: React.MouseEvent) {
    e.stopPropagation();
    const url = `${window.location.origin}/apps/${app.id}`;
    navigator.clipboard.writeText(url).then(() => {
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 1800);
    });
  }

  return (
    <div className="group flex flex-col overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-panel)] hover:border-indigo-500/45 transition-all shadow-lg">
      {/* Live Miniature Visual Preview */}
      <div
        onClick={onPlay}
        className="relative h-48 w-full cursor-pointer overflow-hidden border-b border-[var(--border-subtle)] bg-[var(--bg-canvas)]"
      >
        <div
          className="pointer-events-none origin-top-left"
          style={{
            width: "250%",
            height: "250%",
            transform: "scale(0.4)",
          }}
        >
          <iframe
            title={`${app.title} preview`}
            srcDoc={previewDoc}
            sandbox="allow-scripts"
            loading="lazy"
            className="h-full w-full border-0 bg-white"
          />
        </div>

        {/* Hover overlay */}
        <div className="absolute inset-0 flex items-center justify-center bg-black/0 opacity-0 group-hover:bg-black/45 group-hover:opacity-100 transition-all">
          <span className="flex items-center gap-1.5 rounded-full bg-indigo-600 px-4 py-2 text-xs font-semibold text-white shadow-xl">
            <Play className="h-3.5 w-3.5 fill-current" />
            立即体验应用
          </span>
        </div>

        <span className="absolute right-2.5 top-2.5 rounded-full border border-emerald-500/35 bg-[var(--bg-inset)] px-2 py-0.5 font-mono text-[10px] font-semibold text-emerald-700 dark:text-emerald-300 backdrop-blur-sm">
          v{app.version}
        </span>
      </div>

      {/* Card Meta & Actions */}
      <div className="flex flex-1 flex-col p-4">
        <div className="flex items-start justify-between gap-2">
          <h3 className="truncate text-sm font-semibold text-slate-900 dark:text-white">
            {app.title}
          </h3>
          <span className="shrink-0 text-[10.5px] text-slate-500">
            {formatRelativeTime(app.publishedAt)}
          </span>
        </div>

        <p className="mt-1.5 line-clamp-2 flex-1 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
          {app.description || "由 My Atoms AI Agent 生成并发布的交互式 Web 应用。"}
        </p>

        <div className="mt-3 flex flex-wrap items-center gap-1.5">
          {app.files.slice(0, 4).map((f) => (
            <span
              key={f.path}
              className="rounded border border-[var(--border-subtle)] bg-[var(--bg-inset)] px-1.5 py-0.5 font-mono text-[10px] text-slate-600 dark:text-slate-400"
            >
              {f.path}
            </span>
          ))}
        </div>

        <div className="mt-3.5 flex items-center justify-between gap-2 border-t border-[var(--border-subtle)] pt-3">
          <button
            type="button"
            onClick={onPlay}
            className="flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-500 transition-colors"
          >
            <Play className="h-3 w-3 fill-current" />
            在线体验
          </button>

          <div className="flex items-center gap-1">
            <a
              href={`/apps/${app.id}`}
              target="_blank"
              rel="noreferrer"
              title="在新窗口打开独立访问页面"
              className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1.5 text-slate-700 dark:text-slate-300 hover:border-indigo-500/45 hover:text-slate-900 dark:hover:text-white transition-colors"
            >
              <ExternalLink className="h-3.5 w-3.5" />
            </a>

            <button
              type="button"
              onClick={handleCopyShareUrl}
              title="复制独立分享链接"
              className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1.5 text-slate-700 dark:text-slate-300 hover:border-indigo-500/45 hover:text-slate-900 dark:hover:text-white transition-colors"
            >
              {copiedLink ? (
                <Check className="h-3.5 w-3.5 text-emerald-400" />
              ) : (
                <Link2 className="h-3.5 w-3.5" />
              )}
            </button>

            {app.sessionId && (
              <button
                type="button"
                onClick={() => onJumpToSession(app.sessionId!)}
                title="跳转到来源对话会话"
                className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1.5 text-slate-700 dark:text-slate-300 hover:border-indigo-500/45 hover:text-slate-900 dark:hover:text-white transition-colors"
              >
                <MessageSquare className="h-3.5 w-3.5" />
              </button>
            )}

            <button
              type="button"
              onClick={onDelete}
              title="下架应用"
              className="rounded-lg border border-transparent p-1.5 text-slate-500 hover:border-rose-500/35 hover:bg-rose-500/12 hover:text-rose-300 transition-colors"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export function AppGalleryView({
  apps,
  onDeleteApp,
  onJumpToSession,
  onGoToWorkbench,
  onLaunchDemo,
}: AppGalleryViewProps) {
  const [search, setSearch] = useState("");
  const [playingApp, setPlayingApp] = useState<PublishedAppDTO | null>(null);
  const [modalView, setModalView] = useState<"preview" | "code">("preview");
  const [viewport, setViewport] = useState<"desktop" | "mobile">("desktop");
  const [activeFilePath, setActiveFilePath] = useState("");
  const [reloadKey, setReloadKey] = useState(0);
  const [copiedCode, setCopiedCode] = useState(false);

  useEffect(() => {
    if (!playingApp) return;
    setModalView("preview");
    setViewport("desktop");
    setActiveFilePath(playingApp.files[0]?.path || "");
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setPlayingApp(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [playingApp]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return apps;
    return apps.filter(
      (a) =>
        a.title.toLowerCase().includes(q) ||
        a.description.toLowerCase().includes(q)
    );
  }, [apps, search]);

  const modalBundledHtml = useMemo(() => {
    if (!playingApp) return "";
    return bundleAppFilesToHtml(playingApp.files, {
      includeErrorBridge: false,
      title: playingApp.title,
    });
  }, [playingApp]);

  const activeFile =
    playingApp?.files.find((f) => f.path === activeFilePath) ||
    playingApp?.files[0] ||
    null;

  function handleDownload(app: PublishedAppDTO) {
    const html = bundleAppFilesToHtml(app.files, {
      includeErrorBridge: false,
      title: app.title,
    });
    const blob = new Blob([html], { type: "text/html;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${app.id}-v${app.version}.html`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <main className="flex min-w-0 flex-1 flex-col bg-[var(--bg-canvas)] overflow-hidden">
      {/* Top Header */}
      <header className="flex h-13 shrink-0 items-center justify-between gap-4 border-b border-[var(--border-subtle)] bg-[var(--bg-panel)] px-6">
        <div className="flex items-center gap-2.5">
          <LayoutGrid className="h-4.5 w-4.5 text-emerald-400" />
          <h1 className="text-sm font-semibold text-slate-900 dark:text-white">应用展示</h1>
          <span className="rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-0.5 font-mono text-[10.5px] text-slate-700 dark:text-slate-300">
            {apps.length} 个已发布应用
          </span>
        </div>

        <div className="flex items-center gap-2.5">
          <div className="relative w-56">
            <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-500" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="搜索已发布应用..."
              className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] py-1.5 pl-8 pr-3 text-xs text-slate-800 dark:text-slate-200 placeholder:text-slate-500 outline-none focus:border-indigo-500"
            />
          </div>

          <button
            type="button"
            onClick={onGoToWorkbench}
            className="flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-indigo-500 transition-colors"
          >
            <Sparkles className="h-3.5 w-3.5" />
            生成新应用
          </button>
        </div>
      </header>

      {/* Gallery Grid */}
      <div className="flex-1 overflow-y-auto p-6">
        {filtered.length === 0 ? (
          <div className="mx-auto flex max-w-md flex-col items-center justify-center py-20 text-center">
            <div className="flex h-14 w-14 items-center justify-center rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-emerald-400">
              <LayoutGrid className="h-7 w-7" />
            </div>
            <h2 className="mt-4 text-base font-semibold text-slate-900 dark:text-white">
              {apps.length === 0 ? "尚未发布任何可视化应用" : "未找到匹配的应用"}
            </h2>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
              在工作台中让 AI Agent 生成交互式 Web 应用后，点击「发布应用」即可上架到此广场，支持直接在线体验或分享独立页面链接。
            </p>
            {apps.length === 0 && (
              <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
                <button
                  type="button"
                  onClick={onLaunchDemo}
                  className="flex items-center gap-1.5 rounded-lg border border-cyan-500/40 bg-cyan-500/12 px-4 py-2 text-xs font-medium text-cyan-800 dark:text-cyan-200 hover:bg-cyan-500/20 transition-colors"
                >
                  <FlaskConical className="h-3.5 w-3.5 text-cyan-400" />
                  打开 Demo 沙箱体验生成与发布
                </button>
                <button
                  type="button"
                  onClick={onGoToWorkbench}
                  className="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-medium text-white hover:bg-indigo-500 transition-colors"
                >
                  返回工作台对话
                </button>
              </div>
            )}
          </div>
        ) : (
          <div className="mx-auto grid max-w-6xl grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
            {filtered.map((app) => (
              <PublishedAppCard
                key={app.id}
                app={app}
                onPlay={() => setPlayingApp(app)}
                onDelete={() => void onDeleteApp(app.id)}
                onJumpToSession={onJumpToSession}
              />
            ))}
          </div>
        )}
      </div>

      {/* Interactive Fullscreen Runner Modal */}
      {playingApp && (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget) setPlayingApp(null);
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4"
        >
          <div className="flex h-[90vh] w-[94vw] max-w-6xl flex-col overflow-hidden rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-inset)] shadow-2xl">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-2.5">
              <div className="flex min-w-0 items-center gap-2">
                <span className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                  {playingApp.title}
                </span>
                <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[10px] text-emerald-700 dark:text-emerald-300 border border-emerald-500/30">
                  v{playingApp.version}
                </span>
              </div>

              <div className="flex items-center gap-1.5">
                <div className="flex items-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-inset)] p-0.5 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setModalView("preview")}
                    className={cn(
                      "flex items-center gap-1 rounded px-2.5 py-1 transition-colors",
                      modalView === "preview"
                        ? "bg-indigo-600 text-white"
                        : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200"
                    )}
                  >
                    <Eye className="h-3 w-3" />
                    运行预览
                  </button>
                  <button
                    type="button"
                    onClick={() => setModalView("code")}
                    className={cn(
                      "flex items-center gap-1 rounded px-2.5 py-1 transition-colors",
                      modalView === "code"
                        ? "bg-indigo-600 text-white"
                        : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200"
                    )}
                  >
                    <Code2 className="h-3 w-3" />
                    查看源码
                  </button>
                </div>

                {modalView === "preview" && (
                  <>
                    <button
                      type="button"
                      onClick={() =>
                        setViewport((v) =>
                          v === "desktop" ? "mobile" : "desktop"
                        )
                      }
                      title="切换桌面 / 移动端视口"
                      className="rounded p-1.5 text-slate-600 dark:text-slate-400 hover:bg-[var(--bg-hover)] hover:text-slate-900 dark:hover:text-white"
                    >
                      {viewport === "desktop" ? (
                        <Smartphone className="h-4 w-4" />
                      ) : (
                        <Monitor className="h-4 w-4 text-indigo-400" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => setReloadKey((k) => k + 1)}
                      title="重新加载"
                      className="rounded p-1.5 text-slate-600 dark:text-slate-400 hover:bg-[var(--bg-hover)] hover:text-slate-900 dark:hover:text-white"
                    >
                      <RotateCw className="h-4 w-4" />
                    </button>
                  </>
                )}

                <a
                  href={`/apps/${playingApp.id}`}
                  target="_blank"
                  rel="noreferrer"
                  title="在新标签页打开独立链接"
                  className="rounded p-1.5 text-slate-600 dark:text-slate-400 hover:bg-[var(--bg-hover)] hover:text-slate-900 dark:hover:text-white"
                >
                  <ExternalLink className="h-4 w-4" />
                </a>

                <button
                  type="button"
                  onClick={() => handleDownload(playingApp)}
                  title="下载单文件 HTML"
                  className="rounded p-1.5 text-slate-600 dark:text-slate-400 hover:bg-[var(--bg-hover)] hover:text-slate-900 dark:hover:text-white"
                >
                  <Download className="h-4 w-4" />
                </button>

                <button
                  type="button"
                  onClick={() => setPlayingApp(null)}
                  title="关闭 (Esc)"
                  className="rounded p-1.5 text-slate-600 dark:text-slate-400 hover:bg-[var(--bg-hover)] hover:text-slate-900 dark:hover:text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            {modalView === "preview" ? (
              <div className="flex flex-1 items-stretch justify-center overflow-auto bg-[var(--bg-canvas)] p-3">
                <iframe
                  key={`${playingApp.id}-${reloadKey}`}
                  title={playingApp.title}
                  srcDoc={modalBundledHtml}
                  sandbox="allow-scripts allow-forms allow-modals allow-popups"
                  className={cn(
                    "h-full rounded-lg border border-[var(--border-subtle)] bg-white shadow-xl transition-all",
                    viewport === "mobile" ? "w-[390px] max-w-full" : "w-full"
                  )}
                />
              </div>
            ) : (
              <div className="flex flex-1 flex-col overflow-hidden">
                <div className="flex items-center justify-between border-b border-[var(--border-subtle)] bg-[var(--bg-panel)] px-3 py-1.5">
                  <div className="flex items-center gap-1 overflow-x-auto">
                    {playingApp.files.map((f) => (
                      <button
                        key={f.path}
                        type="button"
                        onClick={() => setActiveFilePath(f.path)}
                        className={cn(
                          "shrink-0 rounded px-2.5 py-1 font-mono text-xs transition-colors",
                          activeFile?.path === f.path
                            ? "bg-indigo-600/25 text-indigo-700 dark:text-indigo-200 border border-indigo-500/40"
                            : "text-slate-600 dark:text-slate-400 hover:bg-[var(--bg-hover)] hover:text-slate-900 dark:hover:text-slate-200"
                        )}
                      >
                        {f.path}
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      if (!activeFile) return;
                      navigator.clipboard.writeText(activeFile.content).then(() => {
                        setCopiedCode(true);
                        setTimeout(() => setCopiedCode(false), 1500);
                      });
                    }}
                    className="flex items-center gap-1 rounded px-2 py-1 text-xs text-slate-600 dark:text-slate-400 hover:bg-[var(--bg-hover)] hover:text-slate-900 dark:hover:text-white"
                  >
                    {copiedCode ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-emerald-400" />
                        <span className="text-emerald-400">已复制</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" />
                        <span>复制</span>
                      </>
                    )}
                  </button>
                </div>
                <div className="flex-1 overflow-auto p-4 font-mono text-xs leading-relaxed text-slate-700 dark:text-slate-300">
                  <pre className="whitespace-pre">
                    {activeFile?.content || ""}
                  </pre>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </main>
  );
}
