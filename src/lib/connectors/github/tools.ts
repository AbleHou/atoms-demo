import {
  commentOnIssueOrPr,
  commitChangesAtomically,
  createPullRequest,
  getIssueDetail,
  getOctokitOrThrow,
  getPrDetailWithFiles,
  getRepoOverview,
  getRepoTree,
  listIssuesOrPrs,
  searchRepoCode,
} from "./client";
import {
  listStagedChanges,
  markChangesCommitted,
  readOverlayFile,
  stageDeleteFile,
  stagePatchFile,
  stageWriteFile,
} from "@/lib/workspace/staging";
import {
  DEMO_ISSUES,
  DEMO_PRS,
  getDemoIssueDetail,
  getDemoPrDetailWithFiles,
  getDemoRepoOverview,
  getDemoRepoTree,
  isDemoRepo,
  searchDemoRepoCode,
} from "@/lib/demo/sandbox-repo";
import type { AgentTool, ToolExecutionContext } from "@/lib/connectors/types";

function requireBoundRepo(ctx: ToolExecutionContext): {
  owner: string;
  repo: string;
  ref: string;
} {
  if (!ctx.repoOwner || !ctx.repoName) {
    throw new Error(
      "当前会话尚未绑定 GitHub 仓库。请先在页面顶部选择一个 GitHub 仓库和分支。"
    );
  }
  return {
    owner: ctx.repoOwner,
    repo: ctx.repoName,
    ref: ctx.workingBranch || ctx.baseBranch || "main",
  };
}

function asString(value: unknown, field: string): string {
  if (typeof value !== "string" || !value.trim()) {
    throw new Error(`参数 "${field}" 必须是非空字符串。`);
  }
  return value.trim();
}

function asOptionalString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function asNumber(value: unknown, field: string): number {
  const num = Number(value);
  if (!Number.isFinite(num)) {
    throw new Error(`参数 "${field}" 必须是有效数字。`);
  }
  return num;
}

export function buildGitHubTools(ctx: ToolExecutionContext): AgentTool[] {
  const readTools: AgentTool[] = [
    {
      name: "github_get_repo_overview",
      riskLevel: "read",
      schema: {
        type: "function",
        function: {
          name: "github_get_repo_overview",
          description:
            "Get high-level metadata for the bound GitHub repository: description, default branch, languages, open issues count, and recent commits.",
          parameters: {
            type: "object",
            properties: {},
          },
        },
      },
      summarize: () => "读取绑定仓库概览与最近提交",
      execute: async (_args, execCtx) => {
        const { owner, repo } = requireBoundRepo(execCtx);
        if (isDemoRepo(owner, repo)) {
          return { content: JSON.stringify(getDemoRepoOverview(), null, 2) };
        }
        const octokit = await getOctokitOrThrow();
        const overview = await getRepoOverview(octokit, owner, repo);
        return { content: JSON.stringify(overview, null, 2) };
      },
    },
    {
      name: "github_list_tree",
      riskLevel: "read",
      schema: {
        type: "function",
        function: {
          name: "github_list_tree",
          description:
            "List files and directories in the bound GitHub repository. Optionally filter by a directory prefix or substring.",
          parameters: {
            type: "object",
            properties: {
              path: {
                type: "string",
                description:
                  "Optional directory prefix to narrow results (e.g. 'src/components'). Leave empty for root.",
              },
              limit: {
                type: "number",
                description: "Maximum number of entries to return (default 150, max 400).",
              },
            },
          },
        },
      },
      summarize: (args) =>
        `列出仓库目录树${args.path ? `: ${String(args.path)}` : ""}`,
      execute: async (args, execCtx) => {
        const { owner, repo, ref } = requireBoundRepo(execCtx);
        const pathPrefix = asOptionalString(args.path);
        const limit = Math.min(
          Math.max(Number(args.limit) || 150, 10),
          400
        );
        const { items, truncated } = isDemoRepo(owner, repo)
          ? getDemoRepoTree(pathPrefix)
          : await getRepoTree(
              await getOctokitOrThrow(),
              owner,
              repo,
              ref,
              pathPrefix
            );

        const staged = await listStagedChanges(execCtx.sessionId);
        const stagedMap = new Map(staged.map((s) => [s.path, s.action]));

        const sliced = items.slice(0, limit).map((item) => {
          const stagedAction = stagedMap.get(item.path);
          return `${item.type === "tree" ? "[DIR] " : ""}${item.path}${
            stagedAction ? ` (staged: ${stagedAction})` : ""
          }`;
        });

        // Include newly created staged files not yet in remote tree
        const remoteSet = new Set(items.map((i) => i.path));
        for (const s of staged) {
          if (
            s.action === "create" &&
            !remoteSet.has(s.path) &&
            (!pathPrefix || s.path.startsWith(pathPrefix))
          ) {
            sliced.push(`${s.path} (staged: create)`);
          }
        }

        const header = `Repository: ${owner}/${repo} @ ${ref} (showing ${sliced.length} of ${items.length}${
          truncated ? ", remote truncated" : ""
        })`;
        return { content: `${header}\n${sliced.join("\n")}` };
      },
    },
    {
      name: "github_read_file",
      riskLevel: "read",
      schema: {
        type: "function",
        function: {
          name: "github_read_file",
          description:
            "Read a file from the bound GitHub repository. Automatically overlays any staged edits from this session so you always see your latest changes.",
          parameters: {
            type: "object",
            properties: {
              path: {
                type: "string",
                description: "Repository-relative file path, e.g. 'src/index.ts'",
              },
              startLine: {
                type: "number",
                description: "Optional 1-indexed start line for reading large files.",
              },
              endLine: {
                type: "number",
                description: "Optional 1-indexed end line (inclusive).",
              },
            },
            required: ["path"],
          },
        },
      },
      summarize: (args) => `读取文件 ${String(args.path || "")}`,
      execute: async (args, execCtx) => {
        const { owner, repo, ref } = requireBoundRepo(execCtx);
        const filePath = asString(args.path, "path");
        const result = await readOverlayFile({
          sessionId: execCtx.sessionId,
          owner,
          repo,
          ref,
          path: filePath,
        });

        if (!result.exists) {
          return {
            content: result.stagedAction === "delete"
              ? `文件 "${filePath}" 在当前会话暂存区中已标记为删除。`
              : `文件 "${filePath}" 不存在（ref: ${ref}）。`,
            isError: true,
          };
        }

        const lines = result.content.split("\n");
        const startLine = Math.max(1, Number(args.startLine) || 1);
        const endLine = Math.min(
          lines.length,
          Number(args.endLine) || Math.min(lines.length, startLine + 399)
        );
        const excerpt = lines
          .slice(startLine - 1, endLine)
          .map((line, i) => `${startLine + i}: ${line}`)
          .join("\n");

        const meta = [
          `File: ${filePath} (ref: ${ref}, lines ${startLine}-${endLine} of ${lines.length})`,
          result.isStaged
            ? `[Virtual Staging Overlay: ${result.stagedAction}]`
            : "[Remote GitHub Version]",
        ].join(" ");

        return { content: `${meta}\n\n${excerpt}` };
      },
    },
    {
      name: "github_search_code",
      riskLevel: "read",
      schema: {
        type: "function",
        function: {
          name: "github_search_code",
          description:
            "Search code across the bound GitHub repository using GitHub Code Search.",
          parameters: {
            type: "object",
            properties: {
              query: {
                type: "string",
                description: "Search keywords or identifier name.",
              },
            },
            required: ["query"],
          },
        },
      },
      summarize: (args) => `检索代码 "${String(args.query || "")}"`,
      execute: async (args, execCtx) => {
        const { owner, repo } = requireBoundRepo(execCtx);
        const query = asString(args.query, "query");
        if (isDemoRepo(owner, repo)) {
          return { content: JSON.stringify(searchDemoRepoCode(query), null, 2) };
        }
        const octokit = await getOctokitOrThrow();
        const result = await searchRepoCode(octokit, owner, repo, query);
        return { content: JSON.stringify(result, null, 2) };
      },
    },
    {
      name: "github_list_issues",
      riskLevel: "read",
      schema: {
        type: "function",
        function: {
          name: "github_list_issues",
          description: "List issues in the bound GitHub repository.",
          parameters: {
            type: "object",
            properties: {
              state: {
                type: "string",
                enum: ["open", "closed", "all"],
                description: "Issue state filter (default 'open').",
              },
            },
          },
        },
      },
      summarize: (args) =>
        `获取仓库 Issues (${String(args.state || "open")})`,
      execute: async (args, execCtx) => {
        const { owner, repo } = requireBoundRepo(execCtx);
        const state =
          args.state === "closed" || args.state === "all" ? args.state : "open";
        const issues = isDemoRepo(owner, repo)
          ? DEMO_ISSUES
          : await listIssuesOrPrs(
              await getOctokitOrThrow(),
              owner,
              repo,
              "issues",
              state
            );
        return {
          content: JSON.stringify(
            issues.map((i) => ({
              number: i.number,
              title: i.title,
              state: i.state,
              author: i.author,
              labels: i.labels.map((l) => l.name),
              comments: i.comments,
            })),
            null,
            2
          ),
        };
      },
    },
    {
      name: "github_get_issue",
      riskLevel: "read",
      schema: {
        type: "function",
        function: {
          name: "github_get_issue",
          description:
            "Get full details and comments of a specific GitHub Issue.",
          parameters: {
            type: "object",
            properties: {
              issueNumber: {
                type: "number",
                description: "The issue number (e.g. 42).",
              },
            },
            required: ["issueNumber"],
          },
        },
      },
      summarize: (args) => `读取 Issue #${String(args.issueNumber || "")}`,
      execute: async (args, execCtx) => {
        const { owner, repo } = requireBoundRepo(execCtx);
        const issueNumber = asNumber(args.issueNumber, "issueNumber");
        if (isDemoRepo(owner, repo)) {
          return {
            content: JSON.stringify(getDemoIssueDetail(issueNumber), null, 2),
          };
        }
        const octokit = await getOctokitOrThrow();
        const detail = await getIssueDetail(octokit, owner, repo, issueNumber);
        return { content: JSON.stringify(detail, null, 2) };
      },
    },
    {
      name: "github_list_prs",
      riskLevel: "read",
      schema: {
        type: "function",
        function: {
          name: "github_list_prs",
          description: "List Pull Requests in the bound GitHub repository.",
          parameters: {
            type: "object",
            properties: {
              state: {
                type: "string",
                enum: ["open", "closed", "all"],
                description: "PR state filter (default 'open').",
              },
            },
          },
        },
      },
      summarize: (args) => `获取仓库 PR 列表 (${String(args.state || "open")})`,
      execute: async (args, execCtx) => {
        const { owner, repo } = requireBoundRepo(execCtx);
        const state =
          args.state === "closed" || args.state === "all" ? args.state : "open";
        const prs = isDemoRepo(owner, repo)
          ? DEMO_PRS
          : await listIssuesOrPrs(
              await getOctokitOrThrow(),
              owner,
              repo,
              "pulls",
              state
            );
        return {
          content: JSON.stringify(
            prs.map((p) => ({
              number: p.number,
              title: p.title,
              state: p.state,
              author: p.author,
              updatedAt: p.updatedAt,
            })),
            null,
            2
          ),
        };
      },
    },
    {
      name: "github_get_pr_diff",
      riskLevel: "read",
      schema: {
        type: "function",
        function: {
          name: "github_get_pr_diff",
          description:
            "Inspect a Pull Request's metadata, changed files, patches/diffs, and discussion comments.",
          parameters: {
            type: "object",
            properties: {
              prNumber: {
                type: "number",
                description: "The pull request number.",
              },
            },
            required: ["prNumber"],
          },
        },
      },
      summarize: (args) => `查看 PR #${String(args.prNumber || "")} Diff`,
      execute: async (args, execCtx) => {
        const { owner, repo } = requireBoundRepo(execCtx);
        const prNumber = asNumber(args.prNumber, "prNumber");
        if (isDemoRepo(owner, repo)) {
          return {
            content: JSON.stringify(getDemoPrDetailWithFiles(prNumber), null, 2),
          };
        }
        const octokit = await getOctokitOrThrow();
        const detail = await getPrDetailWithFiles(octokit, owner, repo, prNumber);
        return { content: JSON.stringify(detail, null, 2) };
      },
    },
  ];

  // In "ask" mode, only expose read-only tools
  if (ctx.mode === "ask") {
    return readTools;
  }

  const stagingTools: AgentTool[] = [
    {
      name: "workspace_write_file",
      riskLevel: "stage",
      schema: {
        type: "function",
        function: {
          name: "workspace_write_file",
          description:
            "Create a new file or replace the full content of an existing file in the session's virtual staging area (does NOT push to GitHub yet; user can inspect the Diff first).",
          parameters: {
            type: "object",
            properties: {
              path: {
                type: "string",
                description: "Repository-relative path of the file to write.",
              },
              content: {
                type: "string",
                description: "Complete file content.",
              },
              summary: {
                type: "string",
                description: "Brief 1-sentence summary of this change.",
              },
            },
            required: ["path", "content"],
          },
        },
      },
      summarize: (args) => `暂存写入文件 ${String(args.path || "")}`,
      execute: async (args, execCtx) => {
        const { owner, repo, ref } = requireBoundRepo(execCtx);
        const filePath = asString(args.path, "path");
        const content =
          typeof args.content === "string" ? args.content : String(args.content ?? "");
        const summary = asOptionalString(args.summary);

        const staged = await stageWriteFile({
          sessionId: execCtx.sessionId,
          owner,
          repo,
          ref,
          path: filePath,
          content,
          summary,
        });

        return {
          content: JSON.stringify({
            status: "staged",
            action: staged.action,
            path: staged.path,
            summary: staged.summary,
            note: "已写入会话虚拟暂存区，用户可在右侧 Changes 面板预览 Diff，确认后再提交至 GitHub。",
          }),
          stagedChanged: true,
        };
      },
    },
    {
      name: "workspace_patch_file",
      riskLevel: "stage",
      schema: {
        type: "function",
        function: {
          name: "workspace_patch_file",
          description:
            "Apply a targeted search-and-replace edit to an existing file in the session's virtual staging area. Prefer this over workspace_write_file for modifying existing files.",
          parameters: {
            type: "object",
            properties: {
              path: {
                type: "string",
                description: "Repository-relative file path.",
              },
              target: {
                type: "string",
                description:
                  "Exact unique substring in the current file to replace.",
              },
              replacement: {
                type: "string",
                description: "Replacement text.",
              },
              summary: {
                type: "string",
                description: "Brief 1-sentence summary of this edit.",
              },
            },
            required: ["path", "target", "replacement"],
          },
        },
      },
      summarize: (args) => `暂存局部修改 ${String(args.path || "")}`,
      execute: async (args, execCtx) => {
        const { owner, repo, ref } = requireBoundRepo(execCtx);
        const filePath = asString(args.path, "path");
        const target = asString(args.target, "target");
        const replacement =
          typeof args.replacement === "string" ? args.replacement : "";
        const summary = asOptionalString(args.summary);

        const staged = await stagePatchFile({
          sessionId: execCtx.sessionId,
          owner,
          repo,
          ref,
          path: filePath,
          target,
          replacement,
          summary,
        });

        return {
          content: JSON.stringify({
            status: "staged",
            action: staged.action,
            path: staged.path,
            summary: staged.summary,
          }),
          stagedChanged: true,
        };
      },
    },
    {
      name: "workspace_delete_file",
      riskLevel: "stage",
      schema: {
        type: "function",
        function: {
          name: "workspace_delete_file",
          description:
            "Stage a file deletion in the session's virtual staging area.",
          parameters: {
            type: "object",
            properties: {
              path: {
                type: "string",
                description: "Repository-relative path to delete.",
              },
              summary: {
                type: "string",
                description: "Reason for deletion.",
              },
            },
            required: ["path"],
          },
        },
      },
      summarize: (args) => `暂存删除文件 ${String(args.path || "")}`,
      execute: async (args, execCtx) => {
        const { owner, repo, ref } = requireBoundRepo(execCtx);
        const filePath = asString(args.path, "path");
        const summary = asOptionalString(args.summary);

        const res = await stageDeleteFile({
          sessionId: execCtx.sessionId,
          owner,
          repo,
          ref,
          path: filePath,
          summary,
        });

        return {
          content: JSON.stringify({
            status: res.deletedStagedCreation
              ? "removed_staged_creation"
              : "staged_delete",
            path: filePath,
          }),
          stagedChanged: true,
        };
      },
    },
  ];

  const writeTools: AgentTool[] = [
    {
      name: "github_commit_and_pr",
      riskLevel: "write",
      schema: {
        type: "function",
        function: {
          name: "github_commit_and_pr",
          description:
            "Atomically commit all currently staged virtual changes to a GitHub branch in a single commit using the Git Data API, and optionally open a Pull Request.",
          parameters: {
            type: "object",
            properties: {
              branchName: {
                type: "string",
                description:
                  "Target branch name to create or update (e.g. 'feat/fix-auth-flow'). Avoid committing directly to main unless explicitly asked.",
              },
              commitMessage: {
                type: "string",
                description: "Git commit message.",
              },
              createPr: {
                type: "boolean",
                description:
                  "Whether to open a Pull Request into the base branch after committing (default true).",
              },
              prTitle: {
                type: "string",
                description: "Pull Request title (required when createPr is true).",
              },
              prBody: {
                type: "string",
                description: "Markdown description for the Pull Request.",
              },
            },
            required: ["branchName", "commitMessage"],
          },
        },
      },
      summarize: (args) => {
        const branch = String(args.branchName || "");
        const createPr = args.createPr !== false;
        return createPr
          ? `提交暂存改动到分支 "${branch}" 并创建 Pull Request`
          : `提交暂存改动到分支 "${branch}"`;
      },
      execute: async (args, execCtx) => {
        const { owner, repo } = requireBoundRepo(execCtx);
        const baseBranch = execCtx.baseBranch || "main";
        const branchName = asString(args.branchName, "branchName");
        const commitMessage = asString(args.commitMessage, "commitMessage");
        const shouldCreatePr = args.createPr !== false;

        const staged = await listStagedChanges(execCtx.sessionId);
        if (staged.length === 0) {
          return {
            content:
              "当前虚拟暂存区为空，没有可提交的改动。请先使用 workspace_write_file / workspace_patch_file 暂存修改。",
            isError: true,
          };
        }

        if (isDemoRepo(owner, repo)) {
          const fakeSha = `demo${Date.now().toString(16).slice(-7)}a91f`;
          await markChangesCommitted(
            execCtx.sessionId,
            staged.map((s) => s.id)
          );
          const prResult =
            shouldCreatePr && branchName !== baseBranch
              ? {
                  number: 19,
                  title: asOptionalString(args.prTitle) || commitMessage,
                  htmlUrl: `https://github.com/${owner}/${repo}/pull/19`,
                  state: "open",
                }
              : null;

          return {
            content: JSON.stringify(
              {
                ok: true,
                simulated: true,
                commit: {
                  branch: branchName,
                  branchCreated: true,
                  commitSha: fakeSha,
                  commitUrl: `https://github.com/${owner}/${repo}/commit/${fakeSha}`,
                  filesCount: staged.length,
                },
                pullRequest: prResult,
              },
              null,
              2
            ),
            stagedChanged: true,
            sessionPatch: { workingBranch: branchName },
          };
        }

        const octokit = await getOctokitOrThrow();
        const commitResult = await commitChangesAtomically(octokit, {
          owner,
          repo,
          baseBranch,
          targetBranch: branchName,
          commitMessage,
          changes: staged.map((s) => ({
            path: s.path,
            action: s.action,
            proposedContent: s.proposedContent,
          })),
        });

        await markChangesCommitted(
          execCtx.sessionId,
          staged.map((s) => s.id)
        );

        let prResult: {
          number: number;
          title: string;
          htmlUrl: string;
          state: string;
        } | null = null;

        if (shouldCreatePr && branchName !== baseBranch) {
          prResult = await createPullRequest(octokit, {
            owner,
            repo,
            head: branchName,
            base: baseBranch,
            title: asOptionalString(args.prTitle) || commitMessage,
            body:
              asOptionalString(args.prBody) ||
              `Committed ${staged.length} file(s) via My Atoms AI Agent.\n\nFiles:\n${staged
                .map((s) => `- \`${s.path}\` (${s.action}): ${s.summary}`)
                .join("\n")}`,
          });
        }

        return {
          content: JSON.stringify(
            {
              ok: true,
              commit: commitResult,
              pullRequest: prResult,
            },
            null,
            2
          ),
          stagedChanged: true,
          sessionPatch: { workingBranch: branchName },
        };
      },
    },
    {
      name: "github_comment_issue_or_pr",
      riskLevel: "write",
      schema: {
        type: "function",
        function: {
          name: "github_comment_issue_or_pr",
          description:
            "Post a Markdown comment or review summary to a GitHub Issue or Pull Request.",
          parameters: {
            type: "object",
            properties: {
              issueNumber: {
                type: "number",
                description: "The Issue or Pull Request number.",
              },
              body: {
                type: "string",
                description: "Markdown body of the comment.",
              },
            },
            required: ["issueNumber", "body"],
          },
        },
      },
      summarize: (args) =>
        `向 Issue/PR #${String(args.issueNumber || "")} 发表评论`,
      execute: async (args, execCtx) => {
        const { owner, repo } = requireBoundRepo(execCtx);
        const issueNumber = asNumber(args.issueNumber, "issueNumber");
        const body = asString(args.body, "body");
        if (isDemoRepo(owner, repo)) {
          return {
            content: JSON.stringify(
              {
                ok: true,
                simulated: true,
                comment: {
                  id: Date.now(),
                  htmlUrl: `https://github.com/${owner}/${repo}/issues/${issueNumber}#issuecomment-demo`,
                },
              },
              null,
              2
            ),
          };
        }
        const octokit = await getOctokitOrThrow();
        const comment = await commentOnIssueOrPr(octokit, {
          owner,
          repo,
          issueNumber,
          body,
        });
        return { content: JSON.stringify({ ok: true, comment }, null, 2) };
      },
    },
  ];

  return [...readTools, ...stagingTools, ...writeTools];
}
