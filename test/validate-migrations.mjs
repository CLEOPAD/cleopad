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
// --- 003 ---
await ok('trade', `insert into trades(signature,user_id,wallet,mint,side,token_amount,sol_amount,fee_lamports,price_sol) values ('${'c'.repeat(88)}','u','w','${mint}','buy',1000,0.5,2500000,0.0005)`);
await fails('trade duplicate signature', `insert into trades(signature,user_id,wallet,mint,side,token_amount,sol_amount) values ('${'c'.repeat(88)}','u','w','m','sell',1,1)`);
await fails('trade bad side', `insert into trades(signature,user_id,wallet,mint,side,token_amount,sol_amount) values ('${'d'.repeat(88)}','u','w','m','hold',1,1)`);
await ok('follow', `insert into follows(follower_id,followee_id) values ('a','b')`);
await fails('follow self', `insert into follows(follower_id,followee_id) values ('a','a')`);
await fails('follow duplicate', `insert into follows(follower_id,followee_id) values ('a','b')`);
await ok('alert', `insert into price_alerts(user_id,mint,direction,target_usd) values ('u','${mint}','above',1.5)`);
await fails('alert bad direction', `insert into price_alerts(user_id,mint,direction,target_usd) values ('u','${mint}','sideways',1.5)`);
await fails('alert non-positive', `insert into price_alerts(user_id,mint,direction,target_usd) values ('u','${mint}','below',0)`);
await ok('notification', `insert into notifications(user_id,kind,title) values ('u','alert','hola')`);
await ok('referral code', `insert into referral_codes(user_id,code) values ('a','CLEO1234')`);
await fails('referral code lowercase', `insert into referral_codes(user_id,code) values ('b','abc')`);
await fails('referral code duplicate', `insert into referral_codes(user_id,code) values ('c','CLEO1234')`);
await ok('referral', `insert into referrals(referee_id,referrer_id,code) values ('b','a','CLEO1234')`);
await fails('referral twice', `insert into referrals(referee_id,referrer_id,code) values ('b','c','X')`);
await fails('self referral', `insert into referrals(referee_id,referrer_id,code) values ('z','z','X')`);
await ok('call price_at_call', `insert into calls(author_id,author_handle,text,token_address,price_at_call,token_symbol) values ('a','@a','x','${mint}',0.0123,'BONK')`);
const rls = await db.query(`select relname, relrowsecurity from pg_class where relname in ('verified_tokens','fee_payments','verification_requests','trades','follows','price_alerts','notifications','referral_codes','referrals') order by 1`);
console.log(rls.rows.map((r) => `${r.relname}: rls=${r.relrowsecurity}`).join(' | '));
if (rls.rows.some((r) => !r.relrowsecurity)) process.exitCode = 1;
const pol = await db.query(`select count(*)::int n from pg_policies where tablename in ('verified_tokens','fee_payments','verification_requests','trades','follows','price_alerts','notifications','referral_codes','referrals')`);
console.log('policies on new tables:', pol.rows[0].n); if (pol.rows[0].n) process.exitCode = 1;
console.log(process.exitCode ? 'MIGRATION VALIDATION FAILED' : 'MIGRATION VALIDATION OK');
