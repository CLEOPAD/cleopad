// Worker programado de CLEOPAD (Cron Trigger cada 15 min): todo lo que antes era manual o "al abrir la app".
//   1. Pago automático de referidos desde la wallet caliente (ledger idempotente, topes, reserva).
//   2. Alertas de precio de todos los usuarios → notificaciones en la app.
//   3. Lanzamientos DBC: sincroniza curvas, avisa a creadores, cobra comisiones del partner (si la cobradora es la wallet de pagos) y respalda la graduación.
//   4. Mantenimiento: precio al publicar de calls que no lo guardaron, limpieza de notificaciones/alertas viejas.
// Cada tarea es independiente: si una falla, las demás siguen, y el resultado queda en la tabla cron_runs (lo ve el admin).
import type { Env } from '../../functions/_lib/env';
import { Supabase } from '../../functions/_lib/supabase';
import { evaluateAlerts } from '../../functions/_lib/alerts';
import { runPayouts } from '../../functions/_lib/payout-run';
import { usdPrices } from '../../functions/_lib/jupiter';
import { dispatchPush } from '../../functions/_lib/push';
import { runDbc } from '../../functions/_lib/dbc-run';

/** Cron rápido (cada 5 min): alertas de precio + Web Push. El lento (cada 15 min) hace todo. */
const FAST_CRON = '*/5 * * * *';

const enc = encodeURIComponent;

async function record(db: Supabase, task: string, ok: boolean, summary: unknown) {
  await db.rest('cron_runs', { method: 'POST', prefer: 'resolution=merge-duplicates,return=minimal', body: { task, last_run_at: new Date().toISOString(), ok, summary } }).catch((e) => console.error('cron_runs', e instanceof Error ? e.message : e));
}

async function maintenance(env: Env, db: Supabase) {
  const out = { backfilled: 0 };
  const recent = await db.rest<{ id: number; token_address: string }[]>(`calls?select=id,token_address&price_at_call=is.null&token_address=not.is.null&created_at=gte.${enc(new Date(Date.now() - 20 * 60_000).toISOString())}&limit=50`);
  if (recent.length) {
    const prices = await usdPrices(env, [...new Set(recent.map((c) => c.token_address))]).catch(() => new Map<string, number>());
    for (const c of recent) {
      const p = prices.get(c.token_address);
      if (p) { await db.rest(`calls?id=eq.${c.id}&price_at_call=is.null`, { method: 'PATCH', prefer: 'return=minimal', body: { price_at_call: p } }); out.backfilled++; }
    }
  }
  await db.rest(`notifications?created_at=lt.${enc(new Date(Date.now() - 60 * 864e5).toISOString())}`, { method: 'DELETE', prefer: 'return=minimal' });
  await db.rest(`price_alerts?active=eq.false&triggered_at=lt.${enc(new Date(Date.now() - 30 * 864e5).toISOString())}`, { method: 'DELETE', prefer: 'return=minimal' });
  return out;
}

export async function runAll(env: Env, cron?: string) {
  const db = new Supabase(env);
  const results: Record<string, unknown> = {};
  const all: [string, () => Promise<unknown>][] = [
    ['alerts', async () => ({ fired: await evaluateAlerts(env, db) })],
    ['payouts', () => runPayouts(env, db)],
    ['dbc', () => runDbc(env, db)],
    ['push', () => dispatchPush(env, db)],
    ['maintenance', () => maintenance(env, db)],
  ];
  const tasks = cron === FAST_CRON ? all.filter(([name]) => name === 'alerts' || name === 'push' || name === 'dbc') : all;
  for (const [name, fn] of tasks) {
    try { const r = await fn(); results[name] = r; await record(db, name, true, r); }
    catch (e) { const message = e instanceof Error ? e.message : String(e); console.error(`cron ${name} failed:`, message); results[name] = { error: message }; await record(db, name, false, { error: message.slice(0, 300) }); }
  }
  return results;
}

export default {
  async scheduled(event: ScheduledController, env: Env, ctx: ExecutionContext) {
    ctx.waitUntil(runAll(env, event.cron));
  },
  async fetch() {
    return new Response('cleopad-cron: solo se ejecuta por Cron Trigger.', { status: 404 });
  },
};
