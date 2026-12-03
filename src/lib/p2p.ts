// Moneda P2P según el país del visitante (Cloudflare) o el idioma del navegador.
import { useEffect, useState } from 'react';
import { request } from '@/lib/api';

export const FIATS = [
  { code: 'VES', label: 'Bolívares (VES)' },
  { code: 'COP', label: 'Pesos colombianos (COP)' },
  { code: 'BRL', label: 'Reales (BRL)' },
  { code: 'MXN', label: 'Pesos mexicanos (MXN)' },
  { code: 'ARS', label: 'Pesos argentinos (ARS)' },
  { code: 'PEN', label: 'Soles (PEN)' },
  { code: 'CLP', label: 'Pesos chilenos (CLP)' },
  { code: 'BOB', label: 'Bolivianos (BOB)' },
  { code: 'PYG', label: 'Guaraníes (PYG)' },
  { code: 'UYU', label: 'Pesos uruguayos (UYU)' },
  { code: 'DOP', label: 'Pesos dominicanos (DOP)' },
  { code: 'CRC', label: 'Colones (CRC)' },
  { code: 'GTQ', label: 'Quetzales (GTQ)' },
  { code: 'HNL', label: 'Lempiras (HNL)' },
  { code: 'NIO', label: 'Córdobas (NIO)' },
  { code: 'EUR', label: 'Euros (EUR)' },
  { code: 'USD', label: 'Dólares (USD)' },
] as const;

export type Fiat = (typeof FIATS)[number]['code'];

const COUNTRY_FIAT: Record<string, Fiat> = {
  VE: 'VES', CO: 'COP', BR: 'BRL', MX: 'MXN', AR: 'ARS', PE: 'PEN',
  CL: 'CLP', BO: 'BOB', PY: 'PYG', UY: 'UYU', DO: 'DOP', CR: 'CRC',
  GT: 'GTQ', HN: 'HNL', NI: 'NIO', ES: 'EUR',
  EC: 'USD', PA: 'USD', SV: 'USD', PR: 'USD', US: 'USD',
};

const FIAT_SET = new Set<string>(FIATS.map((f) => f.code));
export const isFiat = (v: string): v is Fiat => FIAT_SET.has(v);

export function fiatOf(country: string | null | undefined): Fiat {
  if (!country) return 'USD';
  return COUNTRY_FIAT[country.toUpperCase()] ?? 'USD';
}

/** Región ISO del idioma del navegador (`es-VE` → VE). `es-419` no es un país. */
export function regionFromLanguage(lang = typeof navigator !== 'undefined' ? navigator.language : ''): string | null {
  const m = lang.match(/[-_]([A-Za-z]{2,3})$/);
  if (!m) return null;
  const region = m[1].toUpperCase();
  return region === '419' ? null : region;
}

export function p2pLinks(fiat: Fiat) {
  const label = FIATS.find((f) => f.code === fiat)?.label ?? fiat;
  return [
    { name: 'Binance P2P', sub: `${label} → SOL`, href: `https://p2p.binance.com/es/trade/all-payments/SOL?fiat=${fiat}` },
    { name: 'OKX P2P', sub: `${label} → SOL`, href: `https://www.okx.com/es-la/p2p-markets/${fiat.toLowerCase()}/buy-sol` },
  ];
}

const STORAGE_KEY = 'cleopad-p2p-fiat';

export function useP2pFiat() {
  const [fiat, setFiat] = useState<Fiat>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved && isFiat(saved)) return saved;
    } catch { /* modo privado */ }
    return fiatOf(regionFromLanguage());
  });

  useEffect(() => {
    try {
      if (localStorage.getItem(STORAGE_KEY)) return;
    } catch { /* ignore */ }
    void request<{ country: string | null }>('/geo')
      .then((r) => { setFiat(fiatOf(r.country)); })
      .catch(() => { /* se queda el idioma del navegador */ });
  }, []);

  const choose = (next: Fiat) => {
    setFiat(next);
    try { localStorage.setItem(STORAGE_KEY, next); } catch { /* ignore */ }
  };

  return { fiat, choose };
}
