// Files starting with "_" are not exposed as endpoints by Vercel.
// These checks stop casual abuse of the AI quota. They are not authentication:
// a script can forge the Origin header, and the counter is per server instance.

const APP_ORIGINS = new Set([
  'https://creami-atelier.vercel.app',
  'https://localhost', // Android APK (Capacitor)
  'capacitor://localhost',
]);
const WINDOW_MS = 60_000;
const MAX_PER_WINDOW = 15;
const hits = new Map<string, number[]>();

function isAllowedOrigin(origin: string, host: string): boolean {
  if (APP_ORIGINS.has(origin)) return true;
  if (/^http:\/\/localhost(:\d+)?$/.test(origin)) return true; // local development
  try {
    return new URL(origin).host === host; // same site, including preview deployments
  } catch {
    return false;
  }
}

/** Sets CORS headers and answers the request itself when it must be rejected. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function guard(req: any, res: any): boolean {
  const origin = String(req.headers?.origin || '');
  const host = String(req.headers?.host || '');
  const allowed = Boolean(origin) && isAllowedOrigin(origin, host);

  if (allowed) res.setHeader('Access-Control-Allow-Origin', origin);
  res.setHeader('Vary', 'Origin');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  // GET only reports whether AI is configured and costs nothing.
  if (req.method !== 'POST') return true;

  if (!allowed) {
    res.status(403).json({ error: 'Origen no permitido.' });
    return false;
  }

  const ip = String(req.headers?.['x-real-ip'] || req.headers?.['x-forwarded-for'] || 'unknown')
    .split(',')[0]
    .trim();
  const now = Date.now();
  const recent = (hits.get(ip) || []).filter((t) => now - t < WINDOW_MS);
  if (recent.length >= MAX_PER_WINDOW) {
    res.status(429).json({ error: 'Demasiadas solicitudes. Espera un minuto e intenta de nuevo.' });
    return false;
  }
  if (hits.size > 5000) hits.clear();
  hits.set(ip, [...recent, now]);
  return true;
}
