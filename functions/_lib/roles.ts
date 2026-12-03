// Roles y permisos del equipo (decididos SOLO en el servidor).
//   admin (dueño)  : ADMIN_PRIVY_IDS / ADMIN_EMAILS / tesorería → todo: verify, review, finance, roles.
//   moderator      : concedido por un admin (tabla staff_roles) → verify (tokens/cuentas) + review (solicitudes). Sin finanzas ni roles.
import type { Env } from './env';
import type { Supabase } from './supabase';
import { isAdminUser } from './admin';

export type Permission = 'verify' | 'review' | 'finance' | 'roles';
export const ADMIN_PERMISSIONS: Permission[] = ['verify', 'review', 'finance', 'roles'];
export const MODERATOR_PERMISSIONS: Permission[] = ['verify', 'review'];

export type Staff = { role: 'admin' | 'moderator' | null; permissions: Permission[] };

export async function isModerator(db: Supabase, userId: string): Promise<boolean> {
  try {
    return (await db.rest<unknown[]>(`staff_roles?select=user_id&user_id=eq.${encodeURIComponent(userId)}&role=eq.moderator&limit=1`)).length > 0;
  } catch {
    return false; // sin la migración 005: nadie es moderador
  }
}

export async function staffOf(env: Env, db: Supabase, userId: string | null, request?: Request): Promise<Staff> {
  if (!userId) return { role: null, permissions: [] };
  if (await isAdminUser(userId, env, request)) return { role: 'admin', permissions: ADMIN_PERMISSIONS };
  if (await isModerator(db, userId)) return { role: 'moderator', permissions: MODERATOR_PERMISSIONS };
  return { role: null, permissions: [] };
}
