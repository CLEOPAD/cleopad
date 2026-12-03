// Valida las migraciones con PGlite (Postgres real en WASM): las aplica dos veces (idempotencia) y prueba restricciones.
// Uso: npm run test:migrations
import { PGlite } from '@electric-sql/pglite';
import fs from 'node:fs';
const db = new PGlite();
await db.exec(`
  create role anon; create role authenticated; create role service_role;
  create schema storage;
  create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
  create table storage.objects (id serial primary key, bucket_id text);
  alter table storage.objects enable row level security;
`);
const dir = new URL('../supabase/migrations/', import.meta.url).pathname;
const files = fs.readdirSync(dir).filter((f) => f.endsWith('.sql')).sort();
for (let pass = 1; pass <= 2; pass++) for (const f of files) { await db.exec(fs.readFileSync(dir + f, 'utf8')); console.log(`pass ${pass}: ${f} OK`); }
const fails = async (name, sql) => { try { await db.exec(sql); console.log('FAIL (should error):', name); process.exitCode = 1; } catch { console.log('PASS rejects:', name); } };
const ok = async (name, sql) => { try { await db.exec(sql); console.log('PASS accepts:', name); } catch (e) { console.log('FAIL', name, e.message); process.exitCode = 1; } };
const sig = 'a'.repeat(88);
await ok('fee payment', `insert into fee_payments(signature,user_id,wallet,kind,ref,lamports,treasury) values ('${sig}','u','w','verification','account',100000000,'t')`);
await fails('duplicate signature', `insert into fee_payments(signature,user_id,wallet,kind,ref,lamports,treasury) values ('${sig}','u2','w','boost','1',1,'t')`);
await fails('bad fee kind', `insert into fee_payments(signature,user_id,wallet,kind,ref,lamports,treasury) values ('${'b'.repeat(88)}','u','w','nope','1',1,'t')`);
const mint = 'So11111111111111111111111111111111111111112';
await ok('token request', `insert into verification_requests(user_id,kind,mint,fee_payment_id) values ('u','token','${mint}',1)`);
await fails('duplicate pending request', `insert into verification_requests(user_id,kind,mint) values ('u','token','${mint}')`);
await ok('resolve then re-request', `update verification_requests set status='rejected' where id=1; insert into verification_requests(user_id,kind,mint) values ('u','token','${mint}')`);
await fails('token request without mint', `insert into verification_requests(user_id,kind) values ('u9','token')`);
await fails('account request with mint', `insert into verification_requests(user_id,kind,mint) values ('u9','account','${mint}')`);
await ok('account request', `insert into verification_requests(user_id,kind) values ('u','account')`);
await ok('verified token', `insert into verified_tokens(mint,verified_by) values ('${mint}','admin') on conflict (mint) do nothing`);
await ok('usuarios.verified default false', `insert into usuarios(privy_user_id) values ('u'); select 1/(case when verified then 0 else 1 end) from usuarios where privy_user_id='u'`);
const rls = await db.query(`select relname, relrowsecurity from pg_class where relname in ('verified_tokens','fee_payments','verification_requests') order by 1`);
console.log(rls.rows.map((r) => `${r.relname}: rls=${r.relrowsecurity}`).join(' | '));
if (rls.rows.some((r) => !r.relrowsecurity)) process.exitCode = 1;
const pol = await db.query(`select count(*)::int n from pg_policies where tablename in ('verified_tokens','fee_payments','verification_requests')`);
console.log('policies on new tables:', pol.rows[0].n); if (pol.rows[0].n) process.exitCode = 1;
console.log(process.exitCode ? 'MIGRATION VALIDATION FAILED' : 'MIGRATION VALIDATION OK');
