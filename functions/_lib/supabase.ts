import { HttpError, type Env } from './env';

/** Cliente mínimo de PostgREST/Storage con la service_role key (solo servidor). RLS queda activo para anon. */
export class Supabase {
  private base: string;
  private key: string;

  constructor(env: Env) {
    if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) {
      throw new HttpError(503, 'Falta configurar SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY en el servidor.');
    }
    this.base = env.SUPABASE_URL.replace(/\/$/, '');
    this.key = env.SUPABASE_SERVICE_ROLE_KEY;
  }

  private headers(extra: Record<string, string> = {}) {
    return { apikey: this.key, authorization: `Bearer ${this.key}`, ...extra };
  }

  async rest<T>(path: string, init: { method?: string; body?: unknown; prefer?: string } = {}): Promise<T> {
    const response = await fetch(`${this.base}/rest/v1/${path}`, {
      method: init.method ?? 'GET',
      headers: this.headers({
        'content-type': 'application/json',
        ...(init.prefer ? { prefer: init.prefer } : {}),
      }),
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) {
      const detail = await response.text().catch(() => '');
      console.error('supabase error', response.status, detail.slice(0, 300));
      if (response.status === 404 || /PGRST205|42P01/.test(detail)) {
        throw new HttpError(503, 'Las tablas de Supabase no existen todavía. Ejecuta supabase/migrations/001_cleopad.sql en el SQL Editor.');
      }
      if (/23503/.test(detail)) throw new HttpError(404, 'El recurso no existe.');
      if (/23505/.test(detail)) throw new HttpError(409, 'Ese dato ya está en uso.');
      throw new HttpError(502, 'Error al hablar con la base de datos.');
    }
    if (response.status === 204) return undefined as T;
    const text = await response.text();
    return (text ? JSON.parse(text) : undefined) as T;
  }

  async uploadAvatar(path: string, body: ArrayBuffer, contentType: string): Promise<string> {
    const response = await fetch(`${this.base}/storage/v1/object/avatars/${path}`, {
      method: 'POST',
      headers: this.headers({ 'content-type': contentType, 'x-upsert': 'false' }),
      body,
      signal: AbortSignal.timeout(20_000),
    });
    if (!response.ok) {
      console.error('supabase storage error', response.status, (await response.text().catch(() => '')).slice(0, 300));
      throw new HttpError(502, 'No se pudo subir la imagen. ¿Existe el bucket "avatars"? (ver SQL de migración)');
    }
    return `${this.base}/storage/v1/object/public/avatars/${path}`;
  }

  /** Sube un archivo público a un bucket de Storage (crea el bucket si falta). Devuelve su URL pública. */
  async uploadObject(bucket: string, path: string, body: ArrayBuffer | Uint8Array, contentType: string, upsert = false): Promise<string> {
    const send = () => fetch(`${this.base}/storage/v1/object/${bucket}/${path}`, {
      method: 'POST',
      headers: this.headers({ 'content-type': contentType, 'x-upsert': upsert ? 'true' : 'false' }),
      body,
      signal: AbortSignal.timeout(20_000),
    });
    let response = await send();
    if (!response.ok && response.status !== 409) {
      const detail = await response.text().catch(() => '');
      if (/bucket not found|not found/i.test(detail) || response.status === 404) {
        // El bucket aún no existe (migración 007 sin ejecutar): se crea con la service_role y se reintenta.
        const made = await fetch(`${this.base}/storage/v1/bucket`, {
          method: 'POST', headers: this.headers({ 'content-type': 'application/json' }),
          body: JSON.stringify({ id: bucket, name: bucket, public: true, file_size_limit: 1048576, allowed_mime_types: ['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'application/json'] }),
          signal: AbortSignal.timeout(15_000),
        });
        if (made.ok) response = await send();
      }
    }
    if (!response.ok) {
      console.error('supabase storage error', response.status, (await response.text().catch(() => '')).slice(0, 300));
      throw new HttpError(502, 'No se pudo guardar la imagen del token. ¿Existe el bucket "launch-assets"? (ver migración 007)');
    }
    return `${this.base}/storage/v1/object/public/${bucket}/${path}`;
  }
}
