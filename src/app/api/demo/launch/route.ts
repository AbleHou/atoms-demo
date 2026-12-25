import { NextResponse } from "next/server";
import { nanoid } from "nanoid";
import { db } from "@/lib/db";
import { sessions } from "@/lib/db/schema";
import { toSessionSummary } from "@/lib/db/mappers";
import {
  DEMO_BASE_BRANCH,
  DEMO_REPO_NAME,
  DEMO_REPO_OWNER,
} from "@/lib/demo/sandbox-repo";

export async function POST() {
  try {
    const now = Date.now();
    const id = nanoid(12);

    const newSession = {
      id,
      title: "Demo 沙箱 · 修复 Issue #12",
      modelConfigId: null,
      repoOwner: DEMO_REPO_OWNER,
      repoName: DEMO_REPO_NAME,
      baseBranch: DEMO_BASE_BRANCH,
      workingBranch: null,
      mode: "agent",
      autoApproveWrites: false,
      isDemo: true,
      planJson: "[]",
      pinned: false,
      createdAt: now,
      updatedAt: now,
    };

    await db.insert(sessions).values(newSession);

    return NextResponse.json(
      { session: toSessionSummary(newSession, 0) },
      { status: 201 }
    );
  } catch (error) {
    console.error("POST /api/demo/launch error:", error);
    return NextResponse.json(
      { error: "启动内置 Demo 沙箱失败" },
      { status: 500 }
    );
  }
}
