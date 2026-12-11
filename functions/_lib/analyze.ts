// Analizador de tokens ("No compres a ciegas"): lee la mint on-chain (autoridades, supply, extensiones),
// los 10 mayores holders (sin contar pools/curvas/bóvedas identificables) y la antigüedad. Solo datos reales:
// lo que no se pueda leer se marca como "unknown" y nunca como seguro.
import { PublicKey } from '@solana/web3.js';
import { HttpError, type Env } from './env';
import { cached } from './cache';
import { rpcWithFallback } from './fees';
import { tokenInfos } from './jupiter';
import { dexPairs } from './routes-v2';

export const ANALYZE_MINT_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const SYSTEM = '11111111111111111111111111111111';
const TOKEN_2022 = 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb';
const RISKY_EXT = ['permanentDelegate', 'transferFeeConfig', 'transferHook', 'nonTransferable', 'defaultAccountState', 'pausableConfig'];
const EXT_ES: Record<string, string> = {
  permanentDelegate: 'delegado permanente (pueden mover o quemar tu saldo)', transferFeeConfig: 'comisión en cada transferencia', transferHook: 'hook de transferencia (código externo)',
  nonTransferable: 'no transferible', defaultAccountState: 'cuentas congeladas por defecto', pausableConfig: 'se puede pausar',
};
// Autoridades (PDAs) de pools conocidos.
const KNOWN_POOL_OWNERS: Record<string, string> = {
  '5Q544fKrFoe6tsEbD7S8EmxGTJYAKtTVhAW5Q5pge4j1': 'Raydium (pool)',
  'FhVo3mqL8PW5pH5U2CN4XE33DokiyZnUwuGpH2hmHLuM': 'Curva Meteora DBC',
  'HLnpSz9h2S4hiLQ43rnSD9XkcUThA7B8hQMKmDaiTLcC': 'Meteora DAMM v2 (pool)',
  '1nc1nerator11111111111111111111111111111111': 'Quemado (incinerator)',
};

export type Check = { id: string; label: string; status: 'ok' | 'warn' | 'bad' | 'unknown'; detail: string };
export type Holder = { owner: string; pct: number; excluded: boolean; label: string | null };
export type Analysis = {
  mint: string; program: 'token' | 'token-2022';
  supply: number; decimals: number;
  mintRevoked: boolean; freezeRevoked: boolean;
  top10Pct: number | null; top10PctRaw: number | null; top1Pct: number | null;
  holders: Holder[]; excludedPct: number;
  ageHours: number | null; extensions: string[];
  checks: Check[]; verdict: 'verde' | 'amarillo' | 'rojo'; summary: string; checkedAt: number;
};

type MintAcc = { value?: { owner?: string; data?: { parsed?: { type?: string; info?: { mintAuthority?: string | null; freezeAuthority?: string | null; decimals?: number; supply?: string; extensions?: { extension: string }[] } } } } | null };
type Largest = { value?: { address: string; amount: string; uiAmount: number | null }[] };
type Multi = { value: ({ owner?: string; data?: { parsed?: { info?: { owner?: string } } } } | null)[] };

const isOffCurve = (k: string) => { try { return !PublicKey.isOnCurve(new PublicKey(k).toBytes()); } catch { return false; } };

export async function analyzeMint(env: Env, mint: string): Promise<Analysis> {
  if (!ANALYZE_MINT_RE.test(mint)) throw new HttpError(400, 'Dirección de token no válida.');
  return cached(`analyze:${mint}`, 90, async () => {
    const acc = await rpcWithFallback<MintAcc>(env, 'getAccountInfo', [mint, { encoding: 'jsonParsed', commitment: 'confirmed' }]);
    const parsed = acc?.value?.data?.parsed;
    if (!acc?.value) throw new HttpError(404, 'No existe una cuenta con esa dirección en Solana.');
    if (parsed?.type !== 'mint' || !parsed.info) throw new HttpError(400, 'Esa dirección no es un token (mint) de Solana.');
    const info = parsed.info;
    const token2022 = acc.value.owner === TOKEN_2022;
    const decimals = info.decimals ?? 0;
    const supplyRaw = Number(info.supply ?? '0');
    const supply = supplyRaw / 10 ** decimals;

    const [largest, jup, pairs] = await Promise.all([
      rpcWithFallback<Largest>(env, 'getTokenLargestAccounts', [mint, { commitment: 'confirmed' }]).catch(() => null),
      tokenInfos(env, [mint]).then((m) => m.get(mint)).catch(() => undefined),
      dexPairs(env, mint).catch(() => []),
    ]);

    // Dueños de las 20 mayores cuentas → identificar pools/curvas/bóvedas (dueño PDA o cuenta de programa).
    const accts = (largest?.value ?? []).slice(0, 20);
    let holders: Holder[] = [];
    if (accts.length && supplyRaw > 0) {
      const tokAccs = await rpcWithFallback<Multi>(env, 'getMultipleAccounts', [accts.map((a) => a.address), { encoding: 'jsonParsed', commitment: 'confirmed' }]).catch(() => null);
      const owners = accts.map((_, i) => tokAccs?.value?.[i]?.data?.parsed?.info?.owner ?? null);
      const uniq = [...new Set(owners.filter((o): o is string => Boolean(o)))];
      const ownerAccs = uniq.length ? await rpcWithFallback<Multi>(env, 'getMultipleAccounts', [uniq, { encoding: 'base64', dataSlice: { offset: 0, length: 0 }, commitment: 'confirmed' }]).catch(() => null) : null;
      const kind = new Map<string, string | null>();
      uniq.forEach((o, i) => {
        const known = KNOWN_POOL_OWNERS[o];
        const acct = ownerAccs?.value?.[i] ?? null;
        if (known) kind.set(o, known);
        else if (acct && acct.owner && acct.owner !== SYSTEM) kind.set(o, 'Cuenta de un programa (pool/bóveda)');
        else if (isOffCurve(o)) kind.set(o, 'Pool, curva o bóveda (dirección PDA)');
        else kind.set(o, null);
      });
      holders = accts.map((a, i) => {
        const owner = owners[i] ?? a.address;
        const label = owners[i] ? kind.get(owners[i]!) ?? null : null;
        return { owner, pct: (Number(a.amount) / supplyRaw) * 100, excluded: Boolean(label), label };
      });
      // Varias cuentas del mismo dueño se suman.
      const byOwner = new Map<string, Holder>();
      for (const h of holders) { const p = byOwner.get(h.owner); if (p) p.pct += h.pct; else byOwner.set(h.owner, { ...h }); }
      holders = [...byOwner.values()].sort((x, y) => y.pct - x.pct);
    }
    const real = holders.filter((h) => !h.excluded);
    const top10Pct = holders.length ? real.slice(0, 10).reduce((s, h) => s + h.pct, 0) : null;
    const top10PctRaw = holders.length ? holders.slice(0, 10).reduce((s, h) => s + h.pct, 0) : null;
    const top1Pct = real.length ? real[0].pct : holders.length ? 0 : null;
    const excludedPct = holders.filter((h) => h.excluded).reduce((s, h) => s + h.pct, 0);

    const created = jup?.firstPool?.createdAt ? Date.parse(jup.firstPool.createdAt) : Math.min(...pairs.map((p) => p.pairCreatedAt ?? Infinity));
    const ageHours = Number.isFinite(created) ? Math.max(0, (Date.now() - created) / 3.6e6) : null;

    const extensions = (info.extensions ?? []).map((e) => e.extension);
    const risky = extensions.filter((e) => RISKY_EXT.includes(e));
    const mintRevoked = (info.mintAuthority ?? null) === null;
    const freezeRevoked = (info.freezeAuthority ?? null) === null;

    const checks: Check[] = [
      { id: 'mint', label: 'Autoridad de mint', status: mintRevoked ? 'ok' : 'bad', detail: mintRevoked ? 'Renunciada: no se pueden crear más tokens.' : 'Activa: el creador aún puede crear más tokens y diluirte.' },
      { id: 'freeze', label: 'Autoridad de congelar', status: freezeRevoked ? 'ok' : 'bad', detail: freezeRevoked ? 'Apagada: nadie puede congelar tu saldo.' : 'Activa: alguien puede congelar tu saldo y no podrías vender.' },
    ];
    if (token2022) checks.push({ id: 'ext', label: 'Extensiones Token-2022', status: risky.length ? 'bad' : 'ok', detail: risky.length ? `Riesgosas: ${risky.map((e) => EXT_ES[e] ?? e).join('; ')}.` : 'Sin extensiones peligrosas.' });
    checks.push({
      id: 'top10', label: 'Top 10 holders',
      status: top10Pct === null ? 'unknown' : top10Pct > 50 ? 'bad' : top10Pct > 30 ? 'warn' : 'ok',
      detail: top10Pct === null ? 'No se pudo leer la distribución.' : excludedPct > 90 ? `Casi todo el supply (${excludedPct.toFixed(1)} %) sigue en pools/curvas; las wallets de los 10 mayores suman ${top10Pct.toFixed(2)} %.` : `${top10Pct.toFixed(1)} % del supply${excludedPct > 0.05 ? ` (sin contar ${excludedPct.toFixed(1)} % en pools/curvas)` : ''}.`,
    });
    if (top1Pct !== null && top1Pct > 15) checks.push({ id: 'top1', label: 'Mayor holder', status: top1Pct > 30 ? 'bad' : 'warn', detail: `Una sola wallet tiene ${top1Pct.toFixed(1)} % del supply.` });
    checks.push({ id: 'supply', label: 'Supply', status: 'ok', detail: `${supply.toLocaleString('es-ES', { maximumFractionDigits: 2 })} (${decimals} decimales).` });
    checks.push({
      id: 'age', label: 'Antigüedad',
      status: ageHours === null ? 'unknown' : ageHours >= 72 ? 'ok' : ageHours >= 6 ? 'warn' : 'bad',
      detail: ageHours === null ? 'Sin datos de mercado todavía.' : ageHours < 48 ? `${Math.max(1, Math.round(ageHours))} h desde su primer pool.` : `${Math.round(ageHours / 24)} días desde su primer pool.`,
    });

    const bad = checks.filter((c) => c.status === 'bad');
    const warn = checks.filter((c) => c.status === 'warn' || c.status === 'unknown');
    const verdict: Analysis['verdict'] = bad.some((c) => ['mint', 'freeze', 'ext', 'top10', 'top1'].includes(c.id)) ? 'rojo' : bad.length || warn.length ? 'amarillo' : 'verde';
    const summary = verdict === 'rojo'
      ? `Riesgo alto: ${bad.filter((c) => c.id !== 'age').map((c) => c.label.toLowerCase()).join(', ') || 'señales de alerta'}. No compres sin entender esto.`
      : verdict === 'amarillo'
        ? `Cuidado: ${[...bad, ...warn].map((c) => c.label.toLowerCase()).join(', ')}. Entra con poco y revisa el contrato.`
        : 'Sin alertas en lo que se puede leer on-chain: mint y freeze apagados, supply repartido y con historial.';

    return { mint, program: token2022 ? 'token-2022' : 'token', supply, decimals, mintRevoked, freezeRevoked, top10Pct, top10PctRaw, top1Pct, holders: holders.slice(0, 10), excludedPct, ageHours, extensions, checks, verdict, summary, checkedAt: Date.now() };
  });
}
