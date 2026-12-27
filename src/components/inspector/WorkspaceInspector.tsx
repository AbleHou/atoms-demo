"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  Activity,
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  FileCode2,
  FileDiff,
  Folder,
  FolderOpen,
  GitBranch,
  GitPullRequest,
  Loader2,
  MonitorPlay,
  RefreshCw,
  Search,
  Send,
  Trash2,
} from "lucide-react";
import type {
  AppArtifactDTO,
  ChatMessageDTO,
  GitHubIssueSummary,
  GitHubTreeItem,
  SandboxInstanceDTO,
  SandboxRunDTO,
  SessionSummary,
  StagedChangeDTO,
} from "@/lib/types";
import { DiffViewer } from "./DiffViewer";
import { TraceInspector } from "./TraceInspector";
import { PreviewInspector } from "./PreviewInspector";
import { cn } from "@/lib/utils";

export type InspectorTab = "files" | "changes" | "issues" | "trace" | "preview";

interface WorkspaceInspectorProps {
  session: SessionSummary | null;
  messages: ChatMessageDTO[];
  isStreaming: boolean;
  compacting: boolean;
  githubConnected: boolean;
  stagedChanges: StagedChangeDTO[];
  appArtifacts: AppArtifactDTO[];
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
  previewFullscreen: boolean;
  onSetPreviewFullscreen: (open: boolean) => void;
  activeTab: InspectorTab;
  onTabChange: (tab: InspectorTab) => void;
  onCompactSession: () => Promise<void>;
  onQuickPrompt: (prompt: string) => void;
  onOpenRepoPicker: () => void;
  onOpenIntegrations: () => void;
  onInjectPrompt: (
    prompt: string,
    context?: { type: "file" | "issue" | "pr"; label: string; ref: string }
  ) => void;
  onDiscardChange: (changeId: string) => Promise<void>;
  onManualCommitSuccess: (result: {
    branch: string;
    commitUrl: string;
    prUrl?: string;
  }) => Promise<void>;
}

interface TreeNode {
  name: string;
  path: string;
  type: "tree" | "blob";
  children: TreeNode[];
}

function buildHierarchy(items: GitHubTreeItem[]): TreeNode[] {
  const root: TreeNode[] = [];
  const map = new Map<string, TreeNode>();

  const sorted = [...items].sort((a, b) => {
    if (a.type !== b.type) return a.type === "tree" ? -1 : 1;
    return a.path.localeCompare(b.path);
  });

  for (const item of sorted) {
    const parts = item.path.split("/");
    let currentPath = "";
    let currentList = root;

    for (let i = 0; i < parts.length; i++) {
      const part = parts[i];
      currentPath = currentPath ? `${currentPath}/${part}` : part;
      const isLast = i === parts.length - 1;
      let node = map.get(currentPath);
      if (!node) {
        node = {
          name: part,
          path: currentPath,
          type: isLast ? item.type : "tree",
          children: [],
        };
        map.set(currentPath, node);
        currentList.push(node);
      }
      currentList = node.children;
    }
  }

  return root;
}

export function WorkspaceInspector({
  session,
  messages,
  isStreaming,
  compacting,
  githubConnected,
  stagedChanges,
  appArtifacts,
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
  previewFullscreen,
  onSetPreviewFullscreen,
  activeTab,
  onTabChange,
  onCompactSession,
  onQuickPrompt,
  onOpenRepoPicker,
  onOpenIntegrations,
  onInjectPrompt,
  onDiscardChange,
  onManualCommitSuccess,
}: WorkspaceInspectorProps) {
  const [treeItems, setTreeItems] = useState<GitHubTreeItem[]>([]);
  const [loadingTree, setLoadingTree] = useState(false);
  const [treeError, setTreeError] = useState<string | null>(null);
  const [fileSearch, setFileSearch] = useState("");
  const [expandedDirs, setExpandedDirs] = useState<Set<string>>(new Set());

  const [selectedFilePath, setSelectedFilePath] = useState<string | null>(null);
  const [fileContent, setFileContent] = useState<string>("");
  const [fileIsStaged, setFileIsStaged] = useState(false);
  const [loadingFile, setLoadingFile] = useState(false);

  const [issueKind, setIssueKind] = useState<"issues" | "pulls">("issues");
  const [issues, setIssues] = useState<GitHubIssueSummary[]>([]);
  const [loadingIssues, setLoadingIssues] = useState(false);
  const [issuesError, setIssuesError] = useState<string | null>(null);

  // Manual commit form in Changes tab
  const [branchName, setBranchName] = useState("");
  const [commitMessage, setCommitMessage] = useState("");
  const [createPr, setCreatePr] = useState(true);
  const [committing, setCommitting] = useState(false);
  const [commitFeedback, setCommitFeedback] = useState<{
    type: "success" | "error";
    text: string;
    url?: string;
  } | null>(null);

  const owner = session?.repoOwner;
  const repo = session?.repoName;
  const ref = session?.workingBranch || session?.baseBranch || "main";
  const effectiveConnected = githubConnected || Boolean(session?.isDemo);

  useEffect(() => {
    setSelectedFilePath(null);
    setFileContent("");
    setTreeItems([]);
    setIssues([]);
    setCommitFeedback(null);
    if (session?.workingBranch) {
      setBranchName(session.workingBranch);
    } else {
      setBranchName(`atoms/update-${Date.now().toString().slice(-4)}`);
    }
    if (owner && repo && effectiveConnected) {
      loadTree();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session?.id, owner, repo, ref, effectiveConnected]);

  useEffect(() => {
    if (activeTab === "issues" && owner && repo && effectiveConnected) {
      loadIssues();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab, issueKind, owner, repo, effectiveConnected]);

  async function loadTree() {
    if (!owner || !repo) return;
    setLoadingTree(true);
    setTreeError(null);
    try {
      const res = await fetch(
        `/api/integrations/github/tree?owner=${encodeURIComponent(
          owner
        )}&repo=${encodeURIComponent(repo)}&ref=${encodeURIComponent(ref)}`
      );
      const data = await res.json();
      if (!res.ok) {
        setTreeError(data.error || "无法加载文件树");
        return;
      }
      setTreeItems(data.items || []);
    } catch (err) {
      setTreeError(err instanceof Error ? err.message : "加载失败");
    } finally {
      setLoadingTree(false);
    }
  }

  async function loadFile(path: string) {
    if (!owner || !repo || !session) return;
    setSelectedFilePath(path);
    setLoadingFile(true);
    try {
      const res = await fetch(
        `/api/integrations/github/file?owner=${encodeURIComponent(
          owner
        )}&repo=${encodeURIComponent(repo)}&ref=${encodeURIComponent(
          ref
        )}&path=${encodeURIComponent(path)}&sessionId=${encodeURIComponent(
          session.id
        )}`
      );
      const data = await res.json();
      if (res.ok && data.file) {
        setFileContent(data.file.content || "");
        setFileIsStaged(Boolean(data.file.isStaged));
      } else {
        setFileContent(`// 读取失败: ${data.error || "未知错误"}`);
        setFileIsStaged(false);
      }
    } finally {
      setLoadingFile(false);
    }
  }

  async function loadIssues() {
    if (!owner || !repo) return;
    setLoadingIssues(true);
    setIssuesError(null);
    try {
      const res = await fetch(
        `/api/integrations/github/issues?owner=${encodeURIComponent(
          owner
        )}&repo=${encodeURIComponent(repo)}&kind=${issueKind}&state=open`
      );
      const data = await res.json();
      if (!res.ok) {
        setIssuesError(data.error || "无法加载列表");
        return;
      }
      setIssues(data.items || []);
    } catch (err) {
      setIssuesError(err instanceof Error ? err.message : "加载失败");
    } finally {
      setLoadingIssues(false);
    }
  }

  async function handleManualCommit(e: React.FormEvent) {
    e.preventDefault();
    if (!session) return;
    setCommitting(true);
    setCommitFeedback(null);
    try {
      const res = await fetch(`/api/sessions/${session.id}/changes`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          branchName: branchName.trim(),
          commitMessage:
            commitMessage.trim() || "feat: apply changes from My Atoms",
          createPr,
          prTitle: commitMessage.trim() || "Update via My Atoms AI Agent",
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setCommitFeedback({ type: "error", text: data.error || "提交失败" });
        return;
      }
      setCommitFeedback({
        type: "success",
        text: data.pullRequest
          ? `已提交并创建 PR #${data.pullRequest.number}`
          : `已原子提交至分支 ${data.commit.branch}`,
        url: data.pullRequest?.htmlUrl || data.commit?.commitUrl,
      });
      setCommitMessage("");
      await onManualCommitSuccess({
        branch: data.commit.branch,
        commitUrl: data.commit.commitUrl,
        prUrl: data.pullRequest?.htmlUrl,
      });
    } finally {
      setCommitting(false);
    }
  }

  const stagedMap = useMemo(
    () => new Map(stagedChanges.map((c) => [c.path, c.action])),
    [stagedChanges]
  );

  const mergedTreeItems = useMemo(() => {
    const existingPaths = new Set(treeItems.map((i) => i.path));
    const extras: GitHubTreeItem[] = stagedChanges
      .filter((c) => c.action === "create" && !existingPaths.has(c.path))
      .map((c) => ({
        path: c.path,
        name: c.path.split("/").pop() || c.path,
        type: "blob",
        sha: "staged",
      }));
    return [...treeItems, ...extras];
  }, [treeItems, stagedChanges]);

  const filteredTreeNodes = useMemo(() => {
    const q = fileSearch.trim().toLowerCase();
    if (!q) return buildHierarchy(mergedTreeItems);
    return mergedTreeItems
      .filter((i) => i.type === "blob" && i.path.toLowerCase().includes(q))
      .slice(0, 80)
      .map<TreeNode>((i) => ({
        name: i.path,
        path: i.path,
        type: "blob",
        children: [],
      }));
  }, [mergedTreeItems, fileSearch]);

  function toggleDir(path: string) {
    setExpandedDirs((prev) => {
      const next = new Set(prev);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  }

  function renderTreeNode(node: TreeNode, depth = 0) {
    if (node.type === "tree") {
      const expanded = expandedDirs.has(node.path);
      return (
        <div key={node.path}>
          <button
            type="button"
            onClick={() => toggleDir(node.path)}
            style={{ paddingLeft: `${depth * 12 + 8}px` }}
            className="flex w-full items-center gap-1.5 rounded px-2 py-1 text-left text-xs text-slate-700 dark:text-slate-300 hover:bg-[var(--bg-hover)]"
          >
            {expanded ? (
              <ChevronDown className="h-3.5 w-3.5 shrink-0 text-slate-500" />
            ) : (
              <ChevronRight className="h-3.5 w-3.5 shrink-0 text-slate-500" />
            )}
            {expanded ? (
              <FolderOpen className="h-3.5 w-3.5 shrink-0 text-indigo-400" />
            ) : (
              <Folder className="h-3.5 w-3.5 shrink-0 text-indigo-400/80" />
            )}
            <span className="truncate">{node.name}</span>
          </button>
          {expanded &&
            node.children.map((child) => renderTreeNode(child, depth + 1))}
        </div>
      );
    }

    const stagedAction = stagedMap.get(node.path);
    const isSelected = selectedFilePath === node.path;

    return (
      <button
        key={node.path}
        type="button"
        onClick={() => loadFile(node.path)}
        style={{ paddingLeft: `${depth * 12 + 22}px` }}
        className={cn(
          "flex w-full items-center justify-between gap-1.5 rounded px-2 py-1 text-left text-xs transition-colors",
          isSelected
            ? "bg-indigo-500/18 text-slate-900 dark:text-white"
            : "text-slate-700 dark:text-slate-300 hover:bg-[var(--bg-hover)]"
        )}
      >
        <span className="flex min-w-0 items-center gap-1.5">
          <FileCode2 className="h-3.5 w-3.5 shrink-0 text-slate-500" />
          <span className="truncate font-mono text-[11.5px]">{node.name}</span>
        </span>
        {stagedAction && (
          <span
            className={cn(
              "shrink-0 rounded px-1 font-mono text-[9.5px] font-bold uppercase",
              stagedAction === "create"
                ? "bg-emerald-500/20 text-emerald-700 dark:text-emerald-300"
                : stagedAction === "delete"
                ? "bg-rose-500/20 text-rose-700 dark:text-rose-300"
                : "bg-amber-500/20 text-amber-700 dark:text-amber-300"
            )}
          >
            {stagedAction === "create"
              ? "A"
              : stagedAction === "delete"
              ? "D"
              : "M"}
          </span>
        )}
      </button>
    );
  }

  return (
    <aside className="flex h-full w-[460px] shrink-0 flex-col border-l border-[var(--border-subtle)] bg-[var(--bg-panel)]">
      {/* Tab Bar */}
      <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-2 pt-2">
        <div className="flex items-center gap-0.5 overflow-x-auto">
          <button
            type="button"
            onClick={() => onTabChange("files")}
            className={cn(
              "flex shrink-0 items-center gap-1 border-b-2 px-2.5 py-2 text-xs font-medium transition-colors",
              activeTab === "files"
                ? "border-indigo-500 text-slate-900 dark:text-white"
                : "border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200"
            )}
          >
            <FileCode2 className="h-3.5 w-3.5" />
            Files
          </button>
          <button
            type="button"
            onClick={() => onTabChange("changes")}
            className={cn(
              "flex shrink-0 items-center gap-1 border-b-2 px-2.5 py-2 text-xs font-medium transition-colors",
              activeTab === "changes"
                ? "border-indigo-500 text-slate-900 dark:text-white"
                : "border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200"
            )}
          >
            <FileDiff className="h-3.5 w-3.5" />
            Changes
            {stagedChanges.length > 0 && (
              <span className="rounded-full bg-indigo-500/25 px-1.5 py-0.2 font-mono text-[10px] text-indigo-600 dark:text-indigo-300">
                {stagedChanges.length}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => onTabChange("issues")}
            className={cn(
              "flex shrink-0 items-center gap-1 border-b-2 px-2.5 py-2 text-xs font-medium transition-colors",
              activeTab === "issues"
                ? "border-indigo-500 text-slate-900 dark:text-white"
                : "border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200"
            )}
          >
            <GitPullRequest className="h-3.5 w-3.5" />
            Issues
          </button>
          <button
            type="button"
            onClick={() => onTabChange("trace")}
            className={cn(
              "flex shrink-0 items-center gap-1 border-b-2 px-2.5 py-2 text-xs font-medium transition-colors",
              activeTab === "trace"
                ? "border-indigo-500 text-slate-900 dark:text-white"
                : "border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200"
            )}
          >
            <Activity
              className={cn(
                "h-3.5 w-3.5",
                isStreaming && "text-indigo-400"
              )}
            />
            <span>Trace</span>
            {isStreaming && (
              <span className="h-1.5 w-1.5 rounded-full bg-indigo-400 animate-pulse" />
            )}
          </button>
          <button
            type="button"
            onClick={() => onTabChange("preview")}
            className={cn(
              "flex shrink-0 items-center gap-1 border-b-2 px-2.5 py-2 text-xs font-medium transition-colors",
              activeTab === "preview"
                ? "border-emerald-500 text-slate-900 dark:text-white"
                : "border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200"
            )}
          >
            <MonitorPlay
              className={cn(
                "h-3.5 w-3.5",
                appArtifacts.length > 0 && "text-emerald-400"
              )}
            />
            <span>Preview</span>
            {appArtifacts.length > 0 && (
              <span className="rounded-full bg-emerald-500/20 px-1.5 py-0.2 font-mono text-[9.5px] text-emerald-700 dark:text-emerald-300">
                v{appArtifacts[appArtifacts.length - 1].version}
              </span>
            )}
          </button>
        </div>

        {owner && repo && activeTab !== "trace" && activeTab !== "preview" && (
          <button
            type="button"
            onClick={() =>
              activeTab === "issues" ? loadIssues() : loadTree()
            }
            title="刷新远程数据"
            className="mb-1 rounded p-1.5 text-slate-600 dark:text-slate-400 hover:bg-[var(--bg-hover)] hover:text-slate-900 dark:hover:text-slate-100"
          >
            <RefreshCw className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      {/* Trace & Preview Tabs work regardless of GitHub connection */}
      {activeTab === "trace" ? (
        <TraceInspector
          session={session}
          messages={messages}
          sandboxInstance={sandboxInstance}
          sandboxRuns={sandboxRuns}
          isStreaming={isStreaming}
          compacting={compacting}
          onCompact={onCompactSession}
        />
      ) : activeTab === "preview" ? (
        <PreviewInspector
          sessionId={session?.id ?? null}
          artifacts={appArtifacts}
          selectedArtifactId={selectedArtifactId}
          onSelectArtifact={onSelectArtifact}
          sandboxInstance={sandboxInstance}
          sandboxRuns={sandboxRuns}
          sandboxBusy={sandboxBusy}
          onSandboxAction={onSandboxAction}
          publishedArtifactIds={publishedArtifactIds}
          publishingArtifactId={publishingArtifactId}
          onPublishArtifact={onPublishArtifact}
          onOpenGallery={onOpenGallery}
          fullscreen={previewFullscreen}
          onSetFullscreen={onSetPreviewFullscreen}
          onQuickPrompt={onQuickPrompt}
        />
      ) : !effectiveConnected ? (
        <div className="flex flex-1 flex-col items-center justify-center p-6 text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-indigo-400">
            <GitBranch className="h-6 w-6" />
          </div>
          <h3 className="mt-3 text-sm font-semibold text-slate-900 dark:text-slate-100">
            连接 GitHub 开启远程工作区
          </h3>
          <p className="mt-1.5 max-w-xs text-xs leading-relaxed text-slate-600 dark:text-slate-400">
            配置 GitHub PAT 后，即可在纯远程 API 模式下浏览仓库文件、分析 Issues/PRs 并通过虚拟暂存层审查 Diff。
          </p>
          <button
            type="button"
            onClick={onOpenIntegrations}
            className="mt-4 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-medium text-white hover:bg-indigo-500"
          >
            配置 GitHub 连接
          </button>
        </div>
      ) : !owner || !repo ? (
        <div className="flex flex-1 flex-col items-center justify-center p-6 text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-cyan-400">
            <GitBranch className="h-6 w-6" />
          </div>
          <h3 className="mt-3 text-sm font-semibold text-slate-900 dark:text-slate-100">
            当前会话尚未绑定仓库
          </h3>
          <p className="mt-1.5 max-w-xs text-xs leading-relaxed text-slate-600 dark:text-slate-400">
            选择一个 GitHub 仓库与基线分支，My Atoms Agent 即可直接阅读代码并协助开发。
          </p>
          <button
            type="button"
            onClick={onOpenRepoPicker}
            className="mt-4 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-medium text-white hover:bg-indigo-500"
          >
            选择 GitHub 仓库
          </button>
        </div>
      ) : activeTab === "files" ? (
        /* FILES TAB */
        <div className="flex flex-1 flex-col overflow-hidden">
          <div className="border-b border-[var(--border-subtle)] p-2.5">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-500" />
              <input
                type="text"
                value={fileSearch}
                onChange={(e) => setFileSearch(e.target.value)}
                placeholder="快速过滤文件路径..."
                className="w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] py-1.5 pl-8 pr-2.5 text-xs text-slate-800 dark:text-slate-200 placeholder:text-slate-500 outline-none focus:border-indigo-500"
              />
            </div>
          </div>

          <div
            className={cn(
              "overflow-y-auto p-1.5",
              selectedFilePath ? "h-[42%] border-b border-[var(--border-subtle)]" : "flex-1"
            )}
          >
            {loadingTree ? (
              <div className="flex items-center justify-center gap-2 py-8 text-xs text-slate-600 dark:text-slate-400">
                <Loader2 className="h-4 w-4 animate-spin text-indigo-400" />
                拉取远程仓库树...
              </div>
            ) : treeError ? (
              <div className="m-2 rounded-lg border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-700 dark:text-rose-300">
                {treeError}
              </div>
            ) : (
              filteredTreeNodes.map((n) => renderTreeNode(n, 0))
            )}
          </div>

          {selectedFilePath && (
            <div className="flex flex-1 flex-col overflow-hidden bg-[var(--bg-canvas)]">
              <div className="flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2">
                <div className="flex min-w-0 items-center gap-1.5">
                  <span className="truncate font-mono text-[11px] text-slate-800 dark:text-slate-200">
                    {selectedFilePath}
                  </span>
                  {fileIsStaged && (
                    <span className="shrink-0 rounded bg-violet-500/20 px-1.5 py-0.5 text-[9.5px] text-violet-700 dark:text-violet-300">
                      已暂存版本
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() =>
                    onInjectPrompt(
                      `请阅读并分析文件 \`${selectedFilePath}\`：`,
                      {
                        type: "file",
                        label: selectedFilePath.split("/").pop() || selectedFilePath,
                        ref: selectedFilePath,
                      }
                    )
                  }
                  className="flex shrink-0 items-center gap-1 rounded bg-indigo-600/20 px-2 py-1 text-[10.5px] font-medium text-indigo-600 dark:text-indigo-300 hover:bg-indigo-600/30"
                >
                  <Send className="h-2.5 w-2.5" />
                  引用到对话
                </button>
              </div>
              <div className="flex-1 overflow-auto p-3 font-mono text-[11.5px] leading-5 text-slate-700 dark:text-slate-300">
                {loadingFile ? (
                  <div className="flex items-center gap-2 text-slate-600 dark:text-slate-400">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    加载文件内容...
                  </div>
                ) : (
                  <pre className="whitespace-pre">{fileContent}</pre>
                )}
              </div>
            </div>
          )}
        </div>
      ) : activeTab === "changes" ? (
        /* CHANGES / VIRTUAL STAGING DIFF TAB */
        <div className="flex flex-1 flex-col overflow-hidden">
          <div className="flex-1 overflow-y-auto p-3 space-y-3">
            {stagedChanges.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-12 text-center">
                <FileDiff className="h-8 w-8 text-slate-600" />
                <p className="mt-2.5 text-xs font-medium text-slate-700 dark:text-slate-300">
                  虚拟暂存区暂无待提交改动
                </p>
                <p className="mt-1 max-w-[260px] text-[11px] leading-relaxed text-slate-500">
                  在 Agent 模式下让 AI 修改代码后，所有改动会先进入此处供你查看 Diff，确认无误后再原子化提交到 GitHub。
                </p>
              </div>
            ) : (
              stagedChanges.map((change) => (
                <div
                  key={change.id}
                  className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3 space-y-2.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span
                          className={cn(
                            "rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase",
                            change.action === "create"
                              ? "bg-emerald-500/20 text-emerald-700 dark:text-emerald-300"
                              : change.action === "delete"
                              ? "bg-rose-500/20 text-rose-700 dark:text-rose-300"
                              : "bg-amber-500/20 text-amber-700 dark:text-amber-300"
                          )}
                        >
                          {change.action}
                        </span>
                        <span className="truncate font-mono text-xs text-slate-900 dark:text-slate-100">
                          {change.path}
                        </span>
                      </div>
                      {change.summary && (
                        <p className="mt-1 text-[11px] text-slate-600 dark:text-slate-400">
                          {change.summary}
                        </p>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => onDiscardChange(change.id)}
                      title="撤销此文件改动"
                      className="rounded p-1 text-slate-500 hover:bg-rose-500/15 hover:text-rose-400"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  <DiffViewer
                    original={change.originalContent}
                    proposed={change.proposedContent}
                    action={change.action}
                  />
                </div>
              ))
            )}
          </div>

          {commitFeedback && (
            <div
              className={cn(
                "mx-3 mb-2 flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs",
                commitFeedback.type === "success"
                  ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                  : "border-rose-500/40 bg-rose-500/10 text-rose-700 dark:text-rose-300"
              )}
            >
              <span className="flex items-center gap-1.5">
                {commitFeedback.type === "success" ? (
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                ) : (
                  <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                )}
                {commitFeedback.text}
              </span>
              {commitFeedback.url && (
                <a
                  href={commitFeedback.url}
                  target="_blank"
                  rel="noreferrer"
                  className="flex shrink-0 items-center gap-1 underline"
                >
                  查看
                  <ExternalLink className="h-3 w-3" />
                </a>
              )}
            </div>
          )}

          {stagedChanges.length > 0 && (
            <form
              onSubmit={handleManualCommit}
              className="border-t border-[var(--border-subtle)] bg-[var(--bg-panel)] p-3 space-y-2"
            >
              <div className="text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                手动原子提交 ({stagedChanges.length} 个文件)
              </div>
              <input
                type="text"
                required
                value={branchName}
                onChange={(e) => setBranchName(e.target.value)}
                placeholder="目标分支名，如 feat/my-atoms-fix"
                className="w-full rounded-md border border-[var(--border-strong)] bg-[var(--bg-inset)] px-2.5 py-1.5 font-mono text-xs text-slate-900 dark:text-slate-100 outline-none focus:border-indigo-500"
              />
              <input
                type="text"
                required
                value={commitMessage}
                onChange={(e) => setCommitMessage(e.target.value)}
                placeholder="Commit message..."
                className="w-full rounded-md border border-[var(--border-strong)] bg-[var(--bg-inset)] px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100 outline-none focus:border-indigo-500"
              />
              <div className="flex items-center justify-between pt-1">
                <label className="flex items-center gap-1.5 text-[11px] text-slate-700 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={createPr}
                    onChange={(e) => setCreatePr(e.target.checked)}
                    className="accent-indigo-500"
                  />
                  同时创建 Pull Request
                </label>
                <button
                  type="submit"
                  disabled={committing}
                  className="flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-500 disabled:opacity-50"
                >
                  {committing ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <GitPullRequest className="h-3.5 w-3.5" />
                  )}
                  提交到 GitHub
                </button>
              </div>
            </form>
          )}
        </div>
      ) : (
        /* ISSUES & PRS TAB */
        <div className="flex flex-1 flex-col overflow-hidden">
          <div className="flex items-center gap-1.5 border-b border-[var(--border-subtle)] p-2.5">
            <button
              type="button"
              onClick={() => setIssueKind("issues")}
              className={cn(
                "flex-1 rounded-md py-1.5 text-xs font-medium transition-colors",
                issueKind === "issues"
                  ? "bg-indigo-600/25 text-indigo-700 dark:text-indigo-200 border border-indigo-500/40"
                  : "bg-[var(--bg-surface)] text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 border border-[var(--border-subtle)]"
              )}
            >
              Open Issues
            </button>
            <button
              type="button"
              onClick={() => setIssueKind("pulls")}
              className={cn(
                "flex-1 rounded-md py-1.5 text-xs font-medium transition-colors",
                issueKind === "pulls"
                  ? "bg-indigo-600/25 text-indigo-700 dark:text-indigo-200 border border-indigo-500/40"
                  : "bg-[var(--bg-surface)] text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 border border-[var(--border-subtle)]"
              )}
            >
              Pull Requests
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-2.5 space-y-2">
            {loadingIssues ? (
              <div className="flex items-center justify-center gap-2 py-10 text-xs text-slate-600 dark:text-slate-400">
                <Loader2 className="h-4 w-4 animate-spin text-indigo-400" />
                拉取 {issueKind === "pulls" ? "PRs" : "Issues"}...
              </div>
            ) : issuesError ? (
              <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-700 dark:text-rose-300">
                {issuesError}
              </div>
            ) : issues.length === 0 ? (
              <div className="py-10 text-center text-xs text-slate-500">
                当前仓库暂无 Open {issueKind === "pulls" ? "Pull Requests" : "Issues"}
              </div>
            ) : (
              issues.map((item) => (
                <div
                  key={item.number}
                  className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3 hover:border-[var(--border-strong)] transition-colors"
                >
                  <div className="flex items-start justify-between gap-2">
                    <a
                      href={item.htmlUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="text-xs font-medium text-slate-900 dark:text-slate-100 hover:text-indigo-300 leading-snug"
                    >
                      <span className="mr-1.5 font-mono text-indigo-400">
                        #{item.number}
                      </span>
                      {item.title}
                    </a>
                  </div>

                  {item.labels.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-1">
                      {item.labels.slice(0, 4).map((l) => (
                        <span
                          key={l.name}
                          className="rounded-full bg-[var(--bg-elevated)] px-2 py-0.5 text-[10px] text-slate-700 dark:text-slate-300 border border-[var(--border-strong)]"
                        >
                          {l.name}
                        </span>
                      ))}
                    </div>
                  )}

                  <div className="mt-2.5 flex items-center justify-between text-[11px] text-slate-500">
                    <span>by @{item.author}</span>
                    <button
                      type="button"
                      onClick={() =>
                        onInjectPrompt(
                          item.isPullRequest
                            ? `请使用工具读取 PR #${item.number}（${item.title}）的 Diff 变更并进行详细 Code Review，指出潜在问题和改进建议。`
                            : `请先读取 Issue #${item.number}（${item.title}）的详细内容和相关代码，给出排查分析并提出修复方案（需要改代码时先暂存到虚拟暂存区供我审查）。`,
                          {
                            type: item.isPullRequest ? "pr" : "issue",
                            label: `${item.isPullRequest ? "PR" : "Issue"} #${item.number}`,
                            ref: String(item.number),
                          }
                        )
                      }
                      className="flex items-center gap-1 rounded-md bg-indigo-600/20 px-2 py-1 text-[11px] font-medium text-indigo-600 dark:text-indigo-300 hover:bg-indigo-600/35"
                    >
                      <Send className="h-3 w-3" />
                      交给 Agent 处理
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </aside>
  );
}
