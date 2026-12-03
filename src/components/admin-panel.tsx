import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowUpRight, Check, Coins, Crown, LoaderCircle, ShieldCheck, ShieldOff, UserPlus, Users, Wallet, X } from 'lucide-react';
import { adminAddStaff, adminRemoveStaff } from '@/lib/api-v3';
import { LaunchAdmin } from '@/components/admin-launch';
import {
  adminResolveRequest,
  adminSetTokenVerified,
  adminSetUserVerified,
  getAdminOverviewQueryKey,
  useAdminOverview,
  type VerificationRequest,
} from '@/lib/api';
import { useApp } from '@/lib/app-context';
import { VerifiedBadge } from '@/components/verified';
import { TokenLogo } from '@/components/coin';

type Tab = 'solicitudes' | 'verificados' | 'pagos' | 'lanzamientos' | 'equipo';
const short = (v: string, a = 6, b = 5) => (v.length > a + b + 2 ? `${v.slice(0, a)}…${v.slice(-b)}` : v);
const when = (iso: string) => new Date(iso).toLocaleString('es-ES', { dateStyle: 'short', timeStyle: 'short' });
const KIND_LABEL: Record<string, string> = { verification: 'Verificación', launch: 'Envío de borrador', boost: 'Boost de call' };
const sol = (n: number) => `${Number(n.toFixed(4))} SOL`;

export function AdminPanel() {
  const { notify } = useApp();
  const queryClient = useQueryClient();
  const overview = useAdminOverview(true);
  const [tab, setTab] = useState<Tab>('solicitudes');
  const [mint, setMint] = useState('');
  const [account, setAccount] = useState('');
  const [modQuery, setModQuery] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const data = overview.data;
  const canFinance = data?.permissions?.includes('finance') ?? true; // mientras carga, no oculta nada
  const canRoles = data?.permissions?.includes('roles') ?? false;
  const isMod = data?.role === 'moderator';

  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: getAdminOverviewQueryKey() });
    await queryClient.invalidateQueries({ queryKey: ['verified'] });
  };
  const run = async (key: string, fn: () => Promise<unknown>, ok: string) => {
    setBusy(key);
    try {
      await fn();
      await refresh();
      notify(ok);
    } catch (e) {
      notify(e instanceof Error ? e.message : 'No se pudo completar la acción');
    } finally {
      setBusy(null);
    }
  };

  const tabs: { id: Tab; label: string; count?: number }[] = [
    { id: 'solicitudes', label: 'Solicitudes', count: data?.pending.length },
    { id: 'verificados', label: 'Verificados' },
    ...(canFinance ? [{ id: 'pagos' as Tab, label: 'Pagos' }, { id: 'lanzamientos' as Tab, label: 'Lanzamientos' }] : []),
    ...(canRoles ? [{ id: 'equipo' as Tab, label: 'Equipo', count: data?.staff?.length }] : []),
  ];

  return (
    <section className="overflow-hidden rounded-3xl border border-amber-300/40 bg-gradient-to-b from-amber-300/10 via-zinc-900/80 to-zinc-900/80 shadow-[0_0_30px_rgba(251,191,36,.08)]" data-testid="panel-admin">
      <div className="flex items-center gap-3 border-b border-amber-300/20 px-4 py-4">
        <span className="grid size-10 place-items-center rounded-xl bg-amber-300 text-zinc-950"><Crown size={19} strokeWidth={2.6} /></span>
        <div><p className="text-[10px] font-black uppercase tracking-[0.18em] text-amber-300">{isMod ? 'Equipo CLEOPAD' : 'Solo para ti'}</p><h2 className="text-lg font-black tracking-tight text-zinc-100">{isMod ? 'Panel de moderación' : 'Panel de administrador'}</h2></div>
      </div>

      {canFinance && <>
      <div className="grid grid-cols-2 gap-2 px-4 pt-4">
        <div className="rounded-xl border border-amber-300/20 bg-zinc-950/60 p-3"><p className="text-[9px] uppercase tracking-wider text-zinc-500">Recaudado</p><p className="mt-1 font-mono text-lg font-bold text-amber-200" data-testid="text-admin-total">{data ? sol(data.totals.sol) : '…'}</p></div>
        <div className="rounded-xl border border-zinc-800 bg-zinc-950/60 p-3"><p className="text-[9px] uppercase tracking-wider text-zinc-500">Pagos recibidos</p><p className="mt-1 font-mono text-lg font-bold text-zinc-100">{data ? data.totals.count : '…'}</p></div>
      </div>
      </>}

      <div className="mt-4 flex flex-wrap gap-1.5 px-4">
        {tabs.map((t) => (
          <button key={t.id} onClick={() => setTab(t.id)} className={`flex items-center gap-1.5 rounded-full px-3 py-2 text-xs font-bold ${tab === t.id ? 'bg-amber-300 text-zinc-950' : 'border border-zinc-800 text-zinc-400'}`} data-testid={`admin-tab-${t.id}`}>
            {t.label}{t.count ? <span className={`rounded-full px-1.5 text-[10px] ${tab === t.id ? 'bg-zinc-950/20' : 'bg-amber-300/20 text-amber-200'}`}>{t.count}</span> : null}
          </button>
        ))}
      </div>

      <div className="space-y-3 p-4">
        {overview.isLoading && <p className="flex items-center gap-2 py-3 text-xs text-zinc-500"><LoaderCircle size={14} className="animate-spin" /> Cargando…</p>}
        {overview.error && <p className="rounded-xl border border-red-400/20 bg-red-400/5 p-3 text-xs text-red-200" role="alert">{overview.error.message}</p>}

        {data && tab === 'solicitudes' && (
          data.pending.length === 0 ? <p className="rounded-xl border border-zinc-800 bg-zinc-950/50 p-4 text-center text-xs text-zinc-500">No hay solicitudes pendientes.</p> :
          data.pending.map((r: VerificationRequest) => (
            <article key={r.id} className="rounded-2xl border border-zinc-800 bg-zinc-950/70 p-3.5" data-testid={`request-${r.id}`}>
              <div className="flex items-center justify-between gap-2">
                <span className={`rounded-full px-2 py-0.5 text-[9px] font-black uppercase tracking-wider ${r.kind === 'token' ? 'bg-lime-300/15 text-lime-300' : 'bg-sky-300/15 text-sky-200'}`}>{r.kind === 'token' ? 'Token' : 'Cuenta'}</span>
                <span className="text-[10px] text-zinc-600">{when(r.createdAt)}</span>
              </div>
              <div className="mt-2 flex items-center gap-2.5">{r.kind === 'token' && r.mint && <TokenLogo mint={r.mint} symbol={r.mint.slice(0, 2)} size={34} verified={false} />}<p className="min-w-0 break-all font-mono text-[11px] text-zinc-200">{r.kind === 'token' && r.mint ? r.mint : short(r.userId, 14, 8)}</p></div>
              <p className="mt-1 text-[10px] text-zinc-600">Solicitante: {short(r.userId, 14, 8)}{r.wallet ? ` · ${short(r.wallet)}` : ''}</p>
              {r.note && <p className="mt-2 rounded-lg bg-zinc-900 p-2 text-xs leading-relaxed text-zinc-400">{r.note}</p>}
              <div className="mt-3 grid grid-cols-2 gap-2">
                <button disabled={busy !== null} onClick={() => void run(`a${r.id}`, () => adminResolveRequest(r.id, 'approve'), 'Solicitud aprobada')} className="flex items-center justify-center gap-1.5 rounded-xl bg-lime-300 py-2.5 text-xs font-bold text-zinc-950 disabled:opacity-50" data-testid={`button-approve-${r.id}`}>{busy === `a${r.id}` ? <LoaderCircle size={13} className="animate-spin" /> : <Check size={14} />} Aprobar</button>
                <button disabled={busy !== null} onClick={() => void run(`r${r.id}`, () => adminResolveRequest(r.id, 'reject', 'No cumple los requisitos'), 'Solicitud rechazada')} className="flex items-center justify-center gap-1.5 rounded-xl border border-red-300/30 py-2.5 text-xs font-bold text-red-200 disabled:opacity-50" data-testid={`button-reject-${r.id}`}>{busy === `r${r.id}` ? <LoaderCircle size={13} className="animate-spin" /> : <X size={14} />} Rechazar</button>
              </div>
            </article>
          ))
        )}

        {tab === 'lanzamientos' && canFinance && <LaunchAdmin />}

        {data && tab === 'verificados' && (<>
          <form onSubmit={(e) => { e.preventDefault(); void run('tok', () => adminSetTokenVerified(mint.trim(), true), 'Token verificado').then(() => setMint('')); }} className="space-y-2 rounded-2xl border border-zinc-800 bg-zinc-950/70 p-3.5">
            <p className="text-xs font-bold text-zinc-200">Verificar un token por mint</p>
            <input value={mint} onChange={(e) => setMint(e.target.value)} placeholder="Dirección (mint) del token" className="w-full rounded-xl border border-zinc-800 bg-zinc-900 px-3 py-2.5 font-mono text-xs text-zinc-100 outline-none placeholder:text-zinc-600 focus:border-amber-300" data-testid="input-admin-mint" />
            <div className="grid grid-cols-2 gap-2">
              <button type="submit" disabled={busy !== null || !mint.trim()} className="flex items-center justify-center gap-1.5 rounded-xl bg-amber-300 py-2.5 text-xs font-bold text-zinc-950 disabled:opacity-50" data-testid="button-admin-verify-token"><ShieldCheck size={14} /> Verificar</button>
              <button type="button" disabled={busy !== null || !mint.trim()} onClick={() => void run('untok', () => adminSetTokenVerified(mint.trim(), false), 'Verificación quitada').then(() => setMint(''))} className="flex items-center justify-center gap-1.5 rounded-xl border border-zinc-700 py-2.5 text-xs font-bold text-zinc-300 disabled:opacity-50"><ShieldOff size={14} /> Quitar</button>
            </div>
          </form>
          <form onSubmit={(e) => { e.preventDefault(); void run('usr', () => adminSetUserVerified(account.trim(), true), 'Cuenta verificada').then(() => setAccount('')); }} className="space-y-2 rounded-2xl border border-zinc-800 bg-zinc-950/70 p-3.5">
            <p className="text-xs font-bold text-zinc-200">Verificar una cuenta</p>
            <input value={account} onChange={(e) => setAccount(e.target.value)} placeholder="Usuario, wallet o did:privy:…" className="w-full rounded-xl border border-zinc-800 bg-zinc-900 px-3 py-2.5 text-xs text-zinc-100 outline-none placeholder:text-zinc-600 focus:border-amber-300" data-testid="input-admin-account" />
            <div className="grid grid-cols-2 gap-2">
              <button type="submit" disabled={busy !== null || !account.trim()} className="flex items-center justify-center gap-1.5 rounded-xl bg-amber-300 py-2.5 text-xs font-bold text-zinc-950 disabled:opacity-50"><ShieldCheck size={14} /> Verificar</button>
              <button type="button" disabled={busy !== null || !account.trim()} onClick={() => void run('unusr', () => adminSetUserVerified(account.trim(), false), 'Verificación quitada').then(() => setAccount(''))} className="flex items-center justify-center gap-1.5 rounded-xl border border-zinc-700 py-2.5 text-xs font-bold text-zinc-300 disabled:opacity-50"><ShieldOff size={14} /> Quitar</button>
            </div>
          </form>
          <p className="pt-1 text-[10px] font-bold uppercase tracking-[0.16em] text-zinc-600">Tokens verificados ({data.verifiedTokens.length})</p>
          {data.verifiedTokens.map((t) => <div key={t.mint} className="flex items-center justify-between gap-2 rounded-xl border border-zinc-800 bg-zinc-950/60 px-3 py-2.5"><span className="flex min-w-0 items-center gap-2 font-mono text-[11px] text-zinc-300"><TokenLogo mint={t.mint} symbol={t.mint.slice(0, 2)} size={28} verified />{short(t.mint, 8, 6)}</span><button onClick={() => void run(`rm${t.mint}`, () => adminSetTokenVerified(t.mint, false), 'Verificación quitada')} className="text-[10px] font-bold text-red-300">Quitar</button></div>)}
          <p className="pt-1 text-[10px] font-bold uppercase tracking-[0.16em] text-zinc-600">Cuentas verificadas ({data.verifiedUsers.length})</p>
          {data.verifiedUsers.map((u) => <div key={u.userId} className="flex items-center justify-between gap-2 rounded-xl border border-zinc-800 bg-zinc-950/60 px-3 py-2.5"><span className="flex min-w-0 items-center gap-1.5 text-xs text-zinc-300"><VerifiedBadge size={13} /><span className="truncate">{u.username || short(u.userId, 12, 6)}</span></span><button onClick={() => void run(`rmu${u.userId}`, () => adminSetUserVerified(u.userId, false), 'Verificación quitada')} className="text-[10px] font-bold text-red-300">Quitar</button></div>)}
        </>)}

        {data && tab === 'equipo' && canRoles && (<>
          <form onSubmit={(e) => { e.preventDefault(); void run('mod', () => adminAddStaff(modQuery.trim()), 'Moderador añadido').then(() => setModQuery('')); }} className="space-y-2 rounded-2xl border border-zinc-800 bg-zinc-950/70 p-3.5" data-testid="form-add-mod">
            <p className="flex items-center gap-1.5 text-xs font-bold text-zinc-200"><UserPlus size={14} className="text-fuchsia-300" /> Dar rol de moderador</p>
            <p className="text-[11px] leading-relaxed text-zinc-500">Un moderador puede verificar tokens y cuentas y resolver solicitudes. No ve pagos, finanzas ni puede dar roles.</p>
            <input value={modQuery} onChange={(e) => setModQuery(e.target.value)} placeholder="Usuario, wallet o did:privy:…" className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2.5 text-xs text-zinc-100 outline-none focus:border-fuchsia-300" data-testid="input-mod-query" />
            <button disabled={busy !== null || !modQuery.trim()} className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-fuchsia-300 py-2.5 text-xs font-black text-zinc-950 disabled:opacity-50" data-testid="button-add-mod">{busy === 'mod' ? <LoaderCircle size={14} className="animate-spin" /> : <UserPlus size={14} />} Añadir moderador</button>
          </form>
          {(data.staff ?? []).length === 0 ? <p className="rounded-xl border border-zinc-800 bg-zinc-950/50 p-4 text-center text-xs text-zinc-500">Aún no tienes moderadores.</p> : (data.staff ?? []).map((m) => (
            <div key={m.userId} className="flex items-center justify-between gap-2 rounded-xl border border-zinc-800 bg-zinc-950/70 p-3" data-testid={`mod-${m.userId}`}>
              <div className="min-w-0"><p className="flex items-center gap-1.5 truncate font-mono text-[11px] text-zinc-200"><Users size={12} className="text-fuchsia-300" /> {short(m.userId, 14, 8)}</p><p className="text-[10px] text-zinc-600">Moderador · desde {when(m.createdAt)}</p></div>
              <button disabled={busy !== null} onClick={() => void run(`rm${m.userId}`, () => adminRemoveStaff(m.userId), 'Rol quitado')} className="rounded-lg border border-red-300/30 px-2.5 py-1.5 text-[11px] font-bold text-red-200 disabled:opacity-50">Quitar</button>
            </div>
          ))}
        </>)}

        {data && tab === 'pagos' && (<>
          <div className="rounded-2xl border border-amber-300/20 bg-zinc-950/70 p-3.5" data-testid="admin-fee-totals">
            <p className="flex items-center gap-2 text-xs font-bold text-amber-200"><Coins size={14} /> Total recaudado: {sol(data.totals.sol)}</p>
            <div className="mt-2 grid grid-cols-3 gap-2 text-center">
              {(['verification', 'launch', 'boost'] as const).map((k) => <div key={k} className="rounded-lg bg-zinc-900 p-2"><p className="text-[8px] uppercase tracking-wider text-zinc-500">{KIND_LABEL[k]}</p><p className="mt-1 font-mono text-[11px] text-zinc-200">{sol((data.totals.byKind[k]?.lamports ?? 0) / 1e9)}</p><p className="text-[9px] text-zinc-600">{data.totals.byKind[k]?.count ?? 0} pagos</p></div>)}
            </div>
          </div>
          <div className="rounded-2xl border border-lime-300/20 bg-zinc-950/70 p-3.5" data-testid="admin-swap-fees">
            <p className="flex items-center gap-2 text-xs font-bold text-lime-200"><Coins size={14} /> Comisiones de trading: {sol(data.swapFees?.sol ?? 0)} <span className="font-normal text-zinc-500">· {data.swapFees?.count ?? 0} swaps</span></p>
          </div>
          {data.payouts && (
            <div className="rounded-2xl border border-cyan-300/20 bg-zinc-950/70 p-3.5" data-testid="admin-payouts">
              <p className="flex items-center gap-2 text-xs font-bold text-cyan-200"><Wallet size={14} /> Pagos automáticos de referidos</p>
              {data.payouts.wallet ? <div className="mt-2 rounded-xl bg-zinc-900 p-2.5">
                <p className="text-[9px] uppercase tracking-wider text-zinc-500">Wallet de pagos · se llena sola con las comisiones de referidos</p>
                <p className="mt-1 break-all font-mono text-[10px] text-zinc-300" data-testid="payout-address">{data.payouts.wallet.address}</p>
                <p className={`mt-1 font-mono text-sm font-bold ${(data.payouts.wallet.balanceSol ?? 0) < data.payouts.config.reserveSol * 3 ? 'text-red-300' : 'text-lime-300'}`} data-testid="payout-balance">{data.payouts.wallet.balanceSol === null ? 'Saldo no disponible' : `Saldo: ${sol(data.payouts.wallet.balanceSol)}`}</p>
              </div> : <p className="mt-2 text-[11px] text-amber-200">Wallet de pagos no configurada (PAYOUT_WALLET_ADDRESS).</p>}
              <p className="mt-2 text-[10px] text-zinc-500">Mínimo {sol(data.payouts.config.minSol)} · tope {sol(data.payouts.config.maxPerRunSol)} por ejecución · {sol(data.payouts.config.maxPerDaySol)} por día · reserva {sol(data.payouts.config.reserveSol)} · cada 15 min · pagado en total {sol(data.payouts.paidSol)}</p>
              {data.payouts.cron.length > 0 && <p className="mt-1 flex flex-wrap gap-x-3 text-[10px] text-zinc-500">{data.payouts.cron.map((c) => <span key={c.task} className={c.ok ? '' : 'text-red-300'}>{c.ok ? '●' : '○'} {c.task}: {when(c.lastRunAt)}</span>)}</p>}
              {(data.referralOwed?.length ?? 0) > 0 && <div className="mt-2 space-y-1"><p className="text-[9px] uppercase tracking-wider text-zinc-500">Pendiente a referidores (se paga solo)</p>{data.referralOwed!.slice(0, 6).map((r) => <p key={r.userId} className="flex justify-between font-mono text-[10px] text-zinc-300"><span className="truncate">{short(r.userId)}</span><span className="text-amber-200">{sol(r.sol)}</span></p>)}</div>}
              <p className="mt-3 text-[9px] uppercase tracking-wider text-zinc-500">Historial de pagos</p>
              {data.payouts.history.length === 0 ? <p className="mt-1 text-[11px] text-zinc-600">Aún no se ha pagado a nadie.</p> : <div className="mt-1 space-y-1.5" data-testid="payout-history">{data.payouts.history.slice(0, 8).map((h) => (
                <div key={h.id} className="flex items-center justify-between gap-2 rounded-lg bg-zinc-900 px-2.5 py-2">
                  <div className="min-w-0"><p className="font-mono text-[11px] text-zinc-200">{sol(h.sol)} <span className={`ml-1 rounded px-1 py-0.5 text-[8px] font-black uppercase ${h.status === 'sent' ? 'bg-lime-300/15 text-lime-300' : h.status === 'pending' ? 'bg-amber-300/15 text-amber-200' : 'bg-red-400/15 text-red-300'}`}>{h.status === 'sent' ? 'enviado' : h.status === 'pending' ? 'en curso' : 'fallido'}</span></p><p className="truncate font-mono text-[9px] text-zinc-600">{short(h.wallet)} · {when(h.createdAt)}</p></div>
                  {h.signature && <a href={`https://solscan.io/tx/${h.signature}`} target="_blank" rel="noreferrer" className="flex shrink-0 items-center gap-1 text-[10px] font-bold text-cyan-300">Tx <ArrowUpRight size={11} /></a>}
                </div>))}</div>}
            </div>
          )}
          {data.payments.length === 0 ? <p className="rounded-xl border border-zinc-800 bg-zinc-950/50 p-4 text-center text-xs text-zinc-500">Aún no hay pagos.</p> : data.payments.map((p) => (
            <div key={p.id} className="flex items-center justify-between gap-3 rounded-xl border border-zinc-800 bg-zinc-950/60 px-3 py-2.5">
              <div className="min-w-0"><p className="text-xs font-bold text-zinc-200">{KIND_LABEL[p.kind] ?? p.kind} <span className="font-mono text-lime-300">+{sol(p.sol)}</span></p><p className="mt-0.5 truncate font-mono text-[10px] text-zinc-600">{short(p.wallet)} · {when(p.createdAt)}</p></div>
              <a href={`https://solscan.io/tx/${p.signature}`} target="_blank" rel="noreferrer" className="flex shrink-0 items-center gap-1 text-[10px] font-bold text-amber-300">Tx <ArrowUpRight size={12} /></a>
            </div>
          ))}
        </>)}
      </div>
    </section>
  );
}
