// Portfolio público/privado (4.8): detecta contenido que no debe publicarse (IPs privadas, rutas del servidor, secretos).
const RULES = [
  ["IP privada", /\b(?:10\.\d{1,3}|192\.168|172\.(?:1[6-9]|2\d|3[01]))\.\d{1,3}\.\d{1,3}\b/],
  ["IP pública/literal", /\b(?:\d{1,3}\.){3}\d{1,3}\b/],
  ["ruta del servidor", /(?:\/home\/[\w.-]+|\/mnt\/[\w.-]+|\/etc\/[\w.-]+|~\/\.ssh)/],
  ["secreto", /(?:sk-ant-[\w-]{10,}|ghp_[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{12,}|(?:password|passwd|token|secret|api[_-]?key)\s*[:=]\s*\S{6,})/i],
  ["clave privada", /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
];
export function findSensitive(text) {
  const hits = [];
  for (const [name, re] of RULES) {
    const m = String(text ?? "").match(re);
    if (m && !hits.some((h) => h.rule === name)) hits.push({ rule: name, match: m[0].slice(0, 40) });
  }
  return hits;
}
