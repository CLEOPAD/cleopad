// Evaluación de alertas de precio → notificaciones. La usan la API (al abrir notificaciones) y el cron (en segundo plano).
import type { Env } from './env';
import type { Supabase } from './supabase';
import { usdPrices } from './jupiter';

const enc = encodeURIComponent;
export type AlertRow = { id: number; user_id: string; mint: string; symbol: string | null; direction: 'above' | 'below'; target_usd: number | string; active: boolean; triggered_at: string | null; created_at: string };

/** Lee todas las filas de una consulta paginando (PostgREST/Supabase limita a 1000 filas por petición). */
export async function fetchAll<T>(db: Supabase, path: string, pageSize = 1000, maxRows = 50_000): Promise<T[]> {
  const out: T[] = [];
  for (let offset = 0; offset < maxRows; offset += pageSize) {
    const page = await db.rest<T[]>(`${path}${path.includes('?') ? '&' : '?'}limit=${pageSize}&offset=${offset}`);
    out.push(...page);
    if (page.length < pageSize) break;
  }
  return out;
}

/** Dispara las alertas cuyo precio ya se cumplió. Con `userId` solo las de ese usuario; sin él, todas (cron). Devuelve cuántas disparó. */
export async function evaluateAlerts(env: Env, db: Supabase, userId?: string): Promise<number> {
  const filter = userId ? `&user_id=eq.${enc(userId)}` : '';
  const alerts = await fetchAll<AlertRow>(db, `price_alerts?select=*&active=eq.true${filter}&order=id.asc`);
  if (!alerts.length) return 0;
  const prices = await usdPrices(env, [...new Set(alerts.map((a) => a.mint))]).catch(() => new Map<string, number>());
  let fired = 0;
  for (const a of alerts) {
    const p = prices.get(a.mint);
    if (p === undefined) continue;
    const target = Number(a.target_usd);
    if ((a.direction === 'above' && p >= target) || (a.direction === 'below' && p <= target)) {
      const fmt = (v: number) => `$${v.toLocaleString('en-US', { maximumSignificantDigits: 6 })}`;
      // Solo quien desactiva la alerta crea la notificación (evita duplicados con ejecuciones simultáneas).
      const done = await db.rest<unknown[]>(`price_alerts?id=eq.${a.id}&active=eq.true`, { method: 'PATCH', prefer: 'return=representation', body: { active: false, triggered_at: new Date().toISOString() } });
      if (done.length) {
        await db.rest('notifications', { method: 'POST', prefer: 'return=minimal', body: { user_id: a.user_id, kind: 'alert', title: `$${a.symbol ?? a.mint.slice(0, 4)} ${a.direction === 'above' ? 'superó' : 'bajó de'} ${fmt(target)}`, body: `Precio actual: ${fmt(p)}`, mint: a.mint } });
        fired++;
      }
    }
  }
  return fired;
}
