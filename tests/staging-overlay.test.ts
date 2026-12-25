import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { nanoid } from "nanoid";
import { db } from "@/lib/db";
import { sessions } from "@/lib/db/schema";
import {
  DEMO_BASE_BRANCH,
  DEMO_REPO_NAME,
  DEMO_REPO_OWNER,
} from "@/lib/demo/sandbox-repo";
import {
  discardStagedChange,
  listStagedChanges,
  markChangesCommitted,
  readOverlayFile,
  stageDeleteFile,
  stagePatchFile,
  stageWriteFile,
} from "@/lib/workspace/staging";

describe("virtual staging overlay & patch layer", () => {
  let sessionId: string;

  beforeEach(async () => {
    sessionId = `test_${nanoid(10)}`;
    const now = Date.now();
    await db.insert(sessions).values({
      id: sessionId,
      title: "Unit Test Staging Session",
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
    });
  });

  afterEach(async () => {
    await db.delete(sessions).where(eq(sessions.id, sessionId));
  });

  it("overlays staged patches transparently when reading files", async () => {
    const before = await readOverlayFile({
      sessionId,
      owner: DEMO_REPO_OWNER,
      repo: DEMO_REPO_NAME,
      ref: DEMO_BASE_BRANCH,
      path: "src/types.ts",
    });
    expect(before.exists).toBe(true);
    expect(before.isStaged).toBe(false);
    expect(before.content).not.toContain("leaseToken");

    const staged = await stagePatchFile({
      sessionId,
      owner: DEMO_REPO_OWNER,
      repo: DEMO_REPO_NAME,
      ref: DEMO_BASE_BRANCH,
      path: "src/types.ts",
      target: "  leaseOwner: string | null;",
      replacement: "  leaseOwner: string | null;\n  leaseToken: string | null;",
      summary: "Add leaseToken field",
    });

    expect(staged.action).toBe("update");
    expect(staged.originalContent).not.toContain("leaseToken");
    expect(staged.proposedContent).toContain("leaseToken");

    const after = await readOverlayFile({
      sessionId,
      owner: DEMO_REPO_OWNER,
      repo: DEMO_REPO_NAME,
      ref: DEMO_BASE_BRANCH,
      path: "src/types.ts",
    });
    expect(after.exists).toBe(true);
    expect(after.isStaged).toBe(true);
    expect(after.stagedAction).toBe("update");
    expect(after.content).toContain("leaseToken");
  });

  it("rejects patches whose target is missing or ambiguous", async () => {
    await expect(
      stagePatchFile({
        sessionId,
        owner: DEMO_REPO_OWNER,
        repo: DEMO_REPO_NAME,
        ref: DEMO_BASE_BRANCH,
        path: "src/types.ts",
        target: "NON_EXISTENT_SYMBOL_XYZ",
        replacement: "X",
      })
    ).rejects.toThrow("未找到精确匹配");

    await expect(
      stagePatchFile({
        sessionId,
        owner: DEMO_REPO_OWNER,
        repo: DEMO_REPO_NAME,
        ref: DEMO_BASE_BRANCH,
        path: "src/types.ts",
        target: "string",
        replacement: "number",
      })
    ).rejects.toThrow("出现了多次");
  });

  it("handles file creation, deletion, discard, and commit lifecycle cleanly", async () => {
    // 1. Create a brand-new file -> deleting it removes the staged creation completely
    await stageWriteFile({
      sessionId,
      owner: DEMO_REPO_OWNER,
      repo: DEMO_REPO_NAME,
      ref: DEMO_BASE_BRANCH,
      path: "src/temp-helper.ts",
      content: "export const x = 1;\n",
      summary: "Create temp helper",
    });
    expect((await listStagedChanges(sessionId)).map((c) => c.path)).toEqual([
      "src/temp-helper.ts",
    ]);

    const delTemp = await stageDeleteFile({
      sessionId,
      owner: DEMO_REPO_OWNER,
      repo: DEMO_REPO_NAME,
      ref: DEMO_BASE_BRANCH,
      path: "src/temp-helper.ts",
    });
    expect(delTemp.deletedStagedCreation).toBe(true);
    expect(await listStagedChanges(sessionId)).toHaveLength(0);

    // 2. Delete an existing remote file -> overlay reports deleted -> discard restores remote
    const delRemote = await stageDeleteFile({
      sessionId,
      owner: DEMO_REPO_OWNER,
      repo: DEMO_REPO_NAME,
      ref: DEMO_BASE_BRANCH,
      path: "README.md",
      summary: "Remove old README",
    });
    expect(delRemote.change?.action).toBe("delete");

    const overlaid = await readOverlayFile({
      sessionId,
      owner: DEMO_REPO_OWNER,
      repo: DEMO_REPO_NAME,
      ref: DEMO_BASE_BRANCH,
      path: "README.md",
    });
    expect(overlaid.exists).toBe(false);
    expect(overlaid.stagedAction).toBe("delete");

    const discarded = await discardStagedChange(sessionId, delRemote.change!.id);
    expect(discarded).toBe(true);
    expect(await listStagedChanges(sessionId)).toHaveLength(0);

    // 3. Stage + mark committed clears active staged list
    const created = await stageWriteFile({
      sessionId,
      owner: DEMO_REPO_OWNER,
      repo: DEMO_REPO_NAME,
      ref: DEMO_BASE_BRANCH,
      path: "src/new-feature.ts",
      content: "export const ready = true;\n",
    });
    await markChangesCommitted(sessionId, [created.id]);
    expect(await listStagedChanges(sessionId)).toHaveLength(0);
  });
});
