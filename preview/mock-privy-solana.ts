// SOLO vista previa (VITE_MOCK=1): wallet Solana simulada; "firma" devuelve una firma falsa.
export const useWallets = () => ({ ready: true, wallets: [{ address: '7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU' }] });
export const useSignAndSendTransaction = () => ({
  signAndSendTransaction: async () => ({ signature: new Uint8Array(64).fill(7) }),
});
