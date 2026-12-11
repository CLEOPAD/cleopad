import { CHAIN } from '@/lib/cluster';
// Pago de comisiones: construye una transferencia de SOL a la tesorería (+ memo que la liga a la
// solicitud) y la firma/envía con la wallet Solana embebida de Privy. El servidor fija el monto,
// el destino y el memo (POST /api/fees/intent) y luego verifica la transacción on-chain.
import { useSignAndSendTransaction, useWallets } from '@privy-io/react-auth/solana';
import {
  address,
  appendTransactionMessageInstructions,
  compileTransaction,
  createNoopSigner,
  createTransactionMessage,
  getBase58Decoder,
  getTransactionEncoder,
  pipe,
  setTransactionMessageFeePayerSigner,
  setTransactionMessageLifetimeUsingBlockhash,
  blockhash as toBlockhash,
  lamports as toLamports,
} from '@solana/kit';
import { getTransferSolInstruction } from '@solana-program/system';
import type { FeeIntent } from '@/lib/api';

const MEMO_PROGRAM = 'MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr';

export function buildFeeTransaction(payer: string, intent: FeeIntent): Uint8Array {
  const signer = createNoopSigner(address(payer));
  const message = pipe(
    createTransactionMessage({ version: 0 }),
    (m) => setTransactionMessageFeePayerSigner(signer, m),
    (m) => setTransactionMessageLifetimeUsingBlockhash({ blockhash: toBlockhash(intent.blockhash), lastValidBlockHeight: BigInt(intent.lastValidBlockHeight) }, m),
    (m) =>
      appendTransactionMessageInstructions(
        [
          // El servidor decide el reparto (wallet de pagos + tesorería); sin él, todo va a la tesorería.
          ...(intent.transfers?.length ? intent.transfers : [{ to: intent.treasury, lamports: intent.lamports }]).map((t) =>
            getTransferSolInstruction({ source: signer, destination: address(t.to), amount: toLamports(BigInt(t.lamports)) })),
          { programAddress: address(MEMO_PROGRAM), data: new TextEncoder().encode(intent.memo) },
        ],
        m,
      ),
  );
  return new Uint8Array(getTransactionEncoder().encode(compileTransaction(message)));
}

/** Devuelve `pay(wallet, intent)` → firma en base58 de la transacción ya enviada. */
export function useFeePayer() {
  const { wallets, ready } = useWallets();
  const { signAndSendTransaction } = useSignAndSendTransaction();
  return {
    ready,
    hasWallet: wallets.length > 0,
    walletAddress: wallets[0]?.address ?? null,
    async pay(preferred: string | null, intent: FeeIntent): Promise<{ wallet: string; signature: string }> {
      const wallet = wallets.find((w) => w.address === preferred) ?? wallets[0];
      if (!wallet) throw new Error('No se encontró tu wallet Solana de Privy. Cierra sesión y vuelve a entrar.');
      const transaction = buildFeeTransaction(wallet.address, intent);
      const { signature } = await signAndSendTransaction({ transaction, wallet, chain: CHAIN });
      return { wallet: wallet.address, signature: getBase58Decoder().decode(signature) };
    },
  };
}
