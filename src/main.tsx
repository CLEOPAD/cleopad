import { createRoot } from 'react-dom/client';
import { PrivyProvider } from '@privy-io/react-auth';
import { createSolanaRpc, createSolanaRpcSubscriptions } from '@solana/kit';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import App from './App';
import { ErrorBoundary } from '@/components/error-boundary';
import './index.css';
import { registerServiceWorker, hideSplash } from '@/lib/pwa';
import { IS_DEVNET, RPC_HTTP, RPC_WS } from '@/lib/cluster';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { retry: 1, refetchOnWindowFocus: true },
  },
});

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <PrivyProvider
      appId={import.meta.env.VITE_PRIVY_APP_ID || "cmx6xq67b00bv0ijs1oct4w30"}
      config={{
        loginMethods: ['twitter', 'email'],
        embeddedWallets: {
          solana: { createOnLogin: 'users-without-wallets' },
        },
        // RPC con el que Privy envía las transferencias de comisión (el servidor las verifica aparte).
        solana: {
          rpcs: {
            [IS_DEVNET ? 'solana:devnet' : 'solana:mainnet']: {
              rpc: createSolanaRpc(RPC_HTTP[0]!),
              rpcSubscriptions: createSolanaRpcSubscriptions(RPC_WS[0]!),
            },
          },
        },
      }}
    >
      <QueryClientProvider client={queryClient}>
        <App />
        {IS_DEVNET && (
          <div style={{ position: 'fixed', top: 6, left: '50%', transform: 'translateX(-50%)', zIndex: 2147483647, pointerEvents: 'none' }} className="rounded-full bg-amber-400 px-3 py-0.5 text-[11px] font-bold text-black shadow">DEVNET · pruebas</div>
        )}
      </QueryClientProvider>
    </PrivyProvider>
  </ErrorBoundary>,
);

registerServiceWorker();
hideSplash();
