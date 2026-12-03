// SOLO vista previa (VITE_MOCK=1): Privy simulado con una sesión ya iniciada. No se usa en producción.
import type { ReactNode } from 'react';

export const MOCK_WALLET = '7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU';
export const MOCK_USER_ID = 'did:privy:cleopad-fundador';

export function PrivyProvider({ children }: { children: ReactNode; appId?: string; config?: unknown }) {
  return <>{children}</>;
}

// Referencias estables, como en Privy real (la app registra getAccessToken en un efecto).
const getAccessToken = async () => 'mock-token';
const getIdentityToken = async () => null;
const noop = () => undefined;
const noopAsync = async () => undefined;
const USER = {
  id: MOCK_USER_ID,
  email: { address: 'fundador@cleopad.app' },
  twitter: { username: 'cleopad', name: 'CLEOPAD', subject: '1' },
  wallet: { chainType: 'solana', address: MOCK_WALLET },
  linkedAccounts: [{ type: 'wallet', chainType: 'solana', walletClientType: 'privy', address: MOCK_WALLET }],
};

export function usePrivy() {
  const guest = typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('guest') === '1'; // ?guest=1: pantalla de bienvenida
  return { ready: true, authenticated: !guest, user: guest ? null : USER, login: noop, logout: noopAsync, getAccessToken, getIdentityToken };
}
