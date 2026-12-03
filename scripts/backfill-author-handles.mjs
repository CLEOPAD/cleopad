// Limpia author_handle y notificaciones que guardaron un correo.
// Lee SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY de .dev.vars o del entorno.
// No imprime correos, secretos ni filas crudas: solo recuentos.
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';

const isPlaceholder = (val) => !val || /tu-proyecto|changeme|your-|example\.com|placeholder/i.test(val);

function parseKvFile(file, env) {
  if (!existsSync(file)) return;
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const t = line.trim();
    if (!t || t.startsWith('#')) continue;
    const eq = t.indexOf('=');
    if (eq < 1) continue;
    const key = t.slice(0, eq).trim();
    let val = t.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) val = val.slice(1, -1);
    if (val && (isPlaceholder(env[key]) || !env[key])) env[key] = val;
  }
}

function loadVars() {
  const env = { ...process.env };
  parseKvFile(resolve(process.cwd(), 'wrangler.toml'), env);
  parseKvFile(resolve(process.cwd(), '.dev.vars'), env);
  const secretsDir = resolve(process.cwd(), '.secrets');
  if (existsSync(secretsDir)) {
    for (const name of ['SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_URL']) {
      const f = resolve(secretsDir, name);
      if (isPlaceholder(env[name]) && existsSync(f)) env[name] = readFileSync(f, 'utf8').trim();
    }
  }
  return env;
}

const looksEmail = (v) => typeof v === 'string' && /[^\s@]+@[^\s@]+/.test(v);
const cleanName = (v) => {
  if (!v || looksEmail(v)) return null;
  const t = String(v).trim();
  return t || null;
};
const withAt = (name) => (name.startsWith('@') ? name : `@${name}`);
const aliasOf = (id) => `usuario-${String(id).replace(/^did:privy:/i, '').slice(-6) || 'user'}`;
const redact = (s) => String(s).replace(/[^\s@]+@[^\s@]+/g, 'un trader');

const env = loadVars();
const base = (env.SUPABASE_URL ?? '').replace(/\/$/, '');
const key = env.SUPABASE_SERVICE_ROLE_KEY;
if (!base || !key) {
  console.error('Faltan SUPABASE_URL o SUPABASE_SERVICE_ROLE_KEY');
  process.exit(1);
}

const headers = { apikey: key, authorization: `Bearer ${key}`, 'content-type': 'application/json', prefer: 'return=representation' };
const rest = async (path, init = {}) => {
  const res = await fetch(`${base}/rest/v1/${path}`, { ...init, headers: { ...headers, ...(init.headers ?? {}) } });
  const text = await res.text();
  if (!res.ok) throw new Error(`supabase ${res.status}`);
  return text ? JSON.parse(text) : [];
};

const calls = await rest('calls?select=id,author_id,author_handle&limit=5000');
const dirtyCalls = calls.filter((c) => looksEmail(c.author_handle));
const ids = [...new Set(dirtyCalls.map((c) => c.author_id))];
const profiles = ids.length
  ? await rest(`usuarios?select=privy_user_id,username,avatar_url&privy_user_id=in.(${encodeURIComponent(ids.map((id) => `"${id}"`).join(','))})`)
  : [];
const byId = new Map(profiles.map((p) => [p.privy_user_id, p]));
let callsUpdated = 0;
for (const row of dirtyCalls) {
  const username = cleanName(byId.get(row.author_id)?.username);
  const next = username ? withAt(username) : aliasOf(row.author_id);
  if (next === row.author_handle) continue;
  await rest(`calls?id=eq.${row.id}`, { method: 'PATCH', body: JSON.stringify({ author_handle: next }) });
  callsUpdated++;
}

const notes = await rest('notifications?select=id,title,body&limit=5000');
const dirtyNotes = notes.filter((n) => looksEmail(n.title) || looksEmail(n.body));
let notesUpdated = 0;
for (const row of dirtyNotes) {
  const title = redact(row.title);
  const body = row.body == null ? null : redact(row.body);
  await rest(`notifications?id=eq.${row.id}`, { method: 'PATCH', body: JSON.stringify({ title, body }) });
  notesUpdated++;
}

console.log(`calls revisadas=${calls.length} con_correo=${dirtyCalls.length} actualizadas=${callsUpdated}`);
console.log(`notificaciones revisadas=${notes.length} con_correo=${dirtyNotes.length} actualizadas=${notesUpdated}`);
