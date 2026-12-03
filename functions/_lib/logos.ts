import { UA_HEADERS } from './market';
// Logos de tokens desde fuentes gratuitas y sin clave, con caché persistente (tabla token_logos) + Cache API + memoria.
// Orden: CoinGecko (majors) → DexScreener → Jupiter → GeckoTerminal → lista de tokens de Solana (GitHub).
import type { Env } from './env';
import { Supabase } from './supabase';
import { cached } from './cache';
import { tokenInfos } from './jupiter';
import { launchedMintRows } from './dbc';
import { isMajor, majorLogoUrl } from './majors';

const DEX = 'https://api.dexscreener.com';
const GECKO = 'https://api.geckoterminal.com/api/v2';
const TOKENLIST = 'https://raw.githubusercontent.com/solana-labs/token-list/main/assets/mainnet';
const OK_TTL_MS = 14 * 24 * 3600_000; // un logo hallado se revalida cada 14 días
const MISS_TTL_MS = 6 * 3600_000;     // sin logo: se reintenta cada 6 h
export type LogoResult = { url: string | null; source: string | null };

/** Solo https, sin credenciales, sin hosts internos ni IPs: la URL se entrega al navegador por redirección. */
export function safeLogoUrl(raw: unknown): string | null {
  if (typeof raw !== 'string' || raw.length > 600) return null;
  let u: URL;
  try { u = new URL(raw.trim()); } catch { return null; }
  if (u.protocol !== 'https:' || u.username || u.password) return null;
  const h = u.hostname.toLowerCase();
  if (h === 'localhost' || h.endsWith('.local') || h.endsWith('.internal') || /^[\d.]+$/.test(h) || h.includes(':')) return null;
  // El CDN de DexScreener sirve 800×800 por defecto: se pide a 128 px (≈20× menos datos en el móvil).
  if (h === 'cdn.dexscreener.com' && u.searchParams.has('width')) { u.searchParams.set('width', '128'); u.searchParams.set('height', '128'); u.searchParams.set('quality', '80'); }
  return u.toString();
}

async function getJson<T>(url: string): Promise<T | null> {
  try {
    const r = await fetch(url, { headers: { accept: 'application/json', ...UA_HEADERS }, signal: AbortSignal.timeout(7_000) });
    return r.ok ? ((await r.json()) as T) : null;
  } catch { return null; }
}

async function fromCoinGecko(env: Env, mint: string): Promise<string | null> {
  if (!isMajor(mint)) return null;
  return majorLogoUrl(env, mint);
}
async function fromDex(env: Env, mint: string): Promise<string | null> {
  const rows = await getJson<{ baseToken?: { address?: string }; info?: { imageUrl?: string } }[]>(`${env.DEXSCREENER_API_URL ?? DEX}/tokens/v1/solana/${mint}`);
  if (!Array.isArray(rows)) return null;
  return safeLogoUrl(rows.find((p) => p.baseToken?.address === mint && p.info?.imageUrl)?.info?.imageUrl);
}
async function fromJupiter(env: Env, mint: string): Promise<string | null> {
  try { return safeLogoUrl((await tokenInfos(env, [mint])).get(mint)?.icon); } catch { return null; }
}
async function fromGecko(env: Env, mint: string): Promise<string | null> {
  const body = await getJson<{ data?: { attributes?: { image_url?: string } } }>(`${(env.GECKOTERMINAL_API_URL ?? GECKO).replace(/\/$/, '')}/networks/solana/tokens/${mint}`);
  const img = body?.data?.attributes?.image_url;
  return img && !/missing/i.test(img) ? safeLogoUrl(img) : null;
}
async function fromTokenList(env: Env, mint: string): Promise<string | null> {
  const url = `${env.TOKENLIST_BASE_URL ?? TOKENLIST}/${mint}/logo.png`;
  try {
    const r = await fetch(url, { method: 'HEAD', signal: AbortSignal.timeout(6_000) });
    return r.ok ? url : null; // URL construida por nosotros desde una base de confianza (no viene de datos externos)
  } catch { return null; }
}

/** Monedas lanzadas en CLEOPAD: la imagen que subió el creador (editable) manda sobre cualquier otra fuente; si un moderador la ocultó, no se muestra ninguna. */
async function launchOverride(env: Env, db: Supabase, mint: string): Promise<LogoResult | null> {
  try {
    if (!(await launchedMintRows(db)).some((r) => r.mint === mint)) return null;
    return await cached(`logo:launch:${mint}`, 20, async () => {
      const [r] = await db.rest<{ image_url: string | null; image_hidden: boolean | null }[]>(`dbc_launches?select=image_url,image_hidden&mint=eq.${encodeURIComponent(mint)}&status=eq.live&limit=1`);
      if (!r) return null;
      if (r.image_hidden) return { url: null, source: 'hidden' };
      // La URL la generó nuestro propio servidor al subir la imagen al bucket público; cualquier otra cosa pasa por el filtro de URLs seguras.
      const own = `${(env.SUPABASE_URL ?? '').replace(/\/$/, '')}/storage/v1/object/public/launch-assets/`;
      const url = r.image_url && env.SUPABASE_URL && r.image_url.startsWith(own) && !/[\s"'<>]/.test(r.image_url) ? r.image_url : safeLogoUrl(r.image_url);
      return url ? { url, source: 'cleopad' } : null;
    });
  } catch { return null; }
}

export async function resolveLogo(env: Env, mint: string): Promise<LogoResult> {
  const db = env.SUPABASE_URL && env.SUPABASE_SERVICE_ROLE_KEY ? new Supabase(env) : null;
  if (db) { const own = await launchOverride(env, db, mint); if (own) return own; }
  return cached(`logo:${mint}`, 600, async () => {
    // 1) Caché persistente
    if (db) {
      try {
        const [row] = await db.rest<{ url: string | null; source: string | null; checked_at: string }[]>(`token_logos?select=url,source,checked_at&mint=eq.${encodeURIComponent(mint)}&limit=1`);
        if (row) {
          const age = Date.now() - new Date(row.checked_at).getTime();
          if ((row.url && age < OK_TTL_MS) || (!row.url && age < MISS_TTL_MS)) return { url: row.url, source: row.source };
        }
      } catch { /* sin tabla (migración 006) o sin Supabase: se sigue sin caché persistente */ }
    }
    // 2) Fuentes, en orden
    const sources: [string, (e: Env, m: string) => Promise<string | null>][] = [['coingecko', fromCoinGecko], ['dexscreener', fromDex], ['jupiter', fromJupiter], ['geckoterminal', fromGecko], ['token-list', fromTokenList]];
    let result: LogoResult = { url: null, source: null };
    for (const [name, fn] of sources) {
      const url = await fn(env, mint);
      if (url) { result = { url, source: name }; break; }
    }
    if (db) {
      try { await db.rest('token_logos?on_conflict=mint', { method: 'POST', prefer: 'resolution=merge-duplicates,return=minimal', body: { mint, url: result.url, source: result.source, checked_at: new Date().toISOString() } }); }
      catch { /* no crítico */ }
    }
    return result;
  });
}
