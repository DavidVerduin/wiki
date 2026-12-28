import http from "node:http";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { readFileSync, existsSync, mkdirSync, writeFileSync, createReadStream, statSync } from "node:fs";
import { join, extname, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { openDb } from "./db.js";
import { render } from "./markdown.js";
import { findSensitive } from "./sensitive.js";

const PUBLIC_DIR = join(fileURLToPath(new URL("..", import.meta.url)), "public");
const SLUG = /^[a-z0-9][a-z0-9-]{0,63}$/;
const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp" };
const IMG = { "image/png": ".png", "image/jpeg": ".jpg", "image/webp": ".webp" };
// Todo el código y los estilos son ficheros propios: nada incrustado en la página ni traído de fuera.
const SAFE = {
  "content-security-policy": "default-src 'self'; img-src 'self' https: data:; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
  "x-content-type-options": "nosniff", "referrer-policy": "same-origin", "permissions-policy": "camera=(), microphone=(), geolocation=()",
};
const WINDOW = 900_000, MAX_IP = 5, MAX_ALL = 50;
const sha = (t) => createHash("sha256").update(t).digest("hex");
const same = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && timingSafeEqual(x, y); };

export function createApp({ dataDir, adminPassword, apiToken, log = () => {} }) {
  mkdirSync(join(dataDir, "uploads"), { recursive: true });
  const db = openDb(dataDir === ":memory:" ? ":memory:" : join(dataDir, "wiki.db"));
  // Las sesiones de antes guardaban la llave tal cual (48 caracteres); ahora solo su resumen (64), que no sirve para entrar.
  db.prepare("DELETE FROM sessions WHERE length(token)<>64").run();
  let attempts = new Map(), total = { n: 0, t: 0 };
  const now = () => new Date().toISOString();

  const cookieToken = (req) => /(?:^|;\s*)wiki_session=([\w-]+)/.exec(req.headers.cookie ?? "")?.[1];
  const isAdmin = (req) => {
    const t = cookieToken(req);
    if (t) { const s = db.prepare("SELECT expires_at FROM sessions WHERE token=?").get(sha(t)); if (s && s.expires_at > Date.now()) return true; }
    const b = /^Bearer (.+)$/.exec(req.headers.authorization ?? "")?.[1];
    return Boolean(b && apiToken && same(b, apiToken));
  };

  const send = (res, code, body, headers = {}) => {
    const isStr = typeof body === "string" || Buffer.isBuffer(body);
    res.writeHead(code, { "content-type": "application/json; charset=utf-8", ...headers });
    res.end(isStr ? body : JSON.stringify(body));
  };
  const readBody = (req, max = 5_000_000) => new Promise((ok, ko) => {
    const chunks = []; let n = 0;
    req.on("data", (c) => { n += c.length; if (n > max) { ko(Object.assign(new Error("Cuerpo demasiado grande"), { status: 413 })); req.destroy(); } else chunks.push(c); });
    req.on("end", () => ok(Buffer.concat(chunks))); req.on("error", ko);
  });
  const json = async (req) => { try { return JSON.parse((await readBody(req, 1_000_000)).toString() || "{}"); } catch (e) { throw e.status ? e : Object.assign(new Error("JSON inválido"), { status: 400 }); } };
  const need = (cond, msg, status = 400) => { if (!cond) throw Object.assign(new Error(msg), { status }); };
  // Otra web abierta en el mismo navegador no puede actuar con tu sesión. El CI no manda «Origin» y no le afecta.
  const sameOrigin = (req) => { const o = req.headers.origin; if (!o) return true; try { return new URL(o).host === req.headers.host; } catch { return false; } };
  const sendFile = (res, f, headers = {}) => {
    const file = createReadStream(f);
    file.once("open", () => { res.writeHead(200, { "content-type": MIME[extname(f)] ?? "application/octet-stream", ...headers }); file.pipe(res); });
    file.once("error", (e) => { log(e); if (res.headersSent) res.destroy(); else send(res, 500, { error: "Error interno" }); });
  };
  const vis = (admin) => (admin ? "" : "AND visibility='public'");

  async function route(req, res, url) {
    const p = url.pathname, m = req.method, admin = isAdmin(req);
    let r;
    for (const [k, v] of Object.entries(SAFE)) res.setHeader(k, v);
    need(m === "GET" || m === "HEAD" || sameOrigin(req), "Origen no permitido", 403);
    if (p === "/api/health") return send(res, 200, { status: "ok", version: "0.1.0" });

    if (p === "/api/login" && m === "POST") {
      const { password } = await json(req);
      // Tope por origen y otro entre todos: cambiar de dirección no da más intentos. La lista se vacía en cada periodo.
      if (Date.now() - total.t > WINDOW) { total = { n: 0, t: Date.now() }; attempts = new Map(); }
      const ip = req.socket.remoteAddress ?? "?", n = attempts.get(ip) ?? 0;
      need(n < MAX_IP && total.n < MAX_ALL, "Demasiados intentos", 429);
      if (!password || !same(password, adminPassword)) { attempts.set(ip, n + 1); total.n++; need(false, "Credenciales incorrectas", 401); }
      attempts.delete(ip);
      db.prepare("DELETE FROM sessions WHERE expires_at<=?").run(Date.now());
      const token = randomBytes(24).toString("hex");
      db.prepare("INSERT INTO sessions VALUES (?,?)").run(sha(token), Date.now() + 7 * 864e5);
      return send(res, 200, { ok: true }, { "set-cookie": `wiki_session=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=604800` });
    }
    if (p === "/api/logout" && m === "POST") {
      const t = cookieToken(req); if (t) db.prepare("DELETE FROM sessions WHERE token=?").run(sha(t));
      return send(res, 200, { ok: true }, { "set-cookie": "wiki_session=; Max-Age=0; Path=/" });
    }
    if (p === "/api/me") return send(res, 200, { admin });

    if (p === "/api/projects" && m === "GET") {
      const rows = db.prepare("SELECT slug,name,summary FROM projects ORDER BY sort,name").all();
      const out = rows.map((x) => ({ ...x, pages: db.prepare(`SELECT slug,title,visibility FROM pages WHERE project=? ${vis(admin)} ORDER BY slug`).all(x.slug) }))
        .filter((x) => admin || x.pages.length);
      return send(res, 200, out);
    }
    if ((r = /^\/api\/projects\/([^/]+)$/.exec(p))) {
      const slug = r[1]; need(SLUG.test(slug), "Slug inválido");
      if (m === "PUT") {
        need(admin, "No autorizado", 401); const b = await json(req);
        need(typeof b.name === "string" && b.name.trim(), "name obligatorio");
        db.prepare("INSERT INTO projects(slug,name,summary,sort) VALUES (?,?,?,?) ON CONFLICT(slug) DO UPDATE SET name=excluded.name, summary=excluded.summary, sort=excluded.sort")
          .run(slug, b.name.trim(), String(b.summary ?? ""), Number(b.sort ?? 0));
        return send(res, 200, { ok: true });
      }
      if (m === "DELETE") { need(admin, "No autorizado", 401); db.prepare("DELETE FROM projects WHERE slug=?").run(slug); return send(res, 200, { ok: true }); }
    }
    if ((r = /^\/api\/projects\/([^/]+)\/pages\/([^/]+)$/.exec(p))) {
      const [, project, slug] = r; need(SLUG.test(project) && SLUG.test(slug), "Slug inválido");
      if (m === "GET") {
        const row = db.prepare(`SELECT * FROM pages WHERE project=? AND slug=? ${vis(admin)}`).get(project, slug);
        need(row, "No existe", 404);
        return send(res, 200, { ...row, html: render(row.body) });
      }
      if (m === "PUT") {
        need(admin, "No autorizado", 401); const b = await json(req);
        need(typeof b.title === "string" && b.title.trim(), "title obligatorio");
        const visibility = b.visibility === "public" ? "public" : "private";
        need(db.prepare("SELECT 1 FROM projects WHERE slug=?").get(project), "El proyecto no existe", 404);
        const hits = visibility === "public" ? findSensitive(`${b.title}\n${b.body ?? ""}`) : [];
        if (hits.length) return send(res, 422, { error: "Contenido sensible en una página pública", hits });
        db.prepare("INSERT INTO pages(project,slug,title,body,visibility,updated_at) VALUES (?,?,?,?,?,?) ON CONFLICT(project,slug) DO UPDATE SET title=excluded.title, body=excluded.body, visibility=excluded.visibility, updated_at=excluded.updated_at")
          .run(project, slug, b.title.trim(), String(b.body ?? ""), visibility, now());
        return send(res, 200, { ok: true });
      }
      if (m === "DELETE") { need(admin, "No autorizado", 401); db.prepare("DELETE FROM pages WHERE project=? AND slug=?").run(project, slug); return send(res, 200, { ok: true }); }
    }
    if ((r = /^\/api\/projects\/([^/]+)\/history$/.exec(p)) && m === "GET") {
      need(SLUG.test(r[1]), "Slug inválido");
      const rows = db.prepare(`SELECT * FROM history WHERE project=? ${vis(admin)} ORDER BY created_at DESC, id DESC`).all(r[1]);
      return send(res, 200, rows.map((x) => ({ ...x, screenshots: JSON.parse(x.screenshots), summary_html: render(x.summary) })));
    }
    if (p === "/api/history" && m === "POST") {
      need(admin, "No autorizado", 401); const b = await json(req);
      need(SLUG.test(b.project ?? ""), "project inválido"); need(typeof b.title === "string" && b.title.trim(), "title obligatorio");
      need(db.prepare("SELECT 1 FROM projects WHERE slug=?").get(b.project), "El proyecto no existe", 404);
      const visibility = b.visibility === "private" ? "private" : "public";
      const hits = visibility === "public" ? findSensitive(`${b.title}\n${b.summary ?? ""}`) : [];
      if (hits.length) return send(res, 422, { error: "Contenido sensible en una entrada pública", hits });
      const shots = Array.isArray(b.screenshots) ? b.screenshots.filter((s) => typeof s === "string" && s.startsWith("/uploads/")) : [];
      db.prepare(`INSERT INTO history(project,task,title,summary,pr_url,version,screenshots,tokens_input,tokens_output,category,visibility,created_at)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(project,pr_url) DO UPDATE SET task=excluded.task,title=excluded.title,summary=excluded.summary,version=excluded.version,
        screenshots=excluded.screenshots,tokens_input=excluded.tokens_input,tokens_output=excluded.tokens_output,category=excluded.category,visibility=excluded.visibility`)
        .run(b.project, String(b.task ?? ""), b.title.trim(), String(b.summary ?? ""), String(b.pr_url ?? `manual:${now()}:${randomBytes(3).toString("hex")}`), String(b.version ?? ""), JSON.stringify(shots),
          Number(b.tokens_input ?? 0) | 0, Number(b.tokens_output ?? 0) | 0, String(b.category ?? ""), visibility, now());
      return send(res, 200, { ok: true });
    }
    if (p === "/api/metrics" && m === "GET") {
      const rows = db.prepare(`SELECT project, category, task, SUM(tokens_input) AS tokens_input, SUM(tokens_output) AS tokens_output, COUNT(*) AS entries FROM history WHERE 1=1 ${vis(admin)} GROUP BY project, category, task ORDER BY project, task`).all();
      const byProject = {};
      for (const x of rows) { const a = (byProject[x.project] ??= { tokens_input: 0, tokens_output: 0, entries: 0 }); a.tokens_input += x.tokens_input; a.tokens_output += x.tokens_output; a.entries += x.entries; }
      return send(res, 200, { byTask: rows, byProject });
    }
    if (p === "/api/uploads" && m === "POST") {
      need(admin, "No autorizado", 401);
      const type = (req.headers["content-type"] ?? "").split(";")[0].trim(); need(IMG[type], "Solo png, jpeg o webp", 415);
      const buf = await readBody(req, 5_000_000); need(buf.length > 0, "Vacío");
      const name = `${Date.now()}-${randomBytes(4).toString("hex")}${IMG[type]}`;
      writeFileSync(join(dataDir, "uploads", name), buf);
      return send(res, 201, { url: `/uploads/${name}` });
    }
    if ((r = /^\/uploads\/([\w.-]+)$/.exec(p)) && m === "GET") {
      const f = join(dataDir, "uploads", r[1]); need(existsSync(f), "No existe", 404);
      return sendFile(res, f, { "cache-control": "public, max-age=86400" });
    }
    if (p.startsWith("/api/")) need(false, "No existe", 404);
    // estáticos
    if (m !== "GET") need(false, "Método no permitido", 405);
    let f = normalize(join(PUBLIC_DIR, p === "/" ? "index.html" : p));
    if (!f.startsWith(PUBLIC_DIR) || !existsSync(f) || !statSync(f).isFile()) f = join(PUBLIC_DIR, "index.html");
    return sendFile(res, f);
  }

  const server = http.createServer(async (req, res) => {
    try { await route(req, res, new URL(req.url, "http://x")); }
    catch (e) { const s = e.status ?? 500; if (s === 500) log(e); if (!res.headersSent) send(res, s, { error: s === 500 ? "Error interno" : e.message }); else res.end(); }
  });
  server.db = db;
  return server;
}
