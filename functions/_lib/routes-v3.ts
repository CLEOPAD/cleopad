import { UA_HEADERS } from './market';
// Rutas v3: Web Push (configuración y suscripciones) y gráfico de velas de un token (GeckoTerminal, gratis y sin clave).
import { HttpError, type Env } from './env';
import { verifyPrivyUser } from './privy';
import { Supabase } from './supabase';
import { cached } from './cache';
import { json, readJson, str } from './http';
import { PUSH_HOSTS } from './webpush';
import { resolveLogo } from './logos';

const enc = encodeURIComponent;
const B58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const GECKO = 'https://api.geckoterminal.com/api/v2';

export type Candle = { t: number; o: number; h: number; l: number; c: number; v: number };
const FRAMES: Record<string, { unit: 'minute' | 'hour' | 'day'; aggregate: number; limit: number }> = {
  '5m': { unit: 'minute', aggregate: 5, limit: 96 },
  '1h': { unit: 'hour', aggregate: 1, limit: 96 },
  '1d': { unit: 'day', aggregate: 1, limit: 90 },
};

async function candles(env: Env, pair: string, tf: string): Promise<Candle[]> {
  const f = FRAMES[tf];
  return cached(`chart:${pair}:${tf}`, 30, async () => {
    const url = `${(env.GECKOTERMINAL_API_URL ?? GECKO).replace(/\/$/, '')}/networks/solana/pools/${pair}/ohlcv/${f.unit}?aggregate=${f.aggregate}&limit=${f.limit}&currency=usd`;
    const res = await fetch(url, { headers: { accept: 'application/json;version=20230302', ...UA_HEADERS }, signal: AbortSignal.timeout(9_000) });
    if (res.status === 404) return [];
    if (!res.ok) throw new HttpError(502, 'El servicio de gráficos no respondió. Inténtalo de nuevo.');
    const body = (await res.json()) as { data?: { attributes?: { ohlcv_list?: number[][] } } };
    return (body.data?.attributes?.ohlcv_list ?? [])
      .filter((r) => r.length >= 6 && r.slice(0, 6).every((n) => Number.isFinite(n)))
      .map(([t, o, h, l, c, v]) => ({ t, o, h, l, c, v }))
      .sort((x, y) => x.t - y.t);
  });
}

export async function routeV3(request: Request, env: Env, segments: string[]): Promise<Response | null> {
  const [a, b, c] = segments;
  const method = request.method;

  // ---- Gráfico de velas ----
  if (a === 'tokens' && b && c === 'chart' && method === 'GET') {
    const url = new URL(request.url);
    const pair = url.searchParams.get('pair') ?? '';
    const tf = url.searchParams.get('tf') ?? '1h';
    if (!B58.test(b) || !B58.test(pair)) throw new HttpError(400, 'Token o par no válido.');
    if (!FRAMES[tf]) throw new HttpError(400, 'Marco de tiempo no válido (5m, 1h, 1d).');
    return json({ mint: b, pair, tf, candles: await candles(env, pair, tf) }, 200, { 'cache-control': 'public, max-age=20' });
  }

  // ---- Logo de un token: redirige a la imagen (DexScreener → Jupiter → GeckoTerminal → lista de Solana); 404 si no hay ----
  if (a === 'logo' && b && method === 'GET') {
    if (!B58.test(b)) throw new HttpError(400, 'Token no válido.');
    const { url, source } = await resolveLogo(env, b);
    const own = source === 'cleopad' || source === 'hidden'; // monedas lanzadas aquí: el creador/moderador puede cambiarla, caché corta
    if (!url) return new Response(null, { status: 404, headers: { 'cache-control': `public, max-age=${own ? 60 : 900}` } });
    return new Response(null, { status: 302, headers: { location: url, 'cache-control': own ? 'public, max-age=120' : 'public, max-age=86400, stale-while-revalidate=604800', 'referrer-policy': 'no-referrer' } });
  }
  if (a === 'logos' && !b && method === 'GET') {
    const mints = [...new Set((new URL(request.url).searchParams.get('mints') ?? '').split(',').map((m) => m.trim()).filter(Boolean))];
    if (mints.length === 0 || mints.length > 30 || !mints.every((m) => B58.test(m))) throw new HttpError(400, 'Envía de 1 a 30 mints válidos.');
    const out: Record<string, string | null> = {};
    await Promise.all(mints.map(async (m) => { out[m] = (await resolveLogo(env, m)).url; }));
    return json(out, 200, { 'cache-control': 'public, max-age=600' });
  }

  // ---- Web Push ----
  if (a === 'push' && b === 'config' && method === 'GET') {
    return json({ publicKey: env.VAPID_PUBLIC_KEY ?? null }, 200, { 'cache-control': 'public, max-age=300' });
  }
  if (a === 'push' && b === 'subscribe' && method === 'POST') {
    const userId = await verifyPrivyUser(request, env, true);
    if (!env.VAPID_PUBLIC_KEY) throw new HttpError(503, 'Las notificaciones push aún no están configuradas en el servidor.');
    const body = await readJson(request);
    const keys = (body.keys ?? {}) as Record<string, unknown>;
    const endpoint = str(body.endpoint, 'endpoint', { min: 20, max: 1000 });
    if (!PUSH_HOSTS.test(endpoint)) throw new HttpError(400, 'Ese servicio de notificaciones no está permitido.');
    const p256dh = str(keys.p256dh, 'p256dh', { min: 80, max: 100 });
    const auth = str(keys.auth, 'auth', { min: 16, max: 40 });
    const ua = (request.headers.get('user-agent') ?? '').slice(0, 160);
    const db = new Supabase(env);
    // Un máximo de 5 dispositivos por usuario: se descartan los más viejos.
    await db.rest('push_subscriptions?on_conflict=endpoint', { method: 'POST', prefer: 'resolution=merge-duplicates,return=minimal', body: { endpoint, user_id: userId, p256dh, auth, ua, failures: 0 } });
    const mine = await db.rest<{ endpoint: string }[]>(`push_subscriptions?select=endpoint&user_id=eq.${enc(userId)}&order=created_at.desc&offset=5&limit=50`);
    for (const m of mine) await db.rest(`push_subscriptions?endpoint=eq.${enc(m.endpoint)}`, { method: 'DELETE', prefer: 'return=minimal' });
    return json({ ok: true }, 201);
  }
  if (a === 'push' && b === 'subscribe' && method === 'DELETE') {
    const userId = await verifyPrivyUser(request, env, true);
    const body = await readJson(request);
    const endpoint = str(body.endpoint, 'endpoint', { min: 20, max: 1000 });
    await new Supabase(env).rest(`push_subscriptions?endpoint=eq.${enc(endpoint)}&user_id=eq.${enc(userId)}`, { method: 'DELETE', prefer: 'return=minimal' });
    return json({ ok: true });
  }
  return null;
}
