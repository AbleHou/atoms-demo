"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  CheckCircle2,
  Cpu,
  GitBranch,
  PanelRightClose,
  PanelRightOpen,
  Send,
  ShieldCheck,
  ShieldOff,
  Slash,
  Square,
  X,
} from "lucide-react";
import type {
  AgentSSEEvent,
  AppArtifactDTO,
  ChatMessageDTO,
  PublicIntegration,
  PublicModelConfig,
  PublishedAppDTO,
  SandboxInstanceDTO,
  SandboxRunDTO,
  SessionSummary,
  StagedChangeDTO,
} from "@/lib/types";
import type { ConnectorDescriptor } from "@/lib/connectors/types";
import {
  SLASH_COMMANDS,
  filterSlashCommands,
  parseSlashCommand,
  type SlashCommandDef,
} from "@/lib/slash-commands";
import { SessionSidebar } from "@/components/sidebar/SessionSidebar";
import { MessageTimeline } from "@/components/chat/MessageTimeline";
import { LivePlanBar } from "@/components/chat/LivePlanBar";
import { AppGalleryView } from "@/components/apps/AppGalleryView";
import {
  WorkspaceInspector,
  type InspectorTab,
} from "@/components/inspector/WorkspaceInspector";
import { ModelConfigModal } from "@/components/settings/ModelConfigModal";
import { IntegrationsModal } from "@/components/settings/IntegrationsModal";
import { RepoBindingModal } from "@/components/inspector/RepoBindingModal";
import { cn } from "@/lib/utils";

export function MyAtomsWorkbench() {
  const [activeNav, setActiveNav] = useState<"workbench" | "apps">("workbench");
  const [publishedApps, setPublishedApps] = useState<PublishedAppDTO[]>([]);
  const [publishingArtifactId, setPublishingArtifactId] = useState<
    string | null
  >(null);
  const [models, setModels] = useState<PublicModelConfig[]>([]);
  const [integrations, setIntegrations] = useState<PublicIntegration[]>([]);
  const [catalog, setCatalog] = useState<ConnectorDescriptor[]>([]);
  const [sessions, setSessions] = useState<SessionSummary[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessageDTO[]>([]);
  const [stagedChanges, setStagedChanges] = useState<StagedChangeDTO[]>([]);
  const [appArtifacts, setAppArtifacts] = useState<AppArtifactDTO[]>([]);
  const [selectedArtifactId, setSelectedArtifactId] = useState<string | null>(
    null
  );
  const [sandboxInstance, setSandboxInstance] =
    useState<SandboxInstanceDTO | null>(null);
  const [sandboxRuns, setSandboxRuns] = useState<SandboxRunDTO[]>([]);
  const [sandboxBusy, setSandboxBusy] = useState(false);
  const [previewFullscreen, setPreviewFullscreen] = useState(false);

  const [input, setInput] = useState("");
  const [attachedContext, setAttachedContext] = useState<
    Array<{ type: "file" | "issue" | "pr"; label: string; ref: string }>
  >([]);
  const [isStreaming, setIsStreaming] = useState(false);
  const [compacting, setCompacting] = useState(false);
  const [streamError, setStreamError] = useState<string | null>(null);
  const [commandNotice, setCommandNotice] = useState<string | null>(null);
  const [showSlashHelp, setShowSlashHelp] = useState(false);
  const [slashSelectedIndex, setSlashSelectedIndex] = useState(0);
  const noticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [inspectorOpen, setInspectorOpen] = useState(true);
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>("files");

  const [modelsModalOpen, setModelsModalOpen] = useState(false);
  const [integrationsModalOpen, setIntegrationsModalOpen] = useState(false);
  const [repoModalOpen, setRepoModalOpen] = useState(false);

  const abortRef = useRef<AbortController | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const slashItemRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const activeSession =
    sessions.find((s) => s.id === activeSessionId) || null;
  const githubIntegration =
    integrations.find((i) => i.provider === "github") || null;
  const githubConnected = githubIntegration?.status === "connected";

  const publishedArtifactIds = useMemo(
    () =>
      new Set(
        publishedApps
          .map((a) => a.artifactId)
          .filter((id): id is string => Boolean(id))
      ),
    [publishedApps]
  );

  const slashSuggestions = useMemo(() => filterSlashCommands(input), [input]);

  useEffect(() => {
    setSlashSelectedIndex(0);
  }, [input]);

  useEffect(() => {
    if (slashSuggestions.length === 0) return;
    slashItemRefs.current[slashSelectedIndex]?.scrollIntoView({
      block: "nearest",
    });
  }, [slashSelectedIndex, slashSuggestions.length]);

  const showNotice = useCallback((msg: string) => {
    setCommandNotice(msg);
    if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
    noticeTimerRef.current = setTimeout(() => {
      setCommandNotice(null);
    }, 3500);
  }, []);

  const loadModels = useCallback(async () => {
    const res = await fetch("/api/models");
    if (res.ok) {
      const data = await res.json();
      setModels(data.models || []);
    }
  }, []);

  const loadIntegrations = useCallback(async () => {
    const res = await fetch("/api/integrations");
    if (res.ok) {
      const data = await res.json();
      setIntegrations(data.integrations || []);
      setCatalog(data.catalog || []);
    }
  }, []);

  const loadPublishedApps = useCallback(async () => {
    const res = await fetch("/api/apps");
    if (res.ok) {
      const data = await res.json();
      setPublishedApps(data.apps || []);
    }
  }, []);

  const loadSessionDetail = useCallback(async (id: string) => {
    const res = await fetch(`/api/sessions/${id}`);
    if (!res.ok) return;
    const data = await res.json();
    setMessages(data.messages || []);
    setStagedChanges(data.stagedChanges || []);
    const arts: AppArtifactDTO[] = data.appArtifacts || [];
    setAppArtifacts(arts);
    const sbx: SandboxInstanceDTO | null = data.sandboxInstance || null;
    setSandboxInstance(sbx);
    setSandboxRuns(data.sandboxRuns || []);
    setSelectedArtifactId(
      sbx?.activeArtifactId ||
        (arts.length > 0 ? arts[arts.length - 1].id : null)
    );
    if (data.session) {
      setSessions((prev) =>
        prev.map((s) => (s.id === id ? data.session : s))
      );
    }
  }, []);

  const loadSessions = useCallback(async () => {
    const res = await fetch("/api/sessions");
    if (!res.ok) return [];
    const data = await res.json();
    const list: SessionSummary[] = data.sessions || [];
    setSessions(list);
    return list;
  }, []);

  // Initial bootstrap
  useEffect(() => {
    (async () => {
      const [, , , list] = await Promise.all([
        loadModels(),
        loadIntegrations(),
        loadPublishedApps(),
        loadSessions(),
      ]);
      if (list.length > 0) {
        setActiveSessionId(list[0].id);
        await loadSessionDetail(list[0].id);
      } else {
        // Create initial default session automatically
        const res = await fetch("/api/sessions", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ title: "New Session" }),
        });
        if (res.ok) {
          const data = await res.json();
          setSessions([data.session]);
          setActiveSessionId(data.session.id);
          setMessages([]);
          setStagedChanges([]);
        }
      }
    })();
  }, [loadModels, loadIntegrations, loadPublishedApps, loadSessions, loadSessionDetail]);

  async function handleSelectSession(id: string) {
    if (isStreaming) {
      abortRef.current?.abort();
    }
    setActiveNav("workbench");
    setActiveSessionId(id);
    setStreamError(null);
    await loadSessionDetail(id);
  }

  async function handleCreateSession(customTitle?: string) {
    if (isStreaming) {
      abortRef.current?.abort();
    }
    const resolvedTitle =
      typeof customTitle === "string" && customTitle.trim()
        ? customTitle.trim()
        : "New Session";
    const res = await fetch("/api/sessions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title: resolvedTitle,
        repoOwner: null,
        repoName: null,
        baseBranch: null,
      }),
    });
    if (res.ok) {
      const data = await res.json();
      setSessions((prev) => [data.session, ...prev]);
      setActiveNav("workbench");
      setActiveSessionId(data.session.id);
      setMessages([]);
      setStagedChanges([]);
      setAppArtifacts([]);
      setSelectedArtifactId(null);
      setSandboxInstance(null);
      setSandboxRuns([]);
      setStreamError(null);
    }
  }

  async function handleLaunchDemo() {
    if (isStreaming) {
      abortRef.current?.abort();
    }
    const res = await fetch("/api/demo/launch", { method: "POST" });
    if (res.ok) {
      const data = await res.json();
      setSessions((prev) => [data.session, ...prev]);
      setActiveNav("workbench");
      setActiveSessionId(data.session.id);
      setMessages([]);
      setStagedChanges([]);
      setAppArtifacts([]);
      setSelectedArtifactId(null);
      setSandboxInstance(null);
      setSandboxRuns([]);
      setStreamError(null);
      setInspectorOpen(true);
      setInspectorTab("files");
      showNotice("已启动内置 Demo 沙箱（免配 Key，可直接体验完整 Agent 研发闭环）");
    }
  }

  async function handlePublishArtifact(artifactId: string) {
    setPublishingArtifactId(artifactId);
    setStreamError(null);
    try {
      const res = await fetch("/api/apps", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ artifactId }),
      });
      const data = await res.json();
      if (!res.ok) {
        setStreamError(data.error || "发布应用失败");
        return;
      }
      await loadPublishedApps();
      showNotice(
        `已发布「${data.app?.title || "应用"}」至左上角「应用展示」，支持在线体验与独立链接分享`
      );
    } catch (err) {
      setStreamError(err instanceof Error ? err.message : "发布请求失败");
    } finally {
      setPublishingArtifactId(null);
    }
  }

  async function handleDeletePublishedApp(id: string) {
    const res = await fetch(`/api/apps/${id}`, { method: "DELETE" });
    if (res.ok) {
      setPublishedApps((prev) => prev.filter((a) => a.id !== id));
      showNotice("已从「应用展示」中下架该应用");
    }
  }

  async function handleSandboxAction(
    action: "restart" | "stop" | "simulate_fault_recovery" | "rollback",
    artifactId?: string
  ) {
    if (!activeSessionId || sandboxBusy) return;
    setSandboxBusy(true);
    setStreamError(null);
    try {
      const res = await fetch(`/api/sessions/${activeSessionId}/sandbox`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, artifactId }),
      });
      const data = await res.json();
      if (!res.ok) {
        setStreamError(data.error || "沙箱操作失败");
        return;
      }
      if (data.instance !== undefined) setSandboxInstance(data.instance);
      if (Array.isArray(data.runs)) setSandboxRuns(data.runs);
      if (Array.isArray(data.messages)) setMessages(data.messages);

      if (action === "rollback" && data.rolledBackTo) {
        setSelectedArtifactId(data.rolledBackTo.id);
        showNotice(
          `已将后端沙箱回退至 v${data.rolledBackTo.version} 并重启服务，可直接发送指令继续迭代`
        );
      } else if (action === "simulate_fault_recovery") {
        showNotice(
          `故障恢复演练完成：已销毁旧实例并自动从快照重建至新实例 #${
            data.instance?.containerId || "new"
          }（累计恢复 ${data.instance?.recoveryCount || 1} 次）`
        );
      } else if (action === "restart") {
        showNotice("后端沙箱实例已重启并恢复服务");
      } else {
        showNotice("后端沙箱实例已停止");
      }
    } catch (err) {
      setStreamError(err instanceof Error ? err.message : "沙箱请求失败");
    } finally {
      setSandboxBusy(false);
    }
  }

  async function patchActiveSession(
    id: string,
    patch: Record<string, unknown>
  ) {
    const res = await fetch(`/api/sessions/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(patch),
    });
    if (res.ok) {
      const data = await res.json();
      setSessions((prev) =>
        prev
          .map((s) => (s.id === id ? data.session : s))
          .sort((a, b) =>
            a.pinned !== b.pinned
              ? Number(b.pinned) - Number(a.pinned)
              : b.updatedAt - a.updatedAt
          )
      );
    }
  }

  async function handleDeleteSession(id: string) {
    const res = await fetch(`/api/sessions/${id}`, { method: "DELETE" });
    if (!res.ok) return;
    const nextList = sessions.filter((s) => s.id !== id);
    setSessions(nextList);
    if (activeSessionId === id) {
      if (nextList.length > 0) {
        setActiveSessionId(nextList[0].id);
        await loadSessionDetail(nextList[0].id);
      } else {
        setActiveSessionId(null);
        setMessages([]);
        setStagedChanges([]);
        await handleCreateSession();
      }
    }
  }

  async function consumeSSEStream(response: Response, sessionId: string) {
    if (!response.body) return;
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      const chunks = buffer.split("\n\n");
      buffer = chunks.pop() || "";

      for (const chunk of chunks) {
        const line = chunk
          .split("\n")
          .find((l) => l.startsWith("data: "));
        if (!line) continue;
        const jsonStr = line.slice("data: ".length);
        let event: AgentSSEEvent;
        try {
          event = JSON.parse(jsonStr);
        } catch {
          continue;
        }

        if (event.type === "session_updated") {
          setSessions((prev) =>
            prev.map((s) =>
              s.id === sessionId ? { ...s, ...event.session } : s
            )
          );
        } else if (event.type === "assistant_start") {
          setMessages((prev) => [
            ...prev,
            {
              id: event.messageId,
              sessionId,
              role: "assistant",
              content: "",
              reasoning: "",
              toolCalls: null,
              toolCallId: null,
              toolName: null,
              status: "streaming",
              metadata: {},
              createdAt: Date.now(),
            },
          ]);
        } else if (event.type === "reasoning_delta") {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === event.messageId
                ? { ...m, reasoning: m.reasoning + event.delta }
                : m
            )
          );
        } else if (event.type === "text_delta") {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === event.messageId
                ? { ...m, content: m.content + event.delta }
                : m
            )
          );
        } else if (event.type === "tool_call_start") {
          setMessages((prev) =>
            prev.map((m) => {
              if (m.id !== event.messageId) return m;
              const existing = m.toolCalls || [];
              if (existing.some((tc) => tc.id === event.toolCallId)) return m;
              return {
                ...m,
                toolCalls: [
                  ...existing,
                  {
                    id: event.toolCallId,
                    type: "function",
                    function: {
                      name: event.toolName,
                      arguments: JSON.stringify(event.arguments),
                    },
                  },
                ],
              };
            })
          );
        } else if (event.type === "tool_call_result") {
          setMessages((prev) => [
            ...prev,
            {
              id: `tool_${event.toolCallId}_${Date.now()}`,
              sessionId,
              role: "tool",
              content: event.result,
              reasoning: "",
              toolCalls: null,
              toolCallId: event.toolCallId,
              toolName: event.toolName,
              status: event.isError ? "error" : "completed",
              metadata: { isError: event.isError, trace: event.trace },
              createdAt: Date.now(),
            },
          ]);
        } else if (event.type === "message_trace") {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === event.messageId
                ? {
                    ...m,
                    metadata: { ...m.metadata, trace: event.trace },
                  }
                : m
            )
          );
        } else if (event.type === "approval_required") {
          setMessages((prev) =>
            prev.map((m) => {
              if (m.id !== event.messageId) return m;
              const existingCalls = m.toolCalls || [];
              const mergedCalls = [...existingCalls];
              for (const app of event.approvals) {
                if (!mergedCalls.some((tc) => tc.id === app.toolCallId)) {
                  mergedCalls.push({
                    id: app.toolCallId,
                    type: "function",
                    function: {
                      name: app.toolName,
                      arguments: JSON.stringify(app.arguments),
                    },
                  });
                }
              }
              return {
                ...m,
                status: "awaiting_approval",
                toolCalls: mergedCalls,
                metadata: {
                  ...m.metadata,
                  pendingApprovals: event.approvals,
                },
              };
            })
          );
        } else if (event.type === "staged_changes_updated") {
          setStagedChanges(event.changes);
        } else if (event.type === "plan_updated") {
          setSessions((prev) =>
            prev.map((s) =>
              s.id === sessionId ? { ...s, plan: event.plan } : s
            )
          );
        } else if (event.type === "app_artifact_created") {
          setAppArtifacts((prev) => {
            if (prev.some((a) => a.id === event.artifact.id)) return prev;
            return [...prev, event.artifact];
          });
          setSelectedArtifactId(event.artifact.id);
        } else if (event.type === "sandbox_updated") {
          if (event.instance) setSandboxInstance(event.instance);
          if (event.latestRun) {
            setSandboxRuns((prev) => {
              if (prev.some((r) => r.id === event.latestRun!.id)) return prev;
              return [event.latestRun!, ...prev];
            });
          }
        } else if (event.type === "error") {
          setStreamError(event.message);
        }
      }
    }
  }

  async function handleCompactSession() {
    if (!activeSessionId || isStreaming || compacting) return;
    setCompacting(true);
    setStreamError(null);
    try {
      const res = await fetch(`/api/sessions/${activeSessionId}/compact`, {
        method: "POST",
      });
      const data = await res.json();
      if (!res.ok) {
        setStreamError(data.error || "上下文压缩失败");
        return;
      }
      setMessages(data.messages || []);
      showNotice(
        `已压缩 ${data.compactedCount} 条早期消息，约释放 ${(
          data.savedTokensEstimate || 0
        ).toLocaleString()} tokens`
      );
    } catch (err) {
      setStreamError(
        err instanceof Error ? err.message : "上下文压缩请求失败"
      );
    } finally {
      setCompacting(false);
    }
  }

  async function executeSlashCommand(rawInput: string): Promise<boolean> {
    const parsed = parseSlashCommand(rawInput);
    if (!parsed) return false;

    const { name, args } = parsed;
    setInput("");
    setStreamError(null);
    if (name !== "help") {
      setShowSlashHelp(false);
    }

    switch (name) {
      case "clear": {
        if (!activeSessionId) return true;
        if (isStreaming) abortRef.current?.abort();
        const res = await fetch(`/api/sessions/${activeSessionId}/messages`, {
          method: "DELETE",
        });
        if (res.ok) {
          setMessages([]);
          setAttachedContext([]);
          setSessions((prev) =>
            prev.map((s) =>
              s.id === activeSessionId ? { ...s, plan: [] } : s
            )
          );
          showNotice("已清空当前会话对话记录");
        } else {
          setStreamError("清空会话失败，请稍后重试");
        }
        return true;
      }

      case "compact": {
        await handleCompactSession();
        return true;
      }

      case "new": {
        await handleCreateSession(args || undefined);
        showNotice(args ? `已新建会话「${args}」` : "已新建空白会话");
        return true;
      }

      case "mode": {
        if (!activeSession) return true;
        const normalized = args.toLowerCase();
        const nextMode: "ask" | "agent" =
          normalized === "ask"
            ? "ask"
            : normalized === "agent"
            ? "agent"
            : activeSession.mode === "agent"
            ? "ask"
            : "agent";
        await patchActiveSession(activeSession.id, { mode: nextMode });
        showNotice(
          nextMode === "ask"
            ? "已切换为 Ask 只读分析模式"
            : "已切换为 Agent 协作模式"
        );
        return true;
      }

      case "repo": {
        if (githubConnected) {
          setRepoModalOpen(true);
        } else {
          setIntegrationsModalOpen(true);
          showNotice("请先配置 GitHub 连接后再绑定仓库");
        }
        return true;
      }

      case "model": {
        setModelsModalOpen(true);
        return true;
      }

      case "files": {
        setInspectorOpen(true);
        setInspectorTab("files");
        showNotice("已打开远程仓库文件浏览器");
        return true;
      }

      case "changes": {
        setInspectorOpen(true);
        setInspectorTab("changes");
        showNotice("已打开虚拟暂存区 Diff 面板");
        return true;
      }

      case "issues": {
        setInspectorOpen(true);
        setInspectorTab("issues");
        showNotice("已打开 Issues / PRs 面板");
        return true;
      }

      case "trace": {
        setInspectorOpen(true);
        setInspectorTab("trace");
        showNotice("已打开 Agent 可观测性 Trace 面板");
        return true;
      }

      case "preview": {
        setInspectorOpen(true);
        setInspectorTab("preview");
        showNotice("已打开可视化 Web 应用预览沙箱");
        return true;
      }

      case "apps": {
        setActiveNav("apps");
        return true;
      }

      case "review": {
        if (!activeSession?.repoOwner || !activeSession?.repoName) {
          showNotice("请先绑定 GitHub 仓库后再使用 /review");
          if (githubConnected) setRepoModalOpen(true);
          else setIntegrationsModalOpen(true);
          return true;
        }
        const prNum = args.replace(/^#/, "").trim();
        if (prNum && /^\d+$/.test(prNum)) {
          await sendChatPrompt(
            `请使用工具读取 PR #${prNum} 的 Diff 变更与讨论内容，进行详细 Code Review，指出潜在 Bug、架构或性能问题及改进建议。`
          );
        } else if (stagedChanges.length > 0) {
          await sendChatPrompt(
            `请审查当前会话虚拟暂存区中的 ${stagedChanges.length} 个文件改动，检查潜在边界问题、代码风格与逻辑正确性，并给出改进建议。`
          );
        } else {
          await sendChatPrompt(
            "请查看当前仓库最近的 Open Pull Request，读取最新一个 PR 的 Diff 并给出结构化的 Code Review 建议。"
          );
        }
        return true;
      }

      case "demo": {
        await handleLaunchDemo();
        return true;
      }

      case "help": {
        setShowSlashHelp((prev) => !prev);
        return true;
      }

      default: {
        setStreamError(`未知斜杠指令 "/${name}"，输入 /help 查看全部可用指令。`);
        return true;
      }
    }
  }

  function handleSelectSlashSuggestion(cmd: SlashCommandDef, mode: "run" | "complete") {
    if (mode === "complete") {
      setInput(`/${cmd.name}${cmd.acceptsArgs ? " " : ""}`);
      textareaRef.current?.focus();
      return;
    }
    void executeSlashCommand(`/${cmd.name}`);
  }

  async function sendMessage(overrideText?: string) {
    const content = (overrideText ?? input).trim();
    if (!content || !activeSessionId || isStreaming) return;

    if (content.startsWith("/")) {
      await executeSlashCommand(content);
      return;
    }

    await sendChatPrompt(content);
  }

  async function sendChatPrompt(content: string) {
    if (!content || !activeSessionId || isStreaming) return;

    const sessionId = activeSessionId;
    const isFirstMessage = messages.length === 0;
    const ctxPayload = [...attachedContext];
    setInput("");
    setAttachedContext([]);
    setStreamError(null);
    setShowSlashHelp(false);
    setIsStreaming(true);

    // On first turn of a session, proactively open Trace tab so users immediately see live execution telemetry
    if (isFirstMessage) {
      setInspectorOpen(true);
      setInspectorTab("trace");
    }

    // Optimistic user message
    setMessages((prev) => [
      ...prev,
      {
        id: `temp_user_${Date.now()}`,
        sessionId,
        role: "user",
        content,
        reasoning: "",
        toolCalls: null,
        toolCallId: null,
        toolName: null,
        status: "completed",
        metadata: ctxPayload.length ? { attachedContext: ctxPayload } : {},
        createdAt: Date.now(),
      },
    ]);

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const res = await fetch(`/api/sessions/${sessionId}/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          content,
          attachedContext: ctxPayload.length ? ctxPayload : undefined,
        }),
        signal: controller.signal,
      });

      if (!res.ok) {
        const err = await res.json().catch(() => ({ error: "发送失败" }));
        setStreamError(err.error || "发送失败");
        return;
      }

      await consumeSSEStream(res, sessionId);
    } catch (err) {
      if ((err as Error).name !== "AbortError") {
        setStreamError(
          err instanceof Error ? err.message : "流式连接中断"
        );
      }
    } finally {
      abortRef.current = null;
      setIsStreaming(false);
      await loadSessionDetail(sessionId);
    }
  }

  async function handleResolveApproval(
    messageId: string,
    decisions: Array<{
      toolCallId: string;
      approved: boolean;
      reason?: string;
    }>
  ) {
    if (!activeSessionId || isStreaming) return;
    const sessionId = activeSessionId;
    setStreamError(null);
    setIsStreaming(true);

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const res = await fetch(`/api/sessions/${sessionId}/approve`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messageId, decisions }),
        signal: controller.signal,
      });

      if (!res.ok) {
        const err = await res.json().catch(() => ({ error: "审批请求失败" }));
        setStreamError(err.error || "审批请求失败");
        return;
      }

      await consumeSSEStream(res, sessionId);
    } catch (err) {
      if ((err as Error).name !== "AbortError") {
        setStreamError(err instanceof Error ? err.message : "审批恢复失败");
      }
    } finally {
      abortRef.current = null;
      setIsStreaming(false);
      await loadSessionDetail(sessionId);
    }
  }

  async function handleDiscardChange(changeId: string) {
    if (!activeSessionId) return;
    const res = await fetch(
      `/api/sessions/${activeSessionId}/changes?changeId=${encodeURIComponent(
        changeId
      )}`,
      { method: "DELETE" }
    );
    if (res.ok) {
      const data = await res.json();
      setStagedChanges(data.changes || []);
      setSessions((prev) =>
        prev.map((s) =>
          s.id === activeSessionId
            ? { ...s, stagedCount: (data.changes || []).length }
            : s
        )
      );
    }
  }

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-[var(--bg-canvas)]">
      {/* Left Sidebar */}
      <SessionSidebar
        activeNav={activeNav}
        onChangeNav={setActiveNav}
        publishedAppsCount={publishedApps.length}
        sessions={sessions}
        activeSessionId={activeSessionId}
        models={models}
        githubIntegration={githubIntegration}
        onSelectSession={handleSelectSession}
        onCreateSession={() => void handleCreateSession()}
        onLaunchDemo={() => void handleLaunchDemo()}
        onRenameSession={(id, title) => patchActiveSession(id, { title })}
        onTogglePinSession={(id, pinned) => patchActiveSession(id, { pinned })}
        onDeleteSession={handleDeleteSession}
        onOpenModels={() => setModelsModalOpen(true)}
        onOpenIntegrations={() => setIntegrationsModalOpen(true)}
      />

      {activeNav === "apps" ? (
        <AppGalleryView
          apps={publishedApps}
          onDeleteApp={handleDeletePublishedApp}
          onJumpToSession={(sid) => void handleSelectSession(sid)}
          onGoToWorkbench={() => setActiveNav("workbench")}
          onLaunchDemo={() => void handleLaunchDemo()}
        />
      ) : (
        <>
          {/* Center Main Agent Stage */}
          <main className="flex min-w-0 flex-1 flex-col bg-[var(--bg-canvas)]">
        {/* Top Context Bar */}
        <header className="flex h-13 shrink-0 items-center justify-between gap-3 border-b border-[var(--border-subtle)] bg-[var(--bg-panel)] px-4">
          <div className="flex min-w-0 items-center gap-2.5">
            {/* GitHub Repo Binding Pill */}
            <button
              type="button"
              onClick={() =>
                githubConnected
                  ? setRepoModalOpen(true)
                  : setIntegrationsModalOpen(true)
              }
              className={cn(
                "flex max-w-[260px] items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs transition-colors",
                activeSession?.repoOwner && activeSession?.repoName
                  ? "border-indigo-500/35 bg-indigo-500/10 text-indigo-700 dark:text-indigo-200 hover:bg-indigo-500/18"
                  : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-slate-700 dark:text-slate-300 hover:border-indigo-500/40"
              )}
            >
              <GitBranch className="h-3.5 w-3.5 shrink-0 text-indigo-400" />
              {activeSession?.repoOwner && activeSession?.repoName ? (
                <span className="truncate font-mono text-[11.5px]">
                  {activeSession.repoOwner}/{activeSession.repoName}
                  <span className="ml-1 text-indigo-400/80">
                    @{activeSession.workingBranch || activeSession.baseBranch || "main"}
                  </span>
                </span>
              ) : (
                <span>
                  {githubConnected ? "绑定 GitHub 仓库" : "连接 GitHub"}
                </span>
              )}
            </button>

            {/* Mode Switcher: Ask vs Agent */}
            {activeSession && (
              <div className="flex items-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-0.5 text-[11px]">
                <button
                  type="button"
                  onClick={() =>
                    patchActiveSession(activeSession.id, { mode: "ask" })
                  }
                  className={cn(
                    "rounded-md px-2.5 py-1 font-medium transition-colors",
                    activeSession.mode === "ask"
                      ? "bg-[var(--bg-elevated)] text-slate-900 dark:text-white"
                      : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200"
                  )}
                >
                  Ask 只读
                </button>
                <button
                  type="button"
                  onClick={() =>
                    patchActiveSession(activeSession.id, { mode: "agent" })
                  }
                  className={cn(
                    "rounded-md px-2.5 py-1 font-medium transition-colors",
                    activeSession.mode === "agent"
                      ? "bg-indigo-600 text-white"
                      : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200"
                  )}
                >
                  Agent 协作
                </button>
              </div>
            )}

            {/* HITL Auto-approve toggle */}
            {activeSession && activeSession.mode === "agent" && (
              <button
                type="button"
                onClick={() =>
                  patchActiveSession(activeSession.id, {
                    autoApproveWrites: !activeSession.autoApproveWrites,
                  })
                }
                title="控制提交 Commit / 创建 PR / 发表评论是否需要人工审批"
                className={cn(
                  "hidden xl:flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] transition-colors",
                  activeSession.autoApproveWrites
                    ? "border-amber-500/40 bg-amber-500/12 text-amber-800 dark:text-amber-200"
                    : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200"
                )}
              >
                {activeSession.autoApproveWrites ? (
                  <>
                    <ShieldOff className="h-3.5 w-3.5 text-amber-400" />
                    自动批准写入
                  </>
                ) : (
                  <>
                    <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
                    写入需审批
                  </>
                )}
              </button>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {/* Session Model Selector */}
            {activeSession && (activeSession.isDemo || models.length > 0) ? (
              <div className="flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1">
                <Cpu className="h-3.5 w-3.5 text-indigo-400" />
                <select
                  value={
                    activeSession.isDemo
                      ? activeSession.modelConfigId || ""
                      : activeSession.modelConfigId || models[0]?.id || ""
                  }
                  onChange={(e) =>
                    patchActiveSession(activeSession.id, {
                      modelConfigId: e.target.value || null,
                    })
                  }
                  className="max-w-[185px] bg-transparent text-xs text-slate-800 dark:text-slate-200 outline-none"
                >
                  {activeSession.isDemo && (
                    <option value="" className="bg-[var(--bg-panel)]">
                      Demo 沙箱引擎 (免 Key)
                    </option>
                  )}
                  {models.map((m) => (
                    <option key={m.id} value={m.id} className="bg-[var(--bg-panel)]">
                      {m.name}
                    </option>
                  ))}
                </select>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setModelsModalOpen(true)}
                className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-2.5 py-1.5 text-xs text-amber-800 dark:text-amber-200 hover:bg-amber-500/20"
              >
                配置模型
              </button>
            )}

            <button
              type="button"
              onClick={() => setInspectorOpen((v) => !v)}
              title={inspectorOpen ? "隐藏右侧检查器" : "展开右侧检查器"}
              className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1.5 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white transition-colors"
            >
              {inspectorOpen ? (
                <PanelRightClose className="h-4 w-4" />
              ) : (
                <PanelRightOpen className="h-4 w-4" />
              )}
            </button>
          </div>
        </header>

        {/* Pinned Live Task Plan Bar */}
        <LivePlanBar plan={activeSession?.plan || []} />

        {/* Conversation Timeline */}
        <MessageTimeline
          session={activeSession}
          messages={messages}
          isStreaming={isStreaming}
          hasModelConfigured={models.length > 0}
          githubConnected={githubConnected}
          onQuickPrompt={(prompt) => sendMessage(prompt)}
          onOpenModels={() => setModelsModalOpen(true)}
          onOpenIntegrations={() => setIntegrationsModalOpen(true)}
          onOpenRepoPicker={() => setRepoModalOpen(true)}
          onLaunchDemo={() => void handleLaunchDemo()}
          onOpenAppPreview={(artifactId, fullscreen = false) => {
            if (artifactId) setSelectedArtifactId(artifactId);
            setInspectorOpen(true);
            setInspectorTab("preview");
            if (fullscreen) setPreviewFullscreen(true);
          }}
          publishedArtifactIds={publishedArtifactIds}
          publishingArtifactId={publishingArtifactId}
          onPublishArtifact={handlePublishArtifact}
          onOpenGallery={() => setActiveNav("apps")}
          onResolveApproval={handleResolveApproval}
        />

        {/* Command Notice Toast */}
        {commandNotice && (
          <div className="mx-auto mb-2 flex w-full max-w-3xl items-center justify-between gap-2 rounded-lg border border-indigo-500/35 bg-indigo-500/12 px-3.5 py-2 text-xs text-indigo-700 dark:text-indigo-200">
            <span className="flex items-center gap-1.5">
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-indigo-400" />
              {commandNotice}
            </span>
            <button
              type="button"
              onClick={() => setCommandNotice(null)}
              className="rounded p-0.5 hover:bg-indigo-500/20"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {/* Slash Help Cheatsheet Card */}
        {showSlashHelp && (
          <div className="mx-auto mb-2 w-full max-w-3xl rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] p-3.5 shadow-xl">
            <div className="mb-2 flex items-center justify-between">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100">
                <Slash className="h-3.5 w-3.5 text-indigo-400" />
                可用斜杠指令
              </div>
              <button
                type="button"
                onClick={() => setShowSlashHelp(false)}
                className="rounded p-0.5 text-slate-600 dark:text-slate-400 hover:bg-[var(--bg-hover)] hover:text-slate-900 dark:hover:text-slate-100"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
              {SLASH_COMMANDS.map((cmd) => (
                <button
                  key={cmd.name}
                  type="button"
                  onClick={() =>
                    handleSelectSlashSuggestion(
                      cmd,
                      cmd.acceptsArgs ? "complete" : "run"
                    )
                  }
                  className="flex items-start justify-between gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-inset)] px-2.5 py-2 text-left hover:border-indigo-500/45 hover:bg-[var(--bg-hover)] transition-colors"
                >
                  <div className="min-w-0">
                    <div className="font-mono text-[11.5px] font-semibold text-indigo-600 dark:text-indigo-300">
                      {cmd.usage}
                    </div>
                    <div className="mt-0.5 text-[11px] text-slate-600 dark:text-slate-400">
                      {cmd.description}
                    </div>
                  </div>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Error Banner */}
        {streamError && (
          <div className="mx-auto mb-2 flex w-full max-w-3xl items-center justify-between gap-2 rounded-lg border border-rose-500/40 bg-rose-500/12 px-3.5 py-2 text-xs text-rose-800 dark:text-rose-200">
            <span className="break-all">{streamError}</span>
            <button
              type="button"
              onClick={() => setStreamError(null)}
              className="rounded p-0.5 hover:bg-rose-500/20"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {/* Composer Dock */}
        <div className="border-t border-[var(--border-subtle)] bg-[var(--bg-inset)] px-5 py-3.5">
          <div className="relative mx-auto max-w-3xl">
            {/* Slash Command Autocomplete Popover */}
            {slashSuggestions.length > 0 && !isStreaming && (
              <div className="absolute bottom-full left-0 right-0 z-30 mb-2 overflow-hidden rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] shadow-2xl">
                <div className="flex items-center justify-between border-b border-[var(--border-subtle)] bg-[var(--bg-inset)] px-3 py-1.5 text-[10.5px] text-slate-600 dark:text-slate-400">
                  <span className="font-medium text-slate-700 dark:text-slate-300">斜杠指令</span>
                  <span className="font-mono text-[10px] text-slate-500">
                    ↑↓ 选择 · Enter 执行 · Tab 补全 · Esc 关闭
                  </span>
                </div>
                <div className="max-h-64 overflow-y-auto p-1.5 space-y-0.5">
                  {slashSuggestions.map((cmd, idx) => {
                    const active = idx === slashSelectedIndex;
                    return (
                      <button
                        key={cmd.name}
                        ref={(el) => {
                          slashItemRefs.current[idx] = el;
                        }}
                        type="button"
                        onMouseEnter={() => setSlashSelectedIndex(idx)}
                        onMouseDown={(e) => {
                          e.preventDefault();
                          handleSelectSlashSuggestion(cmd, "run");
                        }}
                        className={cn(
                          "flex w-full items-center justify-between gap-3 rounded-lg px-2.5 py-2 text-left transition-colors",
                          active
                            ? "bg-indigo-600/18 text-indigo-900 dark:text-white"
                            : "text-slate-700 dark:text-slate-300 hover:bg-[var(--bg-hover)]"
                        )}
                      >
                        <div className="flex min-w-0 items-center gap-2.5">
                          <span className="shrink-0 rounded bg-[var(--bg-elevated)] px-1.5 py-0.5 font-mono text-[11px] font-semibold text-indigo-600 dark:text-indigo-300 border border-indigo-500/25">
                            {cmd.usage}
                          </span>
                          <span className="truncate text-xs text-slate-700 dark:text-slate-300">
                            {cmd.description}
                          </span>
                        </div>
                        <span className="shrink-0 rounded bg-[var(--bg-surface)] px-1.5 py-0.5 text-[10px] text-slate-500 uppercase">
                          {cmd.category}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {attachedContext.length > 0 && (
              <div className="mb-2 flex flex-wrap gap-1.5">
                {attachedContext.map((ctx, i) => (
                  <span
                    key={`${ctx.type}-${ctx.ref}-${i}`}
                    className="inline-flex items-center gap-1.5 rounded-md border border-indigo-500/35 bg-indigo-500/15 px-2 py-0.5 font-mono text-[11px] text-indigo-700 dark:text-indigo-200"
                  >
                    {ctx.type === "file" ? "@" : "#"}
                    {ctx.label}
                    <button
                      type="button"
                      onClick={() =>
                        setAttachedContext((prev) =>
                          prev.filter((_, idx) => idx !== i)
                        )
                      }
                      className="hover:text-slate-900 dark:hover:text-white"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </span>
                ))}
              </div>
            )}

            <div className="relative flex items-end gap-2 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2.5 focus-within:border-indigo-500/70 transition-colors">
              <button
                type="button"
                title="查看或输入斜杠指令 (/)"
                onClick={() => {
                  if (input.startsWith("/")) {
                    setInput("");
                  } else {
                    setInput("/");
                    textareaRef.current?.focus();
                  }
                }}
                className={cn(
                  "flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border text-xs transition-colors",
                  input.startsWith("/")
                    ? "border-indigo-500/50 bg-indigo-500/20 text-indigo-600 dark:text-indigo-300"
                    : "border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-slate-600 dark:text-slate-400 hover:border-indigo-500/40 hover:text-indigo-300"
                )}
              >
                <Slash className="h-3.5 w-3.5" />
              </button>

              <textarea
                ref={textareaRef}
                rows={2}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (slashSuggestions.length > 0 && !isStreaming) {
                    if (e.key === "ArrowDown") {
                      e.preventDefault();
                      setSlashSelectedIndex(
                        (i) => (i + 1) % slashSuggestions.length
                      );
                      return;
                    }
                    if (e.key === "ArrowUp") {
                      e.preventDefault();
                      setSlashSelectedIndex(
                        (i) =>
                          (i - 1 + slashSuggestions.length) %
                          slashSuggestions.length
                      );
                      return;
                    }
                    if (e.key === "Tab") {
                      e.preventDefault();
                      const chosen =
                        slashSuggestions[slashSelectedIndex] ||
                        slashSuggestions[0];
                      if (chosen) {
                        handleSelectSlashSuggestion(chosen, "complete");
                      }
                      return;
                    }
                    if (e.key === "Escape") {
                      e.preventDefault();
                      setInput("");
                      return;
                    }
                    if (e.key === "Enter" && !e.shiftKey) {
                      e.preventDefault();
                      const chosen =
                        slashSuggestions[slashSelectedIndex] ||
                        slashSuggestions[0];
                      if (chosen) {
                        handleSelectSlashSuggestion(chosen, "run");
                      }
                      return;
                    }
                  }

                  if (e.key === "Escape" && showSlashHelp) {
                    e.preventDefault();
                    setShowSlashHelp(false);
                    return;
                  }

                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    sendMessage();
                  }
                }}
                placeholder={
                  activeSession?.repoOwner
                    ? `给 My Atoms 下达指令（已绑定 ${activeSession.repoOwner}/${activeSession.repoName}）... 输入 / 使用快捷指令`
                    : "给 My Atoms 发送指令，或输入 / 使用斜杠指令（如 /clear /repo /help）..."
                }
                className="max-h-40 min-h-[44px] flex-1 resize-none bg-transparent text-xs leading-relaxed text-slate-900 dark:text-slate-100 placeholder:text-slate-500 outline-none"
              />

              {isStreaming ? (
                <button
                  type="button"
                  onClick={() => abortRef.current?.abort()}
                  className="flex h-8 shrink-0 items-center gap-1.5 rounded-xl bg-rose-600/90 px-3 text-xs font-medium text-white hover:bg-rose-500"
                >
                  <Square className="h-3 w-3 fill-current" />
                  停止
                </button>
              ) : (
                <button
                  type="button"
                  disabled={!input.trim() || !activeSessionId}
                  onClick={() => sendMessage()}
                  className="flex h-8 shrink-0 items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 text-xs font-medium text-white hover:bg-indigo-500 disabled:opacity-40 transition-colors"
                >
                  <Send className="h-3.5 w-3.5" />
                  发送
                </button>
              )}
            </div>
          </div>
        </div>
      </main>

      {/* Right Workspace Inspector */}
      {inspectorOpen && (
        <WorkspaceInspector
          session={activeSession}
          messages={messages}
          isStreaming={isStreaming}
          compacting={compacting}
          githubConnected={githubConnected}
          stagedChanges={stagedChanges}
          appArtifacts={appArtifacts}
          selectedArtifactId={selectedArtifactId}
          onSelectArtifact={setSelectedArtifactId}
          sandboxInstance={sandboxInstance}
          sandboxRuns={sandboxRuns}
          sandboxBusy={sandboxBusy}
          onSandboxAction={handleSandboxAction}
          publishedArtifactIds={publishedArtifactIds}
          publishingArtifactId={publishingArtifactId}
          onPublishArtifact={handlePublishArtifact}
          onOpenGallery={() => setActiveNav("apps")}
          previewFullscreen={previewFullscreen}
          onSetPreviewFullscreen={setPreviewFullscreen}
          activeTab={inspectorTab}
          onTabChange={setInspectorTab}
          onCompactSession={handleCompactSession}
          onQuickPrompt={(prompt) => void sendMessage(prompt)}
          onOpenRepoPicker={() => setRepoModalOpen(true)}
          onOpenIntegrations={() => setIntegrationsModalOpen(true)}
          onInjectPrompt={(prompt, ctx) => {
            setInput(prompt);
            if (ctx) {
              setAttachedContext((prev) =>
                prev.some((c) => c.type === ctx.type && c.ref === ctx.ref)
                  ? prev
                  : [...prev, ctx]
              );
            }
            textareaRef.current?.focus();
          }}
          onDiscardChange={handleDiscardChange}
          onManualCommitSuccess={async () => {
            if (activeSessionId) {
              await loadSessionDetail(activeSessionId);
            }
          }}
        />
      )}
        </>
      )}

      {/* Modals */}
      <ModelConfigModal
        open={modelsModalOpen}
        onClose={() => setModelsModalOpen(false)}
        models={models}
        onModelsChanged={loadModels}
      />

      <IntegrationsModal
        open={integrationsModalOpen}
        onClose={() => setIntegrationsModalOpen(false)}
        githubIntegration={githubIntegration}
        catalog={catalog}
        onIntegrationsChanged={loadIntegrations}
      />

      <RepoBindingModal
        open={repoModalOpen}
        onClose={() => setRepoModalOpen(false)}
        currentOwner={activeSession?.repoOwner ?? null}
        currentRepo={activeSession?.repoName ?? null}
        currentBranch={activeSession?.baseBranch ?? null}
        onBind={async (repo) => {
          if (!activeSessionId) return;
          await patchActiveSession(activeSessionId, {
            repoOwner: repo.owner,
            repoName: repo.name,
            baseBranch: repo.baseBranch,
          });
          setInspectorOpen(true);
          setInspectorTab("files");
        }}
        onUnbind={async () => {
          if (!activeSessionId) return;
          await patchActiveSession(activeSessionId, {
            repoOwner: null,
            repoName: null,
            baseBranch: null,
            workingBranch: null,
          });
        }}
      />
    </div>
  );
}
