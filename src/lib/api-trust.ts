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

export type AnalysisCheck = { id: string; label: string; status: 'ok' | 'warn' | 'bad' | 'unknown'; detail: string };
export type Analysis = {
  mint: string; program: 'token' | 'token-2022'; supply: number; decimals: number; mintRevoked: boolean; freezeRevoked: boolean;
  top10Pct: number | null; top10PctRaw: number | null; top1Pct: number | null;
  holders: { owner: string; pct: number; excluded: boolean; label: string | null }[]; excludedPct: number;
  ageHours: number | null; extensions: string[]; checks: AnalysisCheck[]; verdict: 'verde' | 'amarillo' | 'rojo'; summary: string; checkedAt: number;
};
export const useAnalysis = (mint: string | null) =>
  useQuery({ queryKey: ['analyze', mint], queryFn: () => request<Analysis>(`/analyze?mint=${encodeURIComponent(mint ?? '')}`), enabled: Boolean(mint), staleTime: 90_000, retry: 0 });
