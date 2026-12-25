import type { AppArtifactFile } from "@/lib/types";

const RUNTIME_ERROR_BRIDGE = `<script>
(function(){
  function sendErr(msg){
    try { window.parent.postMessage({ type: "my-atoms-preview-error", message: String(msg) }, "*"); } catch (e) {}
  }
  window.addEventListener("error", function(e){
    sendErr((e.message || "Runtime error") + (e.lineno ? " (line " + e.lineno + ")" : ""));
  });
  window.addEventListener("unhandledrejection", function(e){
    var r = e.reason;
    sendErr("Unhandled Promise Rejection: " + (r && r.message ? r.message : String(r)));
  });
})();
</script>`;

function normalizePath(p: string): string {
  return p.trim().replace(/^\.?\//, "");
}

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Bundles a multi-file HTML/CSS/JS web application into a single self-contained HTML document
 * suitable for rendering inside a sandboxed <iframe srcDoc> or downloading as a standalone .html file.
 */
export function bundleAppFilesToHtml(
  files: AppArtifactFile[],
  options: { includeErrorBridge?: boolean; title?: string } = {}
): string {
  const { includeErrorBridge = true, title = "My Atoms App Preview" } = options;

  const normalized = files.map((f) => ({
    path: normalizePath(f.path),
    content: f.content,
  }));

  const htmlFile =
    normalized.find((f) => f.path.toLowerCase() === "index.html") ||
    normalized.find((f) => f.path.toLowerCase().endsWith(".html"));

  const cssFiles = normalized.filter((f) => f.path.toLowerCase().endsWith(".css"));
  const jsFiles = normalized.filter((f) => f.path.toLowerCase().endsWith(".js"));

  let html = htmlFile?.content || "";
  if (!html.trim()) {
    html = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${title}</title>
</head>
<body>
  <div id="app"></div>
</body>
</html>`;
  } else if (!/<html[\s>]/i.test(html)) {
    html = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${title}</title>
</head>
<body>
${html}
</body>
</html>`;
  }

  // Inline referenced CSS files; append unreferenced CSS files before </head>
  const inlinedCssPaths = new Set<string>();
  for (const css of cssFiles) {
    const baseName = css.path.split("/").pop() || css.path;
    const linkPattern = new RegExp(
      `<link[^>]*href=["'](?:\\.\\/)?(?:${escapeRegex(css.path)}|${escapeRegex(
        baseName
      )})["'][^>]*>`,
      "gi"
    );
    if (linkPattern.test(html)) {
      html = html.replace(
        linkPattern,
        () => `<style data-file="${css.path}">\n${css.content}\n</style>`
      );
      inlinedCssPaths.add(css.path);
    }
  }

  const remainingCss = cssFiles
    .filter((c) => !inlinedCssPaths.has(c.path))
    .map((c) => `<style data-file="${c.path}">\n${c.content}\n</style>`)
    .join("\n");

  // Inline referenced JS files; append unreferenced JS files before </body>
  const inlinedJsPaths = new Set<string>();
  for (const js of jsFiles) {
    const baseName = js.path.split("/").pop() || js.path;
    const scriptPattern = new RegExp(
      `<script[^>]*src=["'](?:\\.\\/)?(?:${escapeRegex(js.path)}|${escapeRegex(
        baseName
      )})["'][^>]*>\\s*<\\/script>`,
      "gi"
    );
    if (scriptPattern.test(html)) {
      html = html.replace(
        scriptPattern,
        () => `<script data-file="${js.path}">\n${js.content}\n</script>`
      );
      inlinedJsPaths.add(js.path);
    }
  }

  const remainingJs = jsFiles
    .filter((j) => !inlinedJsPaths.has(j.path))
    .map((j) => `<script data-file="${j.path}">\n${j.content}\n</script>`)
    .join("\n");

  const headInjections = [
    includeErrorBridge ? RUNTIME_ERROR_BRIDGE : "",
    remainingCss,
  ]
    .filter(Boolean)
    .join("\n");

  if (headInjections) {
    if (/<\/head>/i.test(html)) {
      html = html.replace(/<\/head>/i, () => `${headInjections}\n</head>`);
    } else if (/<body[\s>]/i.test(html)) {
      html = html.replace(/<body/i, () => `${headInjections}\n<body`);
    } else {
      html = `${headInjections}\n${html}`;
    }
  }

  if (remainingJs) {
    if (/<\/body>/i.test(html)) {
      html = html.replace(/<\/body>/i, () => `${remainingJs}\n</body>`);
    } else {
      html = `${html}\n${remainingJs}`;
    }
  }

  return html;
}
