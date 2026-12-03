// Permisos del navegador: notificaciones (Web Push con VAPID), instalación (PWA), portapapeles y compartir.
import { useCallback, useEffect, useState } from 'react';
import { request } from '@/lib/api';

export type NotifStatus = 'unsupported' | 'default' | 'granted' | 'denied';
export const notifStatus = (): NotifStatus => (typeof Notification === 'undefined' ? 'unsupported' : (Notification.permission as NotifStatus));
export const pushSupported = () => typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && typeof Notification !== 'undefined';

const toKey = (b64u: string) => {
  const pad = b64u.replaceAll('-', '+').replaceAll('_', '/') + '='.repeat((4 - (b64u.length % 4)) % 4);
  return Uint8Array.from(atob(pad), (c) => c.charCodeAt(0));
};
const b64u = (buf: ArrayBuffer | null) => (buf ? btoa(String.fromCharCode(...new Uint8Array(buf))).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '') : '');

/** Pide permiso y suscribe este dispositivo. Devuelve 'push' (Web Push activo), 'local' (solo avisos con la app abierta) o el motivo del fallo. */
export async function enableNotifications(): Promise<'push' | 'local' | 'denied' | 'unsupported'> {
  if (notifStatus() === 'unsupported') return 'unsupported';
  const permission = Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission();
  if (permission !== 'granted') return 'denied';
  if (!pushSupported()) return 'local';
  try {
    const reg = await navigator.serviceWorker.ready;
    const { publicKey } = await request<{ publicKey: string | null }>('/push/config');
    if (!publicKey) return 'local';
    const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: toKey(publicKey) }));
    await request('/push/subscribe', { method: 'POST', body: JSON.stringify({ endpoint: sub.endpoint, keys: { p256dh: b64u(sub.getKey('p256dh')), auth: b64u(sub.getKey('auth')) } }) }, 'required');
    return 'push';
  } catch {
    return 'local';
  }
}

export async function disableNotifications(): Promise<void> {
  try {
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription();
    if (sub) { await request('/push/subscribe', { method: 'DELETE', body: JSON.stringify({ endpoint: sub.endpoint }) }, 'required').catch(() => undefined); await sub.unsubscribe(); }
  } catch { /* nada que quitar */ }
}

export async function isPushActive(): Promise<boolean> {
  try { return pushSupported() && notifStatus() === 'granted' && Boolean(await (await navigator.serviceWorker.ready).pushManager.getSubscription()); } catch { return false; }
}

// ───────── Instalación (PWA) ─────────
type InstallEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }> };
let deferred: InstallEvent | null = null;
const subs = new Set<() => void>();
if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferred = e as InstallEvent; subs.forEach((s) => s()); });
  window.addEventListener('appinstalled', () => { deferred = null; subs.forEach((s) => s()); });
}
export const isStandalone = () => typeof window !== 'undefined' && (window.matchMedia?.('(display-mode: standalone)').matches || (navigator as unknown as { standalone?: boolean }).standalone === true);
export const isIos = () => typeof navigator !== 'undefined' && /iphone|ipad|ipod/i.test(navigator.userAgent);

export function useInstall() {
  const [, force] = useState(0);
  useEffect(() => { const s = () => force((n) => n + 1); subs.add(s); return () => { subs.delete(s); }; }, []);
  const install = useCallback(async () => {
    if (!deferred) return false;
    await deferred.prompt();
    const choice = await deferred.userChoice;
    deferred = null; subs.forEach((s) => s());
    return choice.outcome === 'accepted';
  }, []);
  return { canInstall: deferred !== null && !isStandalone(), installed: isStandalone(), ios: isIos() && !isStandalone(), install };
}

// ───────── Portapapeles y compartir ─────────
export async function copyText(text: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(text); return true; } catch {
    try { const t = document.createElement('textarea'); t.value = text; t.style.position = 'fixed'; t.style.opacity = '0'; document.body.appendChild(t); t.select(); const ok = document.execCommand('copy'); t.remove(); return ok; } catch { return false; }
  }
}
/** Comparte una imagen: hoja nativa de compartir (con archivo) → copiar imagen al portapapeles → descarga. */
export async function shareImage(blob: Blob, filename: string, text: string): Promise<'shared' | 'copied' | 'downloaded' | 'cancelled'> {
  const file = new File([blob], filename, { type: blob.type });
  try {
    if (navigator.canShare?.({ files: [file] })) { await navigator.share({ files: [file], text }); return 'shared'; }
  } catch (e) { if ((e as Error).name === 'AbortError') return 'cancelled'; }
  try {
    if (typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write) { await navigator.clipboard.write([new ClipboardItem({ [blob.type]: blob })]); return 'copied'; }
  } catch { /* sin permiso de portapapeles */ }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = filename; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  return 'downloaded';
}
export async function shareLink(url: string, text: string): Promise<'shared' | 'copied' | 'cancelled' | 'failed'> {
  try { if (navigator.share) { await navigator.share({ url, text }); return 'shared'; } } catch (e) { if ((e as Error).name === 'AbortError') return 'cancelled'; }
  return (await copyText(url)) ? 'copied' : 'failed';
}
