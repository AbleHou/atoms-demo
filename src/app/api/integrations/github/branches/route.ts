import { NextResponse } from "next/server";
import {
  getOctokitOrThrow,
  listRepoBranches,
} from "@/lib/connectors/github/client";

export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const owner = searchParams.get("owner");
    const repo = searchParams.get("repo");
    if (!owner || !repo) {
      return NextResponse.json(
        { error: "缺少 owner 或 repo 参数" },
        { status: 400 }
      );
    }

    const octokit = await getOctokitOrThrow();
    const branches = await listRepoBranches(octokit, owner, repo);
    return NextResponse.json({ branches });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "无法拉取分支列表";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
