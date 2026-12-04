// Cliente tipado para las Pages Functions (/api/*). Mantiene los mismos nombres de hooks
// que usaba la versión de Replit para que la UI no cambie.
import { useMutation, useQuery, type UseQueryOptions } from '@tanstack/react-query';
import { MAJOR_MINTS } from '@/lib/majors';

/** Datos de la curva de una moneda lanzada en CLEOPAD (Meteora DBC). */
export type LaunchInfo = {
  pool: string; progress: number; migrated: boolean; curveComplete: boolean; creator: string; quoteReserveSol: number; thresholdSol: number; priceSol: number; marketCapSol: number;
  description: string | null; twitter: string | null; telegram: string | null; website: string | null; createdAt: string; imageHidden?: boolean;
  creatorUserId?: string | null; creatorHandle?: string | null; creatorAvatar?: string | null; creatorIsFounder?: boolean;
};

export type MarketToken = {
  launchpad?: LaunchInfo | null;
  address: string;
  pairAddress: string;
  name: string;
  symbol: string;
  priceUsd: number;
  change24h: number;
  volume24h: number;
  liquidityUsd: number;
  marketCap: number | null;
  imageUrl: string | null;
  pairCreatedAt?: number | null;
  change1h?: number | null;
  buys24h?: number | null;
  sells24h?: number | null;
};

export type Call = {
  id: number;
  authorId: string;
  authorHandle: string;
  authorAvatar?: string | null;
  isFounder?: boolean;
  wallet: string | null;
  text: string;
  tag: string | null;
  tokenAddress: string | null;
  createdAt: string;
  likeCount: number;
  isLiked: boolean;
  commentCount?: number;
  viewCount?: number;
  boosted?: boolean;
  priceAtCall?: number | null;
  tokenSymbol?: string | null;
};

export type CreateCallBody = {
  authorHandle?: string;
  wallet?: string | null;
  text: string;
  tag?: string | null;
  tokenAddress?: string | null;
};

export type SavedToken = { tokenAddress: string; createdAt: string };

export type LaunchDraft = {
  id: number;
  name: string;
  symbol: string;
  description: string;
  logo: string | null;
  createdAt: string;
  submittedAt?: string | null;
};

export type CreateLaunchDraftBody = { name: string; symbol: string; description: string; logo?: string | null };
export type SolanaBalance = { address: string; lamports: number; sol: number };
export type UserProfile = {
  wallet_address: string;
  avatar_url: string | null;
  username: string | null;
  bio: string | null;
};

type TokenGetter = () => Promise<string | null>;
let authTokenGetter: TokenGetter | null = null;
export function setAuthTokenGetter(getter: TokenGetter | null) {
  authTokenGetter = getter;
}

export async function request<T>(path: string, init: RequestInit = {}, auth: 'none' | 'optional' | 'required' = 'none'): Promise<T> {
  const headers = new Headers(init.headers);
  if (auth !== 'none' && authTokenGetter) {
    const token = await authTokenGetter();
    if (token) headers.set('Authorization', `Bearer ${token}`);
    else if (auth === 'required') throw new Error('Inicia sesión para continuar.');
  } else if (auth === 'required') {
    throw new Error('Inicia sesión para continuar.');
  }
  if (init.body && typeof init.body === 'string') headers.set('Content-Type', 'application/json');

  let response: Response;
  try {
    response = await fetch(`/api${path}`, { ...init, headers });
  } catch {
    throw new Error('Sin conexión con el servidor. Inténtalo de nuevo.');
  }
  if (response.status === 204) return undefined as T;
  const payload = (await response.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!response.ok) throw new Error(payload?.error ?? `Error del servidor (HTTP ${response.status}).`);
  return payload as T;
}

type QueryOpts<T> = { query?: Partial<UseQueryOptions<T, Error, T, readonly unknown[]>> };

export const getGetExploreTokensQueryKey = () => ['market', 'explore'] as const;
export const getGetLiveTokensQueryKey = () => ['market', 'live'] as const;
export const getGetCallsQueryKey = () => ['calls'] as const;
export const getGetSavedTokensQueryKey = () => ['saved-tokens'] as const;
export const getGetLaunchDraftsQueryKey = () => ['launch-drafts'] as const;
export const getGetSolanaBalanceQueryKey = (address: string) => ['solana-balance', address] as const;

export function useGetExploreTokens(options?: QueryOpts<MarketToken[]>) {
  return useQuery<MarketToken[], Error, MarketToken[], readonly unknown[]>({
    queryKey: getGetExploreTokensQueryKey(),
    queryFn: () => request<MarketToken[]>('/market/explore'),
    ...options?.query,
  });
}

export function useGetLiveTokens(options?: QueryOpts<MarketToken[]>) {
  return useQuery<MarketToken[], Error, MarketToken[], readonly unknown[]>({
    queryKey: getGetLiveTokensQueryKey(),
    queryFn: () => request<MarketToken[]>('/market/live'),
    ...options?.query,
  });
}

export function useGetSolanaBalance(address: string, options?: QueryOpts<SolanaBalance>) {
  return useQuery<SolanaBalance, Error, SolanaBalance, readonly unknown[]>({
    queryKey: getGetSolanaBalanceQueryKey(address),
    queryFn: () => request<SolanaBalance>(`/solana/balance/${encodeURIComponent(address)}`),
    ...options?.query,
  });
}

export function useGetCalls(options?: QueryOpts<Call[]> & { feed?: 'following' }) {
  return useQuery<Call[], Error, Call[], readonly unknown[]>({
    queryKey: getGetCallsQueryKey(),
    queryFn: () => request<Call[]>(options?.feed ? `/calls?feed=${options.feed}` : '/calls', {}, options?.feed ? 'required' : 'optional'),
    ...options?.query,
  });
}

export function useGetSavedTokens(options?: QueryOpts<SavedToken[]>) {
  return useQuery<SavedToken[], Error, SavedToken[], readonly unknown[]>({
    queryKey: getGetSavedTokensQueryKey(),
    queryFn: () => request<SavedToken[]>('/saved-tokens', {}, 'required'),
    ...options?.query,
  });
}

export function useGetLaunchDrafts(options?: QueryOpts<LaunchDraft[]>) {
  return useQuery<LaunchDraft[], Error, LaunchDraft[], readonly unknown[]>({
    queryKey: getGetLaunchDraftsQueryKey(),
    queryFn: () => request<LaunchDraft[]>('/launch-drafts', {}, 'required'),
    ...options?.query,
  });
}

export function useCreateCall() {
  return useMutation({
    mutationFn: ({ data }: { data: CreateCallBody }) =>
      request<Call>('/calls', { method: 'POST', body: JSON.stringify(data) }, 'required'),
  });
}

export function useLikeCall() {
  return useMutation({
    mutationFn: ({ callId }: { callId: number }) =>
      request<{ callId: number; likeCount: number; isLiked: boolean }>(`/calls/${callId}/like`, { method: 'POST' }, 'required'),
  });
}

export function useUnlikeCall() {
  return useMutation({
    mutationFn: ({ callId }: { callId: number }) =>
      request<{ callId: number; likeCount: number; isLiked: boolean }>(`/calls/${callId}/like`, { method: 'DELETE' }, 'required'),
  });
}

export type CallComment = { id: number; userId: string; handle: string; avatarUrl: string | null; isFounder: boolean; message: string; createdAt: string };

export const fetchCall = (id: number) => request<Call>(`/calls/${id}`, {}, 'optional');
export const fetchCallComments = (id: number) => request<CallComment[]>(`/calls/${id}/comments`);
export const postCallComment = (id: number, message: string) =>
  request<CallComment>(`/calls/${id}/comments`, { method: 'POST', body: JSON.stringify({ message }) }, 'required');
export const deleteCallComment = (callId: number, commentId: number) =>
  request<{ id: number; deleted: true }>(`/calls/${callId}/comments/${commentId}`, { method: 'DELETE' }, 'required');

export function deviceId(): string {
  try {
    const k = 'cleopad:device';
    let id = localStorage.getItem(k);
    if (!id || !/^[A-Za-z0-9_-]{16,64}$/.test(id)) {
      id = crypto.randomUUID().replaceAll('-', '') + crypto.randomUUID().replaceAll('-', '').slice(0, 8);
      localStorage.setItem(k, id);
    }
    return id;
  } catch {
    return 'anondevice00000000';
  }
}

const seenViews = new Set<number>();
export async function recordCallViewOnce(id: number): Promise<{ viewCount: number; recorded: boolean } | null> {
  if (seenViews.has(id)) return null;
  seenViews.add(id);
  try {
    return await request<{ callId: number; viewCount: number; recorded: boolean }>(`/calls/${id}/view`, { method: 'POST', body: JSON.stringify({ viewerKey: deviceId() }) }, 'optional');
  } catch {
    return null;
  }
}

export function callShareUrl(id: number): string {
  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://cleopad.pages.dev';
  return `${origin}/?tab=calls&call=${id}`;
}

export function useSaveToken() {
  return useMutation({
    mutationFn: ({ data }: { data: { tokenAddress: string } }) =>
      request<SavedToken>('/saved-tokens', { method: 'POST', body: JSON.stringify(data) }, 'required'),
  });
}

export function useUnsaveToken() {
  return useMutation({
    mutationFn: ({ tokenAddress }: { tokenAddress: string }) =>
      request<void>(`/saved-tokens/${encodeURIComponent(tokenAddress)}`, { method: 'DELETE' }, 'required'),
  });
}

export function useCreateLaunchDraft() {
  return useMutation({
    mutationFn: ({ data }: { data: CreateLaunchDraftBody }) =>
      request<LaunchDraft>('/launch-drafts', { method: 'POST', body: JSON.stringify(data) }, 'required'),
  });
}

// Perfil (tabla `usuarios`) y avatar: pasan por el servidor, que verifica la sesión de Privy.
export async function fetchProfile(): Promise<UserProfile | null> {
  return request<UserProfile | null>('/profile', {}, 'required');
}

export async function saveProfile(profile: UserProfile): Promise<UserProfile> {
  return request<UserProfile>('/profile', { method: 'PUT', body: JSON.stringify(profile) }, 'required');
}

export async function uploadAvatar(file: File): Promise<{ url: string }> {
  return request<{ url: string }>('/profile/avatar', { method: 'POST', body: file, headers: { 'Content-Type': file.type } }, 'required');
}

// ───────── Rol, verificados, comisiones y admin ─────────
export type FeeKind = 'verification' | 'launch' | 'boost';
export type Permission = 'verify' | 'review' | 'finance' | 'roles';
export type Role = { role: 'admin' | 'moderator' | 'user' | 'guest'; isAdmin: boolean; isModerator?: boolean; permissions?: Permission[]; userId: string | null; verified: boolean };
export type FeeConfig = {
  configured: boolean;
  treasury: string | null;
  fees: Record<FeeKind, { lamports: number; sol: number }>;
};
export type FeeIntent = {
  kind: FeeKind;
  ref: string;
  treasury: string;
  /** Reparto decidido por el servidor (wallet de pagos + tesorería). */
  transfers?: { to: string; lamports: number; role: 'treasury' | 'payout' }[];
  lamports: number;
  sol: number;
  memo: string;
  blockhash: string;
  lastValidBlockHeight: number;
};
export type VerificationRequest = {
  id: number;
  userId: string;
  kind: 'token' | 'account';
  mint: string | null;
  wallet: string | null;
  note: string | null;
  status: 'pending' | 'approved' | 'rejected';
  resolutionNote: string | null;
  createdAt: string;
  resolvedAt: string | null;
};
export type MyVerificationRequest = Pick<VerificationRequest, 'id' | 'kind' | 'mint' | 'status' | 'resolutionNote' | 'createdAt'>;
export type FeePayment = {
  id: number;
  signature: string;
  userId: string;
  wallet: string;
  kind: FeeKind;
  ref: string;
  lamports: number;
  sol: number;
  applied: boolean;
  createdAt: string;
};
export type StaffMember = { userId: string; role: 'moderator'; grantedBy: string; note: string | null; createdAt: string };
export type AdminOverview = {
  role?: 'admin' | 'moderator';
  permissions?: Permission[];
  staff?: StaffMember[];
  verifiedTokens: { mint: string; note: string | null; createdAt: string }[];
  verifiedUsers: { userId: string; username: string | null; wallet: string | null }[];
  pending: VerificationRequest[];
  resolved: VerificationRequest[];
  payments: FeePayment[];
  totals: { count: number; lamports: number; sol: number; byKind: Record<string, { count: number; lamports: number }> };
  swapFees?: { count: number; lamports: number; sol: number };
  referralOwed?: { userId: string; sol: number; earnedSol: number; paidSol: number }[];
  payouts?: {
    wallet: { address: string; balanceSol: number | null } | null;
    config: { minSol: number; maxPerRunSol: number; maxPerDaySol: number; reserveSol: number; shareBps: number };
    paidSol: number;
    history: { id: number; userId: string; wallet: string; sol: number; status: 'pending' | 'sent' | 'failed'; signature: string | null; error: string | null; createdAt: string }[];
    cron: { task: string; lastRunAt: string; ok: boolean; summary: unknown }[];
  };
};

export const getRoleQueryKey = () => ['me', 'role'] as const;
export const getFeesQueryKey = () => ['fees'] as const;
export const getAdminOverviewQueryKey = () => ['admin', 'overview'] as const;
export const getMyRequestsQueryKey = () => ['verification-requests', 'mine'] as const;

export function useRole(userKey: string | null, enabled = true) {
  return useQuery<Role, Error>({
    queryKey: [...getRoleQueryKey(), userKey ?? 'guest'],
    queryFn: () => request<Role>('/me/role', {}, 'optional'),
    enabled,
    staleTime: 60_000,
  });
}

export function useFees() {
  return useQuery<FeeConfig, Error>({ queryKey: getFeesQueryKey(), queryFn: () => request<FeeConfig>('/fees'), staleTime: 60_000 });
}

/** Mints verificados (público). Si falla (p. ej. migración 002 sin aplicar) la UI simplemente no muestra insignias. */
export function useVerifiedTokens() {
  return useQuery<Set<string>, Error>({
    queryKey: ['verified', 'tokens'],
    queryFn: async () => new Set([...MAJOR_MINTS, ...(await request<{ mints: string[] }>('/verified/tokens')).mints]),
    staleTime: 30_000,
    retry: 0,
  });
}

export function useVerifiedUsers() {
  return useQuery<{ ids: Set<string>; admins: Set<string>; mods: Set<string> }, Error>({
    queryKey: ['verified', 'users'],
    queryFn: async () => {
      const data = await request<{ ids: string[]; admins: string[]; mods?: string[] }>('/verified/users');
      return { ids: new Set(data.ids), admins: new Set(data.admins), mods: new Set(data.mods ?? []) };
    },
    staleTime: 30_000,
    retry: 0,
  });
}

export const fetchFeeIntent = (body: Record<string, unknown>) =>
  request<FeeIntent>('/fees/intent', { method: 'POST', body: JSON.stringify(body) }, 'required');

export const submitVerificationRequest = (body: Record<string, unknown>) =>
  request<{ id: number; status: string }>('/verification-requests', { method: 'POST', body: JSON.stringify(body) }, 'required');

export const submitLaunchDraft = (draftId: number, body: Record<string, unknown>) =>
  request<{ id: number; submittedAt: string }>(`/launch-drafts/${draftId}/submit`, { method: 'POST', body: JSON.stringify(body) }, 'required');

export const boostCall = (callId: number, body: Record<string, unknown>) =>
  request<{ callId: number; boostedUntil: string }>(`/calls/${callId}/boost`, { method: 'POST', body: JSON.stringify(body) }, 'required');

export function useMyVerificationRequests(enabled: boolean, userKey: string | null) {
  return useQuery<MyVerificationRequest[], Error>({
    queryKey: [...getMyRequestsQueryKey(), userKey ?? 'guest'],
    queryFn: () => request<MyVerificationRequest[]>('/verification-requests', {}, 'required'),
    enabled,
    staleTime: 20_000,
  });
}

export function useAdminOverview(enabled: boolean) {
  return useQuery<AdminOverview, Error>({
    queryKey: getAdminOverviewQueryKey(),
    queryFn: () => request<AdminOverview>('/admin/overview', {}, 'required'),
    enabled,
    staleTime: 10_000,
  });
}

export const adminSetTokenVerified = (mint: string, verified: boolean, note?: string) =>
  request<{ mint: string; verified: boolean }>('/admin/tokens', { method: 'POST', body: JSON.stringify({ mint, verified, note }) }, 'required');

export const adminSetUserVerified = (query: string, verified: boolean) =>
  request<{ userId: string; verified: boolean }>('/admin/users', { method: 'POST', body: JSON.stringify({ query, verified }) }, 'required');

export const adminResolveRequest = (id: number, action: 'approve' | 'reject', note?: string) =>
  request<{ id: number; status: string }>(`/admin/requests/${id}/${action}`, { method: 'POST', body: JSON.stringify({ note }) }, 'required');
