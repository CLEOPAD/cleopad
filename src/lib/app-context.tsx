import { createContext, useContext } from 'react';
import type { FeeConfig, MarketToken, Permission, Role } from '@/lib/api';
import type { PayRequest } from '@/components/pay-dialog';

export type AppCtx = {
  authenticated: boolean;
  userId: string | null;
  wallet: string | null;
  role: Role | undefined;
  isAdmin: boolean;
  /** Permisos del rol de equipo (admin: todos; moderador: verify + review). */
  permissions: Permission[];
  avatarUrl: string | null;
  username: string | null;
  modIds: Set<string>;
  fees: FeeConfig | undefined;
  verifiedTokens: Set<string>;
  /** Mints lanzados en CLEOPAD (insignia «Lanzado en CLEOPAD»). */
  launchedTokens: Set<string>;
  verifiedUsers: Set<string>;
  adminIds: Set<string>;
  requestPay: (request: PayRequest) => void;
  openToken: (token: MarketToken) => void;
  notify: (message: string) => void;
  /** Abre el perfil público de un trader. */
  openTrader: (userId: string) => void;
  /** Abre la hoja «Comprar SOL» (P2P de terceros + tu dirección). */
  openBuySol: () => void;
};

const Ctx = createContext<AppCtx | null>(null);
export const AppProvider = Ctx.Provider;
export function useApp(): AppCtx {
  const value = useContext(Ctx);
  if (!value) throw new Error('useApp fuera de AppProvider');
  return value;
}

export const solLabel = (sol: number) => `${Number(sol.toFixed(4))} SOL`;
export const feeLabel = (fees: FeeConfig | undefined, kind: 'verification' | 'launch' | 'boost') =>
  !fees ? '…' : fees.configured ? solLabel(fees.fees[kind].sol) : 'no configurado';
