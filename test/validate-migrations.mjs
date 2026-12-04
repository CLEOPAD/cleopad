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
// --- 004 ---
await ok('payout pending', `insert into referral_payouts(referrer_id,wallet,amount_lamports) values ('a','w',20000000)`);
await fails('second pending payout for same referrer', `insert into referral_payouts(referrer_id,wallet,amount_lamports) values ('a','w',1)`);
await fails('payout zero amount', `insert into referral_payouts(referrer_id,wallet,amount_lamports) values ('b','w',0)`);
await fails('payout bad status', `insert into referral_payouts(referrer_id,wallet,amount_lamports,status) values ('b','w',5,'paid')`);
await ok('payout sent with signature', `update referral_payouts set status='sent', signature='${'e'.repeat(88)}' where referrer_id='a'; insert into referral_payouts(referrer_id,wallet,amount_lamports) values ('a','w',30000000)`);
await fails('payout duplicate signature', `insert into referral_payouts(referrer_id,wallet,amount_lamports,status,signature) values ('b','w',5,'sent','${'e'.repeat(88)}')`);
await ok('cron run upsert', `insert into cron_runs(task,summary) values ('payouts','{"paid":1}') on conflict (task) do update set last_run_at=now()`);
await db.exec(`insert into trades(signature,user_id,wallet,mint,side,token_amount,sol_amount,fee_lamports) values ('${'f'.repeat(88)}','b','w','m','buy',1,1,8000000)`);
const earn = await db.query(`select referrer_id, referees, fee_lamports from referral_earnings where referrer_id='a'`);
{ const okv = Number(earn.rows[0]?.referees) === 1; if (!okv) process.exitCode = 1; } console.log(Number(earn.rows[0]?.referees) === 1 ? 'PASS' : 'FAIL', 'referral_earnings view', JSON.stringify(earn.rows, (k, v) => typeof v === 'bigint' ? Number(v) : v));
const paid = await db.query(`select paid_lamports from referral_paid where referrer_id='a'`);
{ const okv = Number(paid.rows[0]?.paid_lamports) === 50000000; console.log(okv ? 'PASS' : 'FAIL', 'referral_paid view = 50000000', paid.rows[0]?.paid_lamports); if (!okv) process.exitCode = 1; }
const tot = await db.query(`select swaps, fee_lamports from platform_fee_totals`);
process.exitCode ||= 0; { const okv = Number(tot.rows[0]?.fee_lamports) === 10500000; console.log(okv ? 'PASS' : 'FAIL', 'platform_fee_totals view', JSON.stringify(tot.rows, (k, v) => typeof v === 'bigint' ? Number(v) : v)); if (!okv) process.exitCode = 1; }
{ const okv = Number(earn.rows[0]?.fee_lamports) === 8000000; console.log(okv ? 'PASS' : 'FAIL', 'referral_earnings suma las comisiones del referido'); if (!okv) process.exitCode = 1; }
// --- 005 ---
await ok('moderator role', `insert into staff_roles(user_id,granted_by) values ('m1','admin')`);
await fails('staff role other than moderator', `insert into staff_roles(user_id,role,granted_by) values ('m2','admin','admin')`);
await fails('staff role duplicate', `insert into staff_roles(user_id,granted_by) values ('m1','admin')`);
const pk = 'B' + 'x'.repeat(86), au = 'y'.repeat(22);
await ok('push subscription', `insert into push_subscriptions(endpoint,user_id,p256dh,auth) values ('https://fcm.googleapis.com/fcm/send/${'a'.repeat(30)}','u','${pk}','${au}')`);
await fails('push endpoint must be https', `insert into push_subscriptions(endpoint,user_id,p256dh,auth) values ('http://fcm.googleapis.com/fcm/send/${'b'.repeat(30)}','u','${pk}','${au}')`);
await fails('push subscription duplicate endpoint', `insert into push_subscriptions(endpoint,user_id,p256dh,auth) values ('https://fcm.googleapis.com/fcm/send/${'a'.repeat(30)}','u2','${pk}','${au}')`);
await fails('push bad key length', `insert into push_subscriptions(endpoint,user_id,p256dh,auth) values ('https://fcm.googleapis.com/fcm/send/${'c'.repeat(30)}','u','short','${au}')`);
await ok('notification pushed_at column', `update notifications set pushed_at = now() where user_id='u'`);
await ok('fee payment with hot_lamports split', `insert into fee_payments(signature,user_id,wallet,kind,ref,lamports,treasury,hot_lamports,applied) values ('${'g'.repeat(88)}','b','w','verification','account',100000000,'t',25000000,true)`);
await fails('negative hot_lamports', `insert into fee_payments(signature,user_id,wallet,kind,ref,lamports,treasury,hot_lamports) values ('${'h'.repeat(88)}','b','w','boost','1',1,'t',-1)`);
{ const e5 = await db.query(`select fee_lamports from referral_earnings where referrer_id='a'`); const okv = Number(e5.rows[0]?.fee_lamports) === 108000000; console.log(okv ? 'PASS' : 'FAIL', 'referral_earnings (005) suma también las comisiones de verificación/lanzamiento aplicadas', e5.rows[0]?.fee_lamports); if (!okv) process.exitCode = 1; }
// --- 006 ---
await ok('token logo', `insert into token_logos(mint,url,source) values ('${mint}','https://img.jup.ag/a.png','jupiter')`);
await ok('token logo sin imagen (null)', `insert into token_logos(mint,url) values ('${'A'.repeat(43)}',null)`);
await fails('token logo http', `insert into token_logos(mint,url) values ('${'B'.repeat(43)}','http://x.com/a.png')`);
await fails('token logo mint duplicado', `insert into token_logos(mint,url) values ('${mint}',null)`);
await fails('token logo mint corto', `insert into token_logos(mint,url) values ('abc',null)`);
// --- 007 ---
const m1 = 'M'.repeat(44), p1 = 'P'.repeat(44), c1 = 'C'.repeat(44);
const launch = (mint, pool, extra = '') => `insert into dbc_launches(user_id,wallet,mint,pool,config,name,symbol,metadata_uri${extra ? ',' + extra.split('|')[0] : ''}) values ('u','w','${mint}','${pool}','${c1}','Moneda','MON','https://x.supabase.co/m.json'${extra ? ',' + extra.split('|')[1] : ''})`;
await ok('dbc launch (pending por defecto)', launch(m1, p1));
await fails('dbc launch mint duplicado', launch(m1, 'Q'.repeat(44)));
await fails('dbc launch pool duplicado', launch('N'.repeat(44), p1));
await fails('dbc launch símbolo > 10', `insert into dbc_launches(user_id,wallet,mint,pool,config,name,symbol,metadata_uri) values ('u','w','${'R'.repeat(44)}','${'S'.repeat(44)}','${c1}','n','ELEVENCHARS','https://x/m.json')`);
await fails('dbc launch imagen http', launch('T'.repeat(44), 'U'.repeat(44), "image_url|'http://x.com/a.png'"));
await fails('dbc launch estado inválido', launch('V'.repeat(44), 'W'.repeat(44), "status|'done'"));
await ok('dbc launch live con firma', launch('X'.repeat(44), 'Y'.repeat(44), `status,signature|'live','${'k'.repeat(88)}'`));
await ok('notification kind launch', `insert into notifications(user_id,kind,title) values ('u','launch','Se graduó')`);
await fails('notification kind inválido', `insert into notifications(user_id,kind,title) values ('u','robo','x')`);
await ok('dbc setting upsert', `insert into dbc_settings(key,value) values ('config','${c1}') on conflict (key) do update set value = excluded.value`);
await ok('dbc claim', `insert into dbc_claims(signature,kind,pools,lamports) values ('${'z'.repeat(88)}','trading',array['${p1}'],12345)`);
await fails('dbc claim kind inválido', `insert into dbc_claims(signature,kind) values ('${'y'.repeat(88)}','robo')`);
await fails('dbc claim firma duplicada', `insert into dbc_claims(signature,kind) values ('${'z'.repeat(88)}','auto')`);
await ok('chat msg', `insert into token_chat(mint,user_id,message) values ('${'M'.repeat(44)}','u','hola')`);
await fails('chat msg largo', `insert into token_chat(mint,user_id,message) values ('${'M'.repeat(44)}','u','${'x'.repeat(281)}')`);
await ok('notif follow_trade', `insert into notifications(user_id,kind,title) values ('u','follow_trade','x')`);
// --- 012 ---
const callId = (await db.query(`select id from calls order by id desc limit 1`)).rows[0].id;
await ok('call comment', `insert into call_comments(call_id,user_id,message) values (${callId},'u','vale')`);
await fails('call comment largo', `insert into call_comments(call_id,user_id,message) values (${callId},'u','${'x'.repeat(281)}')`);
await ok('call view', `insert into call_views(call_id,viewer_key) values (${callId},'devicekey123456')`);
await fails('call view duplicada', `insert into call_views(call_id,viewer_key) values (${callId},'devicekey123456')`);
await fails('call view key corto', `insert into call_views(call_id,viewer_key) values (${callId},'short')`);
// --- 008 ---
await ok('dbc claim kind sweep', `insert into dbc_claims(signature,kind) values ('${'s'.repeat(88)}','sweep')`);
await ok('dbc claim kind config', `insert into dbc_claims(signature,kind) values ('${'c'.repeat(88)}','config')`);
await ok('dbc launch imagen oculta', `update dbc_launches set image_hidden = true, image_hidden_by = 'admin', image_hidden_at = now() where mint = '${m1}'; select 1/(case when image_hidden then 1 else 0 end) from dbc_launches where mint = '${m1}'`);
await ok('dbc launch image_hidden por defecto false', `select 1/(case when image_hidden then 0 else 1 end) from dbc_launches where mint = '${'X'.repeat(44)}'`);
await ok('dbc setting config_lock', `insert into dbc_settings(key,value) values ('config_lock','2026-01-01T00:00:00Z|${c1}') on conflict (key) do nothing`);
{ const b = await db.query(`select public, file_size_limit from storage.buckets where id = 'launch-assets'`); const okv = b.rows[0]?.public === true && Number(b.rows[0]?.file_size_limit) === 1048576; console.log(okv ? 'PASS' : 'FAIL', 'bucket público launch-assets (1 MB)'); if (!okv) process.exitCode = 1; }
const rls = await db.query(`select relname, relrowsecurity from pg_class where relname in ('token_logos','staff_roles','push_subscriptions','verified_tokens','fee_payments','verification_requests','trades','follows','price_alerts','notifications','referral_codes','referrals','referral_payouts','cron_runs','dbc_settings','dbc_launches','dbc_claims','token_chat','call_comments','call_views') order by 1`);
console.log(rls.rows.map((r) => `${r.relname}: rls=${r.relrowsecurity}`).join(' | '));
if (rls.rows.some((r) => !r.relrowsecurity)) process.exitCode = 1;
const pol = await db.query(`select count(*)::int n from pg_policies where tablename in ('token_logos','staff_roles','push_subscriptions','verified_tokens','fee_payments','verification_requests','trades','follows','price_alerts','notifications','referral_codes','referrals','referral_payouts','cron_runs','dbc_settings','dbc_launches','dbc_claims','token_chat','call_comments','call_views')`);
console.log('policies on new tables:', pol.rows[0].n); if (pol.rows[0].n) process.exitCode = 1;
console.log(process.exitCode ? 'MIGRATION VALIDATION FAILED' : 'MIGRATION VALIDATION OK');
