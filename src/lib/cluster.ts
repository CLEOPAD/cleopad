// Red de Solana del frontend. Por defecto mainnet; devnet con VITE_SOLANA_CLUSTER=devnet (o el host devnet.*).
export const IS_DEVNET =
  import.meta.env.VITE_SOLANA_CLUSTER === 'devnet' ||
  (typeof location !== 'undefined' && location.hostname.startsWith('devnet.'));
export const CHAIN = (IS_DEVNET ? 'solana:devnet' : 'solana:mainnet') as 'solana:mainnet';
export const RPC_HTTP = IS_DEVNET ? ['https://api.devnet.solana.com'] : ['https://solana-rpc.publicnode.com', 'https://api.mainnet-beta.solana.com'];
export const RPC_WS = IS_DEVNET ? ['wss://api.devnet.solana.com'] : ['wss://solana-rpc.publicnode.com', 'wss://api.mainnet-beta.solana.com'];
export const DEVNET_NO_CARD = 'En Devnet no hay compra con tarjeta: pide SOL de prueba gratis en faucet.solana.com.';
