// Rutas v4: chat en vivo por token, traders (ranking + perfil público) y aviso a seguidores cuando un trader compra.
// Nunca se expone un correo: solo username/avatar de `usuarios` (o un alias anónimo).
import { HttpError, type Env } from './env';
import { verifyPrivyUser } from './privy';
import { isAdminUser } from './admin';
import { Supabase } from './supabase';
import { cached } from './cache';
import { json, readJson, str } from './http';
import { assertNotSpam } from './abuse';
import { founderIdsOf, profilesOf, publicAuthor } from './public-profile';
import { costBasis, type TradeRow } from './routes-v2';
import { MAJORS } from './majors';

const enc = encodeURIComponent;
const B58 = /^[1-9A-HJ-NP-Za-km-z]{32,64}$/;
const DID = /^did:privy:[A-Za-z0-9_-]{3,64}$/;
const ALLOWED_LINK = /^(?:https?:\/\/)?(?:www\.)?(?:cleopad\.pages\.dev|dexscreener\.com|solscan\.io)(?:[/?#]\S*)?$/i;

/** Quita enlaces (excepto CLEOPAD, DexScreener y Solscan) y espacios raros. */
export function cleanChat(raw: string): string {
  const text = raw
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f\u200b-\u200f\u202a-\u202e]/g, '')
    .replace(/(?:https?:\/\/|www\.)\S+|\b[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:com|net|org|io|xyz|app|fun|gg|me|co|ly|to|cc|top|club|site|online|link|info|pages\.dev)\b(?:\/\S*)?/gi, (m) => (ALLOWED_LINK.test(m) ? m : '[enlace]'))
    .replace(/\s+/g, ' ')
    .trim();
  return text;
}

async function symbolsOf(db: Supabase, mints: string[]): Promise<Map<string, string>> {
  const map = new Map<string, string>();
  for (const m of MAJORS) map.set(m.mint, m.symbol);
  const rest = [...new Set(mints)].filter((m) => !map.has(m)).slice(0, 60);
  if (rest.length) {
    const rows = await db.rest<{ mint: string; symbol: string }[]>(`dbc_launches?select=mint,symbol&mint=in.(${enc(rest.map((m) => `"${m}"`).join(','))})`).catch(() => []);
    for (const r of rows) map.set(r.mint, r.symbol);
  }
  return map;
}

const sum = (rows: TradeRow[]) => {
  let volume = 0;
  for (const t of rows) volume += Number(t.sol_amount);
  let pnl = 0;
  for (const s of costBasis(rows).values()) pnl += s.realized;
  return { volumeSol: volume, pnlSol: pnl, trades: rows.length };
};

type TopTrade = TradeRow & { user_id: string };

async function topTraders(env: Env, days: number) {
  return cached(`top-traders:${days}`, 60, async () => {
    const db = new Supabase(env);
    const since = new Date(Date.now() - days * 864e5).toISOString();
    const rows = await db.rest<TopTrade[]>(`trades?select=user_id,mint,side,token_amount,sol_amount,fee_lamports,created_at&created_at=gte.${enc(since)}&order=created_at.desc&limit=5000`);
    const by = new Map<string, TopTrade[]>();
    for (const r of rows) by.set(r.user_id, [...(by.get(r.user_id) ?? []), r]);
    const profiles = await profilesOf(db, [...by.keys()]);
    const founders = founderIdsOf(env);
    return [...by.entries()]
      .map(([userId, list]) => {
        const a = publicAuthor({ profile: profiles.get(userId), userId, founderIds: founders });
        return { userId, handle: a.handle, avatarUrl: a.avatarUrl, isFounder: a.isFounder, ...sum(list), lastTradeAt: list[0]?.created_at ?? null };
      })
      .sort((x, y) => y.pnlSol - x.pnlSol || y.volumeSol - x.volumeSol)
      .slice(0, 30)
      .map((e, i) => ({ rank: i + 1, ...e }));
  });
}

/** Cuando alguien compra, avisa a sus seguidores (botón «Comprar igual» abre el token). No bloquea la respuesta si falla. */
export async function notifyFollowersOfBuy(env: Env, db: Supabase, userId: string, mint: string, solAmount: number) {
  try {
    const followers = await db.rest<{ follower_id: string }[]>(`follows?select=follower_id&followee_id=eq.${enc(userId)}&limit=500`);
    if (!followers.length) return;
    const [profiles, symbols] = await Promise.all([profilesOf(db, [userId]), symbolsOf(db, [mint])]);
    const handle = publicAuthor({ profile: profiles.get(userId), userId }).handle;
    const sym = symbols.get(mint) ?? `${mint.slice(0, 4)}…`;
    await db.rest('notifications', {
      method: 'POST', prefer: 'return=minimal',
      body: followers.map((f) => ({ user_id: f.follower_id, kind: 'follow_trade', title: `${handle} compró $${sym}`, body: `${Number(solAmount.toFixed(3))} SOL · toca «Comprar igual» para abrirlo`, mint })),
    });
  } catch (e) {
    console.error('notify followers', e instanceof Error ? e.message : e);
  }
}

export async function routeV4(request: Request, env: Env, segments: string[]): Promise<Response | null> {
  const [a, b, c] = segments;
  const method = request.method;

  // ---- Chat por token ----
  if (a === 'chat' && b) {
    if (!B58.test(b)) throw new HttpError(400, 'Token no válido.');
    const db = new Supabase(env);
    if (method === 'GET' && !c) {
      const after = Number(new URL(request.url).searchParams.get('after') ?? 0);
      const rows = await db.rest<{ id: number; user_id: string; message: string; created_at: string }[]>(
        after > 0
          ? `token_chat?select=id,user_id,message,created_at&mint=eq.${enc(b)}&id=gt.${Math.floor(after)}&order=id.asc&limit=100`
          : `token_chat?select=id,user_id,message,created_at&mint=eq.${enc(b)}&order=id.desc&limit=60`,
      );
      if (!(after > 0)) rows.reverse();
      const profiles = await profilesOf(db, rows.map((r) => r.user_id));
      const founders = founderIdsOf(env);
      return json(rows.map((r) => {
        const au = publicAuthor({ profile: profiles.get(r.user_id), userId: r.user_id, founderIds: founders });
        return { id: r.id, userId: r.user_id, handle: au.handle, avatarUrl: au.avatarUrl, isFounder: au.isFounder, message: r.message, createdAt: r.created_at };
      }), 200, { 'cache-control': 'no-store' });
    }
    if (method === 'POST' && !c) {
      const userId = await verifyPrivyUser(request, env, true);
      const body = await readJson(request);
      const raw = str(body.message, 'mensaje', { min: 1, max: 280 });
      const message = cleanChat(raw).slice(0, 280);
      if (!message) throw new HttpError(400, 'Escribe un mensaje.');
      await assertNotSpam(request, message);
      const recent = await db.rest<{ message: string; created_at: string }[]>(`token_chat?select=message,created_at&user_id=eq.${enc(userId)}&created_at=gte.${enc(new Date(Date.now() - 60_000).toISOString())}&order=created_at.desc&limit=20`);
      if (recent.length >= 20) throw new HttpError(429, 'Demasiados mensajes. Espera un minuto.');
      if (recent[0] && Date.now() - new Date(recent[0].created_at).getTime() < 3000) throw new HttpError(429, 'Más despacio: un mensaje cada 3 segundos.');
      if (recent[0]?.message === message) throw new HttpError(429, 'Ya enviaste el mismo mensaje. Espera un momento.');
      const [row] = await db.rest<{ id: number; created_at: string }[]>('token_chat', { method: 'POST', prefer: 'return=representation', body: { mint: b, user_id: userId, message } });
      const profiles = await profilesOf(db, [userId]);
      const au = publicAuthor({ profile: profiles.get(userId), userId, founderIds: founderIdsOf(env) });
      return json({ id: row.id, userId, handle: au.handle, avatarUrl: au.avatarUrl, isFounder: au.isFounder, message, createdAt: row.created_at }, 201);
    }
    if (method === 'DELETE' && c && /^\d{1,12}$/.test(c)) {
      const userId = await verifyPrivyUser(request, env, true);
      if (!(await isAdminUser(userId, env, request))) throw new HttpError(403, 'Solo el equipo puede borrar mensajes.');
      await db.rest(`token_chat?id=eq.${c}&mint=eq.${enc(b)}`, { method: 'DELETE', prefer: 'return=minimal' });
      return json({ id: Number(c), deleted: true });
    }
  }

  // ---- Traders: ranking y perfil público ----
  if (a === 'traders' && b === 'top' && method === 'GET') {
    const days = Number(new URL(request.url).searchParams.get('days') ?? 7);
    if (![1, 7, 30].includes(days)) throw new HttpError(400, 'days debe ser 1, 7 o 30.');
    return json(await topTraders(env, days), 200, { 'cache-control': 'public, max-age=30' });
  }
  if (a === 'traders' && b && method === 'GET') {
    const target = decodeURIComponent(b);
    if (!DID.test(target)) throw new HttpError(400, 'Usuario no válido.');
    const db = new Supabase(env);
    const viewer = await verifyPrivyUser(request, env, false);
    const [profiles, trades, followers, mine] = await Promise.all([
      profilesOf(db, [target]),
      db.rest<(TradeRow & { id: number })[]>(`trades?select=id,mint,side,token_amount,sol_amount,fee_lamports,created_at&user_id=eq.${enc(target)}&order=created_at.desc&limit=2000`),
      db.rest<unknown[]>(`follows?select=follower_id&followee_id=eq.${enc(target)}&limit=5000`),
      viewer ? db.rest<unknown[]>(`follows?select=followee_id&follower_id=eq.${enc(viewer)}&followee_id=eq.${enc(target)}&limit=1`) : Promise.resolve([]),
    ]);
    const symbols = await symbolsOf(db, trades.slice(0, 20).map((t) => t.mint));
    const au = publicAuthor({ profile: profiles.get(target), userId: target, founderIds: founderIdsOf(env) });
    const week = trades.filter((t) => Date.now() - new Date(t.created_at).getTime() < 7 * 864e5);
    return json({
      userId: target, handle: au.handle, avatarUrl: au.avatarUrl, isFounder: au.isFounder,
      followers: followers.length, isFollowing: mine.length > 0, isSelf: viewer === target,
      all: sum(trades), week: sum(week),
      recent: trades.slice(0, 20).map((t) => ({ id: t.id, mint: t.mint, symbol: symbols.get(t.mint) ?? null, side: t.side, solAmount: Number(t.sol_amount), createdAt: t.created_at })),
    }, 200, { 'cache-control': 'no-store' });
  }
  return null;
}
