// Registro del service worker (solo en producción real, no en la vista previa de capturas) y quitar la pantalla de arranque.
export function registerServiceWorker() {
  if (!import.meta.env.PROD || import.meta.env.VITE_MOCK === '1' || !('serviceWorker' in navigator)) return;
  window.addEventListener('load', () => { void navigator.serviceWorker.register('/sw.js').catch(() => undefined); });
}

/** Quita el splash tras el primer pintado (mínimo 450 ms para que se vea la marca, sin bloquear la app). */
export function hideSplash() {
  const el = document.getElementById('splash');
  if (!el) return;
  const done = () => { el.classList.add('hide'); setTimeout(() => el.remove(), 450); };
  const start = performance.now();
  const wait = () => setTimeout(done, Math.max(0, 450 - (performance.now() - start)));
  requestAnimationFrame(() => requestAnimationFrame(wait));
}
