// Comprueba contra las APIs REALES (gratis, sin clave) que la cadena de logos resuelve tokens conocidos. Solo lectura.
// Uso: node test/live-logos.mjs
import { build } from 'esbuild';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
const dir = mkdtempSync(join(tmpdir(), 'cleopad-logos-'));
let failed = 0;
try {
  await build({ entryPoints: ['functions/_lib/logos.ts'], bundle: true, format: 'esm', platform: 'node', outfile: join(dir, 'l.mjs'), logLevel: 'silent' });
  const { resolveLogo } = await import(pathToFileURL(join(dir, 'l.mjs')).href);
  const mints = { SOL: 'So11111111111111111111111111111111111111112', USDC: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', BONK: 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263', JUP: 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN', WIF: 'EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm' };
  for (const [name, mint] of Object.entries(mints)) {
    const r = await resolveLogo({}, mint);
    const ok = Boolean(r.url);
    console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}: ${r.source ?? '—'} ${r.url ?? ''}`); if (!ok) failed++;
  }
} finally { rmSync(dir, { recursive: true, force: true }); }
process.exit(failed ? 1 : 0);
