import { NextResponse } from "next/server";
import { readOverlayFile } from "@/lib/workspace/staging";
import {
  getOctokitOrThrow,
  getRemoteFile,
} from "@/lib/connectors/github/client";
import { getDemoRemoteFile, isDemoRepo } from "@/lib/demo/sandbox-repo";

export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const owner = searchParams.get("owner");
    const repo = searchParams.get("repo");
    const ref = searchParams.get("ref") || "main";
    const filePath = searchParams.get("path");
    const sessionId = searchParams.get("sessionId");

    if (!owner || !repo || !filePath) {
      return NextResponse.json(
        { error: "缺少 owner / repo / path 参数" },
        { status: 400 }
      );
    }

    if (sessionId) {
      const file = await readOverlayFile({
        sessionId,
        owner,
        repo,
        ref,
        path: filePath,
      });
      return NextResponse.json({ file });
    }

    if (isDemoRepo(owner, repo)) {
      return NextResponse.json({
        file: { ...getDemoRemoteFile(filePath), isStaged: false },
      });
    }

    const octokit = await getOctokitOrThrow();
    const remote = await getRemoteFile(octokit, owner, repo, filePath, ref);
    return NextResponse.json({
      file: {
        ...remote,
        isStaged: false,
      },
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "无法读取远程文件";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
