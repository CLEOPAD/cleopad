// Cliente de la API v3: gráfico de velas, perfil compartido (avatar) y equipo (moderadores).
import { useQuery } from '@tanstack/react-query';
import { request, fetchProfile, type MarketToken, type StaffMember, type UserProfile } from '@/lib/api';

export type Candle = { t: number; o: number; h: number; l: number; c: number; v: number };
export type Frame = '5m' | '1h' | '1d';
export const useChart = (mint: string | null, pair: string | null, tf: Frame) =>
  useQuery({
    queryKey: ['chart', mint, pair, tf],
    queryFn: () => request<{ candles: Candle[] }>(`/tokens/${mint}/chart?${pair ? `pair=${pair}&` : ''}tf=${tf}`),
    enabled: Boolean(mint),
    staleTime: 20_000,
    refetchInterval: 30_000,
  });

/** Perfil propio compartido por toda la app (cabecera, perfil, onboarding). */
export const getMyProfileKey = (userKey: string | null) => ['my-profile', userKey] as const;
export const useMyProfile = (userKey: string | null, enabled: boolean) =>
  useQuery<UserProfile | null, Error>({ queryKey: getMyProfileKey(userKey), queryFn: fetchProfile, enabled: enabled && Boolean(userKey), staleTime: 60_000 });

export const adminAddStaff = (query: string, note?: string) => request<{ userId: string; role: 'moderator' }>('/admin/staff', { method: 'POST', body: JSON.stringify({ query, note }) }, 'required');
export const adminRemoveStaff = (userId: string) => request<{ userId: string }>(`/admin/staff/${encodeURIComponent(userId)}`, { method: 'DELETE' }, 'required');
export type { StaffMember };

/** Varios tokens a la vez (guardados / favoritos). */
export const useTokenBatch = (mints: string[]) =>
  useQuery({ queryKey: ['tokens-batch', [...mints].sort().join(',')], queryFn: () => request<MarketToken[]>(`/tokens/batch?mints=${mints.join(',')}`), enabled: mints.length > 0 && mints.length <= 30, staleTime: 30_000, refetchInterval: 60_000 });
