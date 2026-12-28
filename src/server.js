import { randomBytes } from "node:crypto";
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { createApp } from "./app.js";

const dataDir = process.env.DATA_DIR ?? "./data";
const port = Number(process.env.PORT ?? 4200);
mkdirSync(dataDir, { recursive: true });

// Contraseña: ADMIN_PASSWORD, o una generada la primera vez y guardada en data/admin-password (no se muestra: los registros los lee más gente).
let adminPassword = process.env.ADMIN_PASSWORD;
const pwFile = join(dataDir, "admin-password");
if (!adminPassword) {
  if (existsSync(pwFile)) adminPassword = readFileSync(pwFile, "utf8").trim();
  else { adminPassword = randomBytes(9).toString("base64url"); writeFileSync(pwFile, adminPassword, { mode: 0o600 }); console.log(`[wiki] ADMIN_PASSWORD no definida. Generada y guardada en ${pwFile}`); }
}

// Token para que el CI añada entradas al historial: WIKI_API_TOKEN, o uno persistente generado la primera vez.
let apiToken = process.env.WIKI_API_TOKEN;
const tokenFile = join(dataDir, "api-token");
if (!apiToken) {
  if (existsSync(tokenFile)) apiToken = readFileSync(tokenFile, "utf8").trim();
  else { apiToken = randomBytes(24).toString("hex"); writeFileSync(tokenFile, apiToken, { mode: 0o600 }); console.log(`[wiki] Token de API generado y guardado en ${tokenFile}`); }
}

createApp({ dataDir, adminPassword, apiToken, log: (e) => console.error(e) })
  .listen(port, () => console.log(`[wiki] escuchando en :${port}`));
