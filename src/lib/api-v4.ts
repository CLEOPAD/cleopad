// Cliente de la API v4: chat por token, traders y perfil público.
import { useQuery } from '@tanstack/react-query';
import { request } from '@/lib/api';

export type ChatMsg = { id: number; userId: string; handle: string; avatarUrl: string | null; isFounder: boolean; message: string; createdAt: string };
export type TraderRow = { rank: number; userId: string; handle: string; avatarUrl: string | null; isFounder: boolean; volumeSol: number; pnlSol: number; trades: number; lastTradeAt: string | null };
export type TraderStats = { volumeSol: number; pnlSol: number; trades: number };
export type TraderProfile = {
  userId: string; handle: string; avatarUrl: string | null; isFounder: boolean; followers: number; isFollowing: boolean; isSelf: boolean;
  all: TraderStats; week: TraderStats;
  recent: { id: number; mint: string; symbol: string | null; side: 'buy' | 'sell'; solAmount: number; createdAt: string }[];
};

export const fetchChat = (mint: string, after = 0) => request<ChatMsg[]>(`/chat/${mint}${after ? `?after=${after}` : ''}`);
export const postChat = (mint: string, message: string) => request<ChatMsg>(`/chat/${mint}`, { method: 'POST', body: JSON.stringify({ message }) }, 'required');
export const deleteChat = (mint: string, id: number) => request<{ deleted: true }>(`/chat/${mint}/${id}`, { method: 'DELETE' }, 'required');
export const useTopTraders = (days: 1 | 7 | 30) => useQuery({ queryKey: ['top-traders', days], queryFn: () => request<TraderRow[]>(`/traders/top?days=${days}`), staleTime: 60_000 });
export const useTrader = (userId: string | null, viewer: string | null) =>
  useQuery({ queryKey: ['trader', userId, viewer], queryFn: () => request<TraderProfile>(`/traders/${encodeURIComponent(userId ?? '')}`, {}, 'optional'), enabled: Boolean(userId), staleTime: 15_000 });
