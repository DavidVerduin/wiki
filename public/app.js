const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
let state = { admin: false, projects: [] };

async function api(path, opt = {}) {
  const r = await fetch(path, { ...opt, headers: { "content-type": "application/json", ...(opt.headers ?? {}) } });
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(body.error ?? r.statusText), { status: r.status, body });
  return body;
}

async function refresh() {
  state.admin = (await api("/api/me")).admin;
  state.projects = await api("/api/projects");
  $("#auth").textContent = state.admin ? "Salir" : "Entrar";
  renderSide();
}

function renderSide() {
  const cur = location.hash;
  $("#side").innerHTML = state.projects.map((p) => `<h4>${esc(p.name)}</h4>` +
    p.pages.map((x) => { const h = `#/p/${p.slug}/${x.slug}`; return `<a href="${h}" class="${cur === h ? "on" : ""}">${esc(x.title)} ${x.visibility === "private" ? '<span class="lock">🔒</span>' : ""}</a>`; }).join("") +
    `<a href="#/p/${p.slug}/history" class="${cur === `#/p/${p.slug}/history` ? "on" : ""}">Historial</a>`).join("")
    + (state.admin ? `<h4>Admin</h4><a href="#/new-project">+ Proyecto</a>` : "");
}

const home = () => {
  $("#main").innerHTML = `<h1>Proyectos</h1><div class="cards">${state.projects.map((p) =>
    `<a class="card" href="#/p/${p.slug}/${p.pages[0]?.slug ?? "history"}"><h3>${esc(p.name)}</h3><p>${esc(p.summary)}</p></a>`).join("") || "<p>Aún no hay contenido público.</p>"}</div>`;
};

async function page(project, slug) {
  if (slug === "history") return history(project);
  let pg;
  try { pg = await api(`/api/projects/${project}/pages/${slug}`); }
  catch (e) { if (e.status === 404 && state.admin) return edit(project, slug, { title: slug, body: "", visibility: "private" }); throw e; }
  $("#main").innerHTML = `<div class="meta"><span class="tag ${pg.visibility === "public" ? "pub" : "priv"}">${pg.visibility === "public" ? "público" : "privado"}</span><span>actualizado ${esc(pg.updated_at.slice(0, 10))}</span></div>
    <h1>${esc(pg.title)}</h1>${pg.html.replace(/^<h1>[\s\S]*?<\/h1>\s*/, "")}${state.admin ? `<div class="row"><button id="edit">Editar</button></div>` : ""}`;
  $("#edit")?.addEventListener("click", () => edit(project, slug, pg));
}

function edit(project, slug, pg) {
  $("#main").innerHTML = `<h1>Editar</h1><div class="row"><input id="t" value="${esc(pg.title)}" placeholder="Título"><select id="v"><option value="private">privado</option><option value="public">público</option></select></div>
    <textarea id="b">${esc(pg.body)}</textarea><div class="row"><input type="file" id="f" accept="image/png,image/jpeg,image/webp"><button id="up">Subir imagen</button></div>
    <p id="msg" class="err"></p><div class="row"><button class="pri" id="save">Guardar</button><button class="ghost" id="cancel">Cancelar</button><button class="danger" id="del">Borrar</button></div>`;
  $("#v").value = pg.visibility;
  $("#cancel").onclick = () => route();
  $("#up").onclick = async () => {
    const file = $("#f").files[0]; if (!file) return;
    const r = await fetch("/api/uploads", { method: "POST", headers: { "content-type": file.type }, body: file });
    const j = await r.json(); if (!r.ok) return ($("#msg").textContent = j.error);
    $("#b").value += `\n![captura](${j.url})\n`;
  };
  $("#save").onclick = async () => {
    try { await api(`/api/projects/${project}/pages/${slug}`, { method: "PUT", body: JSON.stringify({ title: $("#t").value, body: $("#b").value, visibility: $("#v").value }) }); await refresh(); route(); }
    catch (e) { $("#msg").textContent = e.body?.hits ? `${e.message}: ${e.body.hits.map((h) => h.rule).join(", ")}. Hazla privada o elimina esos datos.` : e.message; }
  };
  $("#del").onclick = async () => { if (confirm("¿Borrar la página?")) { await api(`/api/projects/${project}/pages/${slug}`, { method: "DELETE" }); await refresh(); location.hash = "#/"; } };
}

async function history(project) {
  const rows = await api(`/api/projects/${project}/history`);
  $("#main").innerHTML = `<h1>Historial</h1>` + (rows.map((h) => `<article class="entry"><div class="meta"><span>${esc(h.created_at.slice(0, 10))}</span>${h.task ? `<span class="tag">${esc(h.task)}</span>` : ""}${h.version ? `<span class="tag">v${esc(h.version)}</span>` : ""}
    ${h.category ? `<span class="tag">${esc(h.category)}</span>` : ""}${h.tokens_input + h.tokens_output ? `<span>${(h.tokens_input + h.tokens_output).toLocaleString("es")} tokens</span>` : ""}
    ${/^https?:/.test(h.pr_url) ? `<a href="${esc(h.pr_url)}">PR</a>` : ""}</div><h3>${esc(h.title)}</h3>${h.summary_html}
    <div class="shots">${h.screenshots.map((s) => `<a href="${esc(s)}"><img src="${esc(s)}" alt="captura"></a>`).join("")}</div></article>`).join("") || "<p>Sin entradas.</p>");
}

async function metrics() {
  const m = await api("/api/metrics"); const n = (x) => x.toLocaleString("es");
  $("#main").innerHTML = `<h1>Métricas de tokens</h1><h2>Por proyecto</h2><table><tr><th>Proyecto</th><th>Entradas</th><th>Input</th><th>Output</th></tr>${Object.entries(m.byProject).map(([k, v]) => `<tr><td>${esc(k)}</td><td>${v.entries}</td><td>${n(v.tokens_input)}</td><td>${n(v.tokens_output)}</td></tr>`).join("")}</table>
    <h2>Por tarea</h2><table><tr><th>Proyecto</th><th>Tarea</th><th>Categoría</th><th>Input</th><th>Output</th></tr>${m.byTask.map((v) => `<tr><td>${esc(v.project)}</td><td>${esc(v.task)}</td><td>${esc(v.category)}</td><td>${n(v.tokens_input)}</td><td>${n(v.tokens_output)}</td></tr>`).join("")}</table>`;
}

function newProject() {
  $("#main").innerHTML = `<h1>Nuevo proyecto</h1><div class="row"><input id="s" placeholder="slug (a-z, 0-9, -)"><input id="n" placeholder="Nombre"></div><input id="sm" placeholder="Resumen"><p id="msg" class="err"></p><div class="row"><button class="pri" id="ok">Crear</button></div>`;
  $("#ok").onclick = async () => { try { await api(`/api/projects/${$("#s").value}`, { method: "PUT", body: JSON.stringify({ name: $("#n").value, summary: $("#sm").value }) }); await refresh(); location.hash = `#/p/${$("#s").value}/explicacion`; } catch (e) { $("#msg").textContent = e.message; } };
}

async function route() {
  document.body.classList.remove("menu");
  const parts = location.hash.replace(/^#\/?/, "").split("/");
  try {
    if (!parts[0]) home();
    else if (parts[0] === "metrics") await metrics();
    else if (parts[0] === "new-project" && state.admin) newProject();
    else if (parts[0] === "p" && parts[1] && parts[2]) await page(parts[1], parts[2]);
    else home();
  } catch (e) { $("#main").innerHTML = `<h1>${e.status === 404 ? "No encontrado" : "Error"}</h1><p>${esc(e.message)}</p>`; }
  renderSide();
}

$("#menu").onclick = () => document.body.classList.toggle("menu");
$("#auth").onclick = async () => {
  if (state.admin) { await api("/api/logout", { method: "POST" }); await refresh(); return route(); }
  $("#login").showModal();
};
$("#login form").addEventListener("submit", async (ev) => {
  if (ev.submitter?.value !== "ok") return;
  ev.preventDefault();
  try { await api("/api/login", { method: "POST", body: JSON.stringify({ password: $("#pw").value }) }); $("#login").close(); $("#pw").value = ""; await refresh(); route(); }
  catch (e) { $("#loginerr").textContent = e.message; }
});
addEventListener("hashchange", route);
await refresh(); route();
