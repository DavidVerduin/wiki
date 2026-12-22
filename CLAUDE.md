# Wiki
Hereda `~/projects/CLAUDE.md`. Aquí solo lo específico.
- App web sin librerías: Node 22 (`node:http`, `node:sqlite`), frontend JS vanilla en `public/`. No añadir dependencias.
- Arranque: `docker compose up` (puerto 4200). Tests: `npm test` (Node ≥ 22.13), `npm run lint`.
- Visibilidad: páginas e historial `public` | `private`. Lo público pasa por `src/sensitive.js` (sin IPs, rutas ni secretos).
- Regla D4: en este repo Claude puede mergear sus PR sin revisión humana. Mantén los tests en verde.
- Historial: `POST /api/history` con `Authorization: Bearer $WIKI_API_TOKEN`.
