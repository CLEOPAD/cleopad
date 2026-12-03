import { createRoot } from 'react-dom/client';
import { PrivyProvider } from '@privy-io/react-auth';
import { createSolanaRpc, createSolanaRpcSubscriptions } from '@solana/kit';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import App from './App';
import { ErrorBoundary } from '@/components/error-boundary';
import './index.css';
import { registerServiceWorker, hideSplash } from '@/lib/pwa';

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
            'solana:mainnet': {
              rpc: createSolanaRpc('https://solana-rpc.publicnode.com'),
              rpcSubscriptions: createSolanaRpcSubscriptions('wss://solana-rpc.publicnode.com'),
            },
          },
        },
      }}
    >
      <QueryClientProvider client={queryClient}>
        <App />
      </QueryClientProvider>
    </PrivyProvider>
  </ErrorBoundary>,
);

registerServiceWorker();
hideSplash();
