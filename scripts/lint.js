// Lint mínimo: sin secretos obvios ni .env versionado.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
const bad = /(sk-ant-[\w-]{10,}|ghp_[A-Za-z0-9]{20,}|-----BEGIN [A-Z ]*PRIVATE KEY-----)/;
let fails = 0;
(function walk(d) {
  for (const f of readdirSync(d)) {
    if (["node_modules", ".git", "data"].includes(f)) continue;
    const p = join(d, f);
    if (statSync(p).isDirectory()) walk(p);
    else if (f === ".env") { console.error("`.env` no debe versionarse:", p); fails++; }
    else if (bad.test(readFileSync(p, "utf8"))) { console.error("Posible secreto en", p); fails++; }
  }
})(".");
process.exit(fails ? 1 : 0);
