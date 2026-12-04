// Protección anti-abuso en el servidor: cupo por IP (memoria del isolate) y reglas de texto.
// Sin servicios de pago ni tabla nueva. En Workers el cupo es por isolate (aprox., no global).
import { HttpError } from './env';
import { json, sha } from './http';

const LINK = /(?:https?:\/\/|www\.)\S+|\b[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:com|net|org|io|xyz|app|fun|gg|me|co|ly|to|cc|top|club|site|online|link|info|pages\.dev)\b(?:\/\S*)?/gi;

type Class = 'read' | 'write' | 'tight';
type Bucket = { tokens: number; ts: number };
const buckets = new Map<string, Bucket>();
const repeats = new Map<string, number>();
let ops = 0;

const LIMITS: Record<Class, { cap: number; refill: number }> = {
  read: { cap: 90, refill: 3 },       // ~180 lecturas/min, ráfaga 90 (el poll en vivo son ~30/min)
  write: { cap: 20, refill: 0.5 },    // ~30 escrituras/min
  tight: { cap: 12, refill: 1 / 5 },  // ~12 escrituras sensibles/min (chat, calls, follows…)
};

export function clientIp(request: Request): string {
  const cf = request.headers.get('CF-Connecting-IP')?.trim();
  if (cf) return cf.slice(0, 64);
  const fwd = request.headers.get('X-Forwarded-For')?.split(',')[0]?.trim();
  if (fwd) return fwd.slice(0, 64);
  return 'unknown';
}

export function bodyCap(method: string, segments: string[]): number {
  const m = method.toUpperCase();
  if (m === 'GET' || m === 'HEAD' || m === 'OPTIONS') return 0;
  const [a, b] = segments;
  if (a === 'profile' && b === 'avatar') return 5_000_000;
  if (a === 'launch-drafts' || (a === 'dbc' && (b === 'prepare' || b === 'update'))) return 2_000_000;
  return 64_000;
}

export function rateClass(method: string, segments: string[]): Class {
  const m = method.toUpperCase();
  if (m === 'GET' || m === 'HEAD' || m === 'OPTIONS') return 'read';
  const [a, b, c] = segments;
  if (a === 'swap' && b === 'quote') return 'read';
  if (a === 'calls' && c === 'view') return 'read';
  if (
    a === 'chat' ||
    a === 'follows' ||
    a === 'profile' ||
    a === 'launch-drafts' ||
    a === 'alerts' ||
    a === 'notifications' ||
    a === 'verification-requests' ||
    a === 'push' ||
    (a === 'trades' && !b) ||
    (a === 'dbc' && (b === 'prepare' || b === 'confirm' || b === 'update' || b === 'image')) ||
    (a === 'calls' && (!c || c === 'like' || c === 'comments' || c === 'boost'))
  ) return 'tight';
  return 'write';
}

function evict(map: Map<string, { ts?: number } | number>, max: number, maxAge: number) {
  const now = Date.now();
  if (map.size <= max && ops % 128 !== 0) return;
  for (const [k, v] of map) {
    const ts = typeof v === 'number' ? v : v.ts ?? 0;
    if (now - ts > maxAge) map.delete(k);
  }
  if (map.size > max) {
    const extra = map.size - Math.floor(max / 2);
    let i = 0;
    for (const k of map.keys()) { if (i++ >= extra) break; map.delete(k); }
  }
}

function take(key: string, kind: Class): { ok: boolean; retryAfter: number } {
  const { cap, refill } = LIMITS[kind];
  const now = Date.now();
  let b = buckets.get(key);
  if (!b) { b = { tokens: cap, ts: now }; buckets.set(key, b); }
  b.tokens = Math.min(cap, b.tokens + ((now - b.ts) / 1000) * refill);
  b.ts = now;
  if (b.tokens >= 1) { b.tokens -= 1; return { ok: true, retryAfter: 0 }; }
  return { ok: false, retryAfter: Math.max(1, Math.ceil((1 - b.tokens) / refill)) };
}

/** Cupo por IP. Devuelve una respuesta 429 o null si puede seguir. */
export function enforceRateLimit(request: Request, segments: string[]): Response | null {
  const declared = Number(request.headers.get('content-length') ?? 0);
  const cap = bodyCap(request.method, segments);
  if (cap > 0 && declared > cap) return json({ error: 'La petición es demasiado grande.' }, 413);
  ops++;
  evict(buckets, 4000, 180_000);
  evict(repeats, 2000, 120_000);
  const kind = rateClass(request.method, segments);
  const { ok, retryAfter } = take(`${kind}:${clientIp(request)}`, kind);
  if (ok) return null;
  return json({ error: 'Vas demasiado rápido. Espera unos segundos y vuelve a intentar.' }, 429, { 'retry-after': String(retryAfter) });
}

const CTRL = /[\u0000-\u0008\u000b-\u001f\u007f\u200b-\u200f\u202a-\u202e]/g;

export function stripControls(value: string): string {
  return value.replace(CTRL, '');
}

/** Rechaza spam evidente: muchos enlaces o el mismo texto repetido desde la misma IP. */
export async function assertNotSpam(request: Request, text: string): Promise<void> {
  const links = text.match(LINK)?.length ?? 0;
  if (links > 3) throw new HttpError(400, 'Demasiados enlaces en el mensaje.');
  const compact = text.replace(/\s+/g, ' ').trim().toLowerCase();
  if (compact.length < 2) return;
  const key = `${clientIp(request)}:${await sha(compact)}`;
  const prev = repeats.get(key);
  const now = Date.now();
  if (prev && now - prev < 60_000) throw new HttpError(429, 'Ya enviaste el mismo mensaje. Espera un momento.');
  repeats.set(key, now);
}
