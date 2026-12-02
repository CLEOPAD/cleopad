// Cloudflare Pages Function: toda la API de CLEOPAD bajo /api/*. Sin servidor siempre encendido.
import { HttpError, type Env } from '../_lib/env';
import { verifyPrivyUser } from '../_lib/privy';
import { getMarket, getSolBalance } from '../_lib/market';
import { Supabase } from '../_lib/supabase';

const BASE58 = /^[1-9A-HJ-NP-Za-km-z]{32,64}$/;
const JSON_HEADERS = { 'content-type': 'application/json; charset=utf-8' };

const json = (data: unknown, status = 200, extra: Record<string, string> = {}) =>
  new Response(JSON.stringify(data), { status, headers: { ...JSON_HEADERS, ...extra } });

async function readJson<T extends Record<string, unknown>>(request: Request): Promise<T> {
  try {
    const body = await request.json();
    if (body && typeof body === 'object' && !Array.isArray(body)) return body as T;
  } catch {
    /* cae al error de abajo */
  }
  throw new HttpError(400, 'El cuerpo de la petición debe ser JSON válido.');
}

function str(value: unknown, field: string, { min = 0, max }: { min?: number; max: number }): string {
  if (typeof value !== 'string') {
    if (min === 0 && (value === undefined || value === null)) return '';
    throw new HttpError(400, `El campo "${field}" es obligatorio.`);
  }
  const trimmed = value.trim();
  if (trimmed.length < min) throw new HttpError(400, `El campo "${field}" es obligatorio.`);
  if (trimmed.length > max) throw new HttpError(400, `El campo "${field}" admite como máximo ${max} caracteres.`);
  return trimmed;
}

type CallRow = {
  id: number;
  author_id: string;
  author_handle: string;
  wallet: string | null;
  text: string;
  tag: string | null;
  token_address: string | null;
  created_at: string;
  likes?: { count: number }[];
};

const CALL_COLUMNS = 'id,author_id,author_handle,wallet,text,tag,token_address,created_at';

const mapCall = (row: CallRow, isLiked: boolean) => ({
  id: row.id,
  authorId: row.author_id,
  authorHandle: row.author_handle,
  wallet: row.wallet,
  text: row.text,
  tag: row.tag,
  tokenAddress: row.token_address,
  createdAt: row.created_at,
  likeCount: row.likes?.[0]?.count ?? 0,
  isLiked,
});

const enc = encodeURIComponent;

async function likeCount(db: Supabase, callId: number): Promise<number> {
  const rows = await db.rest<{ likes: { count: number }[] }[]>(`calls?id=eq.${callId}&select=likes(count)`);
  return rows[0]?.likes?.[0]?.count ?? 0;
}

async function sha(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].slice(0, 12).map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function route(request: Request, env: Env, segments: string[]): Promise<Response> {
  const method = request.method;
  const [a, b, c] = segments;

  if (a === 'healthz' && method === 'GET') {
    return json({ status: 'ok', supabaseConfigured: Boolean(env.SUPABASE_URL && env.SUPABASE_SERVICE_ROLE_KEY) });
  }

  // ---- Mercado y saldo (públicos, sin base de datos) ----
  if (a === 'market' && (b === 'explore' || b === 'live') && method === 'GET') {
    return json(await getMarket(b), 200, { 'cache-control': 'public, max-age=15' });
  }
  if (a === 'solana' && b === 'balance' && c && method === 'GET') {
    return json(await getSolBalance(c, env.SOLANA_RPC_URL));
  }

  // ---- Calls ----
  if (a === 'calls' && !b) {
    if (method === 'GET') {
      const userId = await verifyPrivyUser(request, env, false);
      const db = new Supabase(env);
      const rows = await db.rest<CallRow[]>(`calls?select=${CALL_COLUMNS},likes(count)&order=created_at.desc&limit=100`);
      let liked = new Set<number>();
      if (userId && rows.length > 0) {
        const mine = await db.rest<{ call_id: number }[]>(
          `likes?select=call_id&user_id=eq.${enc(userId)}&call_id=in.(${rows.map((r) => r.id).join(',')})`,
        );
        liked = new Set(mine.map((r) => r.call_id));
      }
      return json(rows.map((row) => mapCall(row, liked.has(row.id))), 200, { 'cache-control': 'no-store' });
    }
    if (method === 'POST') {
      const userId = await verifyPrivyUser(request, env, true);
      const body = await readJson(request);
      const text = str(body.text, 'texto', { min: 1, max: 500 });
      const tag = str(body.tag, 'tag', { max: 16 });
      if (tag && !/^\$[A-Za-z0-9]{1,15}$/.test(tag)) throw new HttpError(400, 'El tag debe verse como $TICKER.');
      const tokenAddress = str(body.tokenAddress, 'dirección', { max: 64 });
      if (tokenAddress && !BASE58.test(tokenAddress)) throw new HttpError(400, 'La dirección del token no tiene un formato Solana válido.');
      const wallet = str(body.wallet, 'wallet', { max: 64 });
      const handle = str(body.authorHandle, 'autor', { max: 48 }) || `usuario-${userId.slice(-6)}`;
      const db = new Supabase(env);
      const [row] = await db.rest<CallRow[]>('calls', {
        method: 'POST',
        prefer: 'return=representation',
        body: {
          author_id: userId,
          author_handle: handle,
          wallet: wallet && BASE58.test(wallet) ? wallet : null,
          text,
          tag: tag || null,
          token_address: tokenAddress || null,
        },
      });
      return json(mapCall({ ...row, likes: [{ count: 0 }] }, false), 201);
    }
  }

  if (a === 'calls' && b && c === 'like' && /^\d+$/.test(b) && (method === 'POST' || method === 'DELETE')) {
    const userId = await verifyPrivyUser(request, env, true);
    const callId = Number(b);
    const db = new Supabase(env);
    if (method === 'POST') {
      await db.rest('likes?on_conflict=call_id,user_id', {
        method: 'POST',
        prefer: 'resolution=ignore-duplicates,return=minimal',
        body: { call_id: callId, user_id: userId },
      });
    } else {
      await db.rest(`likes?call_id=eq.${callId}&user_id=eq.${enc(userId)}`, { method: 'DELETE', prefer: 'return=minimal' });
    }
    return json({ callId, likeCount: await likeCount(db, callId), isLiked: method === 'POST' });
  }

  // ---- Tokens guardados ----
  if (a === 'saved-tokens') {
    const userId = await verifyPrivyUser(request, env, true);
    const db = new Supabase(env);
    if (!b && method === 'GET') {
      const rows = await db.rest<{ token_address: string; created_at: string }[]>(
        `saved_tokens?select=token_address,created_at&user_id=eq.${enc(userId)}&order=created_at.desc&limit=500`,
      );
      return json(rows.map((r) => ({ tokenAddress: r.token_address, createdAt: r.created_at })), 200, { 'cache-control': 'no-store' });
    }
    if (!b && method === 'POST') {
      const body = await readJson(request);
      const tokenAddress = str(body.tokenAddress, 'tokenAddress', { min: 1, max: 64 });
      if (!BASE58.test(tokenAddress)) throw new HttpError(400, 'La dirección del token no tiene un formato Solana válido.');
      await db.rest('saved_tokens?on_conflict=user_id,token_address', {
        method: 'POST',
        prefer: 'resolution=ignore-duplicates,return=minimal',
        body: { user_id: userId, token_address: tokenAddress },
      });
      return json({ tokenAddress, createdAt: new Date().toISOString() }, 201);
    }
    if (b && method === 'DELETE') {
      if (!BASE58.test(b)) throw new HttpError(400, 'La dirección del token no tiene un formato Solana válido.');
      await db.rest(`saved_tokens?user_id=eq.${enc(userId)}&token_address=eq.${enc(b)}`, { method: 'DELETE', prefer: 'return=minimal' });
      return new Response(null, { status: 204 });
    }
  }

  // ---- Borradores de lanzamiento (NO crean tokens) ----
  if (a === 'launch-drafts' && !b) {
    const userId = await verifyPrivyUser(request, env, true);
    const db = new Supabase(env);
    type DraftRow = { id: number; name: string; symbol: string; description: string; logo: string | null; created_at: string };
    const mapDraft = (r: DraftRow) => ({ id: r.id, name: r.name, symbol: r.symbol, description: r.description, logo: r.logo, createdAt: r.created_at });
    if (method === 'GET') {
      const rows = await db.rest<DraftRow[]>(
        `launch_drafts?select=id,name,symbol,description,logo,created_at&user_id=eq.${enc(userId)}&order=created_at.desc&limit=50`,
      );
      return json(rows.map(mapDraft), 200, { 'cache-control': 'no-store' });
    }
    if (method === 'POST') {
      const body = await readJson(request);
      const name = str(body.name, 'nombre', { min: 1, max: 48 });
      const symbol = str(body.symbol, 'símbolo', { min: 1, max: 8 }).toUpperCase();
      if (!/^[A-Z0-9]+$/.test(symbol)) throw new HttpError(400, 'El símbolo solo admite letras y números.');
      const description = str(body.description, 'descripción', { max: 500 });
      const logo = typeof body.logo === 'string' && body.logo ? body.logo : null;
      if (logo && (logo.length > 250_000 || !/^https:\/\/|^data:image\/(png|jpeg|webp);base64,/i.test(logo))) {
        throw new HttpError(400, 'El logo debe ser una URL HTTPS o una imagen PNG/JPG/WebP pequeña.');
      }
      const [row] = await db.rest<DraftRow[]>('launch_drafts', {
        method: 'POST',
        prefer: 'return=representation',
        body: { user_id: userId, name, symbol, description, logo },
      });
      return json(mapDraft(row), 201);
    }
  }

  // ---- Perfil y avatar (tabla usuarios, ligada al usuario de Privy) ----
  if (a === 'profile' && !b) {
    const userId = await verifyPrivyUser(request, env, true);
    const db = new Supabase(env);
    type ProfileRow = { wallet_address: string; avatar_url: string | null; username: string | null; bio: string | null };
    if (method === 'GET') {
      const rows = await db.rest<ProfileRow[]>(`usuarios?select=wallet_address,avatar_url,username,bio&privy_user_id=eq.${enc(userId)}&limit=1`);
      return json(rows[0] ?? null, 200, { 'cache-control': 'no-store' });
    }
    if (method === 'PUT') {
      const body = await readJson(request);
      const wallet = str(body.wallet_address, 'wallet', { min: 1, max: 64 });
      if (!BASE58.test(wallet)) throw new HttpError(400, 'La wallet no tiene un formato Solana válido.');
      const username = str(body.username, 'usuario', { max: 32 });
      const bio = str(body.bio, 'bio', { max: 240 });
      const avatar = str(body.avatar_url, 'avatar', { max: 500 });
      if (avatar && !/^https:\/\//i.test(avatar)) throw new HttpError(400, 'El avatar debe ser una URL HTTPS.');
      const [row] = await db.rest<ProfileRow[]>('usuarios?on_conflict=privy_user_id&select=wallet_address,avatar_url,username,bio', {
        method: 'POST',
        prefer: 'resolution=merge-duplicates,return=representation',
        body: {
          privy_user_id: userId,
          wallet_address: wallet,
          avatar_url: avatar || null,
          username: username || null,
          bio: bio || null,
          updated_at: new Date().toISOString(),
        },
      });
      return json(row);
    }
  }

  if (a === 'profile' && b === 'avatar' && method === 'POST') {
    const userId = await verifyPrivyUser(request, env, true);
    const type = (request.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase();
    const extensions: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif' };
    const ext = extensions[type];
    if (!ext) throw new HttpError(400, 'Solo se admiten imágenes JPG, PNG, WebP o GIF.');
    const data = await request.arrayBuffer();
    if (data.byteLength === 0 || data.byteLength > 5_000_000) throw new HttpError(400, 'La imagen debe pesar entre 1 byte y 5 MB.');
    const db = new Supabase(env);
    const url = await db.uploadAvatar(`${await sha(userId)}/${Date.now()}-${crypto.randomUUID()}.${ext}`, data, type);
    return json({ url }, 201);
  }

  throw new HttpError(404, 'Ruta no encontrada.');
}

export const onRequest: PagesFunction<Env> = async ({ request, env, params }) => {
  const raw = params.path;
  const segments = (Array.isArray(raw) ? raw : raw ? [raw] : []).map((part) => decodeURIComponent(part));
  try {
    return await route(request, env, segments);
  } catch (error) {
    if (error instanceof HttpError) return json({ error: error.message }, error.status);
    console.error('unhandled', error);
    const timedOut = error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError');
    return json({ error: timedOut ? 'El servicio externo tardó demasiado. Inténtalo de nuevo.' : 'Error interno del servidor.' }, timedOut ? 504 : 500);
  }
};
