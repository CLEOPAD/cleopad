// Permisos del navegador con pantallas claras: notificaciones (Web Push), instalación (PWA), portapapeles/compartir, sonido y vibración.
import { useCallback, useEffect, useState } from 'react';
import { BellRing, Check, ClipboardCopy, Download, Share2, Smartphone, Vibrate, Volume2, X } from 'lucide-react';
import { disableNotifications, enableNotifications, isPushActive, notifStatus, pushSupported, useInstall, type NotifStatus } from '@/lib/push';
import { getPrefs, setPrefs, usePrefs } from '@/lib/prefs';
import { feedback } from '@/lib/feedback';
import { useApp } from '@/lib/app-context';

const DAY = 24 * 3600_000;

export function useNotifPermission() {
  const [status, setStatus] = useState<NotifStatus>(notifStatus());
  const [push, setPush] = useState(false);
  const refresh = useCallback(async () => { setStatus(notifStatus()); setPush(await isPushActive()); }, []);
  useEffect(() => { void refresh(); }, [refresh]);
  const enable = useCallback(async () => { const r = await enableNotifications(); await refresh(); return r; }, [refresh]);
  const disable = useCallback(async () => { await disableNotifications(); await refresh(); }, [refresh]);
  return { status, push, enable, disable, refresh };
}

/** Hoja amable que pide permiso de notificaciones (una vez, tras iniciar sesión). */
export function NotificationPrompt({ onDone }: { onDone: () => void }) {
  const { notify } = useApp();
  const n = useNotifPermission();
  const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true);
    const r = await n.enable();
    setBusy(false);
    setPrefs({ notifPromptAt: Date.now() });
    if (r === 'push') { feedback.success(); notify('Notificaciones activadas'); }
    else if (r === 'local') notify('Activadas mientras la app esté abierta');
    else if (r === 'denied') notify('Puedes activarlas luego en Perfil → Permisos');
    onDone();
  };
  const later = () => { setPrefs({ notifPromptAt: Date.now() }); onDone(); };
  return (
    <div className="fixed inset-0 z-[70] flex items-end justify-center bg-black/70 backdrop-blur-sm" role="dialog" aria-modal="true" data-testid="notif-prompt">
      <div className="w-full max-w-[480px] rounded-t-3xl border border-lime-300/25 bg-zinc-950 p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-[0_-12px_60px_rgba(190,242,100,.12)]">
        <div className="mx-auto mb-4 h-1 w-10 rounded-full bg-zinc-800" />
        <div className="flex items-center gap-3"><span className="grid size-12 place-items-center rounded-2xl bg-lime-300 text-zinc-950"><BellRing size={22} strokeWidth={2.5} /></span><div><p className="text-[10px] font-bold uppercase tracking-[0.18em] text-lime-300">No te pierdas nada</p><h2 className="text-xl font-black tracking-tight text-zinc-100">¿Activamos los avisos?</h2></div></div>
        <ul className="mt-4 space-y-2 text-sm text-zinc-300">
          {['Tus alertas de precio, aunque la app esté cerrada', 'Nuevas calls de los traders que sigues', 'Cuando recibes un pago de tus referidos'].map((t) => <li key={t} className="flex items-start gap-2"><Check size={16} className="mt-0.5 shrink-0 text-lime-300" />{t}</li>)}
        </ul>
        <p className="mt-3 text-[11px] leading-relaxed text-zinc-500">Solo avisos útiles, sin spam. Puedes desactivarlos cuando quieras en Perfil → Permisos.</p>
        <button onClick={() => void go()} disabled={busy} className="mt-4 w-full rounded-2xl bg-lime-300 py-3.5 text-sm font-black text-zinc-950 disabled:opacity-60" data-testid="button-notif-enable">{busy ? 'Activando…' : 'Activar notificaciones'}</button>
        <button onClick={later} className="mt-2 w-full py-2.5 text-xs font-semibold text-zinc-500" data-testid="button-notif-later">Ahora no</button>
      </div>
    </div>
  );
}

/** ¿Hay que mostrar la hoja de notificaciones? (permiso sin decidir, no preguntado en los últimos 14 días) */
export const shouldAskNotifications = () => notifStatus() === 'default' && Date.now() - getPrefs().notifPromptAt > 14 * DAY;

/** Banner pequeño para instalar la app (Android/desktop: prompt nativo; iOS: instrucciones). */
export function InstallBanner() {
  const { canInstall, ios, install } = useInstall();
  const prefs = usePrefs();
  const [hide, setHide] = useState(false);
  if (hide || Date.now() - prefs.installDismissedAt < 7 * DAY || (!canInstall && !ios)) return null;
  const close = () => { setPrefs({ installDismissedAt: Date.now() }); setHide(true); };
  return (
    <div className="mb-3 flex items-center gap-3 rounded-2xl border border-lime-300/25 bg-lime-300/10 p-3" data-testid="install-banner">
      <img src="/icon-192.png" alt="" width={40} height={40} className="size-10 rounded-xl" />
      <div className="min-w-0 flex-1"><p className="text-sm font-bold text-zinc-100">Instala CLEOPAD</p><p className="text-[11px] leading-snug text-zinc-400">{ios ? 'Toca Compartir y luego “Añadir a pantalla de inicio”.' : 'Acceso directo, pantalla completa y avisos.'}</p></div>
      {!ios && <button onClick={() => void install().then((ok) => ok && feedback.success())} className="rounded-full bg-lime-300 px-3.5 py-2 text-xs font-black text-zinc-950" data-testid="button-install">Instalar</button>}
      <button onClick={close} aria-label="Cerrar" className="text-zinc-500"><X size={16} /></button>
    </div>
  );
}

const Row = ({ icon: Icon, title, hint, children }: { icon: typeof BellRing; title: string; hint: string; children: React.ReactNode }) => (
  <div className="flex items-center gap-3 py-2.5"><span className="grid size-9 shrink-0 place-items-center rounded-xl bg-zinc-800 text-lime-300"><Icon size={17} /></span><div className="min-w-0 flex-1"><p className="text-sm font-semibold text-zinc-100">{title}</p><p className="text-[11px] leading-snug text-zinc-500">{hint}</p></div>{children}</div>
);
const Toggle = ({ on, onChange, label, testid }: { on: boolean; onChange: (v: boolean) => void; label: string; testid: string }) => (
  <button role="switch" aria-checked={on} aria-label={label} onClick={() => onChange(!on)} data-testid={testid} className={`relative h-7 w-12 shrink-0 rounded-full transition ${on ? 'bg-lime-300' : 'bg-zinc-700'}`}><span className={`absolute top-0.5 size-6 rounded-full bg-zinc-950 transition-all ${on ? 'left-[22px]' : 'left-0.5'}`} /></button>
);
const Pill = ({ ok, text }: { ok: boolean; text: string }) => <span className={`rounded-full px-2.5 py-1 text-[10px] font-bold ${ok ? 'bg-lime-300/15 text-lime-300' : 'bg-zinc-800 text-zinc-500'}`}>{text}</span>;

/** Perfil → Permisos: estado y control de cada permiso. */
export function PermissionsCard() {
  const { notify, authenticated } = useApp();
  const prefs = usePrefs();
  const n = useNotifPermission();
  const { canInstall, installed, ios, install } = useInstall();
  const [clip, setClip] = useState<PermissionState | 'n/a'>('n/a');
  useEffect(() => { (navigator.permissions?.query({ name: 'clipboard-write' as PermissionName }) ?? Promise.reject()).then((r) => setClip(r.state)).catch(() => setClip('n/a')); }, []);
  const canShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';
  const notifOn = n.status === 'granted';
  return (
    <div className="rounded-2xl border border-zinc-800 bg-zinc-900/70 p-4" data-testid="card-permisos">
      <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-lime-300">Permisos y ajustes</p>
      <div className="mt-1 divide-y divide-zinc-800/80">
        <Row icon={BellRing} title="Notificaciones" hint={n.status === 'unsupported' ? 'Tu navegador no las admite.' : n.status === 'denied' ? 'Bloqueadas: actívalas en los ajustes del navegador.' : notifOn ? (n.push ? 'Push activo: llegan con la app cerrada.' : 'Activas con la app abierta.') : 'Alertas de precio, calls y pagos.'}>
          {n.status === 'unsupported' || n.status === 'denied' ? <Pill ok={false} text={n.status === 'denied' ? 'Bloqueadas' : 'No disponible'} /> :
            authenticated ? <Toggle on={notifOn && n.push || notifOn} label="Notificaciones" testid="toggle-notifs" onChange={async (v) => { if (v) { const r = await n.enable(); notify(r === 'push' ? 'Notificaciones activadas' : r === 'local' ? 'Activadas con la app abierta' : 'Permiso no concedido'); } else { await n.disable(); notify('Notificaciones push desactivadas en este dispositivo'); } }} /> : <Pill ok={false} text="Inicia sesión" />}
        </Row>
        <Row icon={Smartphone} title="Instalar la app" hint={installed ? 'Ya la tienes instalada.' : ios ? 'Compartir → Añadir a pantalla de inicio.' : canInstall ? 'Pantalla completa y acceso directo.' : 'Usa el menú del navegador → Instalar.'}>
          {installed ? <Pill ok text="Instalada" /> : canInstall ? <button onClick={() => void install()} className="flex items-center gap-1 rounded-full bg-lime-300 px-3 py-1.5 text-[11px] font-black text-zinc-950" data-testid="button-install-profile"><Download size={12} /> Instalar</button> : <Pill ok={false} text={ios ? 'Manual' : 'No disponible'} />}
        </Row>
        <Row icon={ClipboardCopy} title="Portapapeles" hint="Copiar tu enlace de referido, direcciones y la tarjeta de PnL."><Pill ok={clip !== 'denied'} text={clip === 'denied' ? 'Bloqueado' : 'Listo'} /></Row>
        <Row icon={Share2} title="Compartir" hint={canShare ? 'Hoja nativa de compartir para tus tarjetas de PnL.' : 'Sin hoja nativa: se copia la imagen o se descarga.'}><Pill ok text={canShare ? 'Nativo' : 'Copiar'} /></Row>
        <Row icon={Volume2} title="Sonido en operaciones" hint="Un tono corto al confirmar o fallar."><Toggle on={prefs.sound} label="Sonido" testid="toggle-sound" onChange={(v) => { setPrefs({ sound: v }); if (v) feedback.success(); }} /></Row>
        <Row icon={Vibrate} title="Vibración" hint="Respuesta háptica (solo Android)."><Toggle on={prefs.haptics} label="Vibración" testid="toggle-haptics" onChange={(v) => { setPrefs({ haptics: v }); if (v) feedback.success(); }} /></Row>
      </div>
      {pushSupported() ? null : <p className="mt-2 text-[10px] text-zinc-600">Este navegador no admite notificaciones push.</p>}
    </div>
  );
}
