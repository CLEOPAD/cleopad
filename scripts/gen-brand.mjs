// Genera los PNG de marca desde public/logo.svg con Chrome headless (ya usado en las capturas):
// iconos PWA 192/512, maskable, apple-touch, favicon y la imagen OG 1200x630. Solo se ejecuta a mano: los PNG van en git.
import { chromium } from '/workspace/cleopad-tools/node_modules/playwright-core/index.mjs';
import fs from 'node:fs';
const svg = fs.readFileSync('public/logo.svg', 'utf8');
const inner = svg.replace(/<svg[^>]*>/, '').replace('</svg>', '');
const uri = `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`;
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const shot = async (html, w, h, file) => {
  const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
  await page.setContent(html); await page.waitForTimeout(150);
  await page.screenshot({ path: file, omitBackground: true }); await page.close();
};
const icon = (size, { maskable = false } = {}) => maskable
  // Maskable: fondo a sangre y marca al 66 % (zona segura del 80 %).
  ? `<body style="margin:0;background:#0d0d0f"><svg width="${size}" height="${size}" viewBox="0 0 512 512"><rect width="512" height="512" fill="#0d0d0f"/><g transform="translate(86 86) scale(.66)">${inner.replace(/<rect[^>]*rx="116"[^>]*\/>/, '')}</g></svg></body>`
  : `<body style="margin:0;background:transparent"><img src="${uri}" width="${size}" height="${size}" style="display:block"></body>`;
await shot(icon(192), 192, 192, 'public/icon-192.png');
await shot(icon(512), 512, 512, 'public/icon-512.png');
await shot(icon(512, { maskable: true }), 512, 512, 'public/icon-maskable-512.png');
await shot(icon(180), 180, 180, 'public/apple-touch-icon.png');
await shot(icon(48), 48, 48, 'public/favicon-48.png');
await shot(`<body style="margin:0;width:1200px;height:630px;background:radial-gradient(900px 500px at 78% 30%,rgba(190,242,100,.20),transparent 60%),radial-gradient(700px 400px at 10% 100%,rgba(34,211,238,.16),transparent 60%),#0a0a0c;font-family:Inter,'Helvetica Neue',Arial,sans-serif;color:#fafafa;display:flex;align-items:center;padding:0 90px;box-sizing:border-box;gap:56px">
  <img src="${uri}" width="300" height="300" style="filter:drop-shadow(0 0 40px rgba(190,242,100,.35))">
  <div><div style="font-size:112px;font-weight:900;letter-spacing:-6px;line-height:1">CLEO<span style="background:linear-gradient(90deg,#bef264,#22d3ee);-webkit-background-clip:text;color:transparent">PAD</span></div>
  <div style="margin-top:22px;font-size:38px;font-weight:600;color:#d4d4d8;line-height:1.25">Terminal social de Solana:<br>opera, sigue calls y gana.</div>
  <div style="margin-top:30px;display:inline-block;padding:10px 22px;border:2px solid rgba(190,242,100,.5);border-radius:999px;color:#bef264;font-size:26px;font-weight:700">Gratis · móvil · PWA</div></div></body>`, 1200, 630, 'public/og.png');
await browser.close();
console.log(fs.readdirSync('public').map((f) => `${f} ${fs.statSync('public/' + f).size}`).join('\n'));
