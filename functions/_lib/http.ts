// Utilidades HTTP compartidas por las rutas de la API.
import { HttpError } from './env';

export const BASE58 = /^[1-9A-HJ-NP-Za-km-z]{32,64}$/;
export const JSON_HEADERS = { 'content-type': 'application/json; charset=utf-8' };

export const json = (data: unknown, status = 200, extra: Record<string, string> = {}) =>
  new Response(JSON.stringify(data), { status, headers: { ...JSON_HEADERS, ...extra } });

export async function readJson<T extends Record<string, unknown>>(request: Request): Promise<T> {
  try {
    const body = await request.json();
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
  const trimmed = value.trim();
  if (trimmed.length < min) throw new HttpError(400, `El campo "${field}" es obligatorio.`);
  if (trimmed.length > max) throw new HttpError(400, `El campo "${field}" admite como máximo ${max} caracteres.`);
  return trimmed;
}

export async function sha(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].slice(0, 12).map((b) => b.toString(16).padStart(2, '0')).join('');
}
