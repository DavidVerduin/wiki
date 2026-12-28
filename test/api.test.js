import { test, before, after } from "node:test";
import assert from "node:assert";
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "../src/app.js";

let srv, base, cookie;
const call = async (path, { method = "GET", body, headers = {}, raw } = {}) => {
  const r = await fetch(base + path, { method, headers: { ...(body ? { "content-type": "application/json" } : {}), ...(cookie ? { cookie } : {}), ...headers }, body: raw ?? (body ? JSON.stringify(body) : undefined) });
  return { status: r.status, json: await r.json().catch(() => null), headers: r.headers };
};
before(async () => {
  srv = createApp({ dataDir: ":memory:", adminPassword: "secreto-de-prueba", apiToken: "tok-ci-123" });
  await new Promise((ok) => srv.listen(0, ok)); base = `http://127.0.0.1:${srv.address().port}`;
});
after(() => srv.close());

test("health", async () => assert.equal((await call("/api/health")).json.status, "ok"));
test("escritura sin sesión: 401", async () => assert.equal((await call("/api/projects/ws", { method: "PUT", body: { name: "x" } })).status, 401));
test("login incorrecto 401 y correcto da cookie", async () => {
  assert.equal((await call("/api/login", { method: "POST", body: { password: "no" } })).status, 401);
  const r = await call("/api/login", { method: "POST", body: { password: "secreto-de-prueba" } });
  assert.equal(r.status, 200); cookie = r.headers.get("set-cookie").split(";")[0];
  assert.equal((await call("/api/me")).json.admin, true);
});
test("flujo: proyecto, páginas pública/privada y visibilidad", async () => {
  assert.equal((await call("/api/projects/ws", { method: "PUT", body: { name: "Web Scrapper", summary: "scraps" } })).status, 200);
  await call("/api/projects/ws/pages/explicacion", { method: "PUT", body: { title: "Explicación", body: "# Hola", visibility: "public" } });
  await call("/api/projects/ws/pages/servidor", { method: "PUT", body: { title: "Servidor", body: "interno", visibility: "private" } });
  const admin = (await call("/api/projects")).json[0].pages.length;
  const saved = cookie; cookie = null;
  const anon = await call("/api/projects");
  assert.equal(admin, 2); assert.equal(anon.json[0].pages.length, 1);
  assert.equal((await call("/api/projects/ws/pages/servidor")).status, 404);
  assert.match((await call("/api/projects/ws/pages/explicacion")).json.html, /<h1>Hola<\/h1>/);
  cookie = saved;
});
test("página pública con datos sensibles: 422", async () => {
  const r = await call("/api/projects/ws/pages/malo", { method: "PUT", body: { title: "x", body: "mi NAS en 192.168.1.20", visibility: "public" } });
  assert.equal(r.status, 422); assert.ok(r.json.hits.length);
  assert.equal((await call("/api/projects/ws/pages/malo", { method: "PUT", body: { title: "x", body: "mi NAS en 192.168.1.20", visibility: "private" } })).status, 200);
});
test("historial por token de API, idempotente por PR, y métricas", async () => {
  const saved = cookie; cookie = null;
  const e = { project: "ws", task: "T24", title: "Cambio", summary: "Resumen", pr_url: "https://github.com/x/y/pull/1", tokens_input: 100, tokens_output: 50, category: "desarrollo" };
  assert.equal((await call("/api/history", { method: "POST", body: e })).status, 401);
  const h = { authorization: "Bearer tok-ci-123" };
  assert.equal((await call("/api/history", { method: "POST", body: e, headers: h })).status, 200);
  assert.equal((await call("/api/history", { method: "POST", body: { ...e, tokens_output: 70 }, headers: h })).status, 200);
  const hist = (await call("/api/projects/ws/history")).json;
  assert.equal(hist.length, 1); assert.equal(hist[0].tokens_output, 70);
  const m = (await call("/api/metrics")).json; assert.equal(m.byProject.ws.tokens_input, 100);
  cookie = saved;
});
test("subida de imágenes: solo imágenes y con sesión", async () => {
  const png = Buffer.from("89504e470d0a1a0a", "hex");
  const up = await call("/api/uploads", { method: "POST", raw: png, headers: { "content-type": "image/png" } });
  assert.equal(up.status, 201); assert.match(up.json.url, /^\/uploads\/.+\.png$/);
  assert.equal((await fetch(base + up.json.url)).status, 200);
  assert.equal((await call("/api/uploads", { method: "POST", raw: "x", headers: { "content-type": "text/html" } })).status, 415);
});
test("estáticos y SPA", async () => {
  const r = await fetch(base + "/"); assert.match(await r.text(), /<title>Wiki<\/title>/);
});
import { execFile } from "node:child_process";
import { promisify } from "node:util";
const run = promisify(execFile);
test("publish-history lee el PR y publica en el historial", async () => {
  const body = "Closes #3\n\n## Resumen para la wiki\nAñade X.\n\n## Métricas de tokens\nCategoría: desarrollo — Tokens: 1200/300\n";
  const out = await run(process.execPath, ["scripts/publish-history.mjs"], { env: { ...process.env, WIKI_URL: base, WIKI_API_TOKEN: "tok-ci-123", PROJECT: "ws", PR_URL: "https://github.com/x/y/pull/9", PR_TITLE: "feat(ws): X (T30)", PR_BODY: body }, encoding: "utf8" });
  assert.match(out.stdout, /Historial actualizado/);
  const saved = cookie; cookie = null;
  const h = (await call("/api/projects/ws/history")).json.find((x) => x.pr_url.endsWith("/9"));
  assert.equal(h.task, "T30"); assert.equal(h.tokens_input, 1200); assert.equal(h.category, "desarrollo"); assert.match(h.summary, /Añade X/);
  cookie = saved;
});
test("otra web no puede escribir con la sesión de quien la visita; el CI, que no manda origen, sí", async () => {
  const put = (headers) => call("/api/projects/ws", { method: "PUT", body: { name: "Web Scrapper" }, headers });
  assert.equal((await put({ origin: "http://otra.example" })).status, 403);
  assert.equal((await put({ origin: "null" })).status, 403);
  assert.equal((await put({ origin: base })).status, 200);
  assert.equal((await put({})).status, 200);
});
test("todas las respuestas llevan protecciones del navegador", async () => {
  for (const p of ["/", "/app.js", "/api/me", "/api/no-existe"]) {
    const h = (await call(p)).headers;
    assert.match(h.get("content-security-policy"), /default-src 'self'.*frame-ancestors 'none'/, p);
    assert.equal(h.get("x-content-type-options"), "nosniff", p);
  }
  assert.doesNotMatch(readFileSync(new URL("../public/index.html", import.meta.url), "utf8"), /<script>|<style|style=|onclick=/, "la política bloquearía lo incrustado");
});
test("la base no guarda ninguna llave que sirva para entrar", async () => {
  const token = cookie.split("=")[1], rows = srv.db.prepare("SELECT token FROM sessions").all();
  assert.ok(rows.length); assert.ok(rows.every((x) => x.token !== token));
  const saved = cookie; cookie = `wiki_session=${rows[0].token}`;
  assert.equal((await call("/api/me")).json.admin, false); cookie = saved;
});
test("tope de intentos por origen, y otro entre todos", async (t) => {
  const s = createApp({ dataDir: mkdtempSync(join(tmpdir(), "wiki-")), adminPassword: "secreto-de-prueba", apiToken: "t" });
  await new Promise((ok) => s.listen(0, "0.0.0.0", ok)); t.after(() => { s.close(); s.closeAllConnections(); });
  const go = (from, password = "no") => new Promise((ok, ko) => { // cada 127.0.0.x es un origen distinto
    const r = request({ host: "127.0.0.1", port: s.address().port, path: "/api/login", method: "POST", localAddress: `127.0.0.${from}`, agent: false }, (x) => { x.resume(); ok(x.statusCode); });
    r.on("error", ko); r.end(JSON.stringify({ password }));
  });
  for (let i = 0; i < 5; i++) assert.equal(await go(2), 401);
  assert.equal(await go(2, "secreto-de-prueba"), 429);
  assert.equal(await go(3, "secreto-de-prueba"), 200, "a los demás no les afecta");
  for (let ip = 10; ip < 19; ip++) for (let i = 0; i < 5; i++) assert.equal(await go(ip), 401);
  assert.equal(await go(50), 429, "cambiar de origen no da más intentos");
});
test("al arrancar por primera vez, la contraseña no sale en el registro", async () => {
  const dir = mkdtempSync(join(tmpdir(), "wiki-"));
  const p = spawn(process.execPath, ["src/server.js"], { env: { ...process.env, DATA_DIR: dir, PORT: "0", ADMIN_PASSWORD: "", WIKI_API_TOKEN: "" } });
  let out = ""; p.stdout.on("data", (d) => { out += d; }); p.stderr.on("data", (d) => { out += d; });
  for (let i = 0; i < 100 && !out.includes("escuchando"); i++) await new Promise((ok) => setTimeout(ok, 50));
  p.kill();
  assert.match(out, /escuchando/);
  for (const f of ["admin-password", "api-token"]) assert.ok(!out.includes(readFileSync(join(dir, f), "utf8").trim()), f);
});
