import { NextResponse } from "next/server";
import {
  recoverTaskSandbox,
  resolveLiveSandboxUpstream,
} from "@/lib/sandbox/manager";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ERROR_BRIDGE_TAG = `<script>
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

function injectHtmlBaseAndBridge(html: string, baseHref: string): string {
  const baseTag = `<base href="${baseHref}" />`;
  let out = html;
  if (!/<base\s/i.test(out)) {
    if (/<head[\s>]/i.test(out)) {
      out = out.replace(/<head([^>]*)>/i, `<head$1>\n  ${baseTag}\n  ${ERROR_BRIDGE_TAG}`);
    } else {
      out = `${baseTag}\n${ERROR_BRIDGE_TAG}\n${out}`;
    }
  } else if (!out.includes("my-atoms-preview-error")) {
    if (/<\/head>/i.test(out)) {
      out = out.replace(/<\/head>/i, `${ERROR_BRIDGE_TAG}\n</head>`);
    }
  }
  return out;
}

async function handleProxy(
  req: Request,
  context: { params: Promise<{ sessionId: string; path?: string[] }> }
) {
  const { sessionId, path: pathParts = [] } = await context.params;
  const reqUrl = new URL(req.url);
  const subPath = pathParts.join("/");
  const query = reqUrl.search || "";

  let bodyBuf: ArrayBuffer | undefined;
  if (req.method !== "GET" && req.method !== "HEAD") {
    bodyBuf = await req.arrayBuffer();
  }

  const forwardHeaders = new Headers();
  const contentType = req.headers.get("content-type");
  if (contentType) forwardHeaders.set("content-type", contentType);
  const accept = req.headers.get("accept");
  if (accept) forwardHeaders.set("accept", accept);

  const attemptFetch = async (upstreamBase: string) => {
    const targetUrl = `${upstreamBase}/${subPath}${query}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    try {
      return await fetch(targetUrl, {
        method: req.method,
        headers: forwardHeaders,
        body: bodyBuf && bodyBuf.byteLength > 0 ? bodyBuf : undefined,
        redirect: "manual",
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timer);
    }
  };

  try {
    let { upstreamBase, instance } = await resolveLiveSandboxUpstream(sessionId);
    let upstreamRes: Response;

    try {
      upstreamRes = await attemptFetch(upstreamBase);
    } catch {
      // Container/process crashed right before request: auto-recover once from SQLite snapshot and retry!
      const recovered = await recoverTaskSandbox(
        sessionId,
        "代理转发连接失败，自动从持久化快照重建沙箱并重试请求"
      );
      instance = recovered.instance;
      upstreamBase =
        instance.runtimeMode === "docker"
          ? `http://${instance.containerName}:${instance.port}`
          : `http://127.0.0.1:${instance.port}`;
      upstreamRes = await attemptFetch(upstreamBase);
    }

    const resHeaders = new Headers();
    const respContentType =
      upstreamRes.headers.get("content-type") || "application/octet-stream";
    resHeaders.set("content-type", respContentType);
    resHeaders.set("cache-control", "no-store");
    resHeaders.set("x-atoms-sandbox-runtime", instance.runtimeMode);
    if (instance.containerId) {
      resHeaders.set("x-atoms-sandbox-container", instance.containerId);
    }
    if (instance.activeVersion) {
      resHeaders.set("x-atoms-sandbox-version", `v${instance.activeVersion}`);
    }

    if (respContentType.includes("text/html")) {
      const rawHtml = await upstreamRes.text();
      const baseHref = `/api/sandbox/${encodeURIComponent(sessionId)}/proxy/`;
      const patched = injectHtmlBaseAndBridge(rawHtml, baseHref);
      return new Response(patched, {
        status: upstreamRes.status,
        headers: resHeaders,
      });
    }

    const buf = await upstreamRes.arrayBuffer();
    return new Response(buf, {
      status: upstreamRes.status,
      headers: resHeaders,
    });
  } catch (error) {
    const msg = error instanceof Error ? error.message : "沙箱代理请求失败";
    return NextResponse.json({ error: msg }, { status: 502 });
  }
}

export const GET = handleProxy;
export const POST = handleProxy;
export const PUT = handleProxy;
export const PATCH = handleProxy;
export const DELETE = handleProxy;
export const OPTIONS = handleProxy;
export const HEAD = handleProxy;
