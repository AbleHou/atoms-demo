"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDown,
  Atom,
  Brain,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  FileCode2,
  FlaskConical,
  GitBranch,
  GitPullRequest,
  Loader2,
  Maximize2,
  MonitorPlay,
  Rocket,
  ShieldAlert,
  Sparkles,
  TerminalSquare,
  User,
  Wrench,
  XCircle,
} from "lucide-react";
import type {
  ChatMessageDTO,
  PendingApproval,
  SessionSummary,
} from "@/lib/types";
import { MarkdownContent } from "./MarkdownContent";
import { cn, safeJsonParse } from "@/lib/utils";

interface MessageTimelineProps {
  session: SessionSummary | null;
  messages: ChatMessageDTO[];
  isStreaming: boolean;
  hasModelConfigured: boolean;
  githubConnected: boolean;
  onQuickPrompt: (prompt: string) => void;
  onOpenModels: () => void;
  onOpenIntegrations: () => void;
  onOpenRepoPicker: () => void;
  onLaunchDemo: () => void;
  onOpenAppPreview: (artifactId?: string, fullscreen?: boolean) => void;
  publishedArtifactIds: Set<string>;
  publishingArtifactId: string | null;
  onPublishArtifact: (artifactId: string) => Promise<void>;
  onOpenGallery: () => void;
  onResolveApproval: (
    messageId: string,
    decisions: Array<{
      toolCallId: string;
      approved: boolean;
      reason?: string;
    }>
  ) => Promise<void>;
}

function ReasoningBlock({
  reasoning,
  isStreaming,
}: {
  reasoning: string;
  isStreaming: boolean;
}) {
  const [expanded, setExpanded] = useState(false);

  return (
    <div className="mb-2.5 overflow-hidden rounded-xl border border-indigo-500/25 bg-[var(--bg-surface)]">
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="flex w-full items-center justify-between px-3 py-2 text-xs text-indigo-600 dark:text-indigo-300 hover:bg-indigo-500/10 transition-colors"
      >
        <span className="flex items-center gap-2 font-medium">
          <Brain className="h-3.5 w-3.5" />
          <span>{isStreaming ? "深度思考中..." : "思考过程"}</span>
          <span className="font-mono text-[10px] text-indigo-400/70">
            {reasoning.length} chars
          </span>
        </span>
        {expanded ? (
          <ChevronDown className="h-3.5 w-3.5" />
        ) : (
          <ChevronRight className="h-3.5 w-3.5" />
        )}
      </button>
      {expanded && (
        <div className="border-t border-indigo-500/15 px-3 py-2.5 text-xs leading-relaxed text-slate-600 dark:text-slate-400 whitespace-pre-wrap font-mono">
          {reasoning}
        </div>
      )}
    </div>
  );
}

function ToolCallCard({
  toolName,
  argsJson,
  resultMsg,
  pending,
}: {
  toolName: string;
  argsJson: string;
  resultMsg?: ChatMessageDTO;
  pending?: PendingApproval;
}) {
  const [open, setOpen] = useState(false);
  const parsedArgs = useMemo(
    () => safeJsonParse<Record<string, unknown>>(argsJson, {}),
    [argsJson]
  );

  const isWrite = toolName.startsWith("github_commit") || toolName.startsWith("github_comment");
  const isStage = toolName.startsWith("workspace_");
  const isError = Boolean(resultMsg?.metadata?.isError || resultMsg?.status === "error");
  const isRunning = !resultMsg && (!pending || pending.status === "approved");
  const isAwaiting = pending && pending.status === "pending";

  const argPreview = useMemo(() => {
    const entries = Object.entries(parsedArgs).slice(0, 2);
    if (entries.length === 0) return "";
    return entries
      .map(([k, v]) => {
        const val = typeof v === "string" ? v : JSON.stringify(v);
        const clipped = val && val.length > 42 ? `${val.slice(0, 42)}…` : val;
        return `${k}=${clipped}`;
      })
      .join(", ");
  }, [parsedArgs]);

  return (
    <div
      className={cn(
        "overflow-hidden rounded-xl border text-xs transition-colors",
        isAwaiting
          ? "border-amber-500/40 bg-amber-500/8"
          : isError
          ? "border-rose-500/35 bg-rose-500/8"
          : isStage
          ? "border-violet-500/30 bg-[var(--bg-surface)]"
          : "border-[var(--border-subtle)] bg-[var(--bg-surface)]"
      )}
    >
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left hover:bg-slate-900/[0.03] dark:hover:bg-white/[0.02]"
      >
        <div className="flex min-w-0 items-center gap-2">
          {isAwaiting ? (
            <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-amber-400" />
          ) : isRunning ? (
            <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-indigo-400" />
          ) : isError ? (
            <XCircle className="h-3.5 w-3.5 shrink-0 text-rose-400" />
          ) : (
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
          )}

          <span className="font-mono font-semibold text-slate-800 dark:text-slate-200">
            {toolName}
          </span>
          {argPreview && (
            <span className="truncate font-mono text-[11px] text-slate-600 dark:text-slate-400">
              ({argPreview})
            </span>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <span
            className={cn(
              "rounded px-1.5 py-0.5 text-[10px] font-medium",
              isWrite
                ? "bg-amber-500/15 text-amber-700 dark:text-amber-300"
                : isStage
                ? "bg-violet-500/20 text-violet-700 dark:text-violet-300"
                : "bg-slate-200/80 dark:bg-slate-800 text-slate-600 dark:text-slate-400"
            )}
          >
            {isWrite ? "GitHub Write" : isStage ? "Virtual Stage" : "Read"}
          </span>
          {open ? (
            <ChevronDown className="h-3.5 w-3.5 text-slate-500" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5 text-slate-500" />
          )}
        </div>
      </button>

      {open && (
        <div className="border-t border-[var(--border-subtle)] bg-[var(--bg-inset)] p-3 space-y-2.5 font-mono text-[11px]">
          <div>
            <div className="mb-1 text-[10px] uppercase tracking-wider text-slate-500">
              Arguments
            </div>
            <pre className="max-h-40 overflow-auto rounded bg-[var(--bg-surface)] p-2 text-slate-700 dark:text-slate-300">
              {JSON.stringify(parsedArgs, null, 2)}
            </pre>
          </div>
          {resultMsg && (
            <div>
              <div className="mb-1 text-[10px] uppercase tracking-wider text-slate-500">
                Output
              </div>
              <pre
                className={cn(
                  "max-h-56 overflow-auto rounded p-2 whitespace-pre-wrap break-all",
                  isError
                    ? "bg-rose-500/12 dark:bg-rose-950/40 text-rose-800 dark:text-rose-200"
                    : "bg-[var(--bg-surface)] text-slate-700 dark:text-slate-300"
                )}
              >
                {resultMsg.content}
              </pre>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function ApprovalCard({
  messageId,
  approvals,
  disabled,
  onResolve,
}: {
  messageId: string;
  approvals: PendingApproval[];
  disabled: boolean;
  onResolve: (
    messageId: string,
    decisions: Array<{
      toolCallId: string;
      approved: boolean;
      reason?: string;
    }>
  ) => Promise<void>;
}) {
  const [reason, setReason] = useState("");
  const pendingItems = approvals.filter((a) => a.status === "pending");
  if (pendingItems.length === 0) return null;

  return (
    <div className="mt-3 rounded-xl border border-amber-500/45 bg-gradient-to-b from-amber-500/12 to-[var(--bg-surface)] p-4 shadow-lg">
      <div className="flex items-start gap-2.5">
        <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-amber-400" />
        <div className="flex-1 min-w-0">
          <div className="text-xs font-semibold text-amber-800 dark:text-amber-200">
            需要你批准远程 GitHub 写入操作
          </div>
          <p className="mt-0.5 text-[11.5px] text-slate-700 dark:text-slate-300">
            Agent 准备执行以下会修改远程仓库的操作，请确认参数后决定是否放行：
          </p>

          <div className="mt-2.5 space-y-2">
            {pendingItems.map((item) => (
              <div
                key={item.toolCallId}
                className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg-inset)] p-2.5 text-xs"
              >
                <div className="flex items-center gap-2 font-medium text-slate-900 dark:text-slate-100">
                  <Wrench className="h-3.5 w-3.5 text-amber-400" />
                  <span>{item.summary}</span>
                  <span className="font-mono text-[10.5px] text-slate-500">
                    ({item.toolName})
                  </span>
                </div>
                <pre className="mt-1.5 max-h-36 overflow-auto font-mono text-[11px] text-slate-600 dark:text-slate-400">
                  {JSON.stringify(item.arguments, null, 2)}
                </pre>
              </div>
            ))}
          </div>

          <input
            type="text"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="如果拒绝，可在此填写修改意见反馈给 Agent（可选）"
            className="mt-3 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-inset)] px-3 py-1.5 text-xs text-slate-800 dark:text-slate-200 outline-none focus:border-amber-400/70"
          />

          <div className="mt-3 flex items-center gap-2">
            <button
              type="button"
              disabled={disabled}
              onClick={() =>
                onResolve(
                  messageId,
                  pendingItems.map((a) => ({
                    toolCallId: a.toolCallId,
                    approved: true,
                  }))
                )
              }
              className="flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-emerald-500 disabled:opacity-50"
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              批准并执行
            </button>
            <button
              type="button"
              disabled={disabled}
              onClick={() =>
                onResolve(
                  messageId,
                  pendingItems.map((a) => ({
                    toolCallId: a.toolCallId,
                    approved: false,
                    reason: reason.trim() || undefined,
                  }))
                )
              }
              className="flex items-center gap-1.5 rounded-lg border border-rose-500/40 bg-rose-500/15 px-3.5 py-1.5 text-xs font-medium text-rose-800 dark:text-rose-200 hover:bg-rose-500/25 disabled:opacity-50"
            >
              <XCircle className="h-3.5 w-3.5" />
              拒绝操作
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export function MessageTimeline({
  session,
  messages,
  isStreaming,
  hasModelConfigured,
  githubConnected,
  onQuickPrompt,
  onOpenModels,
  onOpenIntegrations,
  onOpenRepoPicker,
  onLaunchDemo,
  onOpenAppPreview,
  publishedArtifactIds,
  publishingArtifactId,
  onPublishArtifact,
  onOpenGallery,
  onResolveApproval,
}: MessageTimelineProps) {
  const toolResultByCallId = useMemo(() => {
    const map = new Map<string, ChatMessageDTO>();
    for (const m of messages) {
      if (m.role === "tool" && m.toolCallId) {
        map.set(m.toolCallId, m);
      }
    }
    return map;
  }, [messages]);

  const visibleMessages = useMemo(
    () => messages.filter((m) => m.role === "user" || m.role === "assistant"),
    [messages]
  );

  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const shouldAutoScrollRef = useRef(true);
  const prevSessionIdRef = useRef<string | null>(null);
  const prevMessageCountRef = useRef(0);
  const [showScrollToBottom, setShowScrollToBottom] = useState(false);

  const scrollToBottom = (smooth = false) => {
    const el = scrollContainerRef.current;
    if (!el) return;
    shouldAutoScrollRef.current = true;
    setShowScrollToBottom(false);
    if (smooth) {
      el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
    } else {
      el.scrollTop = el.scrollHeight;
    }
  };

  // Build a lightweight fingerprint of streaming content/tool/approval changes so auto-scroll follows every chunk
  const lastMsg = messages[messages.length - 1];
  const scrollTriggerKey = `${session?.id ?? ""}:${messages.length}:${
    lastMsg?.id ?? ""
  }:${lastMsg?.content.length ?? 0}:${lastMsg?.reasoning.length ?? 0}:${
    lastMsg?.toolCalls?.length ?? 0
  }:${lastMsg?.status ?? ""}`;

  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el) return;

    const sessionChanged = prevSessionIdRef.current !== (session?.id ?? null);
    const userJustSent =
      messages.length > prevMessageCountRef.current &&
      messages[messages.length - 1]?.role === "user";

    prevSessionIdRef.current = session?.id ?? null;
    prevMessageCountRef.current = messages.length;

    if (sessionChanged || userJustSent) {
      shouldAutoScrollRef.current = true;
      setShowScrollToBottom(false);
    }

    if (shouldAutoScrollRef.current) {
      const raf = requestAnimationFrame(() => {
        if (scrollContainerRef.current) {
          scrollContainerRef.current.scrollTop =
            scrollContainerRef.current.scrollHeight;
        }
      });
      return () => cancelAnimationFrame(raf);
    }
  }, [scrollTriggerKey, session?.id, messages]);

  const handleTimelineScroll = () => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    const nearBottom = distanceFromBottom <= 80;
    shouldAutoScrollRef.current = nearBottom;
    setShowScrollToBottom(!nearBottom);
  };

  if (visibleMessages.length === 0) {
    const hasRepo = Boolean(session?.repoOwner && session?.repoName);
    const isDemo = Boolean(session?.isDemo);
    const starterPrompts = isDemo
      ? [
          {
            title: "生成并预览交互式 Web 应用（可视化成品）",
            desc: "体验智能体规划 → 多文件前端代码生成 → 沙箱实时交互预览与全屏运行",
            prompt:
              "请帮我生成一个交互式研发任务看板与番茄钟专注 Web 应用（AtomBoard），支持新建任务、切换状态列、优先级筛选与实时计时器，并发布到可视化预览沙箱。",
          },
          {
            title: "排查并修复 Issue #12（完整闭环）",
            desc: "体验深度思考 → 读代码 → 生成 3 文件 Unified Diff → 人工审批 → 原子提 PR",
            prompt:
              "请排查并修复 Issue #12（高并发场景下的 leaseToken 幂等与租约过期校验），先将修改写入虚拟暂存区供我查看 Diff，再发起修复 PR。",
          },
          {
            title: "Code Review PR #18（审查 + 评论审批）",
            desc: "读取 PR #18 Diff，定位指数退避算法边界缺陷并请求发布 Review 评论",
            prompt:
              "请使用工具读取 PR #18 的变更 Diff 并进行详细 Code Review，然后把审查意见评论到该 PR。",
          },
          {
            title: "梳理任务队列引擎架构",
            desc: "探索 my-atoms-demo/task-queue-engine 目录结构与状态机实现",
            prompt:
              "请先浏览这个仓库的目录结构和核心状态机文件，帮我输出一份清晰的项目架构概览。",
          },
        ]
      : hasRepo
      ? [
          {
            title: "梳理仓库架构",
            desc: `探索 ${session?.repoOwner}/${session?.repoName} 的目录结构与核心模块`,
            prompt:
              "请先浏览这个仓库的目录结构和核心入口文件，帮我输出一份清晰的项目架构概览。",
          },
          {
            title: "排查开放 Issue",
            desc: "拉取 Open Issues 并分析最高优先级的待解决问题",
            prompt:
              "请列出当前仓库的 Open Issues，挑选最核心的一个分析根因，并给出代码修改建议。",
          },
          {
            title: "审查最新 PR",
            desc: "获取最近 Pull Request 的 Diff 并输出专业 Code Review",
            prompt:
              "请查看当前仓库最近的 Open Pull Request，阅读其变更 Diff 并给出结构化的 Code Review 建议。",
          },
          {
            title: "改进 README / 文档",
            desc: "在虚拟暂存区生成 Diff 预览，确认后一键提 PR",
            prompt:
              "请阅读仓库的 README.md 和代码结构，帮我补充或优化 README 文档，先写入虚拟暂存区让我查看 Diff。",
          },
        ]
      : [
          {
            title: "生成可视化 Web 应用（实时预览）",
            desc: "输入应用需求，由 Agent 生成多文件源码并在沙箱中直接交互预览",
            prompt:
              "请帮我生成一个高颜值交互式番茄钟 + 待办事项管理 Web 应用，支持自定义专注时长、任务增删勾选与今日统计，并调用 workspace_publish_app 发布到可视化预览沙箱。",
          },
          {
            title: "设计系统架构",
            desc: "直接开始技术讨论、架构设计与代码生成",
            prompt:
              "帮我设计一个高并发任务队列系统的 TypeScript 核心接口与状态机流转方案。",
          },
        ];

    return (
      <div className="flex flex-1 flex-col items-center justify-center px-6 py-10 overflow-y-auto">
        <div className="w-full max-w-2xl text-center">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-indigo-500 via-violet-500 to-cyan-400 shadow-xl shadow-indigo-500/20">
            <Atom className="h-7 w-7 text-white" />
          </div>
          <h1 className="mt-4 text-xl font-bold tracking-tight text-slate-900 dark:text-white">
            Welcome to My Atoms
          </h1>
          <p className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
            你的 Web 版 AI Agent 开发工作台 · 支持任意 OpenAI 兼容模型与纯 GitHub API 远程协作
          </p>

          {/* Demo Sandbox Ready Banner OR Onboarding checklist OR per-session repo quick action */}
          {isDemo ? (
            <div className="mt-5 inline-flex items-center gap-2 rounded-full border border-cyan-500/35 bg-cyan-500/12 px-4 py-1.5 text-xs text-cyan-800 dark:text-cyan-200">
              <FlaskConical className="h-3.5 w-3.5 text-cyan-400" />
              <span>
                内置 Demo 沙箱已就绪 · 无需 API Key 或 GitHub PAT，点击下方任意场景立即体验
              </span>
            </div>
          ) : !hasModelConfigured || !githubConnected ? (
            <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={onOpenModels}
                className={cn(
                  "flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs transition-colors",
                  hasModelConfigured
                    ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300/90"
                    : "border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-200 hover:bg-amber-500/20"
                )}
              >
                {hasModelConfigured ? (
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5" />
                )}
                1. 配置模型服务
              </button>

              <button
                type="button"
                onClick={onOpenIntegrations}
                className={cn(
                  "flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs transition-colors",
                  githubConnected
                    ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300/90"
                    : "border-cyan-500/40 bg-cyan-500/10 text-cyan-800 dark:text-cyan-200 hover:bg-cyan-500/20"
                )}
              >
                {githubConnected ? (
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                ) : (
                  <GitPullRequest className="h-3.5 w-3.5" />
                )}
                2. 连接 GitHub
              </button>

              <button
                type="button"
                onClick={githubConnected ? onOpenRepoPicker : onOpenIntegrations}
                className={cn(
                  "flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs transition-colors",
                  hasRepo
                    ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300/90"
                    : githubConnected
                    ? "border-indigo-500/40 bg-indigo-500/10 text-indigo-700 dark:text-indigo-200 hover:bg-indigo-500/20"
                    : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-slate-500 hover:text-slate-300"
                )}
              >
                {hasRepo ? (
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                ) : (
                  <FileCode2 className="h-3.5 w-3.5" />
                )}
                3. 绑定仓库
              </button>

              <button
                type="button"
                onClick={onLaunchDemo}
                className="flex items-center gap-1.5 rounded-full border border-cyan-500/35 bg-cyan-500/10 px-3 py-1.5 text-xs text-cyan-800 dark:text-cyan-200 hover:bg-cyan-500/20 transition-colors"
              >
                <FlaskConical className="h-3.5 w-3.5 text-cyan-400" />
                或先免 Key 体验沙箱
              </button>
            </div>
          ) : !hasRepo ? (
            <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={onOpenRepoPicker}
                className="group flex items-center gap-2 rounded-full border border-indigo-500/35 bg-indigo-500/10 px-4 py-1.5 text-xs text-indigo-700 dark:text-indigo-200 hover:border-indigo-400/60 hover:bg-indigo-500/18 transition-all"
              >
                <GitBranch className="h-3.5 w-3.5 text-indigo-400" />
                <span>关联 GitHub 仓库，开启代码阅读与 PR 协作</span>
                <span className="rounded bg-indigo-500/20 px-1.5 py-0.5 font-mono text-[10px] text-indigo-600 dark:text-indigo-300">
                  /repo
                </span>
              </button>
              <button
                type="button"
                onClick={onLaunchDemo}
                className="flex items-center gap-1.5 rounded-full border border-cyan-500/30 bg-cyan-500/10 px-3.5 py-1.5 text-xs text-cyan-800 dark:text-cyan-200 hover:bg-cyan-500/18 transition-all"
              >
                <FlaskConical className="h-3.5 w-3.5 text-cyan-400" />
                <span>打开 Demo 沙箱</span>
              </button>
            </div>
          ) : null}

          {/* Starter Prompt Grid */}
          <div className="mt-7 grid grid-cols-1 gap-2.5 sm:grid-cols-2 text-left">
            {starterPrompts.map((item) => (
              <button
                key={item.title}
                type="button"
                onClick={() => onQuickPrompt(item.prompt)}
                className="group rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3.5 hover:border-indigo-500/50 hover:bg-[var(--bg-hover)] transition-all"
              >
                <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100 group-hover:text-indigo-600 dark:group-hover:text-indigo-200">
                  <TerminalSquare className="h-3.5 w-3.5 text-indigo-400" />
                  {item.title}
                </div>
                <p className="mt-1 text-[11.5px] leading-relaxed text-slate-600 dark:text-slate-400">
                  {item.desc}
                </p>
              </button>
            ))}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="relative flex flex-1 flex-col overflow-hidden">
      <div
        ref={scrollContainerRef}
        onScroll={handleTimelineScroll}
        className="flex-1 overflow-y-auto px-5 py-6"
      >
        <div className="mx-auto max-w-3xl space-y-6">
        {visibleMessages.map((msg, idx) => {
          const isLast = idx === visibleMessages.length - 1;

          if (msg.role === "user") {
            const attached = msg.metadata?.attachedContext || [];
            return (
              <div key={msg.id} className="flex justify-end">
                <div className="max-w-[85%] rounded-2xl rounded-tr-sm border border-indigo-500/30 bg-indigo-600/18 px-4 py-3 text-slate-900 dark:text-slate-100">
                  {attached.length > 0 && (
                    <div className="mb-2 flex flex-wrap gap-1.5">
                      {attached.map((ctx, i) => (
                        <span
                          key={i}
                          className="inline-flex items-center gap-1 rounded-md border border-indigo-400/30 bg-indigo-500/20 px-2 py-0.5 font-mono text-[10.5px] text-indigo-700 dark:text-indigo-200"
                        >
                          {ctx.type === "file" ? "@" : "#"}
                          {ctx.label}
                        </span>
                      ))}
                    </div>
                  )}
                  <div className="flex items-start gap-2.5">
                    <div className="whitespace-pre-wrap text-[13.5px] leading-relaxed">
                      {msg.content}
                    </div>
                    <User className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-300" />
                  </div>
                </div>
              </div>
            );
          }

          const pendingMap = new Map(
            (msg.metadata?.pendingApprovals || []).map((a) => [a.toolCallId, a])
          );

          return (
            <div key={msg.id} className="flex items-start gap-3">
              <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-indigo-500/30 bg-indigo-500/15 text-indigo-600 dark:text-indigo-300">
                <Atom className="h-4 w-4" />
              </div>

              <div className="min-w-0 flex-1">
                {msg.metadata?.trace?.compacted && (
                  <div className="mb-2 inline-flex items-center gap-1.5 rounded-full border border-emerald-500/35 bg-emerald-500/10 px-2.5 py-0.5 text-[10.5px] font-medium text-emerald-700 dark:text-emerald-300">
                    <Sparkles className="h-3 w-3" />
                    <span>
                      上下文已压缩（合并 {msg.metadata.trace.compactedMessageCount || 0} 条早期消息 · 节省约{" "}
                      {(msg.metadata.trace.savedTokensEstimate || 0).toLocaleString()} tokens）
                    </span>
                  </div>
                )}

                {msg.reasoning && (
                  <ReasoningBlock
                    reasoning={msg.reasoning}
                    isStreaming={Boolean(isStreaming && isLast && !msg.content)}
                  />
                )}

                {msg.content && (
                  <div className="rounded-xl">
                    <MarkdownContent content={msg.content} />
                  </div>
                )}

                {!isStreaming &&
                  !msg.content &&
                  msg.reasoning &&
                  !(msg.toolCalls?.length) && (
                    <div className="mt-2 flex items-center justify-between gap-3 rounded-xl border border-amber-500/35 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-800 dark:text-amber-200">
                      <span>
                        {msg.metadata?.finishReason === "length"
                          ? `本次回复因达到 Max Tokens 上限（${msg.metadata.maxTokensConfigured || "默认上限"}），思考过程耗尽了输出额度，正式正文未能生成。`
                          : "模型已完成思考，但未返回正文内容（常见于 Max Tokens 偏小导致思考过程耗尽额度）。"}
                      </span>
                      <button
                        type="button"
                        onClick={onOpenModels}
                        className="shrink-0 rounded-md border border-amber-400/40 bg-amber-500/20 px-2.5 py-1 text-[11px] font-medium text-amber-900 dark:text-amber-100 hover:bg-amber-500/30"
                      >
                        调大 Max Tokens
                      </button>
                    </div>
                  )}

                {!isStreaming &&
                  msg.content &&
                  msg.metadata?.finishReason === "length" && (
                    <div className="mt-2 flex items-center justify-between gap-2 rounded-lg border border-amber-500/30 bg-amber-500/8 px-3 py-1.5 text-[11px] text-amber-800 dark:text-amber-200/90">
                      <span>
                        输出已达到 Max Tokens 上限，内容可能被截断。
                      </span>
                      <button
                        type="button"
                        onClick={onOpenModels}
                        className="underline hover:text-amber-100"
                      >
                        调整模型上限
                      </button>
                    </div>
                  )}

                {msg.toolCalls && msg.toolCalls.length > 0 && (
                  <div className="mt-2.5 space-y-2">
                    {msg.toolCalls.map((tc) => {
                      const resMsg = toolResultByCallId.get(tc.id);
                      const publishedApp =
                        tc.function.name === "workspace_publish_app" &&
                        resMsg &&
                        !resMsg.metadata?.isError
                          ? safeJsonParse<{
                              ok?: boolean;
                              artifactId?: string;
                              version?: number;
                              title?: string;
                              files?: string[];
                              sandbox?: {
                                runtimeMode?: string;
                                containerId?: string;
                                previewUrl?: string;
                              };
                            } | null>(resMsg.content, null)
                          : null;

                      return (
                        <React.Fragment key={tc.id}>
                          <ToolCallCard
                            toolName={tc.function.name}
                            argsJson={tc.function.arguments}
                            resultMsg={resMsg}
                            pending={pendingMap.get(tc.id)}
                          />
                          {publishedApp?.ok && (
                            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-500/35 bg-gradient-to-r from-emerald-500/12 via-[var(--bg-surface)] to-indigo-500/10 p-3.5 shadow-md">
                              <div className="flex min-w-0 items-center gap-3">
                                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-emerald-500/35 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">
                                  <MonitorPlay className="h-4.5 w-4.5" />
                                </div>
                                <div className="min-w-0">
                                  <div className="flex flex-wrap items-center gap-2">
                                    <span className="truncate text-xs font-semibold text-slate-900 dark:text-white">
                                      {publishedApp.title || "已生成可视化 Web 应用"}
                                    </span>
                                    {publishedApp.version && (
                                      <span className="shrink-0 rounded bg-emerald-500/20 px-1.5 py-0.5 font-mono text-[10px] text-emerald-700 dark:text-emerald-300">
                                        v{publishedApp.version}
                                      </span>
                                    )}
                                    {publishedApp.sandbox?.containerId && (
                                      <span className="shrink-0 rounded border border-cyan-500/30 bg-cyan-500/12 px-1.5 py-0.5 font-mono text-[10px] text-cyan-800 dark:text-cyan-300">
                                        {publishedApp.sandbox.runtimeMode === "docker"
                                          ? "Docker"
                                          : "Sandbox"}{" "}
                                        #{publishedApp.sandbox.containerId}
                                      </span>
                                    )}
                                  </div>
                                  {publishedApp.files &&
                                    publishedApp.files.length > 0 && (
                                      <div className="mt-1 flex flex-wrap gap-1">
                                        {publishedApp.files.map((fp) => (
                                          <span
                                            key={fp}
                                            className="rounded border border-[var(--border-subtle)] bg-[var(--bg-inset)] px-1.5 py-0.5 font-mono text-[10px] text-slate-700 dark:text-slate-300"
                                          >
                                            {fp}
                                          </span>
                                        ))}
                                      </div>
                                    )}
                                </div>
                              </div>
                              <div className="flex shrink-0 items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() =>
                                    onOpenAppPreview(publishedApp.artifactId, false)
                                  }
                                  className="flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-500 transition-colors"
                                >
                                  <MonitorPlay className="h-3.5 w-3.5" />
                                  打开预览
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    onOpenAppPreview(publishedApp.artifactId, true)
                                  }
                                  className="flex items-center gap-1 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs text-slate-800 dark:text-slate-200 hover:bg-[var(--bg-hover)] transition-colors"
                                >
                                  <Maximize2 className="h-3.5 w-3.5" />
                                  全屏
                                </button>
                                {publishedApp.artifactId &&
                                  (publishedArtifactIds.has(
                                    publishedApp.artifactId
                                  ) ? (
                                    <button
                                      type="button"
                                      onClick={onOpenGallery}
                                      className="flex items-center gap-1 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/25 transition-colors"
                                    >
                                      <CheckCircle2 className="h-3.5 w-3.5" />
                                      已发布
                                    </button>
                                  ) : (
                                    <button
                                      type="button"
                                      disabled={
                                        publishingArtifactId ===
                                        publishedApp.artifactId
                                      }
                                      onClick={() =>
                                        void onPublishArtifact(
                                          publishedApp.artifactId!
                                        )
                                      }
                                      className="flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-emerald-500 disabled:opacity-50 transition-colors"
                                    >
                                      {publishingArtifactId ===
                                      publishedApp.artifactId ? (
                                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                      ) : (
                                        <Rocket className="h-3.5 w-3.5" />
                                      )}
                                      发布应用
                                    </button>
                                  ))}
                              </div>
                            </div>
                          )}
                        </React.Fragment>
                      );
                    })}
                  </div>
                )}

                {msg.status === "awaiting_approval" &&
                  msg.metadata?.pendingApprovals && (
                    <ApprovalCard
                      messageId={msg.id}
                      approvals={msg.metadata.pendingApprovals}
                      disabled={isStreaming}
                      onResolve={onResolveApproval}
                    />
                  )}

                {msg.status === "error" && msg.metadata?.error && (
                  <div className="mt-2 rounded-lg border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
                    {msg.metadata.error}
                  </div>
                )}

                {isStreaming && isLast && !msg.content && !msg.reasoning && !(msg.toolCalls?.length) && (
                  <div className="flex items-center gap-2 py-1 text-xs text-slate-600 dark:text-slate-400">
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-indigo-400" />
                    <span>My Atoms 正在响应...</span>
                  </div>
                )}

                {!isStreaming &&
                  msg.metadata?.trace &&
                  !msg.metadata.trace.compacted && (
                    <div className="mt-2 flex flex-wrap items-center gap-2.5 font-mono text-[10px] text-slate-500">
                      {msg.metadata.trace.model && (
                        <span>{msg.metadata.trace.model}</span>
                      )}
                      <span>
                        {msg.metadata.trace.durationMs < 1000
                          ? `${msg.metadata.trace.durationMs}ms`
                          : `${(msg.metadata.trace.durationMs / 1000).toFixed(2)}s`}
                      </span>
                      {msg.metadata.trace.firstTokenMs !== undefined && (
                        <span>
                          TTFT{" "}
                          {msg.metadata.trace.firstTokenMs < 1000
                            ? `${msg.metadata.trace.firstTokenMs}ms`
                            : `${(msg.metadata.trace.firstTokenMs / 1000).toFixed(2)}s`}
                        </span>
                      )}
                      {msg.metadata.trace.usage && (
                        <span>
                          {msg.metadata.trace.usage.estimated ? "~" : ""}
                          {msg.metadata.trace.usage.totalTokens.toLocaleString()} tok
                        </span>
                      )}
                    </div>
                  )}
              </div>
            </div>
          );
        })}
        </div>
      </div>

      {showScrollToBottom && (
        <button
          type="button"
          onClick={() => scrollToBottom(true)}
          className="absolute bottom-4 left-1/2 z-20 flex -translate-x-1/2 items-center gap-1.5 rounded-full border border-indigo-500/40 bg-[var(--bg-surface)] px-3.5 py-1.5 text-xs font-medium text-indigo-700 dark:text-indigo-200 shadow-lg backdrop-blur-sm hover:border-indigo-400 hover:bg-[var(--bg-hover)] transition-all"
        >
          <ArrowDown className="h-3.5 w-3.5 text-indigo-400" />
          <span>{isStreaming ? "跟随最新输出" : "回到底部"}</span>
        </button>
      )}
    </div>
  );
}
