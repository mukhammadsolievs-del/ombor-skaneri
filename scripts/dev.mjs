// Mahalliy sinov serveri (Netlify CLI'siz): public/ sahifalari + /api → netlify/functions/api.mjs
//   npm run dev          — .env dagi DATABASE_URL (Neon) bilan
//   npm run dev:local    — Neon'siz: kompyuterdagi vaqtinchalik PostgreSQL (PGlite, .pglite/ papkasi)
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import api, { useSqlForTests } from "../netlify/functions/api.mjs";

const PORT = Number(process.env.PORT) || 8888;
const ROOT = fileURLToPath(new URL("../public/", import.meta.url));
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".webmanifest": "application/manifest+json", ".svg": "image/svg+xml", ".png": "image/png" };

let dbLabel = "Neon (DATABASE_URL)";
if (process.argv.includes("--local") || !process.env.DATABASE_URL) {
  const { pgliteSql } = await import("./pglite-sql.mjs");
  useSqlForTests(pgliteSql(process.env.PGLITE_DIR || "./.pglite"));
  dbLabel = "mahalliy PGlite (.pglite/)";
}

createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  try {
    if (url.pathname.startsWith("/api/")) {
      const chunks = []; for await (const c of req) chunks.push(c);
      const body = chunks.length ? Buffer.concat(chunks) : undefined;
      const r = await api(new Request(url, { method: req.method, headers: req.headers, body: req.method === "GET" ? undefined : body }));
      res.writeHead(r.status, Object.fromEntries(r.headers)); res.end(Buffer.from(await r.arrayBuffer()));
      return;
    }
    const rel = normalize(decodeURIComponent(url.pathname === "/" ? "/index.html" : url.pathname)).replace(/^[\\/]+/, "");
    if (rel.startsWith("..")) { res.writeHead(403); res.end(); return; }
    const data = await readFile(join(ROOT, rel));
    res.writeHead(200, { "content-type": TYPES[extname(rel)] || "application/octet-stream", "cache-control": "no-cache" }); res.end(data);
  } catch (e) {
    res.writeHead(e && e.code === "ENOENT" ? 404 : 500); res.end(e && e.code === "ENOENT" ? "Topilmadi" : String(e));
  }
}).listen(PORT, () => console.log(`http://localhost:${PORT}  · baza: ${dbLabel}`));
