#!/usr/bin/env node
// Importa ficheros .md de una carpeta como páginas de un proyecto (y opcionalmente el historial.md como página).
// Uso: node scripts/import-pages.mjs <url> <token> <slug-proyecto> "<Nombre>" "<resumen>" <carpeta> [public|private]
import { readdirSync, readFileSync } from "node:fs";
import { join, basename } from "node:path";
const [url, token, project, name, summary, dir, vis = "private"] = process.argv.slice(2);
if (!dir) { console.error("Uso: import-pages.mjs <url> <token> <proyecto> <nombre> <resumen> <carpeta> [public|private]"); process.exit(2); }
const call = async (path, method, body) => {
  const r = await fetch(url + path, { method, headers: { "content-type": "application/json", authorization: `Bearer ${token}` }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(`${method} ${path}: ${r.status} ${JSON.stringify(j)}`); return j;
};
await call(`/api/projects/${project}`, "PUT", { name, summary });
for (const f of readdirSync(dir).filter((x) => x.endsWith(".md"))) {
  const slug = basename(f, ".md"); if (slug === "historial") continue; // el historial va por /api/history
  const body = readFileSync(join(dir, f), "utf8");
  const title = body.match(/^# (.+)$/m)?.[1] ?? slug;
  try { await call(`/api/projects/${project}/pages/${slug}`, "PUT", { title, body, visibility: vis }); console.log("ok", slug, vis); }
  catch (e) { await call(`/api/projects/${project}/pages/${slug}`, "PUT", { title, body, visibility: "private" }); console.log("privada (contenido sensible)", slug); }
}
