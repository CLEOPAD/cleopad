/** Mints de activos principales (SOL, BTC, ETH, stables, LSTs…). Misma lista que el servidor. */
export type Major = { mint: string; symbol: string; coingeckoId: string };

export const MAJORS: Major[] = [
  { mint: 'So11111111111111111111111111111111111111112', symbol: 'SOL', coingeckoId: 'solana' },
  { mint: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', symbol: 'USDC', coingeckoId: 'usd-coin' },
  { mint: 'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB', symbol: 'USDT', coingeckoId: 'tether' },
  { mint: 'cbbtcf3aa214zXHbiAZQwf4122FBYbraNdFqgw4iMij', symbol: 'cbBTC', coingeckoId: 'coinbase-wrapped-btc' },
  { mint: '3NZ9JMVBmGAqocybic2c7LQCJScmgsAZ6vQqTDzcqmJh', symbol: 'wBTC', coingeckoId: 'wrapped-btc-wormhole' },
  { mint: '7vfCXTUXx5WJV5JADk17DUJ4ksgau7utNKj4b963voxs', symbol: 'wETH', coingeckoId: 'weth' },
  { mint: 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN', symbol: 'JUP', coingeckoId: 'jupiter-exchange-solana' },
  { mint: 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263', symbol: 'BONK', coingeckoId: 'bonk' },
  { mint: 'EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm', symbol: 'WIF', coingeckoId: 'dogwifcoin' },
  { mint: 'jtojtomepa8beP8AuQc6eXt5FriJwfFMwQx2v2f9mCL', symbol: 'JTO', coingeckoId: 'jito-governance-token' },
  { mint: 'HZ1JovNiVvGrGNiiYvEozEVgZ58xaU3RKwX8eACQBCt3', symbol: 'PYTH', coingeckoId: 'pyth-network' },
  { mint: '4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R', symbol: 'RAY', coingeckoId: 'raydium' },
  { mint: 'mSoLzYCxHdYgdzU16g5QSh3i5K3z3KZK7ytfqcJm7So', symbol: 'mSOL', coingeckoId: 'msol' },
  { mint: 'J1toso1uCk3RLmjj8TicxupWuzVkVLsUsuF2YNc6dxo', symbol: 'jitoSOL', coingeckoId: 'jito-staked-sol' },
];

export const MAJOR_MINTS = new Set(MAJORS.map((m) => m.mint));
export const isMajor = (mint: string) => MAJOR_MINTS.has(mint);
export const majorOf = (mint: string) => MAJORS.find((m) => m.mint === mint);
