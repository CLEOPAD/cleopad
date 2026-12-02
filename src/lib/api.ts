// Cliente tipado para las Pages Functions (/api/*). Mantiene los mismos nombres de hooks
// que usaba la versión de Replit para que la UI no cambie.
import { useMutation, useQuery, type UseQueryOptions } from '@tanstack/react-query';

export type MarketToken = {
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
};

export type Call = {
  id: number;
  authorId: string;
  authorHandle: string;
  wallet: string | null;
  text: string;
  tag: string | null;
  tokenAddress: string | null;
  createdAt: string;
  likeCount: number;
  isLiked: boolean;
};

export type CreateCallBody = {
  authorHandle: string;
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

async function request<T>(path: string, init: RequestInit = {}, auth: 'none' | 'optional' | 'required' = 'none'): Promise<T> {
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

export function useGetCalls(options?: QueryOpts<Call[]>) {
  return useQuery<Call[], Error, Call[], readonly unknown[]>({
    queryKey: getGetCallsQueryKey(),
    queryFn: () => request<Call[]>('/calls', {}, 'optional'),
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
