import { NextResponse } from "next/server";
import {
  getOctokitOrThrow,
  getRepoTree,
} from "@/lib/connectors/github/client";
import { getDemoRepoTree, isDemoRepo } from "@/lib/demo/sandbox-repo";

export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const owner = searchParams.get("owner");
    const repo = searchParams.get("repo");
    const ref = searchParams.get("ref") || "main";
    const path = searchParams.get("path") || undefined;

    if (!owner || !repo) {
      return NextResponse.json(
        { error: "缺少 owner 或 repo 参数" },
        { status: 400 }
      );
    }

    if (isDemoRepo(owner, repo)) {
      return NextResponse.json(getDemoRepoTree(path));
    }

    const octokit = await getOctokitOrThrow();
    const tree = await getRepoTree(octokit, owner, repo, ref, path);
    return NextResponse.json(tree);
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "无法拉取仓库文件树";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
