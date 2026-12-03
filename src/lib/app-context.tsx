import { createContext, useContext } from 'react';
import type { FeeConfig, MarketToken, Role } from '@/lib/api';
import type { PayRequest } from '@/components/pay-dialog';

export type AppCtx = {
  authenticated: boolean;
  userId: string | null;
  wallet: string | null;
  role: Role | undefined;
  isAdmin: boolean;
  fees: FeeConfig | undefined;
  verifiedTokens: Set<string>;
  verifiedUsers: Set<string>;
  adminIds: Set<string>;
  requestPay: (request: PayRequest) => void;
  openToken: (token: MarketToken) => void;
  notify: (message: string) => void;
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
