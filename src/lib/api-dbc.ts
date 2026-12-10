// Cliente de los lanzamientos reales de CLEOPAD (Meteora Dynamic Bonding Curve).
import { useQuery } from '@tanstack/react-query';
import { request, type LaunchInfo, type MarketToken } from '@/lib/api';

export type LaunchToken = MarketToken & { launchpad: LaunchInfo };
export type LaunchConfig = {
  enabled: boolean; config: string | null; configOnChain: boolean; feeClaimer: string | null; claimMode: 'treasury' | 'payout' | 'other' | null;
  launchFee: { totalSol: number; appSol: number; curveSol: number };
  swapFeeBps: number; referralShareBps: number; maxDevBuySol: number;
  curve: { supply: number; migrationSol: number; startFeeBps: number; endFeeBps: number; creatorFeePct: number; decimals: number; pctOnMigration: number; lockedLiquidityPct: number };
  wallets?: { treasury: string | null; payout: string | null };
  site: string;
};
export type LaunchFeed = { king: LaunchToken | null; new: LaunchToken[]; graduating: LaunchToken[]; graduated: LaunchToken[]; total: number; solUsd: number; enabled?: boolean };
export type PreparedLaunch = { transaction: string; mint: string; pool: string; metadataUri: string; imageUrl: string; lastValidBlockHeight: number;
  costs: { appFeeLamports: number; onchainCreationFeeLamports: number; devBuyLamports: number; devBuyFeeLamports: number } };
export type MyLaunch = LaunchToken & { creatorUnclaimedSol: number; wallet: string };
export type ClaimTxs = { transactions: { kind?: 'trading' | 'creation'; transaction: string; pools: string[]; lamports: number }[]; totalSol?: number; tradingSol?: number; creationFees?: number };
export type AdminLaunchInfo = LaunchConfig & {
  treasury: string | null; payoutWallet: string | null; launches: number; graduated: number; claimableTradingSol: number; claimableCreationSol: number; creationUnclaimed: number;
  autoClaim: boolean; autoMigrate: boolean;
  bootstrap: { auto: boolean; needSol: number; balanceSol: number | null; creating: boolean; payoutWallet: string | null };
};

const post = (body: unknown) => ({ method: 'POST', body: JSON.stringify(body) });

export const useLaunchConfig = () => useQuery({ queryKey: ['dbc', 'config'], queryFn: () => request<LaunchConfig>('/dbc/config'), staleTime: 60_000, retry: 0 });
export const useLaunchFeed = (enabled = true) => useQuery({ queryKey: ['dbc', 'feed'], queryFn: () => request<LaunchFeed>('/dbc/feed'), enabled, staleTime: 10_000, refetchInterval: 20_000 });
export const useLaunchedMints = () => useQuery<Set<string>, Error>({ queryKey: ['dbc', 'mints'], queryFn: async () => new Set(await request<string[]>('/dbc/mints')), staleTime: 60_000, retry: 0 });
export const useLaunchToken = (mint: string | null) => useQuery({ queryKey: ['dbc', 'token', mint], queryFn: () => request<LaunchToken>(`/dbc/token/${mint}`), enabled: Boolean(mint), staleTime: 8_000, refetchInterval: 15_000, retry: 0 });
export const useMyLaunches = (enabled: boolean, userKey: string | null) => useQuery({ queryKey: ['dbc', 'mine', userKey], queryFn: () => request<{ items: MyLaunch[]; creatorUnclaimedSol: number }>('/dbc/mine', {}, 'required'), enabled, staleTime: 10_000 });
export const prepareLaunch = (body: Record<string, unknown>) => request<PreparedLaunch>('/dbc/prepare', post(body), 'required');
export const confirmLaunch = (body: { signature: string; mint: string }) => request<LaunchToken & { paidLamports: number }>('/dbc/confirm', post(body), 'required');
export const buildCreatorClaim = (wallet: string) => request<ClaimTxs>('/dbc/claim-creator', post({ wallet }), 'required');

export const useAdminLaunch = (enabled: boolean) => useQuery({ queryKey: ['dbc', 'admin'], queryFn: () => request<AdminLaunchInfo>('/admin/dbc', {}, 'required'), enabled, staleTime: 10_000 });
export const adminBuildConfig = (wallet: string, claimer: 'treasury' | 'payout') => request<{ transaction: string; config: string; feeClaimer: string }>('/admin/dbc/config/build', post({ wallet, claimer }), 'required');
export const adminConfirmConfig = (config: string, claimer: 'treasury' | 'payout') => request<{ ok: true; config: string; note: string }>('/admin/dbc/config/confirm', post({ config, claimer }), 'required');
export const adminBuildClaim = () => request<ClaimTxs>('/admin/dbc/claim/build', post({}), 'required');
export const adminConfirmClaim = (body: { signature: string; kind: 'trading' | 'creation'; pools: string[]; lamports: number }) => request<{ ok: true }>('/admin/dbc/claim/confirm', post(body), 'required');

export const fmtMc = (sol: number, solUsd: number) => (solUsd > 0 ? `$${new Intl.NumberFormat('es', { notation: 'compact', maximumFractionDigits: 1 }).format(sol * solUsd)}` : `${sol.toLocaleString('es', { maximumFractionDigits: 1 })} SOL`);

export type UpdateLaunchBody = { mint: string; description?: string; twitter?: string; telegram?: string; website?: string; image?: string };
export const updateLaunch = (body: UpdateLaunchBody) => request<LaunchToken & { metadataUpdated: boolean; imageHidden: boolean }>('/dbc/update', post(body), 'required');
export const hideLaunchImage = (mint: string, hidden: boolean) => request<{ ok: true; mint: string; hidden: boolean }>('/dbc/image/hide', post({ mint, hidden }), 'required');
