// Lista de correo propia de CLEOPAD. Los correos NUNCA se devuelven ni se muestran: la tabla tiene RLS sin políticas
// y solo el servidor (service_role) la toca.
import { HttpError, type Env } from './env';
import { json, readJson } from './http';
import { Supabase } from './supabase';
import { clientIp } from './abuse';
import { isDevnet } from './cluster';

const EMAIL_RE = /^[^\s@<>"'`;,()]+@[^\s@<>"'`;,()]+\.[a-z]{2,}$/i;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const BASE58_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const NO_DB = 'Las alertas por correo todavía no están disponibles. Inténtalo más tarde.';

// Límite por IP en memoria del isolate (sin KV): 5 intentos por 10 minutos.
const hits = new Map<string, number[]>();
function limited(ip: string): boolean {
  const now = Date.now();
  const list = (hits.get(ip) ?? []).filter((t) => now - t < 600_000);
  list.push(now);
  hits.set(ip, list);
  if (hits.size > 5000) hits.clear();
  return list.length > 5;
}

function requireDb(env: Env): Supabase {
  if (isDevnet(env) || !env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) throw new HttpError(503, NO_DB);
  return new Supabase(env);
}

const clean = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) || null : null);

export async function subscribe(request: Request, env: Env): Promise<Response> {
  const db = requireDb(env);
  if (limited(clientIp(request))) throw new HttpError(429, 'Demasiados intentos. Espera unos minutos.');
  const body = await readJson<Record<string, unknown>>(request, 4_000);
  // Honeypot: los bots rellenan este campo oculto. Se responde "ok" sin guardar nada.
  if (typeof body.website === 'string' && body.website.trim() !== '') return json({ ok: true });
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  if (!EMAIL_RE.test(email) || email.length > 254) throw new HttpError(400, 'Escribe un correo válido.');
  if (body.consent !== true) throw new HttpError(400, 'Marca la casilla para aceptar recibir los correos.');
  const wallet = typeof body.wallet === 'string' && BASE58_RE.test(body.wallet) ? body.wallet : null;
  const row = { email, wallet, source: clean(body.source, 60) ?? 'home', referrer: clean(body.referrer, 200) };
  try {
    await db.rest('subscribers?on_conflict=email', { method: 'POST', prefer: 'resolution=ignore-duplicates,return=minimal', body: [row] });
  } catch (e) {
    if (e instanceof HttpError && e.status === 503) throw new HttpError(503, NO_DB);
    throw e;
  }
  // Si se había dado de baja antes, se reactiva.
  await db.rest(`subscribers?email=eq.${encodeURIComponent(email)}&unsubscribed=eq.true`, { method: 'PATCH', prefer: 'return=minimal', body: { unsubscribed: false } }).catch(() => undefined);
  return json({ ok: true, message: '¡Listo! Te avisaremos por correo.' }, 200, { 'cache-control': 'no-store' });
}

export async function unsubscribe(request: Request, env: Env): Promise<Response> {
  const page = (msg: string, status = 200) => new Response(`<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>CLEOPAD</title><body style="font-family:sans-serif;background:#09090b;color:#f4f4f5;display:grid;place-items:center;min-height:90vh"><div style="text-align:center"><h1 style="font-size:20px">${msg}</h1><a href="https://cleopad.pages.dev" style="color:#bef264">Volver a CLEOPAD</a></div></body></html>`, { status, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex' } });
  const token = new URL(request.url).searchParams.get('token') ?? '';
  if (!UUID_RE.test(token)) return page('Enlace de baja no válido.', 400);
  let db: Supabase;
  try { db = requireDb(env); } catch { return page('La baja no está disponible ahora. Inténtalo más tarde.', 503); }
  await db.rest(`subscribers?unsub_token=eq.${token}`, { method: 'PATCH', prefer: 'return=minimal', body: { unsubscribed: true } });
  return page('Listo: ya no recibirás correos de CLEOPAD.');
}
