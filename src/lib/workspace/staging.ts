import { and, asc, eq, inArray } from "drizzle-orm";
import { nanoid } from "nanoid";
import { db } from "@/lib/db";
import { stagedChanges } from "@/lib/db/schema";
import { toStagedChangeDTO } from "@/lib/db/mappers";
import type { StagedChangeDTO } from "@/lib/types";
import {
  getOctokitOrThrow,
  getRemoteFile,
} from "@/lib/connectors/github/client";
import { getDemoRemoteFile, isDemoRepo } from "@/lib/demo/sandbox-repo";

async function fetchRemoteFileSmart(
  owner: string,
  repo: string,
  cleanPath: string,
  ref: string
) {
  if (isDemoRepo(owner, repo)) {
    return getDemoRemoteFile(cleanPath);
  }
  const octokit = await getOctokitOrThrow();
  return getRemoteFile(octokit, owner, repo, cleanPath, ref);
}

function cleanRepoPath(filePath: string): string {
  return filePath.trim().replace(/^\/+/, "");
}

export async function listStagedChanges(
  sessionId: string
): Promise<StagedChangeDTO[]> {
  const rows = await db
    .select()
    .from(stagedChanges)
    .where(
      and(
        eq(stagedChanges.sessionId, sessionId),
        eq(stagedChanges.status, "staged")
      )
    )
    .orderBy(asc(stagedChanges.path));

  return rows.map(toStagedChangeDTO);
}

export async function readOverlayFile(params: {
  sessionId: string;
  owner: string;
  repo: string;
  ref: string;
  path: string;
}): Promise<{
  exists: boolean;
  isStaged: boolean;
  stagedAction?: "create" | "update" | "delete";
  sha: string | null;
  content: string;
}> {
  const cleanPath = cleanRepoPath(params.path);
  const [staged] = await db
    .select()
    .from(stagedChanges)
    .where(
      and(
        eq(stagedChanges.sessionId, params.sessionId),
        eq(stagedChanges.path, cleanPath),
        eq(stagedChanges.status, "staged")
      )
    )
    .limit(1);

  if (staged) {
    if (staged.action === "delete") {
      return {
        exists: false,
        isStaged: true,
        stagedAction: "delete",
        sha: staged.originalSha ?? null,
        content: "",
      };
    }
    return {
      exists: true,
      isStaged: true,
      stagedAction: staged.action as "create" | "update",
      sha: staged.originalSha ?? null,
      content: staged.proposedContent,
    };
  }

  const remote = await fetchRemoteFileSmart(
    params.owner,
    params.repo,
    cleanPath,
    params.ref
  );

  return {
    exists: remote.exists,
    isStaged: false,
    sha: remote.sha,
    content: remote.content,
  };
}

export async function stageWriteFile(params: {
  sessionId: string;
  owner: string;
  repo: string;
  ref: string;
  path: string;
  content: string;
  summary?: string;
}): Promise<StagedChangeDTO> {
  const cleanPath = cleanRepoPath(params.path);
  const now = Date.now();

  const [existingStaged] = await db
    .select()
    .from(stagedChanges)
    .where(
      and(
        eq(stagedChanges.sessionId, params.sessionId),
        eq(stagedChanges.path, cleanPath),
        eq(stagedChanges.status, "staged")
      )
    )
    .limit(1);

  if (existingStaged) {
    const nextAction =
      existingStaged.originalSha === null ? "create" : "update";
    const updated = {
      action: nextAction,
      proposedContent: params.content,
      summary: params.summary || existingStaged.summary || `Updated ${cleanPath}`,
      updatedAt: now,
    };
    await db
      .update(stagedChanges)
      .set(updated)
      .where(eq(stagedChanges.id, existingStaged.id));

    return toStagedChangeDTO({ ...existingStaged, ...updated });
  }

  const remote = await fetchRemoteFileSmart(
    params.owner,
    params.repo,
    cleanPath,
    params.ref
  );

  const row = {
    id: nanoid(12),
    sessionId: params.sessionId,
    path: cleanPath,
    action: remote.exists ? "update" : "create",
    originalSha: remote.sha,
    originalContent: remote.exists ? remote.content : "",
    proposedContent: params.content,
    summary:
      params.summary ||
      (remote.exists ? `Update ${cleanPath}` : `Create ${cleanPath}`),
    status: "staged",
    createdAt: now,
    updatedAt: now,
  };

  await db.insert(stagedChanges).values(row);
  return toStagedChangeDTO(row);
}

export async function stagePatchFile(params: {
  sessionId: string;
  owner: string;
  repo: string;
  ref: string;
  path: string;
  target: string;
  replacement: string;
  summary?: string;
}): Promise<StagedChangeDTO> {
  const cleanPath = cleanRepoPath(params.path);
  const current = await readOverlayFile({
    sessionId: params.sessionId,
    owner: params.owner,
    repo: params.repo,
    ref: params.ref,
    path: cleanPath,
  });

  if (!current.exists) {
    throw new Error(`文件 "${cleanPath}" 不存在，无法执行 patch，请改用 workspace_write_file。`);
  }

  const firstIdx = current.content.indexOf(params.target);
  if (firstIdx === -1) {
    throw new Error(
      `在 "${cleanPath}" 中未找到精确匹配的 target 片段。请先用 github_read_file 确认最新内容。`
    );
  }

  const secondIdx = current.content.indexOf(params.target, firstIdx + 1);
  if (secondIdx !== -1) {
    throw new Error(
      `target 片段在 "${cleanPath}" 中出现了多次，请提供更多上下文行使其唯一。`
    );
  }

  const nextContent =
    current.content.slice(0, firstIdx) +
    params.replacement +
    current.content.slice(firstIdx + params.target.length);

  return stageWriteFile({
    sessionId: params.sessionId,
    owner: params.owner,
    repo: params.repo,
    ref: params.ref,
    path: cleanPath,
    content: nextContent,
    summary: params.summary || `Patch ${cleanPath}`,
  });
}

export async function stageDeleteFile(params: {
  sessionId: string;
  owner: string;
  repo: string;
  ref: string;
  path: string;
  summary?: string;
}): Promise<{ deletedStagedCreation: boolean; change?: StagedChangeDTO }> {
  const cleanPath = cleanRepoPath(params.path);
  const now = Date.now();

  const [existingStaged] = await db
    .select()
    .from(stagedChanges)
    .where(
      and(
        eq(stagedChanges.sessionId, params.sessionId),
        eq(stagedChanges.path, cleanPath),
        eq(stagedChanges.status, "staged")
      )
    )
    .limit(1);

  if (existingStaged) {
    // If file only existed as a staged creation, simply remove the staged change
    if (existingStaged.action === "create") {
      await db
        .delete(stagedChanges)
        .where(eq(stagedChanges.id, existingStaged.id));
      return { deletedStagedCreation: true };
    }
    const updated = {
      action: "delete",
      proposedContent: "",
      summary: params.summary || `Delete ${cleanPath}`,
      updatedAt: now,
    };
    await db
      .update(stagedChanges)
      .set(updated)
      .where(eq(stagedChanges.id, existingStaged.id));
    return {
      deletedStagedCreation: false,
      change: toStagedChangeDTO({ ...existingStaged, ...updated }),
    };
  }

  const remote = await fetchRemoteFileSmart(
    params.owner,
    params.repo,
    cleanPath,
    params.ref
  );

  if (!remote.exists) {
    throw new Error(`远程文件 "${cleanPath}" 不存在，无需删除。`);
  }

  const row = {
    id: nanoid(12),
    sessionId: params.sessionId,
    path: cleanPath,
    action: "delete",
    originalSha: remote.sha,
    originalContent: remote.content,
    proposedContent: "",
    summary: params.summary || `Delete ${cleanPath}`,
    status: "staged",
    createdAt: now,
    updatedAt: now,
  };

  await db.insert(stagedChanges).values(row);
  return { deletedStagedCreation: false, change: toStagedChangeDTO(row) };
}

export async function discardStagedChange(
  sessionId: string,
  changeId: string
): Promise<boolean> {
  const [row] = await db
    .select()
    .from(stagedChanges)
    .where(
      and(
        eq(stagedChanges.id, changeId),
        eq(stagedChanges.sessionId, sessionId),
        eq(stagedChanges.status, "staged")
      )
    )
    .limit(1);

  if (!row) return false;

  await db
    .update(stagedChanges)
    .set({ status: "discarded", updatedAt: Date.now() })
    .where(eq(stagedChanges.id, changeId));

  return true;
}

export async function markChangesCommitted(
  sessionId: string,
  changeIds: string[]
) {
  if (changeIds.length === 0) return;
  await db
    .update(stagedChanges)
    .set({ status: "committed", updatedAt: Date.now() })
    .where(
      and(
        eq(stagedChanges.sessionId, sessionId),
        inArray(stagedChanges.id, changeIds)
      )
    );
}
