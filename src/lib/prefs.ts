// Preferencias locales (solo en este dispositivo): sonido, vibración y banderas de onboarding.
import { useSyncExternalStore } from 'react';

const KEY = 'cleopad:prefs:v1';
export type Prefs = { sound: boolean; haptics: boolean; seenWelcome: boolean; notifPromptAt: number; installDismissedAt: number; onboarded: Record<string, true> };
const DEFAULTS: Prefs = { sound: true, haptics: true, seenWelcome: false, notifPromptAt: 0, installDismissedAt: 0, onboarded: {} };

let cache: Prefs | null = null;
const listeners = new Set<() => void>();

function read(): Prefs {
  if (cache) return cache;
  try { cache = { ...DEFAULTS, ...(JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Prefs>) }; } catch { cache = { ...DEFAULTS }; }
  return cache;
}
export const getPrefs = read;
export function setPrefs(patch: Partial<Prefs>) {
  cache = { ...read(), ...patch };
  try { localStorage.setItem(KEY, JSON.stringify(cache)); } catch { /* modo privado */ }
  listeners.forEach((l) => l());
}
export const usePrefs = () => useSyncExternalStore((cb) => { listeners.add(cb); return () => listeners.delete(cb); }, read, read);
