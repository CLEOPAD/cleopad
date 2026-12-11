import { CHAIN } from '@/lib/cluster';
// Firma y envía una transacción ya armada por el servidor (base64) con una wallet Solana de Privy
// (la incrustada o una externa conectada, p. ej. la de la tesorería para cobrar comisiones).
import { useSignAndSendTransaction, useWallets } from '@privy-io/react-auth/solana';
import { getBase58Decoder } from '@solana/kit';

const fromB64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function useTxSigner() {
  const { wallets } = useWallets();
  const { signAndSendTransaction } = useSignAndSendTransaction();
  return {
    wallets: wallets.map((w) => w.address),
    walletAddress: wallets[0]?.address ?? null,
    async signAndSend(base64: string, preferred?: string | null): Promise<{ wallet: string; signature: string }> {
      const wallet = wallets.find((w) => w.address === preferred) ?? wallets[0];
      if (!wallet) throw new Error('No se encontró tu wallet Solana de Privy. Cierra sesión y vuelve a entrar.');
      const { signature } = await signAndSendTransaction({ transaction: fromB64(base64), wallet, chain: CHAIN });
      return { wallet: wallet.address, signature: getBase58Decoder().decode(signature) };
    },
  };
}

/** Reintenta una llamada al servidor mientras la transacción todavía no aparece confirmada. */
export async function whenConfirmed<T>(fn: () => Promise<T>, tries = 14): Promise<T> {
  for (let i = 0; ; i++) {
    try { return await fn(); } catch (e) {
      const m = e instanceof Error ? e.message : '';
      if (!/todav[ií]a no aparece/i.test(m) || i >= tries - 1) throw e;
      await sleep(2500);
    }
  }
}
