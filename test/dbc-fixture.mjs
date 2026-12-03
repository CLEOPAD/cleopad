// Cuentas DBC de prueba para el e2e: se parte de una config y un pool REALES de mainnet (test/fixtures/dbc-accounts.json,
// copiadas con getAccountInfo) y se les cambian solo los campos que importan (cobradora, tarifa de creación, mint, creador, reservas).
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { Keypair, PublicKey } from '@solana/web3.js';
import BN from 'bn.js';

const require = createRequire(import.meta.url);
const { DynamicBondingCurveIdl, deriveDbcPoolAddress } = require('@meteora-ag/dynamic-bonding-curve-sdk');
const { BorshAccountsCoder } = require('@coral-xyz/anchor');
const fx = JSON.parse(readFileSync(new URL('./fixtures/dbc-accounts.json', import.meta.url), 'utf8'));
const coder = new BorshAccountsCoder(DynamicBondingCurveIdl);
export const DBC_PROGRAM = fx.config.owner;
export const WSOL = 'So11111111111111111111111111111111111111112';
const kpAddr = (n) => Keypair.fromSeed(Buffer.alloc(32, n)).publicKey.toBase58();
/** Config de prueba cuya cobradora es la tesorería (instancia de Pages) y config cuya cobradora es la wallet de pagos (cron). */
export const CFG_TREASURY = kpAddr(7);
export const CFG_HOT = kpAddr(8);
export const poolAddress = (mint, config) => deriveDbcPoolAddress(new PublicKey(WSOL), new PublicKey(mint), new PublicKey(config)).toBase58();
export const THRESHOLD_LAMPORTS = Number(coder.decode('PoolConfig', Buffer.from(fx.config.data, 'base64')).migration_quote_threshold.toString());

/** Anchor reserva solo 1000 bytes al codificar; la config ocupa 1400: se codifica con el layout directamente. */
const enc = (name, obj) => { const b = Buffer.alloc(4096); const len = coder.accountLayouts.get(name).layout.encode(obj, b); return Buffer.concat([coder.accountDiscriminator(name), b.subarray(0, len)]); };
const wrap = (data, lamports) => ({ data: [Buffer.from(data).toString('base64'), 'base64'], executable: false, lamports, owner: DBC_PROGRAM, rentEpoch: 0, space: data.length });

export function configAccount({ feeClaimer, leftover, creationFeeLamports = 10_000_000, creatorPct = 30 }) {
  const c = coder.decode('PoolConfig', Buffer.from(fx.config.data, 'base64'));
  c.fee_claimer = new PublicKey(feeClaimer); c.leftover_receiver = new PublicKey(leftover);
  c.pool_creation_fee = new BN(creationFeeLamports); c.creator_trading_fee_percentage = creatorPct;
  return wrap(enc('PoolConfig', c), 1_000_000_000);
}

/** Pool de prueba. `reserve` y las comisiones en lamports. */
export function poolAccount({ config, mint, creator, reserve = 700_000_000, partnerFee = 0, creatorFee = 0, migrated = false, finished = false }) {
  const p = coder.decode('VirtualPool', Buffer.from(fx.pool.data, 'base64'));
  const s = p.pool_state;
  s.config = new PublicKey(config); s.base_mint = new PublicKey(mint); s.creator = new PublicKey(creator);
  s.quote_reserve = new BN(reserve); s.partner_quote_fee = new BN(partnerFee); s.creator_quote_fee = new BN(creatorFee);
  s.is_migrated = migrated ? 1 : 0; s.migration_progress = migrated ? 3 : 0; s.finish_curve_timestamp = new BN(finished ? Math.floor(Date.now() / 1000) - 3600 : 0);
  return wrap(enc('VirtualPool', p), 5_000_000);
}
