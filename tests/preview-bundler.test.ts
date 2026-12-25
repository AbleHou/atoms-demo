import { describe, expect, it } from "vitest";
import { bundleAppFilesToHtml } from "@/lib/preview/bundle";
import { DEMO_WEBAPP_FILES, DEMO_WEBAPP_TITLE } from "@/lib/demo/demo-webapp";

describe("web app preview bundler", () => {
  it("inlines referenced CSS and JS files into a self-contained HTML document", () => {
    const html = bundleAppFilesToHtml(DEMO_WEBAPP_FILES, {
      includeErrorBridge: true,
      title: DEMO_WEBAPP_TITLE,
    });

    expect(html).toContain("<style data-file=\"styles.css\">");
    expect(html).toContain("<script data-file=\"app.js\">");
    expect(html).not.toContain('<link rel="stylesheet" href="styles.css"');
    expect(html).not.toContain('<script src="app.js"></script>');
    expect(html).toContain("my-atoms-preview-error");
  });

  it("omits runtime error bridge when exporting standalone HTML", () => {
    const html = bundleAppFilesToHtml(DEMO_WEBAPP_FILES, {
      includeErrorBridge: false,
      title: DEMO_WEBAPP_TITLE,
    });

    expect(html).not.toContain("my-atoms-preview-error");
    expect(html).toContain("AtomBoard");
  });

  it("wraps raw HTML snippets and appends unreferenced CSS/JS assets", () => {
    const html = bundleAppFilesToHtml([
      { path: "index.html", content: "<div id='root'>Hello</div>" },
      { path: "extra.css", content: "#root { color: red; }" },
      { path: "extra.js", content: "console.log('ready');" },
    ]);

    expect(html).toContain("<!DOCTYPE html>");
    expect(html).toContain("<style data-file=\"extra.css\">");
    expect(html).toContain("<script data-file=\"extra.js\">");
  });
});
