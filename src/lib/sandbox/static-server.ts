/**
 * Zero-dependency Node.js HTTP server auto-injected into per-task sandboxes
 * when the generated project consists of static HTML/CSS/JS files without a custom server.js.
 * Also provides /api/_health and file-backed /api/_kv persistence inside the isolated container!
 */
export const DEFAULT_STATIC_SERVER_FILENAME = "_atoms_serve.mjs";

export const DEFAULT_STATIC_SERVER_SOURCE = `import http from "node:http";
import fs from "node:fs";
import path from "node:path";

const PORT = Number(process.env.PORT) || 4000;
const HOST = process.env.HOST || "0.0.0.0";
const ROOT = process.cwd();
const PUBLIC_DIR = fs.existsSync(path.join(ROOT, "public")) ? path.join(ROOT, "public") : ROOT;
const DATA_DIR = path.join(ROOT, "data");
const KV_FILE = path.join(DATA_DIR, "kv.json");

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".ico": "image/x-icon",
  ".txt": "text/plain; charset=utf-8",
};

function readKv() {
  try {
    return JSON.parse(fs.readFileSync(KV_FILE, "utf8"));
  } catch {
    return {};
  }
}

function writeKv(data) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(KV_FILE, JSON.stringify(data, null, 2), "utf8");
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url || "/", "http://localhost");
  const pathname = decodeURIComponent(url.pathname);

  if (pathname === "/api/_health") {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ ok: true, pid: process.pid, uptime: process.uptime() }));
    return;
  }

  if (pathname === "/api/_kv") {
    if (req.method === "GET") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify(readKv()));
      return;
    }
    if (req.method === "POST" || req.method === "PUT") {
      let body = "";
      req.on("data", (c) => { body += c; });
      req.on("end", () => {
        try {
          const parsed = JSON.parse(body || "{}");
          const current = readKv();
          const merged = { ...current, ...parsed };
          writeKv(merged);
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify(merged));
        } catch (err) {
          res.writeHead(400, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: String(err) }));
        }
      });
      return;
    }
  }

  let rel = pathname === "/" ? "index.html" : pathname.replace(/^\\/+/, "");
  let fullPath = path.resolve(PUBLIC_DIR, rel);
  if (!fullPath.startsWith(PUBLIC_DIR)) {
    res.writeHead(403);
    res.end("Forbidden");
    return;
  }

  if (!fs.existsSync(fullPath) || fs.statSync(fullPath).isDirectory()) {
    const fallback = path.join(PUBLIC_DIR, "index.html");
    if (fs.existsSync(fallback)) {
      fullPath = fallback;
    } else {
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Not Found: " + rel);
      return;
    }
  }

  const ext = path.extname(fullPath).toLowerCase();
  res.writeHead(200, { "Content-Type": MIME[ext] || "application/octet-stream" });
  fs.createReadStream(fullPath).pipe(res);
});

server.listen(PORT, HOST, () => {
  console.log(\`[my-atoms-sandbox] listening on http://\${HOST}:\${PORT}\`);
});
`;
