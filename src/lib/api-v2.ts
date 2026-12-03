// Cliente de la API v2: trading (Jupiter), cartera/PnL, seguridad, social, alertas y referidos.
import { useQuery } from '@tanstack/react-query';
import { request } from '@/lib/api';

export type SwapConfig = { feeBps: number; feeMode: 'jupiter' | 'transfer' | 'none'; referralShareBps: number; quickBuySol: number[]; defaultSlippageBps: number };
export type SwapQuote = { side: 'buy' | 'sell'; mint: string; inAmount: string; outAmount: string; minOut: string; priceImpactPct: number; slippageBps: number; feeLamports: string; feeBps: number; feeMode: string; route: string[]; onCurve?: boolean; curveComplete?: boolean; partial?: boolean };
export type SwapBuild = { transaction: string; inAmount: string; outAmount: string; minOut: string; feeLamports: string; feeMode: string };
export type Trade = { id: number; side: 'buy' | 'sell'; tokenAmount: number; solAmount: number; feeLamports: number; priceSol: number | null };
export type TokenDetail = { address: string; pairAddress: string; name: string; symbol: string; priceUsd: number; change24h: number; volume24h: number; liquidityUsd: number; marketCap: number | null; imageUrl: string | null; decimals: number; holders: number | null };
export type SafetyCheck = { id: string; label: string; status: 'ok' | 'warn' | 'bad' | 'unknown'; detail: string; weight: number };
export type Safety = { mint: string; score: number | null; level: 'bajo' | 'medio' | 'alto' | 'desconocido'; checks: SafetyCheck[]; jupiterVerified: boolean; disclaimer: string };
export type Holding = { mint: string; symbol: string; name: string; icon: string | null; amount: number; rawAmount: string; decimals: number | null; priceUsd: number; valueUsd: number; valueSol: number; costSol: number | null; unrealizedSol: number | null; investedSol: number | null; realizedSol: number | null; pnlSol: number | null; pnlPct: number | null; traded: boolean };
export type Portfolio = { wallet: string; solPriceUsd: number; sol: { amount: number; usd: number }; holdings: Holding[]; totals: { valueUsd: number; tokensUsd: number; pnlSol: number; pnlUsd: number; investedSol: number; pnlPct: number | null } };
export type LeaderRow = { rank: number; userId: string; handle: string; avatarUrl?: string | null; isFounder?: boolean; calls: number; avgReturnPct: number; winRate: number; best: { pct: number; symbol: string | null; mint: string } | null };
export type PriceAlert = { id: number; mint: string; symbol: string | null; direction: 'above' | 'below'; targetUsd: number; active: boolean; triggeredAt: string | null; createdAt: string };
export type Notification = { id: number; kind: 'alert' | 'follow_call' | 'follower' | 'referral' | 'system' | 'launch' | 'follow_trade'; title: string; body: string | null; mint: string | null; read: boolean; createdAt: string };
export type Referrals = { code: string; referredCount: number; shareBps: number; feesGeneratedSol: number; earnedSol: number; paidSol: number; pendingSol: number; hasReferrer: boolean };

const post = (body: unknown) => ({ method: 'POST', body: JSON.stringify(body) });

export const useSwapConfig = () => useQuery({ queryKey: ['swap', 'config'], queryFn: () => request<SwapConfig>('/swap/config'), staleTime: 5 * 60_000 });
export const fetchQuote = (body: { mint: string; side: 'buy' | 'sell'; amount: string; slippageBps: number }) => request<SwapQuote>('/swap/quote', post(body));
export const buildSwap = (body: { mint: string; side: 'buy' | 'sell'; amount: string; slippageBps: number; wallet: string }) => request<SwapBuild>('/swap/build', post(body), 'required');
export const recordTrade = (body: { signature: string; wallet: string; mint: string }) => request<Trade>('/trades', post(body), 'required');

export const useTokenDetail = (mint: string | null) => useQuery({ queryKey: ['token', mint], queryFn: () => request<TokenDetail>(`/tokens/${mint}`), enabled: Boolean(mint), staleTime: 20_000 });
export const useSafety = (mint: string | null) => useQuery({ queryKey: ['safety', mint], queryFn: () => request<Safety>(`/tokens/${mint}/safety`), enabled: Boolean(mint), staleTime: 60_000 });
export const useTokenSearch = (q: string) => useQuery({ queryKey: ['token-search', q], queryFn: () => request<TokenDetail[]>(`/tokens/search?q=${encodeURIComponent(q)}`), enabled: q.trim().length >= 2, staleTime: 20_000 });
export const usePortfolio = (wallet: string | null, userKey: string | null) =>
  useQuery({ queryKey: ['portfolio', wallet, userKey], queryFn: () => request<Portfolio>(`/portfolio/${wallet}`, {}, 'optional'), enabled: Boolean(wallet), refetchInterval: 30_000, staleTime: 10_000 });

export const useFollows = (enabled: boolean, userKey: string | null) => useQuery({ queryKey: ['follows', userKey], queryFn: () => request<{ following: string[]; followersCount: number }>('/follows', {}, 'required'), enabled, staleTime: 30_000 });
export const setFollow = (userId: string, follow: boolean) => request<{ userId: string; following: boolean }>(`/follows/${encodeURIComponent(userId)}`, { method: follow ? 'POST' : 'DELETE' }, 'required');
export const useLeaderboard = (days: 1 | 7 | 30) => useQuery({ queryKey: ['leaderboard', days], queryFn: () => request<LeaderRow[]>(`/leaderboard?days=${days}`), staleTime: 60_000 });

export const useAlerts = (enabled: boolean, userKey: string | null) => useQuery({ queryKey: ['alerts', userKey], queryFn: () => request<PriceAlert[]>('/alerts', {}, 'required'), enabled });
export const createAlert = (body: { mint: string; symbol?: string; direction: 'above' | 'below'; targetUsd: number }) => request<PriceAlert>('/alerts', post(body), 'required');
export const deleteAlert = (id: number) => request<void>(`/alerts/${id}`, { method: 'DELETE' }, 'required');
export const useNotifications = (enabled: boolean, userKey: string | null) =>
  useQuery({ queryKey: ['notifications', userKey], queryFn: () => request<{ unread: number; items: Notification[] }>('/notifications', {}, 'required'), enabled, refetchInterval: 60_000, staleTime: 15_000 });
export const markNotificationsRead = () => request<{ ok: true }>('/notifications/read', { method: 'POST' }, 'required');

export const useReferrals = (enabled: boolean, userKey: string | null) => useQuery({ queryKey: ['referrals', userKey], queryFn: () => request<Referrals>('/referrals/me', {}, 'required'), enabled });
export const claimReferral = (code: string) => request<{ ok: true; code: string }>('/referrals/claim', post({ code }), 'required');

// ───────── Formato ─────────
export const fmtSol = (v: number, digits = 4) => `${v.toLocaleString('es-ES', { maximumFractionDigits: digits })} SOL`;
export const fmtUsd = (v: number) => `$${v.toLocaleString('en-US', { maximumFractionDigits: v >= 1 ? 2 : 6, maximumSignificantDigits: v >= 1 ? undefined : 4 })}`;
export const fmtPct = (v: number | null | undefined) => (v == null ? '—' : `${v >= 0 ? '+' : ''}${v.toLocaleString('es-ES', { maximumFractionDigits: 1 })}%`);
export const fromRaw = (raw: string, decimals: number) => Number(raw) / 10 ** decimals;
/** UI → unidades mínimas sin pasar por coma flotante. */
export function toRaw(value: string, decimals: number): string | null {
  const m = value.trim().replace(',', '.').match(/^(\d*)(?:\.(\d*))?$/);
  if (!m || (!m[1] && !m[2])) return null;
  const raw = BigInt((m[1] || '0') + (m[2] ?? '').padEnd(decimals, '0').slice(0, decimals));
  return raw > 0n ? raw.toString() : null;
}

export type TradeRowView = { id: number; signature: string; mint: string; side: 'buy' | 'sell'; tokenAmount: number; solAmount: number; feeLamports: number; createdAt: string };
export const useMyTrades = (enabled: boolean, userKey: string | null) => useQuery({ queryKey: ['trades', userKey], queryFn: () => request<TradeRowView[]>('/trades', {}, 'required'), enabled, staleTime: 30_000 });
