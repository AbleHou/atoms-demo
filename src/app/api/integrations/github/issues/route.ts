import { NextResponse } from "next/server";
import {
  getOctokitOrThrow,
  listIssuesOrPrs,
} from "@/lib/connectors/github/client";
import { DEMO_ISSUES, DEMO_PRS, isDemoRepo } from "@/lib/demo/sandbox-repo";

export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const owner = searchParams.get("owner");
    const repo = searchParams.get("repo");
    const kind = searchParams.get("kind") === "pulls" ? "pulls" : "issues";
    const rawState = searchParams.get("state");
    const state =
      rawState === "closed" || rawState === "all" ? rawState : "open";

    if (!owner || !repo) {
      return NextResponse.json(
        { error: "缺少 owner 或 repo 参数" },
        { status: 400 }
      );
    }

    if (isDemoRepo(owner, repo)) {
      return NextResponse.json({
        items: kind === "pulls" ? DEMO_PRS : DEMO_ISSUES,
      });
    }

    const octokit = await getOctokitOrThrow();
    const items = await listIssuesOrPrs(octokit, owner, repo, kind, state);
    return NextResponse.json({ items });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "无法拉取 Issues / PRs";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
