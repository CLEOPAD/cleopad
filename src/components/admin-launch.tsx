// Panel del fundador para los lanzamientos: crear la config de la curva (una vez), ver comisiones y cobrarlas.
// Honestidad sobre las claves: si la wallet cobradora es la tesorería, solo el dueño de esa clave puede firmar el cobro
// (CLEOPAD no tiene esa clave). Si es la wallet de pagos, el cron cobra solo y manda todo a la tesorería.
import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Coins, LoaderCircle, Rocket, ShieldCheck, Wallet } from 'lucide-react';
import { adminBuildClaim, adminBuildConfig, adminConfirmClaim, adminConfirmConfig, useAdminLaunch } from '@/lib/api-dbc';
import { useApp } from '@/lib/app-context';
import { useTxSigner, whenConfirmed } from '@/lib/sign';

const sol = (n: number, d = 4) => `${Number(n.toFixed(d))} SOL`;
const short = (v: string, a = 6, b = 5) => (v.length > a + b + 2 ? `${v.slice(0, a)}…${v.slice(-b)}` : v);

export function LaunchAdmin() {
  const { notify } = useApp();
  const queryClient = useQueryClient();
  const info = useAdminLaunch(true);
  const signer = useTxSigner();
  const [claimer, setClaimer] = useState<'treasury' | 'payout'>('payout');
  const [wallet, setWallet] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const d = info.data;
  const signWith = wallet || signer.walletAddress || '';
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['dbc'] });
  const run = async (key: string, fn: () => Promise<string>) => {
    setBusy(key);
    try { notify(await fn()); await refresh(); } catch (e) { notify(e instanceof Error ? e.message : 'No se pudo completar'); } finally { setBusy(null); }
  };

  const createConfig = () => run('config', async () => {
    const built = await adminBuildConfig(signWith, claimer);
    const { signature } = await signer.signAndSend(built.transaction, signWith);
    await whenConfirmed(() => adminConfirmConfig(built.config, claimer));
    return `Config creada (${short(built.config)}). Firma ${short(signature)}`;
  });

  const claim = () => run('claim', async () => {
    const { transactions } = await adminBuildClaim();
    if (!transactions.length) return 'No hay comisiones por cobrar todavía.';
    let n = 0;
    for (const tx of transactions) {
      const { signature } = await signer.signAndSend(tx.transaction, d?.feeClaimer ?? signWith);
      await whenConfirmed(() => adminConfirmClaim({ signature, kind: tx.kind ?? 'trading', pools: tx.pools, lamports: tx.lamports }));
      n++;
    }
    return `Cobradas ${n} transacciones de comisiones`;
  });

  if (info.isLoading) return <div className="skeleton h-24 rounded-xl" />;
  if (!d) return <p className="text-xs text-red-300">No se pudo cargar el estado de los lanzamientos.</p>;
  const canSignClaim = d.feeClaimer ? signer.wallets.includes(d.feeClaimer) : false;
  return (
    <div className="space-y-3" data-testid="admin-launch">
      <div className="rounded-xl border border-zinc-800 bg-zinc-950/60 p-3 text-xs">
        <p className="flex items-center gap-2 font-bold text-zinc-200"><Rocket size={14} className="text-lime-300" /> Lanzamientos: {d.enabled ? <span className="text-lime-300">activos</span> : <span className="text-amber-300">activando…</span>}</p>
        {d.enabled && <div className="mt-2 grid grid-cols-2 gap-2 font-mono text-[11px] text-zinc-400">
          <span>Monedas: <b className="text-zinc-100">{d.launches}</b></span><span>Graduadas: <b className="text-zinc-100">{d.graduated}</b></span>
          <span className="col-span-2 truncate">Config: <b className="text-zinc-100">{short(d.config ?? '', 8, 6)}</b></span>
          <span className="col-span-2">Cobradora: <b className="text-zinc-100">{short(d.feeClaimer ?? '', 8, 6)}</b> ({d.claimMode === 'treasury' ? 'tesorería · cobro manual' : d.claimMode === 'payout' ? 'wallet de pagos · cobro automático' : 'otra'})</span>
        </div>}
      </div>

      {!d.enabled && (
        <div className="space-y-2 rounded-xl border border-amber-300/25 bg-amber-300/5 p-3" data-testid="admin-launch-setup">
          <p className="text-xs font-bold text-amber-200">{d.bootstrap?.creating ? 'Creando la config de la curva…' : 'Activando solos: la config se crea automáticamente'}</p>
          <p className="text-[11px] leading-relaxed text-zinc-400">
            El cron la crea sin que firmes nada: paga ~0.006 SOL de rent con la wallet de pagos y la deja como cobradora de comisiones. Esa wallet se rellena sola con las primeras comisiones de la app
            (verificaciones, boosts, swaps). Saldo de la wallet de pagos: <b className="text-zinc-200" data-testid="admin-hot-balance">{d.bootstrap?.balanceSol === null || d.bootstrap?.balanceSol === undefined ? '—' : sol(d.bootstrap.balanceSol)}</b> · necesita {sol(d.bootstrap?.needSol ?? 0.015)}.
          </p>
          <p className="text-[10px] leading-relaxed text-zinc-500">¿Quieres acelerarlo? Envía ≈ {sol(d.bootstrap?.needSol ?? 0.015)} (unos 2–3 USD) a {short(d.bootstrap?.payoutWallet ?? d.payoutWallet ?? '', 6, 6)}: en el siguiente ciclo del cron (≤ 5 min) se activa. Ese SOL vuelve a la tesorería con el barrido automático.</p>
          <details className="rounded-lg border border-zinc-800 p-2">
            <summary className="cursor-pointer text-[11px] font-bold text-zinc-300">Crearla yo mismo (opcional)</summary>
            <div className="mt-2 space-y-2">
              <p className="text-[11px] leading-relaxed text-zinc-400">Una transacción firmada por ti. Cuesta ~0.006 SOL de rent. Fija el suministro, la meta de {d.curve.migrationSol} SOL, las comisiones y el bloqueo de liquidez. No se puede cambiar después.</p>
              <div className="grid grid-cols-2 gap-2">
                {(['payout', 'treasury'] as const).map((c) => <button key={c} onClick={() => setClaimer(c)} className={`rounded-lg border p-2 text-left text-[10px] ${claimer === c ? 'border-lime-300 bg-lime-300/10 text-lime-200' : 'border-zinc-800 text-zinc-400'}`} data-testid={`claimer-${c}`}><b className="block text-[11px]">{c === 'payout' ? 'Wallet de pagos (automático)' : 'Tesorería (cobro manual)'}</b><span className="mt-1 block text-[10px] leading-snug">{c === 'payout' ? 'El cron cobra solo y manda todo a la tesorería.' : 'Firmas tú cada cobro con la wallet de la tesorería.'}</span></button>)}
              </div>
              <label className="block text-[10px] text-zinc-500">Wallet que firma y paga el rent
                <select value={signWith} onChange={(e) => setWallet(e.target.value)} className="mt-1 w-full rounded-lg border border-zinc-800 bg-zinc-900 px-2 py-2 font-mono text-xs text-zinc-100">{signer.wallets.map((w) => <option key={w} value={w}>{short(w, 8, 6)}{w === d.treasury ? ' · tesorería' : ''}</option>)}</select>
              </label>
              <button onClick={() => void createConfig()} disabled={busy !== null || !signWith} className="flex w-full items-center justify-center gap-2 rounded-xl bg-lime-300 py-3 text-sm font-bold text-zinc-950 disabled:opacity-50" data-testid="button-create-config">{busy === 'config' ? <LoaderCircle size={15} className="animate-spin" /> : <ShieldCheck size={15} />} Crear config y firmar</button>
            </div>
          </details>
        </div>
      )}

      {d.enabled && (
        <div className="space-y-2 rounded-xl border border-lime-300/20 bg-lime-300/5 p-3">
          <p className="text-[10px] font-bold uppercase tracking-wider text-lime-300">Comisiones del partner por cobrar</p>
          <p className="font-mono text-xl font-black text-zinc-50" data-testid="admin-claimable">{sol(d.claimableTradingSol + d.claimableCreationSol)}</p>
          <p className="text-[10px] text-zinc-500">Trading {sol(d.claimableTradingSol)} · tarifas de creación {sol(d.claimableCreationSol)} ({d.creationUnclaimed} pools)</p>
          {d.autoClaim
            ? <p className="text-[11px] text-lime-200">El cron las cobra solo y las envía a la tesorería. Este botón es opcional.</p>
            : <p className="text-[11px] leading-relaxed text-amber-200">La cobradora es la tesorería: CLEOPAD no tiene su clave, así que firmas tú. {canSignClaim ? 'Tu wallet conectada es la cobradora.' : `Conecta la wallet ${short(d.feeClaimer ?? '')} en Privy para poder firmar.`}</p>}
          <button onClick={() => void claim()} disabled={busy !== null || (!d.autoClaim && !canSignClaim)} className="flex w-full items-center justify-center gap-2 rounded-xl bg-lime-300 py-3 text-sm font-bold text-zinc-950 disabled:opacity-40" data-testid="button-claim-fees">{busy === 'claim' ? <LoaderCircle size={15} className="animate-spin" /> : <Coins size={15} />} Cobrar comisiones</button>
          <p className="flex items-center gap-1.5 text-[10px] text-zinc-600"><Wallet size={11} /> Tesorería: {short(d.treasury ?? '—')} · Graduación automática: {d.autoMigrate ? 'sí (respaldo del cron)' : 'la hace Meteora'}</p>
        </div>
      )}
    </div>
  );
}
