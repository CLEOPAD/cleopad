// Utilidades HTTP compartidas por las rutas de la API.
import { HttpError } from './env';

export const BASE58 = /^[1-9A-HJ-NP-Za-km-z]{32,64}$/;
export const JSON_HEADERS = { 'content-type': 'application/json; charset=utf-8' };

export const SECURITY_HEADERS: Record<string, string> = {
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'strict-origin-when-cross-origin',
  'x-frame-options': 'DENY',
  'permissions-policy': 'camera=(), microphone=(), geolocation=()',
  // CSP estricta en JSON de la API (no es un documento). La CSP de la app está en public/_headers (Report-Only + reglas cortas).
  'content-security-policy': "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
};

export const withSecurityHeaders = (res: Response, extra: Record<string, string> = {}): Response => {
  const headers = new Headers(res.headers);
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) if (!headers.has(k)) headers.set(k, v);
  for (const [k, v] of Object.entries(extra)) headers.set(k, v);
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
};

export const json = (data: unknown, status = 200, extra: Record<string, string> = {}) =>
  withSecurityHeaders(new Response(JSON.stringify(data), { status, headers: { ...JSON_HEADERS, ...extra } }));

/** Tope de cuerpo JSON (la imagen de un lanzamiento va en base64: ≤ 900 KB → ~1,2 MB). */
export const MAX_JSON_BYTES = 2_000_000;

export async function readJson<T extends Record<string, unknown>>(request: Request, maxBytes = 64_000): Promise<T> {
  const cap = Math.min(Math.max(1, maxBytes), MAX_JSON_BYTES);
  const declared = Number(request.headers.get('content-length') ?? 0);
  if (declared > cap) throw new HttpError(413, 'La petición es demasiado grande.');
  const buf = await request.arrayBuffer();
  if (buf.byteLength > cap) throw new HttpError(413, 'La petición es demasiado grande.');
  try {
    const body = JSON.parse(new TextDecoder().decode(buf)) as unknown;
    if (body && typeof body === 'object' && !Array.isArray(body)) return body as T;
  } catch {
    /* cae al error de abajo */
  }
  throw new HttpError(400, 'El cuerpo de la petición debe ser JSON válido.');
}

export function str(value: unknown, field: string, { min = 0, max }: { min?: number; max: number }): string {
  if (typeof value !== 'string') {
    if (min === 0 && (value === undefined || value === null)) return '';
    throw new HttpError(400, `El campo "${field}" es obligatorio.`);
  }
  const trimmed = value.replace(/[\u0000-\u0008\u000b-\u001f\u007f\u200b-\u200f\u202a-\u202e]/g, '').trim();
  if (trimmed.length < min) throw new HttpError(400, `El campo "${field}" es obligatorio.`);
  if (trimmed.length > max) throw new HttpError(400, `El campo "${field}" admite como máximo ${max} caracteres.`);
  return trimmed;
}

export async function sha(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].slice(0, 12).map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Nombres que nadie sin rol de equipo puede usar para hacerse pasar por CLEOPAD (perfil y autor de calls). */
const RESERVED = /(cleopad|cle0pad|cl3opad|fundador|founder|soporte|support|moderador|moderator|official|oficial)/i;
const RESERVED_WORD = /(^|[^a-z])admin/i;
export const isReservedName = (name: string): boolean => {
  const base = name.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  return RESERVED.test(base.replace(/[\s_.\-]+/g, '')) || RESERVED_WORD.test(base);
};
export const RESERVED_MSG = 'Ese nombre está reservado para el equipo de CLEOPAD. Elige otro.';

/** Límite por usuario contando filas recientes (sin tabla nueva). */
export async function limitRecent(db: { rest: <T>(path: string) => Promise<T> }, table: string, userCol: string, userId: string, windowMs: number, max: number, message: string): Promise<void> {
  const since = new Date(Date.now() - windowMs).toISOString();
  const rows = await db.rest<{ created_at: string }[]>(`${table}?select=created_at&${userCol}=eq.${encodeURIComponent(userId)}&created_at=gte.${encodeURIComponent(since)}&limit=${max}`);
  if (rows.length >= max) throw new HttpError(429, message);
}
