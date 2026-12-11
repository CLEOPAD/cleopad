// Cloudflare Pages Function: toda la API de CLEOPAD bajo /api/*. Sin servidor siempre encendido.
import { HttpError, type Env } from '../_lib/env';
import { verifyPrivyUser } from '../_lib/privy';
import { getMarket, getSolBalance } from '../_lib/market';
import { Supabase } from '../_lib/supabase';
import { isAdminUser, adminIds, privyLinkedWallets } from '../_lib/admin';
import { feeConfig, feeLamports, feeMemo, latestBlockhash, payoutWalletOf, requireTreasury, verifyFeeTransaction, LAMPORTS_PER_SOL, type FeeKind } from '../_lib/fees';
import { feePlan } from '../_lib/split';
import { staffOf, type Permission } from '../_lib/roles';
import { referralShareBps } from '../_lib/jupiter';

import { BASE58, MAX_JSON_BYTES, RESERVED_MSG, isReservedName, json, limitRecent, readJson, sha, str, withSecurityHeaders } from '../_lib/http';
import { assertNotSpam, enforceRateLimit } from '../_lib/abuse';
import { founderIdsOf, profilesOf, publicAuthor, publicHandle } from '../_lib/public-profile';
import { enrichCall, followingOf, routeV2 } from '../_lib/routes-v2';
import { routeV3 } from '../_lib/routes-v3';
import { cleanChat, routeV4 } from '../_lib/routes-v4';
import { MAJOR_MINTS } from '../_lib/majors';
import { routeDbc } from '../_lib/routes-dbc';
import { routeTrust } from '../_lib/routes-trust';
import { withCluster } from '../_lib/cluster';
import { subscribe, unsubscribe } from '../_lib/subscribe';
import { setCacheNamespace } from '../_lib/cache';
import { hotWalletBalance, owedByReferrer, payoutAddress, payoutConfig } from '../_lib/payouts';

type CallRow = {
  id: number;
  author_id: string;
  author_handle: string;
  wallet: string | null;
  text: string;
  tag: string | null;
  token_address: string | null;
  created_at: string;
  boosted_until?: string | null;
  price_at_call?: number | string | null;
  token_symbol?: string | null;
  likes?: { count: number }[];
  call_comments?: { count: number }[];
  call_views?: { count: number }[];
};

const CALL_COLUMNS = 'id,author_id,author_handle,wallet,text,tag,token_address,created_at,boosted_until,price_at_call,token_symbol';

const mapCall = (row: CallRow, isLiked: boolean, author = publicAuthor({ storedHandle: row.author_handle, userId: row.author_id })) => ({
  id: row.id,
  authorId: row.author_id,
  authorHandle: author.handle,
  authorAvatar: author.avatarUrl,
  isFounder: author.isFounder,
  wallet: row.wallet,
  text: row.text,
  tag: row.tag,
  tokenAddress: row.token_address,
  createdAt: row.created_at,
  likeCount: row.likes?.[0]?.count ?? 0,
  isLiked,
  commentCount: row.call_comments?.[0]?.count ?? 0,
  viewCount: row.call_views?.[0]?.count ?? 0,
  priceAtCall: row.price_at_call == null ? null : Number(row.price_at_call),
  tokenSymbol: row.token_symbol ?? null,
  boosted: Boolean(row.boosted_until && new Date(row.boosted_until).getTime() > Date.now()),
});

const enc = encodeURIComponent;

type ReqRow = {
  id: number; user_id: string; kind: 'token' | 'account'; mint: string | null; wallet: string | null; note: string | null;
  status: string; resolution_note: string | null; created_at: string; resolved_at: string | null;
};
const REQ_COLUMNS = 'id,user_id,kind,mint,wallet,note,status,resolution_note,created_at,resolved_at';
const mapReq = (r: ReqRow) => ({
  id: r.id, userId: r.user_id, kind: r.kind, mint: r.mint, wallet: r.wallet, note: r.note,
  status: r.status, resolutionNote: r.resolution_note, createdAt: r.created_at, resolvedAt: r.resolved_at,
});

async function likeCount(db: Supabase, callId: number): Promise<number> {
  const rows = await db.rest<{ likes: { count: number }[] }[]>(`calls?id=eq.${callId}&select=likes(count)`);
  return rows[0]?.likes?.[0]?.count ?? 0;
}

/** Si la migración 012 aún no está aplicada, PostgREST responde 404/PGRST205 y rest() lanza 503. */
async function tryRest<T>(db: Supabase, path: string, init?: { method?: string; body?: unknown; prefer?: string }): Promise<T | null> {
  try { return await db.rest<T>(path, init); }
  catch (e) { if (e instanceof HttpError && e.status === 503) return null; throw e; }
}

async function socialCounts(db: Supabase, ids: number[]): Promise<Map<number, { comments: number; views: number }>> {
  const out = new Map<number, { comments: number; views: number }>();
  if (!ids.length) return out;
  const rows = await tryRest<{ id: number; call_comments?: { count: number }[]; call_views?: { count: number }[] }[]>(
    db, `calls?select=id,call_comments(count),call_views(count)&id=in.(${ids.join(',')})`,
  );
  if (rows) for (const r of rows) out.set(r.id, { comments: r.call_comments?.[0]?.count ?? 0, views: r.call_views?.[0]?.count ?? 0 });
  return out;
}

async function mapCallRow(db: Supabase, env: Env, row: CallRow, userId: string | null) {
  let isLiked = false;
  if (userId) {
    const mine = await db.rest<{ call_id: number }[]>(`likes?select=call_id&user_id=eq.${enc(userId)}&call_id=eq.${row.id}&limit=1`);
    isLiked = mine.length > 0;
  }
  const counts = await socialCounts(db, [row.id]);
  const social = counts.get(row.id);
  const founders = founderIdsOf(env);
  const profiles = await profilesOf(db, [row.author_id]);
  return mapCall(
    { ...row, call_comments: [{ count: social?.comments ?? 0 }], call_views: [{ count: social?.views ?? 0 }] },
    isLiked,
    publicAuthor({ profile: profiles.get(row.author_id), storedHandle: row.author_handle, userId: row.author_id, founderIds: founders }),
  );
}

async function route(request: Request, env: Env, segments: string[], waitUntil?: (p: Promise<unknown>) => void): Promise<Response> {
  const method = request.method;
  const [a, b, c, d] = segments;

  // ---- Lista de correo (nunca devuelve correos) ----
  if (a === 'subscribe' && method === 'POST') return subscribe(request, env);
  if (a === 'unsubscribe' && method === 'GET') return unsubscribe(request, env);

  if (a === 'healthz' && method === 'GET') {
    return json({ status: 'ok', supabaseConfigured: Boolean(env.SUPABASE_URL && env.SUPABASE_SERVICE_ROLE_KEY) });
  }

  // País del visitante (Cloudflare). private: no cachear en el CDN, es por IP.
  if (a === 'geo' && method === 'GET') {
    const country = typeof request.cf?.country === 'string' ? request.cf.country : null;
    return json({ country }, 200, { 'cache-control': 'private, max-age=300' });
  }

  // ---- Mercado y saldo (públicos, sin base de datos) ----
  if (a === 'market' && (b === 'explore' || b === 'live') && method === 'GET') {
    return json(await getMarket(b), 200, { 'cache-control': 'public, max-age=15' });
  }
  if (a === 'solana' && b === 'balance' && c && method === 'GET') {
    return json(await getSolBalance(c, env.SOLANA_RPC_URL, env.SOLANA_CLUSTER));
  }

  // ---- Calls ----
  if (a === 'calls' && !b) {
    if (method === 'GET') {
      const userId = await verifyPrivyUser(request, env, false);
      const db = new Supabase(env);
      let authorFilter = '';
      if (new URL(request.url).searchParams.get('feed') === 'following') {
        if (!userId) throw new HttpError(401, 'Inicia sesión para ver a quién sigues.');
        const following = await followingOf(db, userId);
        if (following.length === 0) return json([], 200, { 'cache-control': 'no-store' });
        authorFilter = `&author_id=in.(${enc(following.slice(0, 300).map((id) => `"${id}"`).join(','))})`;
      }
      const rows = await db.rest<CallRow[]>(`calls?select=${CALL_COLUMNS},likes(count)${authorFilter}&order=created_at.desc&limit=100`);
      let liked = new Set<number>();
      if (userId && rows.length > 0) {
        const mine = await db.rest<{ call_id: number }[]>(
          `likes?select=call_id&user_id=eq.${enc(userId)}&call_id=in.(${rows.map((r) => r.id).join(',')})`,
        );
        liked = new Set(mine.map((r) => r.call_id));
      }
      const founders = founderIdsOf(env);
      const profiles = await profilesOf(db, rows.map((r) => r.author_id));
      const counts = await socialCounts(db, rows.map((r) => r.id));
      const mapped = rows.map((row) => {
        const social = counts.get(row.id);
        return mapCall({ ...row, call_comments: [{ count: social?.comments ?? 0 }], call_views: [{ count: social?.views ?? 0 }] }, liked.has(row.id), publicAuthor({
          profile: profiles.get(row.author_id), storedHandle: row.author_handle, userId: row.author_id, founderIds: founders,
        }));
      });
      // Las calls destacadas (boost vigente) van primero; el resto conserva el orden por fecha.
      mapped.sort((x, y) => Number(y.boosted) - Number(x.boosted));
      return json(mapped, 200, { 'cache-control': 'no-store' });
    }
    if (method === 'POST') {
      const userId = await verifyPrivyUser(request, env, true);
      const body = await readJson(request);
      const text = str(body.text, 'texto', { min: 1, max: 500 });
      await assertNotSpam(request, text);
      const tag = str(body.tag, 'tag', { max: 16 });
      if (tag && !/^\$[A-Za-z0-9]{1,15}$/.test(tag)) throw new HttpError(400, 'El tag debe verse como $TICKER.');
      const tokenAddress = str(body.tokenAddress, 'dirección', { max: 64 });
      if (tokenAddress && !BASE58.test(tokenAddress)) throw new HttpError(400, 'La dirección del token no tiene un formato Solana válido.');
      const wallet = str(body.wallet, 'wallet', { max: 64 });
      const requested = str(body.authorHandle, 'autor', { max: 48 });
      const db = new Supabase(env);
      const founders = founderIdsOf(env);
      const profiles = await profilesOf(db, [userId]);
      const author = publicAuthor({ profile: profiles.get(userId), storedHandle: requested, userId, founderIds: founders });
      const handle = author.handle;
      const profileHandle = publicHandle({ username: profiles.get(userId)?.username, userId });
      // Si el nombre ya es el del perfil (p. ej. @CLEOPADapp del fundador), no se vuelve a aplicar la reserva.
      if (isReservedName(handle) && handle !== profileHandle && !(await staffOf(env, db, userId, request)).role) throw new HttpError(400, RESERVED_MSG);
      await limitRecent(db, 'calls', 'author_id', userId, 10 * 60_000, 10, 'Estás publicando muy rápido. Espera unos minutos.');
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
      // Precio al publicar (para el ranking de callers) y aviso a seguidores; no bloquea la respuesta.
      const work = enrichCall(env, db, { ...row, author_handle: handle });
      if (waitUntil) waitUntil(work); else await work;
      return json(mapCall({ ...row, likes: [{ count: 0 }] }, false, author), 201);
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

  if (a === 'calls' && b && /^\d{1,12}$/.test(b) && !c && method === 'GET') {
    const userId = await verifyPrivyUser(request, env, false);
    const db = new Supabase(env);
    const rows = await db.rest<CallRow[]>(`calls?select=${CALL_COLUMNS},likes(count)&id=eq.${b}&limit=1`);
    if (!rows[0]) throw new HttpError(404, 'Esa call no existe.');
    return json(await mapCallRow(db, env, rows[0], userId), 200, { 'cache-control': 'no-store' });
  }

  if (a === 'calls' && b && c === 'view' && /^\d{1,12}$/.test(b) && method === 'POST') {
    const userId = await verifyPrivyUser(request, env, false);
    const callId = Number(b);
    const body = await readJson(request).catch(() => ({} as Record<string, unknown>));
    const raw = typeof body.viewerKey === 'string' ? body.viewerKey.trim() : '';
    const viewerKey = userId || raw;
    if (!viewerKey || viewerKey.length < 8 || viewerKey.length > 80 || !/^[A-Za-z0-9_.:-]+$/.test(viewerKey)) {
      throw new HttpError(400, 'Falta el identificador de visita.');
    }
    const db = new Supabase(env);
    const exists = await db.rest<{ id: number }[]>(`calls?select=id&id=eq.${callId}&limit=1`);
    if (!exists[0]) throw new HttpError(404, 'Esa call no existe.');
    const inserted = await tryRest<unknown[]>(db, 'call_views?on_conflict=call_id,viewer_key', {
      method: 'POST', prefer: 'resolution=ignore-duplicates,return=representation',
      body: { call_id: callId, viewer_key: viewerKey },
    });
    if (inserted === null) return json({ callId, viewCount: 0, recorded: false });
    const counts = await socialCounts(db, [callId]);
    return json({ callId, viewCount: counts.get(callId)?.views ?? 0, recorded: Array.isArray(inserted) && inserted.length > 0 });
  }

  if (a === 'calls' && b && c === 'comments' && /^\d{1,12}$/.test(b)) {
    const callId = Number(b);
    const db = new Supabase(env);
    if (method === 'GET' && !d) {
      const rows = await tryRest<{ id: number; user_id: string; message: string; created_at: string }[]>(
        db, `call_comments?select=id,user_id,message,created_at&call_id=eq.${callId}&order=id.asc&limit=120`,
      );
      if (!rows) return json([], 200, { 'cache-control': 'no-store' });
      const profiles = await profilesOf(db, rows.map((r) => r.user_id));
      const founders = founderIdsOf(env);
      return json(rows.map((r) => {
        const au = publicAuthor({ profile: profiles.get(r.user_id), userId: r.user_id, founderIds: founders });
        return { id: r.id, userId: r.user_id, handle: au.handle, avatarUrl: au.avatarUrl, isFounder: au.isFounder, message: r.message, createdAt: r.created_at };
      }), 200, { 'cache-control': 'no-store' });
    }
    if (method === 'POST' && !d) {
      const userId = await verifyPrivyUser(request, env, true);
      const body = await readJson(request);
      const message = cleanChat(str(body.message, 'mensaje', { min: 1, max: 280 })).slice(0, 280);
      if (!message) throw new HttpError(400, 'Escribe un comentario.');
      await assertNotSpam(request, message);
      const exists = await db.rest<{ id: number }[]>(`calls?select=id&id=eq.${callId}&limit=1`);
      if (!exists[0]) throw new HttpError(404, 'Esa call no existe.');
      const recent = await tryRest<{ message: string; created_at: string }[]>(
        db, `call_comments?select=message,created_at&user_id=eq.${enc(userId)}&created_at=gte.${enc(new Date(Date.now() - 60_000).toISOString())}&order=created_at.desc&limit=20`,
      );
      if (recent === null) throw new HttpError(503, 'Los comentarios se activan en un momento. Prueba de nuevo.');
      if (recent.length >= 20) throw new HttpError(429, 'Demasiados mensajes. Espera un minuto.');
      if (recent[0] && Date.now() - new Date(recent[0].created_at).getTime() < 3000) throw new HttpError(429, 'Más despacio: un mensaje cada 3 segundos.');
      if (recent[0]?.message === message) throw new HttpError(429, 'Ya enviaste el mismo mensaje. Espera un momento.');
      const inserted = await tryRest<{ id: number; created_at: string }[]>(db, 'call_comments', {
        method: 'POST', prefer: 'return=representation', body: { call_id: callId, user_id: userId, message },
      });
      if (!inserted?.[0]) throw new HttpError(503, 'Los comentarios se activan en un momento. Prueba de nuevo.');
      const profiles = await profilesOf(db, [userId]);
      const au = publicAuthor({ profile: profiles.get(userId), userId, founderIds: founderIdsOf(env) });
      return json({ id: inserted[0].id, userId, handle: au.handle, avatarUrl: au.avatarUrl, isFounder: au.isFounder, message, createdAt: inserted[0].created_at }, 201);
    }
    if (method === 'DELETE' && d && /^\d{1,12}$/.test(d)) {
      const userId = await verifyPrivyUser(request, env, true);
      if (!(await isAdminUser(userId, env, request))) throw new HttpError(403, 'Solo el equipo puede borrar comentarios.');
      const deleted = await tryRest(db, `call_comments?id=eq.${d}&call_id=eq.${callId}`, { method: 'DELETE', prefer: 'return=minimal' });
      if (deleted === null) throw new HttpError(503, 'Los comentarios se activan en un momento. Prueba de nuevo.');
      return json({ id: Number(d), deleted: true });
    }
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
      const saved = await db.rest<unknown[]>(`saved_tokens?select=token_address&user_id=eq.${enc(userId)}&limit=501`);
      if (saved.length >= 500) throw new HttpError(400, 'Máximo 500 monedas guardadas.');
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
    type DraftRow = { id: number; name: string; symbol: string; description: string; logo: string | null; created_at: string; submitted_at?: string | null };
    const mapDraft = (r: DraftRow) => ({ id: r.id, name: r.name, symbol: r.symbol, description: r.description, logo: r.logo, createdAt: r.created_at, submittedAt: r.submitted_at ?? null });
    if (method === 'GET') {
      const rows = await db.rest<DraftRow[]>(
        `launch_drafts?select=id,name,symbol,description,logo,created_at,submitted_at&user_id=eq.${enc(userId)}&order=created_at.desc&limit=50`,
      );
      return json(rows.map(mapDraft), 200, { 'cache-control': 'no-store' });
    }
    if (method === 'POST') {
      const body = await readJson(request, MAX_JSON_BYTES);
      const name = str(body.name, 'nombre', { min: 1, max: 48 });
      const symbol = str(body.symbol, 'símbolo', { min: 1, max: 8 }).toUpperCase();
      if (!/^[A-Z0-9]+$/.test(symbol)) throw new HttpError(400, 'El símbolo solo admite letras y números.');
      const description = str(body.description, 'descripción', { max: 500 });
      await limitRecent(db, 'launch_drafts', 'user_id', userId, 3_600_000, 10, 'Demasiados borradores seguidos. Espera un rato.');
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
      // Solo avatares de CLEOPAD o subidos a nuestro almacenamiento: una URL externa permitiría rastrear a quien ve el perfil.
      const ownStorage = `${(env.SUPABASE_URL ?? '').replace(/\/$/, '')}/storage/v1/object/public/`;
      if (avatar && !avatar.startsWith(ownStorage) && !/^\/avatars\/(0[1-9]|1\d|2[0-4])\.svg$/.test(avatar)) throw new HttpError(400, 'El avatar debe ser uno de los de CLEOPAD o una imagen subida desde la app.');
      if (username && isReservedName(username) && !(await staffOf(env, db, userId, request)).role) throw new HttpError(400, RESERVED_MSG);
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

  // ======================= Rol, admin, verificaciones y comisiones =======================

  // ---- Rol del usuario (el admin se decide solo aquí, en el servidor) ----
  if (a === 'me' && b === 'role' && method === 'GET') {
    const userId = await verifyPrivyUser(request, env, false);
    let verified = false;
    let staff: Awaited<ReturnType<typeof staffOf>> = { role: null, permissions: [] };
    if (userId && env.SUPABASE_URL && env.SUPABASE_SERVICE_ROLE_KEY) {
      const db = new Supabase(env);
      staff = await staffOf(env, db, userId, request);
      try {
        const rows = await db.rest<{ verified: boolean }[]>(`usuarios?select=verified&privy_user_id=eq.${enc(userId)}&limit=1`);
        verified = rows[0]?.verified === true;
      } catch {
        /* sin tabla/migración 002: no verificado */
      }
    } else if (userId) {
      staff = { role: (await isAdminUser(userId, env, request)) ? 'admin' : null, permissions: [] };
    }
    const isAdmin = staff.role === 'admin';
    return json({ role: staff.role ?? (userId ? 'user' : 'guest'), isAdmin, isModerator: staff.role === 'moderator', permissions: staff.permissions, userId, verified }, 200, { 'cache-control': 'no-store' });
  }

  // ---- Listas públicas de verificados ----
  if (a === 'verified' && (b === 'tokens' || b === 'users') && method === 'GET') {
    const db = new Supabase(env);
    if (b === 'tokens') {
      const rows = await db.rest<{ mint: string }[]>('verified_tokens?select=mint&order=created_at.desc&limit=2000');
      return json({ mints: [...new Set([...MAJOR_MINTS, ...rows.map((r) => r.mint)])] }, 200, { 'cache-control': 'public, max-age=30' });
    }
    const rows = await db.rest<{ privy_user_id: string }[]>('usuarios?select=privy_user_id&verified=eq.true&limit=2000');
    const mods = await db.rest<{ user_id: string }[]>('staff_roles?select=user_id&limit=200').catch(() => []);
    return json({ ids: rows.map((r) => r.privy_user_id), admins: adminIds(env), mods: mods.map((m) => m.user_id) }, 200, { 'cache-control': 'public, max-age=30' });
  }

  // ---- Configuración de comisiones ----
  if (a === 'fees' && !b && method === 'GET') return json(feeConfig(env), 200, { 'cache-control': 'public, max-age=60' });

  // Valida el objetivo de un pago ANTES de cobrar (para no cobrar algo que luego no se pueda aplicar).
  type Target =
    | { kind: 'verification'; ref: string; target: 'token' | 'account'; mint: string | null }
    | { kind: 'launch'; ref: string; draftId: number }
    | { kind: 'boost'; ref: string; callId: number; boostedUntil: string | null };
  const preflight = async (db: Supabase, userId: string, input: Record<string, unknown>): Promise<Target> => {
    const kind = input.kind;
    if (kind === 'verification') {
      if (input.target === 'account') {
        const rows = await db.rest<{ verified: boolean }[]>(`usuarios?select=verified&privy_user_id=eq.${enc(userId)}&limit=1`);
        if (rows[0]?.verified) throw new HttpError(409, 'Tu cuenta ya está verificada.');
        const pending = await db.rest<{ id: number }[]>(`verification_requests?select=id&user_id=eq.${enc(userId)}&kind=eq.account&status=eq.pending&limit=1`);
        if (pending.length) throw new HttpError(409, 'Ya tienes una solicitud de verificación de cuenta pendiente.');
        return { kind: 'verification', ref: 'account', target: 'account', mint: null };
      }
      const mint = str(input.mint, 'mint', { min: 1, max: 64 });
      if (input.target !== 'token' || !BASE58.test(mint)) throw new HttpError(400, 'La dirección (mint) del token no tiene un formato Solana válido.');
      if ((await db.rest<unknown[]>(`verified_tokens?select=mint&mint=eq.${enc(mint)}&limit=1`)).length) throw new HttpError(409, 'Ese token ya está verificado.');
      const pending = await db.rest<{ id: number }[]>(`verification_requests?select=id&user_id=eq.${enc(userId)}&kind=eq.token&mint=eq.${enc(mint)}&status=eq.pending&limit=1`);
      if (pending.length) throw new HttpError(409, 'Ya tienes una solicitud pendiente para ese token.');
      return { kind: 'verification', ref: `token:${mint}`, target: 'token', mint };
    }
    if (kind === 'launch') {
      const id = Number(input.draftId);
      if (!Number.isSafeInteger(id) || id <= 0) throw new HttpError(400, 'Borrador no válido.');
      const rows = await db.rest<{ id: number; submitted_at: string | null }[]>(`launch_drafts?select=id,submitted_at&id=eq.${id}&user_id=eq.${enc(userId)}&limit=1`);
      if (!rows[0]) throw new HttpError(404, 'No se encontró ese borrador en tu cuenta.');
      if (rows[0].submitted_at) throw new HttpError(409, 'Ese borrador ya fue enviado a revisión.');
      return { kind: 'launch', ref: String(id), draftId: id };
    }
    if (kind === 'boost') {
      const id = Number(input.callId);
      if (!Number.isSafeInteger(id) || id <= 0) throw new HttpError(400, 'Call no válida.');
      const rows = await db.rest<{ id: number; boosted_until: string | null }[]>(`calls?select=id,boosted_until&id=eq.${id}&author_id=eq.${enc(userId)}&limit=1`);
      if (!rows[0]) throw new HttpError(404, 'Solo puedes destacar tus propias calls.');
      return { kind: 'boost', ref: String(id), callId: id, boostedUntil: rows[0].boosted_until };
    }
    throw new HttpError(400, 'Tipo de pago no válido.');
  };

  // Verifica el pago on-chain y lo registra (firma única). Devuelve el id del pago.
  type PayRow = { id: number; user_id: string; kind: string; ref: string; applied: boolean };
  const settle = async (db: Supabase, userId: string, t: Target, body: Record<string, unknown>): Promise<number> => {
    const treasury = requireTreasury(env);
    const wallet = str(body.wallet, 'wallet', { min: 1, max: 64 });
    const signature = str(body.signature, 'firma', { min: 1, max: 100 });
    if (!BASE58.test(wallet)) throw new HttpError(400, 'La wallet no tiene un formato Solana válido.');
    const existing = (await db.rest<PayRow[]>(`fee_payments?select=id,user_id,kind,ref,applied&signature=eq.${enc(signature)}&limit=1`))[0];
    if (existing) {
      if (existing.user_id !== userId || existing.kind !== t.kind || existing.ref !== t.ref) throw new HttpError(409, 'Esa firma ya se usó en otro pago.');
      if (existing.applied) throw new HttpError(409, 'Ese pago ya fue aplicado.');
      return existing.id; // pago válido registrado pero sin aplicar: se reintenta la acción
    }
    const minLamports = feeLamports(env, t.kind);
    const { paid, payoutPaid } = await verifyFeeTransaction(env, { signature, wallet, treasury, payout: payoutWalletOf(env), minLamports, memo: feeMemo(t.kind, t.ref, await sha(userId)) });
    const linked = await privyLinkedWallets(userId, env);
    if (linked.length > 0 && !linked.includes(wallet)) throw new HttpError(403, 'Esa wallet no pertenece a tu cuenta de Privy.');
    const [row] = await db.rest<{ id: number }[]>('fee_payments', {
      method: 'POST',
      prefer: 'return=representation',
      body: { signature, user_id: userId, wallet, kind: t.kind, ref: t.ref, lamports: paid, treasury, hot_lamports: payoutPaid },
    });
    return row.id;
  };
  const markApplied = (db: Supabase, paymentId: number) =>
    db.rest(`fee_payments?id=eq.${paymentId}`, { method: 'PATCH', prefer: 'return=minimal', body: { applied: true } });

  // Intención de pago: el servidor fija monto, destino y memo; el cliente solo firma y envía.
  if (a === 'fees' && b === 'intent' && method === 'POST') {
    const userId = await verifyPrivyUser(request, env, true);
    const treasury = requireTreasury(env);
    const body = await readJson(request);
    const t = await preflight(new Supabase(env), userId, body);
    const lamports = feeLamports(env, t.kind);
    const { blockhash, lastValidBlockHeight } = await latestBlockhash(env);
    // La comisión se reparte en la misma transacción (referidos → wallet de pagos, resto → tesorería).
    const plan = await feePlan(env, new Supabase(env), userId, lamports, referralShareBps(env));
    return json({
      kind: t.kind, ref: t.ref, treasury, lamports, sol: lamports / LAMPORTS_PER_SOL,
      transfers: plan.transfers, split: { treasuryLamports: plan.treasuryLamports, payoutLamports: plan.payoutLamports, reason: plan.reason },
      memo: feeMemo(t.kind, t.ref, await sha(userId)), blockhash, lastValidBlockHeight,
    }, 200, { 'cache-control': 'no-store' });
  }

  // ---- Solicitudes de verificación (de pago) ----
  if (a === 'verification-requests' && !b && method === 'GET') {
    const userId = await verifyPrivyUser(request, env, true);
    const rows = await new Supabase(env).rest<{ id: number; kind: string; mint: string | null; status: string; resolution_note: string | null; created_at: string }[]>(
      `verification_requests?select=id,kind,mint,status,resolution_note,created_at&user_id=eq.${enc(userId)}&order=created_at.desc&limit=50`,
    );
    return json(rows.map((r) => ({ id: r.id, kind: r.kind, mint: r.mint, status: r.status, resolutionNote: r.resolution_note, createdAt: r.created_at })), 200, { 'cache-control': 'no-store' });
  }
  if (a === 'verification-requests' && !b && method === 'POST') {
    const userId = await verifyPrivyUser(request, env, true);
    const body = await readJson(request);
    const db = new Supabase(env);
    const note = str(body.note, 'nota', { max: 500 });
    const t = await preflight(db, userId, { ...body, kind: 'verification' });
    if (t.kind !== 'verification') throw new HttpError(400, 'Solicitud no válida.');
    const paymentId = await settle(db, userId, t, body);
    const wallet = str(body.wallet, 'wallet', { min: 1, max: 64 });
    const [row] = await db.rest<{ id: number; created_at: string }[]>('verification_requests', {
      method: 'POST',
      prefer: 'return=representation',
      body: { user_id: userId, kind: t.target, mint: t.mint, wallet, note: note || null, fee_payment_id: paymentId },
    });
    await markApplied(db, paymentId);
    return json({ id: row.id, kind: t.target, mint: t.mint, status: 'pending', createdAt: row.created_at }, 201);
  }

  // ---- Enviar borrador a revisión (de pago) ----
  if (a === 'launch-drafts' && b && c === 'submit' && /^\d+$/.test(b) && method === 'POST') {
    const userId = await verifyPrivyUser(request, env, true);
    const body = await readJson(request);
    const db = new Supabase(env);
    const t = await preflight(db, userId, { kind: 'launch', draftId: Number(b) });
    const paymentId = await settle(db, userId, t, body);
    const submittedAt = new Date().toISOString();
    await db.rest(`launch_drafts?id=eq.${Number(b)}&user_id=eq.${enc(userId)}`, {
      method: 'PATCH', prefer: 'return=minimal', body: { submitted_at: submittedAt, fee_payment_id: paymentId },
    });
    await markApplied(db, paymentId);
    return json({ id: Number(b), submittedAt }, 200);
  }

  // ---- Destacar (boost) una call (de pago) ----
  if (a === 'calls' && b && c === 'boost' && /^\d+$/.test(b) && method === 'POST') {
    const userId = await verifyPrivyUser(request, env, true);
    const body = await readJson(request);
    const db = new Supabase(env);
    const t = await preflight(db, userId, { kind: 'boost', callId: Number(b) });
    if (t.kind !== 'boost') throw new HttpError(400, 'Solicitud no válida.');
    const paymentId = await settle(db, userId, t, body);
    const base = t.boostedUntil && new Date(t.boostedUntil).getTime() > Date.now() ? new Date(t.boostedUntil).getTime() : Date.now();
    const boostedUntil = new Date(base + 7 * 24 * 3600 * 1000).toISOString();
    await db.rest(`calls?id=eq.${t.callId}`, { method: 'PATCH', prefer: 'return=minimal', body: { boosted_until: boostedUntil, fee_payment_id: paymentId } });
    await markApplied(db, paymentId);
    return json({ callId: t.callId, boostedUntil }, 200);
  }

  // ======================= Admin (todo exige rol admin verificado en el servidor) =======================
  if (a === 'admin') {
    const adminId = await verifyPrivyUser(request, env, true);
    const db = new Supabase(env);
    const staff = await staffOf(env, db, adminId, request);
    if (!staff.role) throw new HttpError(403, 'Solo el equipo de CLEOPAD puede hacer esto.');
    const need = (permission: Permission) => {
      if (!staff.permissions.includes(permission)) throw new HttpError(403, 'Tu rol no tiene permiso para esto.');
    };

    const setUserVerified = async (privyId: string, wallet: string | null, verified: boolean) => {
      const patch = { verified, verified_at: verified ? new Date().toISOString() : null };
      const updated = await db.rest<unknown[]>(`usuarios?privy_user_id=eq.${enc(privyId)}`, { method: 'PATCH', prefer: 'return=representation', body: patch });
      if (updated.length === 0 && verified) {
        await db.rest('usuarios', { method: 'POST', prefer: 'return=minimal', body: { privy_user_id: privyId, wallet_address: wallet, ...patch } });
      }
      return updated.length > 0 || verified;
    };
    const setTokenVerified = async (mint: string, verified: boolean, note: string | null) => {
      if (verified) {
        await db.rest('verified_tokens?on_conflict=mint', {
          method: 'POST', prefer: 'resolution=merge-duplicates,return=minimal', body: { mint, verified_by: adminId, note },
        });
      } else {
        await db.rest(`verified_tokens?mint=eq.${enc(mint)}`, { method: 'DELETE', prefer: 'return=minimal' });
      }
    };

    if (b === 'overview' && method === 'GET') {
      const canFinance = staff.permissions.includes('finance');
      const [tokens, users, pending, resolved, payments] = await Promise.all([
        db.rest<{ mint: string; note: string | null; created_at: string }[]>('verified_tokens?select=mint,note,created_at&order=created_at.desc&limit=200'),
        db.rest<{ privy_user_id: string; username: string | null; wallet_address: string | null }[]>('usuarios?select=privy_user_id,username,wallet_address&verified=eq.true&limit=200'),
        db.rest<ReqRow[]>(`verification_requests?select=${REQ_COLUMNS}&status=eq.pending&order=created_at.asc&limit=200`),
        db.rest<ReqRow[]>(`verification_requests?select=${REQ_COLUMNS}&status=neq.pending&order=resolved_at.desc&limit=20`),
        canFinance
          ? db.rest<{ id: number; signature: string; user_id: string; wallet: string; kind: string; ref: string; lamports: number; applied: boolean; created_at: string }[]>(
            'fee_payments?select=id,signature,user_id,wallet,kind,ref,lamports,applied,created_at&order=created_at.desc&limit=5000',
          )
          : Promise.resolve([] as { id: number; signature: string; user_id: string; wallet: string; kind: string; ref: string; lamports: number; applied: boolean; created_at: string }[]),
      ]);
      const byKind: Record<string, { count: number; lamports: number }> = {};
      let total = 0;
      for (const p of payments) {
        const bucket = (byKind[p.kind] ??= { count: 0, lamports: 0 });
        bucket.count++;
        bucket.lamports += Number(p.lamports);
        total += Number(p.lamports);
      }
      const [feeTot, owedList, payoutRows, cronRows, hotBalance, staffRows] = await Promise.all([
        canFinance ? db.rest<{ swaps: number | string; fee_lamports: number | string }[]>('platform_fee_totals?select=swaps,fee_lamports').catch(() => []) : Promise.resolve(null),
        canFinance ? owedByReferrer(env, db).catch(() => []) : Promise.resolve(null),
        canFinance ? db.rest<{ id: number; referrer_id: string; wallet: string; amount_lamports: number | string; status: string; signature: string | null; error: string | null; created_at: string }[]>('referral_payouts?select=id,referrer_id,wallet,amount_lamports,status,signature,error,created_at&order=id.desc&limit=50').catch(() => []) : Promise.resolve(null),
        canFinance ? db.rest<{ task: string; last_run_at: string; ok: boolean; summary: unknown }[]>('cron_runs?select=task,last_run_at,ok,summary&order=task.asc').catch(() => []) : Promise.resolve(null),
        canFinance ? hotWalletBalance(env) : Promise.resolve(null),
        staff.permissions.includes('roles') ? db.rest<{ user_id: string; role: string; granted_by: string; note: string | null; created_at: string }[]>('staff_roles?select=user_id,role,granted_by,note,created_at&order=created_at.desc&limit=100').catch(() => []) : Promise.resolve([]),
      ]);
      const swapFeeLamports = Number((feeTot ?? [])[0]?.fee_lamports ?? 0);
      const pcfg = payoutConfig(env);
      const solOf = (l: number) => l / LAMPORTS_PER_SOL;
      const hot = payoutAddress(env);
      return json({
        role: staff.role, permissions: staff.permissions,
        staff: (staffRows ?? []).map((r) => ({ userId: r.user_id, role: r.role, grantedBy: r.granted_by, note: r.note, createdAt: r.created_at })),
        ...(canFinance ? {
        swapFees: { count: Number((feeTot ?? [])[0]?.swaps ?? 0), lamports: swapFeeLamports, sol: solOf(swapFeeLamports) },
        referralOwed: (owedList ?? []).filter((o) => o.owedLamports > 0).slice(0, 50).map((o) => ({ userId: o.referrerId, sol: solOf(o.owedLamports), earnedSol: solOf(o.earnedLamports), paidSol: solOf(o.paidLamports) })),
        payouts: {
          wallet: hot ? { address: hot, balanceSol: hotBalance === null ? null : solOf(hotBalance) } : null,
          config: { minSol: solOf(pcfg.minLamports), maxPerRunSol: solOf(pcfg.maxPerRunLamports), maxPerDaySol: solOf(pcfg.maxPerDayLamports), reserveSol: solOf(pcfg.reserveLamports), shareBps: pcfg.shareBps },
          paidSol: solOf((owedList ?? []).reduce((a, o) => a + o.paidLamports, 0)),
          history: (payoutRows ?? []).map((r) => ({ id: r.id, userId: r.referrer_id, wallet: r.wallet, sol: solOf(Number(r.amount_lamports)), status: r.status, signature: r.signature, error: r.error, createdAt: r.created_at })),
          cron: (cronRows ?? []).map((c) => ({ task: c.task, lastRunAt: c.last_run_at, ok: c.ok, summary: c.summary })),
        },
        } : {}),
        verifiedTokens: tokens.map((t) => ({ mint: t.mint, note: t.note, createdAt: t.created_at })),
        verifiedUsers: users.map((u) => ({ userId: u.privy_user_id, username: u.username, wallet: u.wallet_address })),
        pending: pending.map(mapReq),
        resolved: resolved.map(mapReq),
        payments: payments.slice(0, 100).map((p) => ({ id: p.id, signature: p.signature, userId: p.user_id, wallet: p.wallet, kind: p.kind, ref: p.ref, lamports: Number(p.lamports), sol: Number(p.lamports) / LAMPORTS_PER_SOL, applied: p.applied, createdAt: p.created_at })),
        totals: { count: payments.length, lamports: total, sol: total / LAMPORTS_PER_SOL, byKind },
      }, 200, { 'cache-control': 'no-store' });
    }

    if (b === 'tokens' && !c && method === 'POST') {
      need('verify');
      const body = await readJson(request);
      const mint = str(body.mint, 'mint', { min: 1, max: 64 });
      if (!BASE58.test(mint)) throw new HttpError(400, 'La dirección (mint) del token no tiene un formato Solana válido.');
      const verified = body.verified !== false;
      await setTokenVerified(mint, verified, str(body.note, 'nota', { max: 280 }) || null);
      return json({ mint, verified });
    }

    if (b === 'users' && !c && method === 'POST') {
      need('verify');
      const body = await readJson(request);
      const query = str(body.query, 'usuario', { min: 1, max: 80 });
      const verified = body.verified !== false;
      let row: { privy_user_id: string; wallet_address: string | null } | undefined;
      for (const column of ['privy_user_id', 'username', 'wallet_address']) {
        const found = await db.rest<{ privy_user_id: string; wallet_address: string | null }[]>(`usuarios?select=privy_user_id,wallet_address&${column}=eq.${enc(query)}&limit=1`);
        if (found[0]) { row = found[0]; break; }
      }
      if (!row && !query.startsWith('did:privy:')) throw new HttpError(404, 'No se encontró ningún usuario con ese id, usuario o wallet.');
      const privyId = row?.privy_user_id ?? query;
      await setUserVerified(privyId, row?.wallet_address ?? null, verified);
      return json({ userId: privyId, verified });
    }

    if (b === 'requests' && c && /^\d+$/.test(c) && segments[3] && (segments[3] === 'approve' || segments[3] === 'reject') && method === 'POST') {
      need('review');
      const body = await readJson(request);
      const id = Number(c);
      const req = (await db.rest<ReqRow[]>(`verification_requests?select=${REQ_COLUMNS}&id=eq.${id}&limit=1`))[0];
      if (!req) throw new HttpError(404, 'No existe esa solicitud.');
      if (req.status !== 'pending') throw new HttpError(409, 'Esa solicitud ya fue resuelta.');
      const approve = segments[3] === 'approve';
      if (approve) {
        if (req.kind === 'token' && req.mint) await setTokenVerified(req.mint, true, str(body.note, 'nota', { max: 280 }) || null);
        else await setUserVerified(req.user_id, req.wallet, true);
      }
      await db.rest(`verification_requests?id=eq.${id}&status=eq.pending`, {
        method: 'PATCH',
        prefer: 'return=minimal',
        body: { status: approve ? 'approved' : 'rejected', resolved_by: adminId, resolved_at: new Date().toISOString(), resolution_note: str(body.note, 'nota', { max: 280 }) || null },
      });
      return json({ id, status: approve ? 'approved' : 'rejected' });
    }

    // ---- Equipo: el admin dueño concede / quita el rol de moderador (verifica tokens y cuentas, no ve finanzas) ----
    if (b === 'staff' && !c && method === 'GET') {
      need('roles');
      const rows = await db.rest<{ user_id: string; role: string; granted_by: string; note: string | null; created_at: string }[]>('staff_roles?select=user_id,role,granted_by,note,created_at&order=created_at.desc&limit=100');
      return json(rows.map((r) => ({ userId: r.user_id, role: r.role, grantedBy: r.granted_by, note: r.note, createdAt: r.created_at })), 200, { 'cache-control': 'no-store' });
    }
    if (b === 'staff' && !c && method === 'POST') {
      need('roles');
      const body = await readJson(request);
      const query = str(body.query, 'usuario', { min: 1, max: 80 });
      let found: { privy_user_id: string } | undefined;
      for (const column of ['privy_user_id', 'username', 'wallet_address']) {
        const rows = await db.rest<{ privy_user_id: string }[]>(`usuarios?select=privy_user_id&${column}=eq.${enc(query)}&limit=1`);
        if (rows[0]) { found = rows[0]; break; }
      }
      if (!found) throw new HttpError(404, 'No se encontró ningún usuario con ese id, usuario o wallet. Tiene que haber entrado a la app al menos una vez.');
      if (adminIds(env).includes(found.privy_user_id)) throw new HttpError(409, 'Esa persona ya es administradora.');
      await db.rest('staff_roles?on_conflict=user_id', {
        method: 'POST', prefer: 'resolution=merge-duplicates,return=minimal',
        body: { user_id: found.privy_user_id, role: 'moderator', granted_by: adminId, note: str(body.note, 'nota', { max: 120 }) || null },
      });
      return json({ userId: found.privy_user_id, role: 'moderator' }, 201);
    }
    if (b === 'staff' && c && method === 'DELETE') {
      need('roles');
      await db.rest(`staff_roles?user_id=eq.${enc(c)}`, { method: 'DELETE', prefer: 'return=minimal' });
      return json({ userId: c, role: null });
    }
  }

  const trust = await routeTrust(request, env, segments);
  if (trust) return trust;
  const dbc = await routeDbc(request, env, segments);
  if (dbc) return dbc;
  const v4 = await routeV4(request, env, segments);
  if (v4) return v4;
  const v3 = await routeV3(request, env, segments);
  if (v3) return v3;
  const v2 = await routeV2(request, env, segments);
  if (v2) return v2;

  throw new HttpError(404, 'Ruta no encontrada.');
}

export const onRequest: PagesFunction<Env> = async ({ request, env: baseEnv, params, waitUntil }) => {
  const env = withCluster(request, baseEnv);
  setCacheNamespace(env.SOLANA_CLUSTER === 'devnet' ? 'devnet:' : '');
  const raw = params.path;
  const segments = (Array.isArray(raw) ? raw : raw ? [raw] : []).map((part) => decodeURIComponent(part));
  try {
    const limited = enforceRateLimit(request, segments);
    if (limited) return withSecurityHeaders(limited);
    return withSecurityHeaders(await route(request, env, segments, (p) => waitUntil(p)));
  } catch (error) {
    if (error instanceof HttpError) return withSecurityHeaders(json({ error: error.message }, error.status, error.status === 429 ? { 'retry-after': '30' } : {}));
    console.error('unhandled', error);
    const timedOut = error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError');
    return withSecurityHeaders(json({ error: timedOut ? 'El servicio externo tardó demasiado. Inténtalo de nuevo.' : 'Error interno del servidor.' }, timedOut ? 504 : 500));
  }
};
