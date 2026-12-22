# Wiki — Técnica

- Node 22 con `node:http` y `node:sqlite`; frontend JS vanilla (hash routing) en `public/`. Cero dependencias.
- Datos en el volumen Docker `wiki-data` (`/data`): `wiki.db`, `uploads/`, `admin-password`, `api-token`.
- Tablas: `projects`, `pages`, `history` (único por proyecto+PR, así reintentar un PR actualiza), `sessions`.
- Escritura: cookie de sesión (login con contraseña, 5 intentos/15 min) o `Authorization: Bearer <WIKI_API_TOKEN>` para el CI.
- `src/sensitive.js` bloquea contenido público con IPs, rutas (`/home`, `/mnt`) o secretos (422).
- API: `/api/projects`, `/api/projects/:p/pages/:s`, `/api/projects/:p/history`, `/api/history` (POST), `/api/metrics`, `/api/uploads`.
- Historial automático: workflow `wiki-history` (ecosystem-workflows) → `scripts/publish-history.mjs`, que lee del PR el resumen y las métricas.
- Decisión D4: sin revisión humana obligatoria en este repo; no hay botón de aceptar.
