import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/lib/db";
import { sessions } from "@/lib/db/schema";
import {
  discardStagedChange,
  listStagedChanges,
  markChangesCommitted,
} from "@/lib/workspace/staging";
import {
  commitChangesAtomically,
  createPullRequest,
  getOctokitOrThrow,
} from "@/lib/connectors/github/client";
import { isDemoRepo } from "@/lib/demo/sandbox-repo";

const manualCommitSchema = z.object({
  branchName: z.string().trim().min(1, "请填写目标分支名"),
  commitMessage: z.string().trim().min(1, "请填写 Commit 信息"),
  createPr: z.boolean().default(true),
  prTitle: z.string().trim().optional(),
  prBody: z.string().trim().optional(),
});

export async function GET(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const changes = await listStagedChanges(id);
    return NextResponse.json({ changes });
  } catch (error) {
    console.error("GET /api/sessions/[id]/changes error:", error);
    return NextResponse.json(
      { error: "获取暂存改动失败" },
      { status: 500 }
    );
  }
}

export async function DELETE(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const { searchParams } = new URL(req.url);
    const changeId = searchParams.get("changeId");
    if (!changeId) {
      return NextResponse.json({ error: "缺少 changeId" }, { status: 400 });
    }

    const ok = await discardStagedChange(id, changeId);
    if (!ok) {
      return NextResponse.json({ error: "暂存记录不存在" }, { status: 404 });
    }

    const remaining = await listStagedChanges(id);
    return NextResponse.json({ ok: true, changes: remaining });
  } catch (error) {
    console.error("DELETE /api/sessions/[id]/changes error:", error);
    return NextResponse.json(
      { error: "撤销暂存改动失败" },
      { status: 500 }
    );
  }
}

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const [session] = await db
      .select()
      .from(sessions)
      .where(eq(sessions.id, id));

    if (!session) {
      return NextResponse.json({ error: "会话不存在" }, { status: 404 });
    }

    if (!session.repoOwner || !session.repoName) {
      return NextResponse.json(
        { error: "当前会话未绑定 GitHub 仓库" },
        { status: 400 }
      );
    }

    const body = await req.json();
    const parsed = manualCommitSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "参数错误" },
        { status: 400 }
      );
    }

    const staged = await listStagedChanges(id);
    if (staged.length === 0) {
      return NextResponse.json(
        { error: "当前没有待提交的暂存文件" },
        { status: 400 }
      );
    }

    const baseBranch = session.baseBranch || "main";

    if (isDemoRepo(session.repoOwner, session.repoName)) {
      const fakeSha = `demo${Date.now().toString(16).slice(-7)}a91f`;
      await markChangesCommitted(
        id,
        staged.map((s) => s.id)
      );
      await db
        .update(sessions)
        .set({
          workingBranch: parsed.data.branchName,
          updatedAt: Date.now(),
        })
        .where(eq(sessions.id, id));

      const pullRequest =
        parsed.data.createPr && parsed.data.branchName !== baseBranch
          ? {
              number: 19,
              title: parsed.data.prTitle || parsed.data.commitMessage,
              htmlUrl: `https://github.com/${session.repoOwner}/${session.repoName}/pull/19`,
              state: "open",
            }
          : null;

      return NextResponse.json({
        ok: true,
        simulated: true,
        commit: {
          branch: parsed.data.branchName,
          branchCreated: true,
          commitSha: fakeSha,
          commitUrl: `https://github.com/${session.repoOwner}/${session.repoName}/commit/${fakeSha}`,
          filesCount: staged.length,
        },
        pullRequest,
        changes: [],
      });
    }

    const octokit = await getOctokitOrThrow();
    const commit = await commitChangesAtomically(octokit, {
      owner: session.repoOwner,
      repo: session.repoName,
      baseBranch,
      targetBranch: parsed.data.branchName,
      commitMessage: parsed.data.commitMessage,
      changes: staged.map((s) => ({
        path: s.path,
        action: s.action,
        proposedContent: s.proposedContent,
      })),
    });

    await markChangesCommitted(
      id,
      staged.map((s) => s.id)
    );

    await db
      .update(sessions)
      .set({
        workingBranch: parsed.data.branchName,
        updatedAt: Date.now(),
      })
      .where(eq(sessions.id, id));

    let pullRequest = null;
    if (parsed.data.createPr && parsed.data.branchName !== baseBranch) {
      pullRequest = await createPullRequest(octokit, {
        owner: session.repoOwner,
        repo: session.repoName,
        head: parsed.data.branchName,
        base: baseBranch,
        title: parsed.data.prTitle || parsed.data.commitMessage,
        body:
          parsed.data.prBody ||
          `Committed ${staged.length} file(s) from My Atoms virtual workspace.\n\n${staged
            .map((s) => `- \`${s.path}\` (${s.action}): ${s.summary}`)
            .join("\n")}`,
      });
    }

    return NextResponse.json({
      ok: true,
      commit,
      pullRequest,
      changes: [],
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "提交至 GitHub 失败";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
