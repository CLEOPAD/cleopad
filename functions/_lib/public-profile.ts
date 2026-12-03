// Nombre y foto públicos de un usuario. Nunca se expone un correo.
import type { Env } from './env';
import { adminIds } from './admin';
import type { Supabase } from './supabase';

export type ProfileLite = { privy_user_id: string; username: string | null; avatar_url: string | null };

export type PublicAuthor = {
  handle: string;
  avatarUrl: string | null;
  isFounder: boolean;
};

/** Correo completo, o el que ya se recortó en la UI (sofiamari420@gmail.… / user@dominio). */
export const looksLikeEmail = (value: string | null | undefined): boolean => {
  if (!value) return false;
  const t = value.trim();
  if (!t.includes('@')) return false;
  return /[^\s@]+@[^\s@]+/.test(t);
};

const cleanName = (raw: string | null | undefined): string | null => {
  if (!raw) return null;
  const t = raw.trim();
  if (!t || looksLikeEmail(t)) return null;
  return t;
};

const withAt = (name: string): string => (name.startsWith('@') ? name : `@${name}`);

/** Nombre público si hay username o handle válido; si no, null (p. ej. en la tarjeta del creador se usa la wallet). */
export function publicDisplayName(input: { username?: string | null; storedHandle?: string | null }): string | null {
  const name = cleanName(input.username) ?? cleanName(input.storedHandle);
  return name ? withAt(name) : null;
}

/** Identificador público: username del perfil, luego un handle guardado (si no es correo), si no un alias anónimo. */
export function publicHandle(input: { username?: string | null; storedHandle?: string | null; userId: string }): string {
  return publicDisplayName(input) ?? `usuario-${input.userId.replace(/^did:privy:/i, '').slice(-6) || 'user'}`;
}

export function publicAuthor(input: {
  profile?: ProfileLite | null;
  storedHandle?: string | null;
  userId: string;
  founderIds?: Set<string>;
}): PublicAuthor {
  return {
    handle: publicHandle({ username: input.profile?.username, storedHandle: input.storedHandle, userId: input.userId }),
    avatarUrl: input.profile?.avatar_url || null,
    isFounder: input.founderIds?.has(input.userId) ?? false,
  };
}

/** Quita correos de un texto público (títulos de notificaciones, etc.). */
export function redactPublicText(text: string, replacement = 'un trader'): string {
  return text.replace(/[^\s@]+@[^\s@]+/g, replacement);
}

export function founderIdsOf(env: Env): Set<string> {
  return new Set(adminIds(env));
}

/** Carga perfiles por id de Privy en tandas (PostgREST limita la URL). */
export async function profilesOf(db: Supabase, ids: string[]): Promise<Map<string, ProfileLite>> {
  const uniq = [...new Set(ids.filter(Boolean))];
  const map = new Map<string, ProfileLite>();
  const enc = encodeURIComponent;
  for (let i = 0; i < uniq.length; i += 80) {
    const chunk = uniq.slice(i, i + 80);
    const rows = await db.rest<ProfileLite[]>(
      `usuarios?select=privy_user_id,username,avatar_url&privy_user_id=in.(${enc(chunk.map((id) => `"${id}"`).join(','))})`,
    );
    for (const row of rows) map.set(row.privy_user_id, row);
  }
  return map;
}
