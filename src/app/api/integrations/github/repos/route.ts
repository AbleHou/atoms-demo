import { NextResponse } from "next/server";
import {
  getOctokitOrThrow,
  listUserRepos,
} from "@/lib/connectors/github/client";

export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const q = searchParams.get("q") || undefined;
    const octokit = await getOctokitOrThrow();
    const repos = await listUserRepos(octokit, q);
    return NextResponse.json({ repos });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "无法拉取 GitHub 仓库列表";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
