import { eq } from "drizzle-orm";
import { Octokit } from "@octokit/rest";
import { db } from "@/lib/db";
import { integrations } from "@/lib/db/schema";
import { normalizeBaseUrl, safeJsonParse } from "@/lib/utils";
import type {
  GitHubIntegrationMetadata,
  GitHubIssueSummary,
  GitHubRepoSummary,
  GitHubTreeItem,
} from "@/lib/types";

export interface GitHubConfigStored {
  token?: string;
  apiBaseUrl?: string;
}

export async function getStoredGitHubConfig(): Promise<{
  token: string;
  apiBaseUrl: string;
  status: string;
  metadata: GitHubIntegrationMetadata;
} | null> {
  const [row] = await db
    .select()
    .from(integrations)
    .where(eq(integrations.provider, "github"))
    .limit(1);

  if (!row) return null;
  const cfg = safeJsonParse<GitHubConfigStored>(row.configJson, {});
  if (!cfg.token?.trim()) return null;

  return {
    token: cfg.token.trim(),
    apiBaseUrl: normalizeBaseUrl(cfg.apiBaseUrl || "https://api.github.com"),
    status: row.status,
    metadata: safeJsonParse<GitHubIntegrationMetadata>(row.metadataJson, {}),
  };
}

export function createOctokit(token: string, apiBaseUrl?: string): Octokit {
  const baseUrl = normalizeBaseUrl(apiBaseUrl || "https://api.github.com");
  return new Octokit({
    auth: token,
    baseUrl,
    userAgent: "My-Atoms-Agent-Demo/0.1",
  });
}

export async function getOctokitOrThrow(): Promise<Octokit> {
  const cfg = await getStoredGitHubConfig();
  if (!cfg) {
    throw new Error(
      "尚未配置 GitHub Personal Access Token，请先在左下角「第三方连接器」中连接 GitHub。"
    );
  }
  return createOctokit(cfg.token, cfg.apiBaseUrl);
}

export async function testGitHubConnection(
  token: string,
  apiBaseUrl?: string
): Promise<GitHubIntegrationMetadata> {
  const octokit = createOctokit(token, apiBaseUrl);
  const res = await octokit.users.getAuthenticated();
  const scopesHeader = res.headers["x-oauth-scopes"];
  const scopes =
    typeof scopesHeader === "string" && scopesHeader.trim().length > 0
      ? scopesHeader
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean)
      : ["fine-grained / token"];

  return {
    login: res.data.login,
    name: res.data.name || res.data.login,
    avatarUrl: res.data.avatar_url,
    htmlUrl: res.data.html_url,
    scopes,
  };
}

export async function listUserRepos(
  octokit: Octokit,
  query?: string
): Promise<GitHubRepoSummary[]> {
  const res = await octokit.repos.listForAuthenticatedUser({
    sort: "updated",
    direction: "desc",
    per_page: 60,
    affiliation: "owner,collaborator,organization_member",
  });

  let repos: GitHubRepoSummary[] = res.data.map((r) => ({
    id: r.id,
    owner: r.owner.login,
    name: r.name,
    fullName: r.full_name,
    description: r.description,
    private: r.private,
    defaultBranch: r.default_branch,
    language: r.language,
    stargazersCount: r.stargazers_count,
    updatedAt: r.updated_at || new Date().toISOString(),
    htmlUrl: r.html_url,
  }));

  if (query && query.trim()) {
    const q = query.trim().toLowerCase();
    repos = repos.filter(
      (r) =>
        r.fullName.toLowerCase().includes(q) ||
        (r.description && r.description.toLowerCase().includes(q))
    );
  }

  return repos;
}

export async function listRepoBranches(
  octokit: Octokit,
  owner: string,
  repo: string
): Promise<Array<{ name: string; protected: boolean; sha: string }>> {
  const res = await octokit.repos.listBranches({
    owner,
    repo,
    per_page: 50,
  });
  return res.data.map((b) => ({
    name: b.name,
    protected: b.protected,
    sha: b.commit.sha,
  }));
}

export async function getRepoOverview(
  octokit: Octokit,
  owner: string,
  repo: string
) {
  const [repoRes, langRes, commitsRes] = await Promise.all([
    octokit.repos.get({ owner, repo }),
    octokit.repos.listLanguages({ owner, repo }).catch(() => ({ data: {} })),
    octokit.repos
      .listCommits({ owner, repo, per_page: 6 })
      .catch(() => ({ data: [] })),
  ]);

  return {
    fullName: repoRes.data.full_name,
    description: repoRes.data.description,
    defaultBranch: repoRes.data.default_branch,
    private: repoRes.data.private,
    stars: repoRes.data.stargazers_count,
    openIssues: repoRes.data.open_issues_count,
    htmlUrl: repoRes.data.html_url,
    languages: langRes.data,
    recentCommits: commitsRes.data.map((c) => ({
      sha: c.sha.slice(0, 7),
      message: c.commit.message.split("\n")[0],
      author: c.commit.author?.name || c.author?.login || "unknown",
      date: c.commit.author?.date,
    })),
  };
}

export async function getRepoTree(
  octokit: Octokit,
  owner: string,
  repo: string,
  ref: string,
  pathPrefix?: string
): Promise<{ items: GitHubTreeItem[]; truncated: boolean }> {
  const branchRes = await octokit.repos.getBranch({
    owner,
    repo,
    branch: ref,
  });
  const treeSha = branchRes.data.commit.commit.tree.sha;
  const treeRes = await octokit.git.getTree({
    owner,
    repo,
    tree_sha: treeSha,
    recursive: "true",
  });

  const normalizedPrefix = pathPrefix
    ? pathPrefix.replace(/^\/+|\/+$/g, "")
    : "";

  let items: GitHubTreeItem[] = (treeRes.data.tree || [])
    .filter(
      (item): item is typeof item & { path: string; sha: string } =>
        Boolean(item.path && item.sha) &&
        (item.type === "blob" || item.type === "tree")
    )
    .map((item) => ({
      path: item.path,
      name: item.path.split("/").pop() || item.path,
      type: item.type === "tree" ? "tree" : "blob",
      sha: item.sha,
      size: item.size,
    }));

  if (normalizedPrefix) {
    items = items.filter(
      (item) =>
        item.path === normalizedPrefix ||
        item.path.startsWith(`${normalizedPrefix}/`)
    );
  }

  return {
    items,
    truncated: Boolean(treeRes.data.truncated),
  };
}

export async function getRemoteFile(
  octokit: Octokit,
  owner: string,
  repo: string,
  filePath: string,
  ref: string
): Promise<{
  exists: boolean;
  sha: string | null;
  content: string;
  size: number;
  isBinary?: boolean;
}> {
  const cleanPath = filePath.replace(/^\/+/, "");
  try {
    const res = await octokit.repos.getContent({
      owner,
      repo,
      path: cleanPath,
      ref,
    });

    if (Array.isArray(res.data) || res.data.type !== "file") {
      throw new Error(`路径 "${cleanPath}" 是一个目录，不是文件。`);
    }

    if (res.data.size > 500_000) {
      return {
        exists: true,
        sha: res.data.sha,
        content: `[文件过大: ${(res.data.size / 1024).toFixed(1)} KB，超过 500KB 预览限制]`,
        size: res.data.size,
        isBinary: true,
      };
    }

    const rawBuffer = Buffer.from(res.data.content || "", "base64");
    const isBinary = rawBuffer.subarray(0, 8000).includes(0);
    if (isBinary) {
      return {
        exists: true,
        sha: res.data.sha,
        content: `[二进制文件: ${cleanPath} (${res.data.size} bytes)]`,
        size: res.data.size,
        isBinary: true,
      };
    }

    return {
      exists: true,
      sha: res.data.sha,
      content: rawBuffer.toString("utf8"),
      size: res.data.size,
    };
  } catch (error: unknown) {
    const status = (error as { status?: number })?.status;
    if (status === 404) {
      return {
        exists: false,
        sha: null,
        content: "",
        size: 0,
      };
    }
    throw error;
  }
}

export async function searchRepoCode(
  octokit: Octokit,
  owner: string,
  repo: string,
  query: string
) {
  const q = `${query} repo:${owner}/${repo}`;
  const res = await octokit.search.code({
    q,
    per_page: 20,
    headers: {
      accept: "application/vnd.github.text-match+json",
    },
  });

  return {
    totalCount: res.data.total_count,
    items: res.data.items.map((item) => ({
      path: item.path,
      sha: item.sha,
      htmlUrl: item.html_url,
      fragments:
        (
          item as unknown as {
            text_matches?: Array<{ fragment?: string }>;
          }
        ).text_matches
          ?.map((m) => m.fragment)
          .filter(Boolean)
          .slice(0, 2) ?? [],
    })),
  };
}

export async function listIssuesOrPrs(
  octokit: Octokit,
  owner: string,
  repo: string,
  kind: "issues" | "pulls",
  state: "open" | "closed" | "all" = "open"
): Promise<GitHubIssueSummary[]> {
  if (kind === "pulls") {
    const res = await octokit.pulls.list({
      owner,
      repo,
      state,
      per_page: 25,
      sort: "updated",
      direction: "desc",
    });
    return res.data.map((pr) => ({
      number: pr.number,
      title: pr.title,
      state: pr.state,
      author: pr.user?.login || "unknown",
      labels: (pr.labels || []).map((l) => ({
        name: l.name || "",
        color: l.color || "6366f1",
      })),
      comments: 0,
      updatedAt: pr.updated_at,
      htmlUrl: pr.html_url,
      isPullRequest: true,
      body: pr.body,
    }));
  }

  const res = await octokit.issues.listForRepo({
    owner,
    repo,
    state,
    per_page: 30,
    sort: "updated",
    direction: "desc",
  });

  return res.data
    .filter((issue) => !issue.pull_request)
    .map((issue) => ({
      number: issue.number,
      title: issue.title,
      state: issue.state,
      author: issue.user?.login || "unknown",
      labels: issue.labels
        .map((l) =>
          typeof l === "string"
            ? { name: l, color: "6366f1" }
            : { name: l.name || "", color: l.color || "6366f1" }
        )
        .filter((l) => l.name),
      comments: issue.comments,
      updatedAt: issue.updated_at,
      htmlUrl: issue.html_url,
      isPullRequest: false,
      body: issue.body,
    }));
}

export async function getIssueDetail(
  octokit: Octokit,
  owner: string,
  repo: string,
  issueNumber: number
) {
  const [issueRes, commentsRes] = await Promise.all([
    octokit.issues.get({ owner, repo, issue_number: issueNumber }),
    octokit.issues.listComments({
      owner,
      repo,
      issue_number: issueNumber,
      per_page: 20,
    }),
  ]);

  return {
    number: issueRes.data.number,
    title: issueRes.data.title,
    state: issueRes.data.state,
    author: issueRes.data.user?.login || "unknown",
    body: issueRes.data.body || "",
    htmlUrl: issueRes.data.html_url,
    labels: issueRes.data.labels.map((l) =>
      typeof l === "string" ? l : l.name
    ),
    comments: commentsRes.data.map((c) => ({
      id: c.id,
      author: c.user?.login || "unknown",
      createdAt: c.created_at,
      body: c.body || "",
    })),
  };
}

export async function getPrDetailWithFiles(
  octokit: Octokit,
  owner: string,
  repo: string,
  prNumber: number
) {
  const [prRes, filesRes, commentsRes] = await Promise.all([
    octokit.pulls.get({ owner, repo, pull_number: prNumber }),
    octokit.pulls.listFiles({ owner, repo, pull_number: prNumber, per_page: 30 }),
    octokit.issues.listComments({
      owner,
      repo,
      issue_number: prNumber,
      per_page: 15,
    }),
  ]);

  return {
    number: prRes.data.number,
    title: prRes.data.title,
    state: prRes.data.state,
    author: prRes.data.user?.login || "unknown",
    headBranch: prRes.data.head.ref,
    baseBranch: prRes.data.base.ref,
    body: prRes.data.body || "",
    htmlUrl: prRes.data.html_url,
    additions: prRes.data.additions,
    deletions: prRes.data.deletions,
    changedFiles: prRes.data.changed_files,
    files: filesRes.data.map((f) => ({
      filename: f.filename,
      status: f.status,
      additions: f.additions,
      deletions: f.deletions,
      patch: f.patch ? f.patch.slice(0, 4000) : "",
    })),
    comments: commentsRes.data.map((c) => ({
      author: c.user?.login || "unknown",
      body: c.body || "",
      createdAt: c.created_at,
    })),
  };
}

export async function commitChangesAtomically(
  octokit: Octokit,
  params: {
    owner: string;
    repo: string;
    baseBranch: string;
    targetBranch: string;
    commitMessage: string;
    changes: Array<{
      path: string;
      action: "create" | "update" | "delete";
      proposedContent: string;
    }>;
  }
) {
  const { owner, repo, baseBranch, targetBranch, commitMessage, changes } =
    params;

  if (changes.length === 0) {
    throw new Error("当前没有可提交的暂存变更。");
  }

  // 1. Resolve base branch HEAD SHA
  const baseRef = await octokit.git.getRef({
    owner,
    repo,
    ref: `heads/${baseBranch}`,
  });
  const baseSha = baseRef.data.object.sha;

  // 2. Ensure targetBranch exists (create if missing)
  let parentCommitSha = baseSha;
  let branchCreated = false;
  if (targetBranch !== baseBranch) {
    try {
      const targetRef = await octokit.git.getRef({
        owner,
        repo,
        ref: `heads/${targetBranch}`,
      });
      parentCommitSha = targetRef.data.object.sha;
    } catch (error: unknown) {
      const status = (error as { status?: number })?.status;
      if (status === 404) {
        await octokit.git.createRef({
          owner,
          repo,
          ref: `refs/heads/${targetBranch}`,
          sha: baseSha,
        });
        parentCommitSha = baseSha;
        branchCreated = true;
      } else {
        throw error;
      }
    }
  }

  // 3. Get parent commit's tree SHA
  const parentCommit = await octokit.git.getCommit({
    owner,
    repo,
    commit_sha: parentCommitSha,
  });
  const baseTreeSha = parentCommit.data.tree.sha;

  // 4. Create blobs & construct Git tree entries
  const treeEntries: Array<{
    path: string;
    mode: "100644";
    type: "blob";
    sha: string | null;
  }> = [];

  for (const change of changes) {
    const cleanPath = change.path.replace(/^\/+/, "");
    if (change.action === "delete") {
      treeEntries.push({
        path: cleanPath,
        mode: "100644",
        type: "blob",
        sha: null,
      });
    } else {
      const blob = await octokit.git.createBlob({
        owner,
        repo,
        content: change.proposedContent,
        encoding: "utf-8",
      });
      treeEntries.push({
        path: cleanPath,
        mode: "100644",
        type: "blob",
        sha: blob.data.sha,
      });
    }
  }

  // 5. Create new tree & commit
  const newTree = await octokit.git.createTree({
    owner,
    repo,
    base_tree: baseTreeSha,
    tree: treeEntries,
  });

  const newCommit = await octokit.git.createCommit({
    owner,
    repo,
    message: commitMessage,
    tree: newTree.data.sha,
    parents: [parentCommitSha],
  });

  // 6. Move branch ref to new commit
  await octokit.git.updateRef({
    owner,
    repo,
    ref: `heads/${targetBranch}`,
    sha: newCommit.data.sha,
  });

  return {
    branch: targetBranch,
    branchCreated,
    commitSha: newCommit.data.sha,
    commitUrl: `https://github.com/${owner}/${repo}/commit/${newCommit.data.sha}`,
    filesCount: changes.length,
  };
}

export async function createPullRequest(
  octokit: Octokit,
  params: {
    owner: string;
    repo: string;
    head: string;
    base: string;
    title: string;
    body: string;
  }
) {
  const res = await octokit.pulls.create({
    owner: params.owner,
    repo: params.repo,
    head: params.head,
    base: params.base,
    title: params.title,
    body: params.body,
  });

  return {
    number: res.data.number,
    title: res.data.title,
    htmlUrl: res.data.html_url,
    state: res.data.state,
  };
}

export async function commentOnIssueOrPr(
  octokit: Octokit,
  params: {
    owner: string;
    repo: string;
    issueNumber: number;
    body: string;
  }
) {
  const res = await octokit.issues.createComment({
    owner: params.owner,
    repo: params.repo,
    issue_number: params.issueNumber,
    body: params.body,
  });

  return {
    id: res.data.id,
    htmlUrl: res.data.html_url,
  };
}
