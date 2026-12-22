#!/usr/bin/env node
// Añade una entrada al historial de la wiki desde un PR (4.3). Lo usa el workflow wiki-history al hacer merge.
// Entorno: WIKI_URL, WIKI_API_TOKEN, PROJECT, PR_URL, PR_TITLE, PR_BODY, TASK(opc), VERSION(opc)
// Lee del cuerpo del PR: "## Resumen para la wiki" y "Categoría: ... — Tokens: <entrada>/<salida>" (formato de la plantilla de PR).
const e = process.env;
const body = e.PR_BODY ?? "";
const section = (h) => body.match(new RegExp(`^##\\s+${h}[^\\n]*\\n([\\s\\S]*?)(?=^##\\s|(?![\\s\\S]))`, "m"))?.[1].trim() ?? "";
const met = section("Métricas de tokens");
const cat = met.match(/Categor[ií]a:\s*([\wáéíóúñ]+)/i)?.[1] ?? "";
const tok = met.match(/Tokens:\s*(\d[\d.,]*)\s*(?:\/|\+|,)\s*(\d[\d.,]*)/i);
const n = (s) => Number(String(s ?? "0").replace(/[.,]/g, "")) || 0;
const payload = { project: e.PROJECT, task: e.TASK ?? e.PR_TITLE?.match(/\(T\d+\)/)?.[0].slice(1, -1) ?? "", title: e.PR_TITLE, summary: section("Resumen para la wiki") || e.PR_TITLE,
  pr_url: e.PR_URL, version: e.VERSION ?? "", category: cat, tokens_input: n(tok?.[1]), tokens_output: n(tok?.[2]), visibility: "public" };
const r = await fetch(`${e.WIKI_URL}/api/history`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${e.WIKI_API_TOKEN}` }, body: JSON.stringify(payload) });
const j = await r.json().catch(() => ({}));
if (!r.ok) { console.error(r.status, JSON.stringify(j)); process.exit(1); }
console.log("Historial actualizado:", payload.title);
