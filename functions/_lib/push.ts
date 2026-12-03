// Envío de Web Push de las notificaciones pendientes (lo ejecuta el cron). Marca cada notificación como enviada.
import type { Env } from './env';
import type { Supabase } from './supabase';
import { sendWebPush, vapidConfigured, type PushSubscriptionRow } from './webpush';

const enc = encodeURIComponent;
const SEND_CAP = 30; // el plan gratis limita las subpeticiones por ejecución

type Pending = { id: number; user_id: string; kind: string; title: string; body: string | null; mint: string | null };

export async function dispatchPush(env: Env, db: Supabase): Promise<{ notifications: number; sent: number; failed: number; removed: number; skipped?: string }> {
  const out = { notifications: 0, sent: 0, failed: 0, removed: 0 };
  if (!vapidConfigured(env)) return { ...out, skipped: 'VAPID no configurado' };
  const since = new Date(Date.now() - 6 * 3600_000).toISOString();
  const pending = await db.rest<Pending[]>(`notifications?select=id,user_id,kind,title,body,mint&pushed_at=is.null&created_at=gte.${enc(since)}&order=id.asc&limit=60`);
  out.notifications = pending.length;
  if (!pending.length) return out;
  const users = [...new Set(pending.map((n) => n.user_id))];
  const subs = await db.rest<(PushSubscriptionRow & { user_id: string; failures: number })[]>(`push_subscriptions?select=endpoint,p256dh,auth,user_id,failures&user_id=in.(${users.map(enc).join(',')})&limit=500`);
  const byUser = new Map<string, typeof subs>();
  for (const s of subs) byUser.set(s.user_id, [...(byUser.get(s.user_id) ?? []), s]);
  const dead = new Set<string>();
  let budget = SEND_CAP;
  const done: number[] = [];
  for (const n of pending) {
    const list = byUser.get(n.user_id) ?? [];
    if (list.length > budget) break; // lo que no cabe queda para la siguiente ejecución
    for (const s of list) {
      budget--;
      const r = await sendWebPush(env, s, { title: n.title, body: n.body ?? '', tag: `${n.kind}-${n.id}`, kind: n.kind, mint: n.mint, url: '/' });
      if (r.ok) { out.sent++; } else if (r.gone) dead.add(s.endpoint); else out.failed++;
    }
    done.push(n.id);
  }
  if (done.length) await db.rest(`notifications?id=in.(${done.join(',')})`, { method: 'PATCH', prefer: 'return=minimal', body: { pushed_at: new Date().toISOString() } });
  for (const endpoint of dead) { await db.rest(`push_subscriptions?endpoint=eq.${enc(endpoint)}`, { method: 'DELETE', prefer: 'return=minimal' }).catch(() => undefined); out.removed++; }
  return out;
}
