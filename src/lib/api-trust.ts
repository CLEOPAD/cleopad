// Insignias de seguridad y contadores públicos de confianza (datos reales del servidor).
import { useQuery } from '@tanstack/react-query';
import { request } from '@/lib/api';

export type TokenBadges = {
  mint: string; mintBurned: boolean | null; freezeDisabled: boolean | null;
  lp: { state: 'locked' | 'unknown'; launched: boolean; migrated: boolean; detail: string };
};
export type PublicStats = { tokensLaunched: number; graduated: number; users: number | null; volumeSol: number | null; trades: number | null; updatedAt: number };

export const useTokenBadges = (mint: string | null) =>
  useQuery({ queryKey: ['badges', mint], queryFn: () => request<TokenBadges>(`/tokens/${mint}/badges`), enabled: Boolean(mint), staleTime: 120_000, retry: 0 });
export const usePublicStats = () =>
  useQuery({ queryKey: ['stats', 'public'], queryFn: () => request<PublicStats>('/stats/public'), staleTime: 300_000, retry: 0 });
