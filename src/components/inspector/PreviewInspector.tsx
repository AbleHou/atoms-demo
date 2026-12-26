"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Check,
  Code2,
  Copy,
  Download,
  Eye,
  Loader2,
  Maximize2,
  Minimize2,
  Monitor,
  MonitorPlay,
  Rocket,
  RotateCw,
  Smartphone,
  Sparkles,
  Wrench,
  X,
} from "lucide-react";
import type { AppArtifactDTO } from "@/lib/types";
import { bundleAppFilesToHtml } from "@/lib/preview/bundle";
import { cn } from "@/lib/utils";

interface PreviewInspectorProps {
  artifacts: AppArtifactDTO[];
  selectedArtifactId: string | null;
  onSelectArtifact: (id: string) => void;
  publishedArtifactIds: Set<string>;
  publishingArtifactId: string | null;
  onPublishArtifact: (artifactId: string) => Promise<void>;
  onOpenGallery: () => void;
  fullscreen: boolean;
  onSetFullscreen: (open: boolean) => void;
  onQuickPrompt: (prompt: string) => void;
}

export function PreviewInspector({
  artifacts,
  selectedArtifactId,
  onSelectArtifact,
  publishedArtifactIds,
  publishingArtifactId,
  onPublishArtifact,
  onOpenGallery,
  fullscreen,
  onSetFullscreen,
  onQuickPrompt,
}: PreviewInspectorProps) {
  const [viewMode, setViewMode] = useState<"preview" | "code">("preview");
  const [viewport, setViewport] = useState<"desktop" | "mobile">("desktop");
  const [activeFilePath, setActiveFilePath] = useState<string>("");
  const [reloadKey, setReloadKey] = useState(0);
  const [copied, setCopied] = useState(false);
  const [runtimeError, setRuntimeError] = useState<string | null>(null);

  const activeArtifact = useMemo(() => {
    if (artifacts.length === 0) return null;
    if (selectedArtifactId) {
      const found = artifacts.find((a) => a.id === selectedArtifactId);
      if (found) return found;
    }
    return artifacts[artifacts.length - 1];
  }, [artifacts, selectedArtifactId]);

  useEffect(() => {
    setRuntimeError(null);
    if (activeArtifact && activeArtifact.files.length > 0) {
      setActiveFilePath((prev) =>
        activeArtifact.files.some((f) => f.path === prev)
          ? prev
          : activeArtifact.files[0].path
      );
    }
  }, [activeArtifact]);

  useEffect(() => {
    const onMsg = (e: MessageEvent) => {
      if (
        e.data &&
        typeof e.data === "object" &&
        e.data.type === "my-atoms-preview-error" &&
        typeof e.data.message === "string"
      ) {
        setRuntimeError(e.data.message);
      }
    };
    window.addEventListener("message", onMsg);
    return () => window.removeEventListener("message", onMsg);
  }, []);

  useEffect(() => {
    if (!fullscreen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onSetFullscreen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [fullscreen, onSetFullscreen]);

  const bundledHtml = useMemo(() => {
    if (!activeArtifact) return "";
    return bundleAppFilesToHtml(activeArtifact.files, {
      includeErrorBridge: true,
      title: activeArtifact.title,
    });
  }, [activeArtifact]);

  const activeFile =
    activeArtifact?.files.find((f) => f.path === activeFilePath) ||
    activeArtifact?.files[0] ||
    null;

  function handleDownloadHtml() {
    if (!activeArtifact) return;
    const standalone = bundleAppFilesToHtml(activeArtifact.files, {
      includeErrorBridge: false,
      title: activeArtifact.title,
    });
    const blob = new Blob([standalone], { type: "text/html;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    const slug =
      activeArtifact.title
        .toLowerCase()
        .replace(/[^a-z0-9\u4e00-\u9fa5]+/g, "-")
        .replace(/^-|-$/g, "") || "my-atoms-app";
    a.href = url;
    a.download = `${slug}-v${activeArtifact.version}.html`;
    a.click();
    URL.revokeObjectURL(url);
  }

  function handleCopyCode() {
    if (!activeFile) return;
    navigator.clipboard.writeText(activeFile.content).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  }

  if (!activeArtifact) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center p-6 text-center">
        <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-emerald-400">
          <MonitorPlay className="h-6 w-6" />
        </div>
        <h3 className="mt-3 text-sm font-semibold text-slate-900 dark:text-slate-100">
          可视化 Web 应用预览沙箱
        </h3>
        <p className="mt-1.5 max-w-xs text-xs leading-relaxed text-slate-600 dark:text-slate-400">
          在 Agent 模式下描述你想做的网页或交互应用，My Atoms 将自动生成多文件前端代码并在此实时渲染、交互与导出。
        </p>
        <div className="mt-4 w-full max-w-xs space-y-2">
          <button
            type="button"
            onClick={() =>
              onQuickPrompt(
                "请帮我生成一个交互式研发任务看板与番茄钟专注 Web 应用（AtomBoard），支持新建任务、切换状态列、优先级筛选与实时计时器，并发布到可视化预览沙箱。"
              )
            }
            className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-emerald-500/35 bg-emerald-500/12 px-3 py-2 text-xs font-medium text-emerald-800 dark:text-emerald-200 hover:bg-emerald-500/20 transition-colors"
          >
            <Sparkles className="h-3.5 w-3.5 text-emerald-400" />
            一键生成交互式看板应用
          </button>
          <button
            type="button"
            onClick={() =>
              onQuickPrompt(
                "请帮我生成一个高颜值交互式个人预算与收支分析仪表盘 Web 应用，包含收支录入、分类占比可视化图表与月度结余统计，并发布到可视化预览沙箱。"
              )
            }
            className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-2 text-xs text-slate-700 dark:text-slate-300 hover:border-indigo-500/45 hover:text-slate-900 dark:hover:text-white transition-colors"
          >
            生成个人收支仪表盘应用
          </button>
        </div>
      </div>
    );
  }

  const renderSurface = (isModal: boolean) => (
    <div className="flex flex-1 flex-col overflow-hidden bg-[var(--bg-inset)]">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2">
        <div className="flex min-w-0 items-center gap-2">
          <span className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100 max-w-[140px]">
            {activeArtifact.title}
          </span>
          {artifacts.length > 1 ? (
            <select
              value={activeArtifact.id}
              onChange={(e) => onSelectArtifact(e.target.value)}
              className="rounded border border-[var(--border-strong)] bg-[var(--bg-inset)] px-1.5 py-0.5 font-mono text-[10.5px] text-emerald-700 dark:text-emerald-300 outline-none"
            >
              {artifacts.map((a) => (
                <option key={a.id} value={a.id} className="bg-[var(--bg-panel)]">
                  v{a.version}
                </option>
              ))}
            </select>
          ) : (
            <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[10px] text-emerald-700 dark:text-emerald-300 border border-emerald-500/30">
              v{activeArtifact.version}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1">
          {/* Preview vs Code toggle */}
          <div className="flex items-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-inset)] p-0.5 text-[10.5px]">
            <button
              type="button"
              onClick={() => setViewMode("preview")}
              className={cn(
                "flex items-center gap-1 rounded px-2 py-0.5 transition-colors",
                viewMode === "preview"
                  ? "bg-indigo-600 text-white"
                  : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200"
              )}
            >
              <Eye className="h-3 w-3" />
              预览
            </button>
            <button
              type="button"
              onClick={() => setViewMode("code")}
              className={cn(
                "flex items-center gap-1 rounded px-2 py-0.5 transition-colors",
                viewMode === "code"
                  ? "bg-indigo-600 text-white"
                  : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200"
              )}
            >
              <Code2 className="h-3 w-3" />
              源码
            </button>
          </div>

          {viewMode === "preview" && (
            <>
              <button
                type="button"
                onClick={() =>
                  setViewport((v) => (v === "desktop" ? "mobile" : "desktop"))
                }
                title={viewport === "desktop" ? "切换移动端视口" : "切换桌面视口"}
                className="rounded p-1 text-slate-600 dark:text-slate-400 hover:bg-[var(--bg-hover)] hover:text-slate-900 dark:hover:text-white"
              >
                {viewport === "desktop" ? (
                  <Smartphone className="h-3.5 w-3.5" />
                ) : (
                  <Monitor className="h-3.5 w-3.5 text-indigo-400" />
                )}
              </button>
              <button
                type="button"
                onClick={() => {
                  setRuntimeError(null);
                  setReloadKey((k) => k + 1);
                }}
                title="重新加载预览"
                className="rounded p-1 text-slate-600 dark:text-slate-400 hover:bg-[var(--bg-hover)] hover:text-slate-900 dark:hover:text-white"
              >
                <RotateCw className="h-3.5 w-3.5" />
              </button>
            </>
          )}

          <button
            type="button"
            onClick={handleDownloadHtml}
            title="导出为单文件 HTML"
            className="rounded p-1 text-slate-600 dark:text-slate-400 hover:bg-[var(--bg-hover)] hover:text-slate-900 dark:hover:text-white"
          >
            <Download className="h-3.5 w-3.5" />
          </button>

          {publishedArtifactIds.has(activeArtifact.id) ? (
            <button
              type="button"
              onClick={() => {
                if (isModal) onSetFullscreen(false);
                onOpenGallery();
              }}
              className="flex items-center gap-1 rounded-md border border-emerald-500/40 bg-emerald-500/15 px-2 py-1 text-[10.5px] font-medium text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/25 transition-colors"
            >
              <Check className="h-3 w-3" />
              已发布
            </button>
          ) : (
            <button
              type="button"
              disabled={publishingArtifactId === activeArtifact.id}
              onClick={() => void onPublishArtifact(activeArtifact.id)}
              className="flex items-center gap-1 rounded-md bg-emerald-600 px-2.5 py-1 text-[10.5px] font-medium text-white hover:bg-emerald-500 disabled:opacity-50 transition-colors"
            >
              {publishingArtifactId === activeArtifact.id ? (
                <Loader2 className="h-3 w-3 animate-spin" />
              ) : (
                <Rocket className="h-3 w-3" />
              )}
              发布应用
            </button>
          )}

          {isModal ? (
            <button
              type="button"
              onClick={() => onSetFullscreen(false)}
              title="退出全屏 (Esc)"
              className="rounded p-1 text-slate-600 dark:text-slate-400 hover:bg-[var(--bg-hover)] hover:text-slate-900 dark:hover:text-white"
            >
              <Minimize2 className="h-3.5 w-3.5" />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => onSetFullscreen(true)}
              title="全屏预览"
              className="rounded p-1 text-slate-600 dark:text-slate-400 hover:bg-[var(--bg-hover)] hover:text-slate-900 dark:hover:text-white"
            >
              <Maximize2 className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Runtime Error Self-Healing Bar */}
      {runtimeError && (
        <div className="flex items-center justify-between gap-2 border-b border-rose-500/35 bg-rose-500/12 px-3 py-2 text-[11px] text-rose-800 dark:text-rose-200">
          <div className="flex min-w-0 items-center gap-1.5">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-rose-400" />
            <span className="truncate font-mono">{runtimeError}</span>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                const err = runtimeError;
                setRuntimeError(null);
                if (isModal) onSetFullscreen(false);
                onQuickPrompt(
                  `预览沙箱运行时报错：\`${err}\`。请先调用 workspace_read_latest_app 查看当前源码，修复错误后用 workspace_publish_app 发布修复版本。`
                );
              }}
              className="flex items-center gap-1 rounded bg-rose-600 px-2 py-0.5 text-[10.5px] font-medium text-white hover:bg-rose-500"
            >
              <Wrench className="h-3 w-3" />
              让 Agent 自动修复
            </button>
            <button
              type="button"
              onClick={() => setRuntimeError(null)}
              className="rounded p-0.5 hover:bg-rose-500/20"
            >
              <X className="h-3 w-3" />
            </button>
          </div>
        </div>
      )}

      {/* Main Content: Sandboxed Live Iframe OR Multi-file Source Code */}
      {viewMode === "preview" ? (
        <div className="flex flex-1 items-stretch justify-center overflow-auto bg-[var(--bg-canvas)] p-2">
          <iframe
            key={`${activeArtifact.id}-${reloadKey}`}
            title={activeArtifact.title}
            srcDoc={bundledHtml}
            sandbox="allow-scripts allow-forms allow-modals allow-popups"
            className={cn(
              "h-full rounded-lg border border-[var(--border-subtle)] bg-white shadow-xl transition-all",
              viewport === "mobile" ? "w-[390px] max-w-full" : "w-full"
            )}
          />
        </div>
      ) : (
        <div className="flex flex-1 flex-col overflow-hidden">
          <div className="flex items-center justify-between border-b border-[var(--border-subtle)] bg-[var(--bg-panel)] px-2 py-1.5">
            <div className="flex items-center gap-1 overflow-x-auto">
              {activeArtifact.files.map((f) => (
                <button
                  key={f.path}
                  type="button"
                  onClick={() => setActiveFilePath(f.path)}
                  className={cn(
                    "shrink-0 rounded px-2 py-1 font-mono text-[11px] transition-colors",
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
              onClick={handleCopyCode}
              className="ml-2 flex shrink-0 items-center gap-1 rounded px-2 py-1 text-[11px] text-slate-600 dark:text-slate-400 hover:bg-[var(--bg-hover)] hover:text-slate-900 dark:hover:text-slate-100"
            >
              {copied ? (
                <>
                  <Check className="h-3 w-3 text-emerald-400" />
                  <span className="text-emerald-400">已复制</span>
                </>
              ) : (
                <>
                  <Copy className="h-3 w-3" />
                  <span>复制</span>
                </>
              )}
            </button>
          </div>
          <div className="flex-1 overflow-auto p-3 font-mono text-[11.5px] leading-5 text-slate-700 dark:text-slate-300">
            <pre className="whitespace-pre">{activeFile?.content || ""}</pre>
          </div>
        </div>
      )}
    </div>
  );

  return (
    <>
      {renderSurface(false)}

      {fullscreen && (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget) onSetFullscreen(false);
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4"
        >
          <div className="flex h-[90vh] w-[94vw] max-w-6xl flex-col overflow-hidden rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-inset)] shadow-2xl">
            {renderSurface(true)}
          </div>
        </div>
      )}
    </>
  );
}
