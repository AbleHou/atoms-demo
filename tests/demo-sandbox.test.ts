import { describe, expect, it } from "vitest";
import {
  DEMO_REPO_NAME,
  DEMO_REPO_OWNER,
  getDemoIssueDetail,
  getDemoPrDetailWithFiles,
  getDemoRemoteFile,
  getDemoRepoTree,
  isDemoRepo,
  searchDemoRepoCode,
} from "@/lib/demo/sandbox-repo";

describe("demo sandbox repository", () => {
  it("identifies the built-in demo repository accurately", () => {
    expect(isDemoRepo(DEMO_REPO_OWNER, DEMO_REPO_NAME)).toBe(true);
    expect(isDemoRepo("octocat", "Hello-World")).toBe(false);
    expect(isDemoRepo(null, null)).toBe(false);
  });

  it("returns structured file tree and supports path prefix filtering", () => {
    const full = getDemoRepoTree();
    expect(full.truncated).toBe(false);
    expect(full.items.some((i) => i.path === "src" && i.type === "tree")).toBe(
      true
    );
    expect(
      full.items.some((i) => i.path === "src/queue.ts" && i.type === "blob")
    ).toBe(true);

    const srcOnly = getDemoRepoTree("src");
    expect(srcOnly.items.every((i) => i.path === "src" || i.path.startsWith("src/"))).toBe(
      true
    );
  });

  it("reads files, searches code, and exposes Issue #12 and PR #18 details", () => {
    const queue = getDemoRemoteFile("src/queue.ts");
    expect(queue.exists).toBe(true);
    expect(queue.content).toContain("InMemoryTaskQueue");

    const missing = getDemoRemoteFile("src/nonexistent.ts");
    expect(missing.exists).toBe(false);

    const search = searchDemoRepoCode("leaseOwner");
    expect(search.totalCount).toBeGreaterThan(0);
    expect(search.items.some((i) => i.path === "src/queue.ts")).toBe(true);

    const issue12 = getDemoIssueDetail(12);
    expect(issue12.title).toContain("leaseToken");
    expect(issue12.comments.length).toBeGreaterThan(0);

    const pr18 = getDemoPrDetailWithFiles(18);
    expect(pr18.files[0]?.filename).toBe("src/backoff.ts");
  });
});
