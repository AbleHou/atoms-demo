"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Box,
  Check,
  CheckCircle2,
  Code2,
  Copy,
  Download,
  Eye,
  History,
  Loader2,
  Maximize2,
  Minimize2,
  Monitor,
  MonitorPlay,
  RefreshCw,
  Rocket,
  RotateCw,
  ShieldAlert,
  Smartphone,
  Sparkles,
  Terminal,
  Wrench,
  X,
  XCircle,
  Zap,
} from "lucide-react";
import type {
  AppArtifactDTO,
  SandboxInstanceDTO,
  SandboxRunDTO,
} from "@/lib/types";
import { bundleAppFilesToHtml } from "@/lib/preview/bundle";
import { cn, formatRelativeTime } from "@/lib/utils";

interface PreviewInspectorProps {
  sessionId: string | null;
  artifacts: AppArtifactDTO[];
  selectedArtifactId: string | null;
  onSelectArtifact: (id: string) => void;
  sandboxInstance: SandboxInstanceDTO | null;
  sandboxRuns: SandboxRunDTO[];
  sandboxBusy: boolean;
  onSandboxAction: (
    action: "restart" | "stop" | "simulate_fault_recovery" | "rollback",
    artifactId?: string
  ) => Promise<void>;
  publishedArtifactIds: Set<string>;
  publishingArtifactId: string | null;
  onPublishArtifact: (artifactId: string) => Promise<void>;
  onOpenGallery: () => void;
  fullscreen: boolean;
  onSetFullscreen: (open: boolean) => void;
  onQuickPrompt: (prompt: string) => void;
}

const ACTION_LABELS: Record<SandboxRunDTO["action"], string> = {
  create_container: "创建隔离容器",
  write_files: "写入沙箱工作区",
  exec: "容器内执行校验",
  start_server: "启动后端服务",
  healthcheck: "健康检查",
  rollback: "版本回退重建",
  fault_inject: "模拟故障终止",
  fault_recovery: "故障自动恢复",
  stop: "停止实例",
};

export function PreviewInspector({
  sessionId,
  artifacts,
  selectedArtifactId,
  onSelectArtifact,
  sandboxInstance,
  sandboxRuns,
  sandboxBusy,
  onSandboxAction,
  publishedArtifactIds,
  publishingArtifactId,
  onPublishArtifact,
  onOpenGallery,
  fullscreen,
  onSetFullscreen,
  onQuickPrompt,
}: PreviewInspectorProps) {
  const [viewMode, setViewMode] = useState<"preview" | "code" | "logs">(
    "preview"
  );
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
    if (sandboxInstance?.activeArtifactId) {
      const active = artifacts.find(
        (a) => a.id === sandboxInstance.activeArtifactId
      );
      if (active) return active;
    }
    return artifacts[artifacts.length - 1];
  }, [artifacts, selectedArtifactId, sandboxInstance?.activeArtifactId]);

  const isViewingActiveSandboxVersion = Boolean(
    sandboxInstance &&
      activeArtifact &&
      sandboxInstance.activeArtifactId === activeArtifact.id
  );

  // Force iframe refresh when backend sandbox container or active version changes
  useEffect(() => {
    setReloadKey((k) => k + 1);
  }, [
    sandboxInstance?.containerId,
    sandboxInstance?.activeArtifactId,
    sandboxInstance?.updatedAt,
  ]);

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

  const bundledHtmlFallback = useMemo(() => {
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
          逐任务后端隔离沙箱与预览
        </h3>
        <p className="mt-1.5 max-w-xs text-xs leading-relaxed text-slate-600 dark:text-slate-400">
          在 Agent 模式下输入任意应用需求（游戏、带后端存储的待办应用、工具仪表盘），系统将为当前会话分配独立后端隔离沙箱，完成代码校验、服务启动与反向代理预览。
        </p>
        <div className="mt-4 w-full max-w-xs space-y-2">
          <button
            type="button"
            onClick={() =>
              onQuickPrompt(
                "请帮我开发一个带后端 JSON 持久化存储的待办事项（Todo）Web 应用，使用零依赖 Node.js server.js 提供增删改查 API（./api/todos）并持久化到 ./data/todos.json，前端支持新建、勾选完成、筛选和删除，部署到后端隔离沙箱。"
              )
            }
            className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-emerald-500/35 bg-emerald-500/12 px-3 py-2 text-xs font-medium text-emerald-800 dark:text-emerald-200 hover:bg-emerald-500/20 transition-colors"
          >
            <Sparkles className="h-3.5 w-3.5 text-emerald-500 dark:text-emerald-400" />
            生成全栈待办应用（后端持久化）
          </button>
          <button
            type="button"
            onClick={() =>
              onQuickPrompt(
                "请帮我开发一个高颜值贪吃蛇小游戏 Web 应用，支持键盘方向键/WASD 控制、最高分记录、难度切换与暂停重启，部署到后端隔离沙箱。"
              )
            }
            className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-2 text-xs text-slate-700 dark:text-slate-300 hover:border-indigo-500/45 hover:text-slate-900 dark:hover:text-white transition-colors"
          >
            生成贪吃蛇交互小游戏
          </button>
        </div>
      </div>
    );
  }

  const useBackendProxy = Boolean(
    sessionId &&
      sandboxInstance &&
      isViewingActiveSandboxVersion &&
      activeArtifact.runtimeType === "backend-sandbox"
  );

  const proxyIframeSrc =
    sessionId && activeArtifact
      ? `/api/sandbox/${encodeURIComponent(sessionId)}/proxy/?v=${
          activeArtifact.version
        }&r=${reloadKey}`
      : "";

  const renderSurface = (isModal: boolean) => (
    <div className="flex flex-1 flex-col overflow-hidden bg-[var(--bg-inset)]">
      {/* Primary Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2">
        <div className="flex min-w-0 items-center gap-2">
          <span className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100 max-w-[125px]">
            {activeArtifact.title}
          </span>
          {artifacts.length > 1 ? (
            <select
              value={activeArtifact.id}
              onChange={(e) => onSelectArtifact(e.target.value)}
              className="rounded border border-[var(--border-strong)] bg-[var(--bg-inset)] px-1.5 py-0.5 font-mono text-[10.5px] text-emerald-700 dark:text-emerald-300 outline-none"
            >
              {artifacts.map((a) => (
                <option
                  key={a.id}
                  value={a.id}
                  className="bg-[var(--bg-panel)]"
                >
                  v{a.version}
                  {sandboxInstance?.activeArtifactId === a.id ? " (运行中)" : ""}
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
          {/* Preview / Code / Logs toggle */}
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
            <button
              type="button"
              onClick={() => setViewMode("logs")}
              className={cn(
                "flex items-center gap-1 rounded px-2 py-0.5 transition-colors",
                viewMode === "logs"
                  ? "bg-indigo-600 text-white"
                  : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200"
              )}
            >
              <Terminal className="h-3 w-3" />
              日志
              {sandboxRuns.length > 0 && (
                <span className="font-mono text-[9.5px] opacity-80">
                  {sandboxRuns.length}
                </span>
              )}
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
                  <Monitor className="h-3.5 w-3.5 text-indigo-500 dark:text-indigo-400" />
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
              className="flex items-center gap-1 rounded-md bg-emerald-600 px-2 py-1 text-[10.5px] font-medium text-white hover:bg-emerald-500 disabled:opacity-50 transition-colors"
            >
              {publishingArtifactId === activeArtifact.id ? (
                <Loader2 className="h-3 w-3 animate-spin" />
              ) : (
                <Rocket className="h-3 w-3" />
              )}
              发布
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

      {/* Verifiable Backend Isolated Sandbox Status & Controls Bar */}
      {sandboxInstance && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--bg-panel)] px-3 py-1.5 text-[10.5px]">
          <div className="flex min-w-0 items-center gap-2">
            <span
              className={cn(
                "inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-mono font-medium border",
                sandboxInstance.status === "running"
                  ? "border-emerald-500/35 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300"
                  : sandboxInstance.status === "crashed"
                  ? "border-rose-500/35 bg-rose-500/12 text-rose-700 dark:text-rose-300"
                  : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-slate-600 dark:text-slate-400"
              )}
            >
              <Box className="h-3 w-3" />
              {sandboxInstance.runtimeMode === "docker"
                ? "Docker 隔离容器"
                : "后端隔离进程"}
            </span>

            {sandboxInstance.containerId && (
              <span
                title={`容器名: ${sandboxInstance.containerName} · 镜像: ${sandboxInstance.image}`}
                className="truncate font-mono text-slate-600 dark:text-slate-400"
              >
                #{sandboxInstance.containerId}
              </span>
            )}

            {sandboxInstance.recoveryCount > 0 && (
              <span className="rounded bg-amber-500/15 px-1.5 py-0.5 font-mono text-[10px] text-amber-700 dark:text-amber-300">
                自动恢复 {sandboxInstance.recoveryCount} 次
              </span>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            {!isViewingActiveSandboxVersion && (
              <button
                type="button"
                disabled={sandboxBusy}
                onClick={() =>
                  void onSandboxAction("rollback", activeArtifact.id)
                }
                className="flex items-center gap-1 rounded-md bg-indigo-600 px-2 py-0.5 text-[10.5px] font-medium text-white hover:bg-indigo-500 disabled:opacity-50 transition-colors"
              >
                {sandboxBusy ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : (
                  <History className="h-3 w-3" />
                )}
                回退至 v{activeArtifact.version} 并续改
              </button>
            )}

            <button
              type="button"
              disabled={sandboxBusy}
              onClick={() => void onSandboxAction("restart")}
              title="重启当前任务后端沙箱实例"
              className="flex items-center gap-1 rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2 py-0.5 text-[10.5px] text-slate-700 dark:text-slate-300 hover:bg-[var(--bg-hover)] disabled:opacity-50 transition-colors"
            >
              <RefreshCw
                className={cn("h-3 w-3", sandboxBusy && "animate-spin")}
              />
              重启
            </button>

            <button
              type="button"
              disabled={sandboxBusy}
              onClick={() => void onSandboxAction("simulate_fault_recovery")}
              title="模拟强制杀死容器（SIGKILL）并验证从持久化快照自动重建恢复"
              className="flex items-center gap-1 rounded-md border border-amber-500/35 bg-amber-500/10 px-2 py-0.5 text-[10.5px] font-medium text-amber-800 dark:text-amber-200 hover:bg-amber-500/20 disabled:opacity-50 transition-colors"
            >
              <Zap className="h-3 w-3 text-amber-500" />
              故障恢复演练
            </button>
          </div>
        </div>
      )}

      {/* Historical Version Notice */}
      {sandboxInstance && !isViewingActiveSandboxVersion && (
        <div className="flex items-center justify-between gap-2 border-b border-indigo-500/30 bg-indigo-500/10 px-3 py-1.5 text-[11px] text-indigo-700 dark:text-indigo-200">
          <span>
            正在查看历史版本 <strong>v{activeArtifact.version}</strong>（当前后端容器运行的是{" "}
            <strong>v{sandboxInstance.activeVersion}</strong>）
          </span>
          <button
            type="button"
            disabled={sandboxBusy}
            onClick={() => void onSandboxAction("rollback", activeArtifact.id)}
            className="shrink-0 font-semibold underline hover:opacity-80"
          >
            回退容器到 v{activeArtifact.version}
          </button>
        </div>
      )}

      {/* Runtime Error Self-Healing Bar */}
      {runtimeError && (
        <div className="flex items-center justify-between gap-2 border-b border-rose-500/35 bg-rose-500/12 px-3 py-2 text-[11px] text-rose-800 dark:text-rose-200">
          <div className="flex min-w-0 items-center gap-1.5">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-rose-500 dark:text-rose-400" />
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

      {/* Main Content: Live Backend Proxied Iframe OR Source Code OR Backend Sandbox Audit Logs */}
      {viewMode === "preview" ? (
        <div className="flex flex-1 flex-col overflow-hidden bg-[var(--bg-canvas)]">
          {useBackendProxy && (
            <div className="flex items-center justify-between border-b border-[var(--border-subtle)] bg-[var(--bg-inset)] px-3 py-1 font-mono text-[10px] text-slate-500">
              <span className="truncate">
                LIVE BACKEND PROXY: {sandboxInstance?.previewUrl}
              </span>
              <span className="shrink-0 text-emerald-600 dark:text-emerald-400">
                {sandboxInstance?.entryCommand || "node server"}
              </span>
            </div>
          )}
          <div className="flex flex-1 items-stretch justify-center overflow-auto p-2">
            {useBackendProxy ? (
              <iframe
                key={`proxy-${activeArtifact.id}-${sandboxInstance?.containerId}-${reloadKey}`}
                title={activeArtifact.title}
                src={proxyIframeSrc}
                className={cn(
                  "h-full rounded-lg border border-[var(--border-subtle)] bg-white shadow-xl transition-all",
                  viewport === "mobile" ? "w-[390px] max-w-full" : "w-full"
                )}
              />
            ) : (
              <iframe
                key={`static-${activeArtifact.id}-${reloadKey}`}
                title={activeArtifact.title}
                srcDoc={bundledHtmlFallback}
                sandbox="allow-scripts allow-forms allow-modals allow-popups"
                className={cn(
                  "h-full rounded-lg border border-[var(--border-subtle)] bg-white shadow-xl transition-all",
                  viewport === "mobile" ? "w-[390px] max-w-full" : "w-full"
                )}
              />
            )}
          </div>
        </div>
      ) : viewMode === "code" ? (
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
                      ? "bg-indigo-600/20 text-indigo-700 dark:text-indigo-200 border border-indigo-500/40"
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
                  <Check className="h-3 w-3 text-emerald-500 dark:text-emerald-400" />
                  <span className="text-emerald-600 dark:text-emerald-400">
                    已复制
                  </span>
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
      ) : (
        /* VERIFIABLE BACKEND SANDBOX AUDIT LOGS VIEW */
        <div className="flex-1 overflow-y-auto p-3 space-y-2">
          {sandboxInstance && (
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3 text-[11px] space-y-1">
              <div className="flex items-center justify-between font-semibold text-slate-900 dark:text-slate-100">
                <span className="flex items-center gap-1.5">
                  <Box className="h-3.5 w-3.5 text-emerald-500" />
                  逐任务后端沙箱实例详情
                </span>
                <span className="font-mono text-[10px] text-emerald-600 dark:text-emerald-400">
                  {sandboxInstance.status.toUpperCase()}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-x-3 gap-y-1 pt-1 font-mono text-[10.5px] text-slate-600 dark:text-slate-400">
                <div>模式: {sandboxInstance.runtimeMode}</div>
                <div>实例 ID: {sandboxInstance.containerId || "—"}</div>
                <div className="col-span-2 truncate">
                  容器名: {sandboxInstance.containerName}
                </div>
                <div className="col-span-2 truncate">
                  启动命令: {sandboxInstance.entryCommand || "—"}
                </div>
                <div>当前版本: v{sandboxInstance.activeVersion ?? "—"}</div>
                <div>故障恢复次数: {sandboxInstance.recoveryCount}</div>
              </div>
            </div>
          )}

          {sandboxRuns.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-500">
              暂无后端沙箱执行记录
            </div>
          ) : (
            sandboxRuns.map((run) => {
              const isFault = run.action === "fault_inject";
              const isRecovery = run.action === "fault_recovery";
              const isRollback = run.action === "rollback";
              const isErr = run.exitCode !== null && run.exitCode !== 0 && !isFault;

              return (
                <div
                  key={run.id}
                  className={cn(
                    "rounded-xl border p-2.5 text-[11px] space-y-1.5",
                    isFault
                      ? "border-rose-500/35 bg-rose-500/8"
                      : isRecovery
                      ? "border-emerald-500/35 bg-emerald-500/8"
                      : isRollback
                      ? "border-indigo-500/35 bg-indigo-500/8"
                      : isErr
                      ? "border-rose-500/35 bg-rose-500/8"
                      : "border-[var(--border-subtle)] bg-[var(--bg-surface)]"
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-1.5">
                      {isFault ? (
                        <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-rose-500" />
                      ) : isErr ? (
                        <XCircle className="h-3.5 w-3.5 shrink-0 text-rose-500" />
                      ) : (
                        <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
                      )}
                      <span className="font-semibold text-slate-900 dark:text-slate-100">
                        {ACTION_LABELS[run.action] || run.action}
                      </span>
                      {run.containerId && (
                        <span className="rounded bg-[var(--bg-inset)] px-1.5 py-0.5 font-mono text-[9.5px] text-slate-600 dark:text-slate-400">
                          #{run.containerId}
                        </span>
                      )}
                    </div>
                    <div className="flex shrink-0 items-center gap-2 font-mono text-[10px] text-slate-500">
                      {run.exitCode !== null && (
                        <span
                          className={
                            run.exitCode === 0
                              ? "text-emerald-600 dark:text-emerald-400"
                              : "text-rose-600 dark:text-rose-400"
                          }
                        >
                          exit {run.exitCode}
                        </span>
                      )}
                      <span>{run.durationMs}ms</span>
                      <span>{formatRelativeTime(run.createdAt)}</span>
                    </div>
                  </div>

                  {run.command && (
                    <div className="rounded bg-[var(--bg-inset)] px-2 py-1 font-mono text-[10.5px] text-indigo-700 dark:text-indigo-300 break-all">
                      $ {run.command}
                    </div>
                  )}

                  {run.stdout && (
                    <pre className="max-h-32 overflow-auto rounded bg-[var(--bg-inset)] p-2 font-mono text-[10.5px] text-slate-700 dark:text-slate-300 whitespace-pre-wrap break-all">
                      {run.stdout}
                    </pre>
                  )}

                  {run.stderr && (
                    <pre className="max-h-32 overflow-auto rounded bg-rose-500/10 p-2 font-mono text-[10.5px] text-rose-700 dark:text-rose-300 whitespace-pre-wrap break-all">
                      {run.stderr}
                    </pre>
                  )}
                </div>
              );
            })
          )}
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
