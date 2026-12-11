import { CHAIN } from '@/lib/cluster';
// Ejecuta un swap: el servidor arma la transacción (Jupiter + comisión + memo), la wallet de Privy
// la firma y envía, y luego el servidor la verifica on-chain para registrar el trade (cartera, ranking, referidos).
import { useSignAndSendTransaction, useWallets } from '@privy-io/react-auth/solana';
import { getBase58Decoder } from '@solana/kit';
import { buildSwap, recordTrade, type Trade } from '@/lib/api-v2';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const fromB64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

export type SwapPhase = 'idle' | 'building' | 'signing' | 'confirming' | 'done';

export function useSwapper() {
  const { wallets } = useWallets();
  const { signAndSendTransaction } = useSignAndSendTransaction();
  return {
    walletAddress: wallets[0]?.address ?? null,
    async swap(params: { mint: string; side: 'buy' | 'sell'; amount: string; slippageBps: number }, onPhase: (p: SwapPhase) => void): Promise<{ signature: string; trade: Trade | null }> {
      const wallet = wallets[0];
      if (!wallet) throw new Error('No se encontró tu wallet Solana de Privy. Cierra sesión y vuelve a entrar.');
      onPhase('building');
      const built = await buildSwap({ ...params, wallet: wallet.address });
      onPhase('signing');
      const { signature: sigBytes } = await signAndSendTransaction({ transaction: fromB64(built.transaction), wallet, chain: CHAIN });
      const signature = getBase58Decoder().decode(sigBytes);
      onPhase('confirming');
      for (let attempt = 0; attempt < 12; attempt++) {
        try {
          const trade = await recordTrade({ signature, wallet: wallet.address, mint: params.mint });
          onPhase('done');
          return { signature, trade };
        } catch (e) {
          const message = e instanceof Error ? e.message : '';
          if (/ya está registrado/i.test(message)) { onPhase('done'); return { signature, trade: null }; }
          if (!/todavía no aparece/i.test(message) || attempt === 11) {
            // El swap ya está en la red: no se reintenta la compra, solo se informa.
            onPhase('done');
            return { signature, trade: null };
          }
          await sleep(2500);
        }
      }
      onPhase('done');
      return { signature, trade: null };
    },
  };
}
