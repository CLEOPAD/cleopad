// Pruebas e2e de los lanzamientos DBC (Meteora Dynamic Bonding Curve) con RPC/Supabase simulados.
// Las cuentas on-chain de la config y de los pools son bytes REALES de mainnet con campos cambiados (test/dbc-fixture.mjs);
// las transacciones se decodifican con web3.js y se comprueba qué instrucciones llevan y quién firma.
import { Keypair, PublicKey, Transaction, SystemProgram } from '@solana/web3.js';
import { CFG_TREASURY, CFG_HOT, DBC_PROGRAM, THRESHOLD_LAMPORTS, configAccount, poolAccount, poolAddress } from './dbc-fixture.mjs';

const MEMO = 'MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr';
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
const LAMPORTS = 1_000_000_000;

export async function runDbcSuite(t) {
  const { call, check, sign, adminTok, ACCOUNTS, txs, db, PRIVY_WALLETS, SENT, STORED, RPC, b58, TREASURY, HOT, runCron, runCron2, userHash } = t;
  console.log('\n--- Lanzamientos DBC (Meteora) ---');
  const B0 = process.env.BASE;
  const legacy = (b64) => Transaction.from(Buffer.from(b64, 'base64'));
  const keyOf = (tx) => tx.compileMessage().accountKeys.map((k) => k.toBase58());
  const transfersTo = (tx, source, dest) => tx.instructions.filter((ix) => ix.programId.equals(SystemProgram.programId) && ix.data.readUInt32LE(0) === 2 && ix.keys[0].pubkey.toBase58() === source && ix.keys[1].pubkey.toBase58() === dest).reduce((a, ix) => a + Number(ix.data.readBigUInt64LE(4)), 0);
  const memoOf = (tx) => tx.instructions.filter((ix) => ix.programId.toBase58() === MEMO).map((ix) => ix.data.toString());
  const hasDbc = (tx) => tx.instructions.some((ix) => ix.programId.toBase58() === DBC_PROGRAM);
  const addrOf = () => Keypair.generate().publicKey.toBase58();
  const sigTx = ({ payer, instructions, err = null }) => { const sig = b58(64); txs.set(sig, { meta: { err }, transaction: { message: { accountKeys: [{ pubkey: payer, signer: true, writable: true }], instructions } } }); return sig; };
  const feeTx = ({ payer, lamports, memo }) => sigTx({ payer, instructions: [
    { program: 'system', programId: '11111111111111111111111111111111', parsed: { type: 'transfer', info: { source: payer, destination: TREASURY, lamports } } },
    { program: 'spl-memo', programId: MEMO, parsed: memo },
  ] });

  // Mint de SOL envuelto (layout SPL Mint de 82 bytes, sin autoridades): el SDK lo lee para validar la moneda de cotización.
  const wsolMint = Buffer.alloc(82); wsolMint[44] = 9; wsolMint[45] = 1;
  ACCOUNTS['So11111111111111111111111111111111111111112'] = { data: [wsolMint.toString('base64'), 'base64'], executable: false, lamports: 1_000_000_000, owner: 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA', rentEpoch: 0, space: 82 };
  ACCOUNTS[CFG_TREASURY] = configAccount({ feeClaimer: TREASURY, leftover: TREASURY });
  ACCOUNTS[CFG_HOT] = configAccount({ feeClaimer: HOT, leftover: TREASURY });
  const carolTok = await sign('did:privy:carol'), bobTok = await sign('did:privy:bob2'), aliceTok = await sign('did:privy:alice');
  const CAROL_W = addrOf();
  PRIVY_WALLETS['did:privy:carol'] = [CAROL_W];
  PRIVY_WALLETS['did:privy:bob2'] = [addrOf()];
  let r;

  // ───────── Configuración pública ─────────
  r = await call('/dbc/config');
  check('dbc/config: activa, config conocida y cobradora = tesorería (cobro manual)', r.status === 200 && r.json.enabled === true && r.json.config === CFG_TREASURY && r.json.feeClaimer === TREASURY && r.json.claimMode === 'treasury', JSON.stringify(r.json));
  check('dbc/config: tarifa total 0.05 SOL = 0.04 CLEOPAD + 0.01 de la curva on-chain', r.json.launchFee.totalSol === 0.05 && r.json.launchFee.curveSol === 0.01 && Math.abs(r.json.launchFee.appSol - 0.04) < 1e-9, JSON.stringify(r.json.launchFee));
  check('dbc/config: curva con meta leída de la config on-chain, 6 decimales, 30 % para el creador, 50 bps de swap', Math.abs(r.json.curve.migrationSol - THRESHOLD_LAMPORTS / LAMPORTS) < 1e-6 && r.json.curve.decimals === 6 && r.json.curve.creatorFeePct === 30 && r.json.swapFeeBps === 50 && r.json.curve.lockedLiquidityPct === 100, JSON.stringify(r.json.curve));

  // ───────── Lanzar: validaciones ─────────
  const base = { name: 'Gato Loco', symbol: 'gato', description: 'El gato más loco de Solana', twitter: '@gatoloco', telegram: 'gatoloco_ch', website: 'https://gato.example', devBuySol: 0.5, image: PNG, wallet: CAROL_W };
  r = await call('/dbc/prepare', { method: 'POST', body: base }); check('prepare sin sesión -> 401', r.status === 401);
  r = await call('/dbc/prepare', { method: 'POST', token: carolTok, body: { ...base, symbol: 'MI SO!' } }); check('prepare: símbolo inválido -> 400', r.status === 400, JSON.stringify(r));
  r = await call('/dbc/prepare', { method: 'POST', token: carolTok, body: { ...base, name: '' } }); check('prepare: sin nombre -> 400', r.status === 400);
  r = await call('/dbc/prepare', { method: 'POST', token: carolTok, body: { ...base, image: 'data:text/html;base64,PGgxPg==' } }); check('prepare: archivo que no es imagen -> 400', r.status === 400);
  r = await call('/dbc/prepare', { method: 'POST', token: carolTok, body: { ...base, image: 'data:image/png;base64,' + Buffer.from('<script>alert(1)</script>').toString('base64') } }); check('prepare: PNG falso (sin cabecera real) -> 400', r.status === 400);
  r = await call('/dbc/prepare', { method: 'POST', token: carolTok, body: { ...base, image: undefined } }); check('prepare: sin imagen -> 400', r.status === 400);
  r = await call('/dbc/prepare', { method: 'POST', token: carolTok, body: { ...base, devBuySol: 50 } }); check('prepare: compra inicial sobre el tope -> 400', r.status === 400);
  r = await call('/dbc/prepare', { method: 'POST', token: carolTok, body: { ...base, twitter: 'javascript:alert(1)' } }); check('prepare: red social peligrosa -> 400', r.status === 400, JSON.stringify(r));
  r = await call('/dbc/prepare', { method: 'POST', token: carolTok, body: { ...base, wallet: addrOf() } }); check('prepare: wallet que no es tuya -> 403', r.status === 403, JSON.stringify(r));
  check('las validaciones fallidas no dejaron lanzamientos ni archivos', db.dbc_launches.length === 0 && STORED.length === 0, `${db.dbc_launches.length}/${STORED.length}`);

  // ───────── Lanzar: transacción armada por el servidor ─────────
  const prepare = (over = {}, token = carolTok) => call('/dbc/prepare', { method: 'POST', token, body: { ...base, ...over } });
  { const t0 = performance.now(); r = await prepare(); console.log(`  ⏱ /dbc/prepare (SDK + firma + subida) ${Math.round(performance.now() - t0)} ms de pared (con mocks locales; la CPU real es menor)`); }
  if (r.status !== 200) await new Promise((res) => setTimeout(res, 1500)); // deja que wrangler imprima el error
  check('prepare: devuelve transacción, mint, pool y metadatos', r.status === 200 && r.json.transaction && r.json.mint && r.json.pool && /\/storage\/v1\/object\/public\/launch-assets\/.+\.json$/.test(r.json.metadataUri), JSON.stringify(r.json)?.slice(0, 300));
  const L1 = r.json; const tx1 = legacy(L1.transaction);
  check('prepare: el pool es la dirección derivada (mint, SOL, config de CLEOPAD)', L1.pool === poolAddress(L1.mint, CFG_TREASURY));
  check('prepare: sube la imagen y el JSON de metadatos al bucket público', STORED.length === 2 && STORED.some((s) => s.type === 'image/png') && STORED.some((s) => s.type === 'application/json'), JSON.stringify(STORED));
  const meta = JSON.parse(STORED.find((s) => s.type === 'application/json').text);
  check('metadatos estilo Metaplex: nombre, símbolo en mayúsculas, imagen, redes y marca CLEOPAD', meta.name === 'Gato Loco' && meta.symbol === 'GATO' && meta.image.includes('/launch-assets/') && meta.twitter === 'https://x.com/gatoloco' && meta.telegram === 'https://t.me/gatoloco_ch' && meta.website === 'https://gato.example' && meta.attributes[0].value === 'CLEOPAD', JSON.stringify(meta));
  const appExpected = 40_000_000 + Math.floor((0.5 * LAMPORTS * 50) / 10_000); // tarifa propia (0.05 − 0.01 de la curva) + 0.5 % de la compra inicial
  check('la tx lleva la instrucción del programa DBC y paga la tarifa de CLEOPAD a la tesorería', hasDbc(tx1) && transfersTo(tx1, CAROL_W, TREASURY) === appExpected, `${transfersTo(tx1, CAROL_W, TREASURY)} vs ${appExpected}`);
  check('el pagador es el creador, el memo liga la tx al mint y a su usuario, y la firma del mint ya está puesta', tx1.feePayer?.toBase58() === CAROL_W && memoOf(tx1).includes(`cleopad:launch:dbc:${L1.mint}:${userHash('did:privy:carol')}`) && tx1.signatures.some((s) => s.publicKey.toBase58() === L1.mint && s.signature) && !tx1.signatures.find((s) => s.publicKey.toBase58() === CAROL_W)?.signature);
  check('la tx cabe en el límite de Solana (1232 bytes)', tx1.serialize({ requireAllSignatures: false }).length <= 1232, `${tx1.serialize({ requireAllSignatures: false }).length}`);
  check('queda una fila pendiente del lanzamiento (aún no visible)', db.dbc_launches.length === 1 && db.dbc_launches[0].status === 'pending' && db.dbc_launches[0].symbol === 'GATO' && db.dbc_launches[0].user_id === 'did:privy:carol');
  r = await call('/dbc/mine', { token: carolTok }); check('un lanzamiento pendiente no aparece en «Mis monedas» ni en el feed', r.status === 200 && r.json.items.length === 0, JSON.stringify(r.json));

  // ───────── Confirmar ─────────
  const confirm = (body, token = carolTok) => call('/dbc/confirm', { method: 'POST', token, body });
  const memo1 = `cleopad:launch:dbc:${L1.mint}:${userHash('did:privy:carol')}`;
  r = await confirm({ signature: b58(64), mint: L1.mint }); check('confirm: firma que aún no aparece -> 409', r.status === 409, JSON.stringify(r));
  r = await confirm({ signature: feeTx({ payer: CAROL_W, lamports: 1_000_000, memo: memo1 }), mint: L1.mint }); check('confirm: pago menor a la tarifa de CLEOPAD -> 400', r.status === 400, JSON.stringify(r));
  r = await confirm({ signature: feeTx({ payer: CAROL_W, lamports: appExpected, memo: 'otro' }), mint: L1.mint }); check('confirm: memo que no corresponde -> 400', r.status === 400, JSON.stringify(r));
  r = await confirm({ signature: feeTx({ payer: addrOf(), lamports: appExpected, memo: memo1 }), mint: L1.mint }); check('confirm: pago de otra wallet -> 400', r.status === 400, JSON.stringify(r));
  const sig1 = feeTx({ payer: CAROL_W, lamports: appExpected, memo: memo1 });
  r = await confirm({ signature: sig1, mint: L1.mint }); check('confirm: pago correcto pero la moneda aún no existe on-chain -> 409', r.status === 409, JSON.stringify(r));
  r = await confirm({ signature: sig1, mint: L1.mint }, bobTok); check('confirm: otro usuario no puede confirmar tu lanzamiento -> 404', r.status === 404, JSON.stringify(r));
  ACCOUNTS[L1.pool] = poolAccount({ config: CFG_TREASURY, mint: L1.mint, creator: addrOf(), reserve: 40 * LAMPORTS });
  r = await confirm({ signature: sig1, mint: L1.mint }); check('confirm: el creador on-chain no coincide con tu wallet -> 400', r.status === 400, JSON.stringify(r));
  ACCOUNTS[L1.pool] = poolAccount({ config: CFG_TREASURY, mint: L1.mint, creator: CAROL_W, reserve: 40 * LAMPORTS, partnerFee: 50_000_000, creatorFee: 30_000_000 });
  r = await confirm({ signature: sig1, mint: L1.mint });
  const p1 = 40 * LAMPORTS / THRESHOLD_LAMPORTS;
  check('confirm: moneda en vivo con progreso de la curva y datos del lanzamiento', r.status === 201 && r.json.address === L1.mint && r.json.symbol === 'GATO' && Math.abs(r.json.launchpad.progress - p1) < 1e-6 && r.json.launchpad.migrated === false && r.json.launchpad.creator === CAROL_W && r.json.launchpad.description.includes('gato'), JSON.stringify(r.json));
  check('confirm: se registra el pago (tipo launch) y la fila pasa a live', db.fee_payments.some((p) => p.signature === sig1 && p.kind === 'launch' && p.ref === `dbc:${L1.mint}` && Number(p.lamports) === appExpected) && db.dbc_launches[0].status === 'live');
  r = await confirm({ signature: sig1, mint: L1.mint }); check('confirm repetido es idempotente', r.status === 200 && r.json.already === true, JSON.stringify(r));

  // Más lanzamientos: otro con creador distinto en la cadena (rechazado), uno casi lleno, uno graduado.
  const launch = async (symbol, state, token = carolTok, wallet = CAROL_W) => {
    const p = await prepare({ symbol, name: `Moneda ${symbol}`, devBuySol: 0 }, token);
    ACCOUNTS[p.json.pool] = poolAccount({ config: CFG_TREASURY, mint: p.json.mint, creator: wallet, ...state });
    const c = await confirm({ signature: feeTx({ payer: wallet, lamports: 40_000_000, memo: `cleopad:launch:dbc:${p.json.mint}:${userHash(token === carolTok ? 'did:privy:carol' : 'did:privy:bob2')}` }), mint: p.json.mint }, token);
    return { ...p.json, confirm: c };
  };
  const L2 = await launch('LLENA', { reserve: THRESHOLD_LAMPORTS, finished: true, creatorFee: 5_000_000 });
  const L3 = await launch('GRAD', { reserve: THRESHOLD_LAMPORTS, migrated: true, finished: true });
  const L4 = await launch('NUEVA', { reserve: 1 * LAMPORTS });
  check('confirm: curva completa y graduada se reconocen', L2.confirm.status === 201 && L2.confirm.json.launchpad.curveComplete === true && L2.confirm.json.launchpad.migrated === false && L3.confirm.status === 201 && L3.confirm.json.launchpad.migrated === true && L3.confirm.json.launchpad.progress === 1, JSON.stringify([L2.confirm.json?.launchpad, L3.confirm.json?.launchpad]));

  // ───────── Feed y detalle ─────────
  r = await call('/dbc/feed');
  const f = r.json;
  check('feed: rey de la colina entre las no graduadas, con 4 lanzados en total', r.status === 200 && f.enabled === true && f.total === 4 && f.king && f.king.launchpad.migrated === false, JSON.stringify(f).slice(0, 300));
  check('feed: «Nuevos» sin graduadas, «A punto de graduar» incluye la curva llena y la de 40 %, «Graduados» la graduada', f.new.length === 3 && !f.new.some((i) => i.address === L3.mint) && f.graduating.some((i) => i.address === L2.mint) && f.graduating.some((i) => i.address === L1.mint) && !f.graduating.some((i) => i.address === L4.mint) && f.graduated.length === 1 && f.graduated[0].address === L3.mint, JSON.stringify({ n: f.new.map((i) => i.symbol), g: f.graduating.map((i) => i.symbol), d: f.graduated.map((i) => i.symbol) }));
  check('feed: cada ficha trae imagen, símbolo y datos de la curva (compatible con las listas de tokens)', f.new.every((i) => i.imageUrl && i.symbol && typeof i.launchpad.progress === 'number' && i.launchpad.thresholdSol > 100));
  r = await call('/dbc/mints'); check('dbc/mints: lista los 4 mints (insignia «Lanzado en CLEOPAD»)', r.status === 200 && [L1, L2, L3, L4].every((l) => r.json.includes(l.mint)) && r.json.length === 4, JSON.stringify(r.json));
  r = await call(`/dbc/token/${L1.mint}`); check('dbc/token: ficha con progreso y redes', r.status === 200 && r.json.launchpad.twitter === 'https://x.com/gatoloco' && Math.abs(r.json.launchpad.progress - p1) < 1e-6, JSON.stringify(r.json));
  r = await call(`/tokens/${L1.mint}`); check('/tokens/:mint: una moneda que Jupiter y DexScreener aún no conocen se sirve desde la curva', r.status === 200 && r.json.symbol === 'GATO' && r.json.launchpad?.pool === L1.pool && r.json.decimals === 6, JSON.stringify(r.json));
  r = await call(`/dbc/token/${addrOf()}`); check('dbc/token: moneda ajena -> 404', r.status === 404);
  // Detección por config: un pool de nuestra config creado fuera de la app (no está en la base de datos) también se reconoce.
  const OUT = addrOf(); const OUT_POOL = poolAddress(OUT, CFG_TREASURY);
  ACCOUNTS[OUT_POOL] = poolAccount({ config: CFG_TREASURY, mint: OUT, creator: addrOf(), reserve: 2 * LAMPORTS });
  r = await call(`/dbc/token/${OUT}`); check('dbc/token: pool de nuestra config creado fuera de la app se detecta por la derivación del pool', r.status === 200 && r.json.external === true && r.json.launchpad.pool === OUT_POOL, JSON.stringify(r.json));
  const FOREIGN = addrOf(); ACCOUNTS[poolAddress(FOREIGN, CFG_HOT)] = poolAccount({ config: CFG_HOT, mint: FOREIGN, creator: addrOf() });
  r = await call(`/dbc/token/${FOREIGN}`); check('dbc/token: pool de OTRA config no cuenta como lanzado en CLEOPAD', r.status === 404);

  // ───────── Operar en la curva ─────────
  const q = (mint, side, amount) => call('/swap/quote', { method: 'POST', body: { mint, side, amount, slippageBps: 100 } });
  { const t0 = performance.now(); r = await q(L1.mint, 'buy', String(0.1 * LAMPORTS)); console.log(`  ⏱ /swap/quote en la curva ${Math.round(performance.now() - t0)} ms de pared`); }
  check('swap/quote: compra en la curva con la matemática del programa (ruta «Curva CLEOPAD»)', r.status === 200 && r.json.onCurve === true && r.json.route[0] === 'Curva CLEOPAD' && BigInt(r.json.outAmount) > 0n && BigInt(r.json.minOut) <= BigInt(r.json.outAmount) && Number(r.json.feeLamports) === 500_000, JSON.stringify(r.json));
  const out = r.json.outAmount;
  r = await q(L1.mint, 'sell', out);
  check('swap/quote: venta en la curva devuelve SOL (menos comisiones de la curva)', r.status === 200 && r.json.onCurve === true && BigInt(r.json.outAmount) > 0n && BigInt(r.json.outAmount) < BigInt(0.1 * LAMPORTS), JSON.stringify(r.json));
  r = await q(L2.mint, 'buy', String(0.1 * LAMPORTS)); check('swap/quote: curva completa -> avisa que está graduando (sin cotizar)', r.status === 200 && r.json.onCurve === true && r.json.curveComplete === true && r.json.outAmount === '0', JSON.stringify(r.json));
  r = await q(L3.mint, 'buy', String(0.1 * LAMPORTS)); check('swap/quote: moneda graduada ya NO usa la curva (va por Jupiter)', r.json?.onCurve !== true, JSON.stringify(r.json));
  const build = (mint, side, amount, token = carolTok, wallet = CAROL_W) => call('/swap/build', { method: 'POST', token, body: { mint, side, amount, slippageBps: 100, wallet } });
  { const t0 = performance.now(); r = await build(L1.mint, 'buy', String(0.1 * LAMPORTS)); console.log(`  ⏱ /swap/build en la curva ${Math.round(performance.now() - t0)} ms de pared`); }
  const sb = r.status === 200 ? legacy(r.json.transaction) : null;
  check('swap/build: compra en la curva = swap del programa DBC + comisión CLEOPAD + memo de swap', r.status === 200 && r.json.onCurve === true && sb && hasDbc(sb) && transfersTo(sb, CAROL_W, TREASURY) === 500_000 && memoOf(sb).includes(`cleopad:swap:${userHash('did:privy:carol')}`) && sb.feePayer.toBase58() === CAROL_W, JSON.stringify(r).slice(0, 300));
  r = await build(L2.mint, 'buy', String(0.1 * LAMPORTS)); check('swap/build: curva completa -> 409', r.status === 409, JSON.stringify(r));
  r = await call('/swap/build', { method: 'POST', body: { mint: L1.mint, side: 'buy', amount: '1000', slippageBps: 100, wallet: CAROL_W } }); check('swap/build sin sesión -> 401', r.status === 401);

  // ───────── Mis monedas y cobro del creador ─────────
  r = await call('/dbc/mine', { token: carolTok });
  check('dbc/mine: las 4 monedas de carol y sus comisiones de creador por cobrar', r.status === 200 && r.json.items.length === 4 && Math.abs(r.json.creatorUnclaimedSol - 0.035) < 1e-9, JSON.stringify(r.json).slice(0, 300));
  r = await call('/dbc/mine', { token: bobTok }); check('dbc/mine: bob no tiene monedas', r.status === 200 && r.json.items.length === 0);
  r = await call('/dbc/mine'); check('dbc/mine sin sesión -> 401', r.status === 401);
  r = await call('/dbc/claim-creator', { method: 'POST', token: carolTok, body: { wallet: CAROL_W } });
  const ct = r.status === 200 && r.json.transactions.length ? legacy(r.json.transactions[0].transaction) : null;
  check('claim-creator: arma el cobro firmado por el CREADOR (su wallet paga y firma)', r.status === 200 && r.json.transactions.length === 1 && ct && hasDbc(ct) && ct.feePayer.toBase58() === CAROL_W && Math.abs(r.json.totalSol - 0.035) < 1e-9, JSON.stringify(r).slice(0, 300));
  r = await call('/dbc/claim-creator', { method: 'POST', token: bobTok, body: { wallet: PRIVY_WALLETS['did:privy:bob2'][0] } }); check('claim-creator: quien no creó nada no obtiene transacciones', r.status === 200 && r.json.transactions.length === 0, JSON.stringify(r));


  // ───────── Imágenes: el creador edita su moneda; un moderador puede ocultar la imagen ─────────
  console.log('\n--- Imágenes de monedas: editar, /api/logo y moderación ---');
  const PNG2 = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAFklEQVR42mP8z8Dwn4GBgYGJAQoAHxcCAr7FQ+sAAAAASUVORK5CYII=';
  r = await call('/dbc/update', { method: 'POST', body: { mint: L1.mint, description: 'x' } }); check('update sin sesión -> 401', r.status === 401);
  r = await call('/dbc/update', { method: 'POST', token: bobTok, body: { mint: L1.mint, description: 'robo' } }); check('update: solo el creador (otro usuario -> 404, no filtra nada)', r.status === 404, JSON.stringify(r));
  r = await call('/dbc/update', { method: 'POST', token: carolTok, body: { mint: L1.mint } }); check('update: sin cambios -> 400', r.status === 400, JSON.stringify(r));
  r = await call('/dbc/update', { method: 'POST', token: carolTok, body: { mint: L1.mint, twitter: 'javascript:alert(1)' } }); check('update: red social peligrosa -> 400', r.status === 400);
  r = await call('/dbc/update', { method: 'POST', token: carolTok, body: { mint: L1.mint, image: 'data:image/svg+xml;base64,PHN2Zy8+' } }); check('update: SVG (XSS) y no-imágenes -> 400', r.status === 400);
  r = await call('/dbc/update', { method: 'POST', token: carolTok, body: { mint: L1.mint, image: 'data:image/png;base64,' + Buffer.from('<script>alert(1)</script>').toString('base64') } }); check('update: bytes que no son PNG aunque digan serlo -> 400', r.status === 400);
  r = await call('/dbc/update', { method: 'POST', token: carolTok, body: { mint: L1.mint, image: 'data:image/png;base64,' + Buffer.alloc(950_000, 1).toString('base64') } }); check('update: imagen sobre el límite de 900 KB -> 400', r.status === 400);
  const storedBefore = STORED.length;
  r = await call('/dbc/update', { method: 'POST', token: carolTok, body: { mint: L1.mint, description: 'Descripción nueva 🐱', twitter: '@gato_nuevo', image: PNG2 } });
  const newImg = r.json?.imageUrl;
  check('update: el creador cambia imagen, descripción y redes', r.status === 200 && r.json.launchpad.description === 'Descripción nueva 🐱' && r.json.launchpad.twitter === 'https://x.com/gato_nuevo' && newImg && newImg !== L1.imageUrl && /\.png$/.test(newImg), JSON.stringify(r).slice(0, 300));
  const rowL1 = db.dbc_launches.find((x) => x.mint === L1.mint);
  const metaRewrite = STORED.slice(storedBefore).find((o) => o.type?.includes('json'));
  check('update: la imagen nueva y el JSON de metadatos (misma URL on-chain) se guardaron en el bucket', STORED.length >= storedBefore + 2 && metaRewrite && metaRewrite.path === rowL1.metadata_uri.split('/launch-assets/')[1] && JSON.parse(metaRewrite.text).image === newImg && JSON.parse(metaRewrite.text).description === 'Descripción nueva 🐱' && r.json.metadataUpdated === true, JSON.stringify(metaRewrite));
  r = await call('/dbc/update', { method: 'POST', token: carolTok, body: { mint: L1.mint, description: 'otra' } }); check('update: límite de frecuencia (429 si edita dos veces seguidas)', r.status === 429, JSON.stringify(r));
  r = await fetch(`${B0}/api/logo/${L1.mint}`, { redirect: 'manual' }); check('/api/logo/:mint: la imagen del creador manda y se sirve en toda la app (302 a su imagen)', r.status === 302 && r.headers.get('location') === newImg, `${r.status} ${r.headers.get('location')}`);
  r = await call(`/dbc/token/${L1.mint}`); check('dbc/token: devuelve la imagen nueva', r.status === 200 && r.json.imageUrl === newImg && r.json.launchpad.imageHidden === false, JSON.stringify(r.json).slice(0, 200));

  // Moderación
  db.staff_roles.push({ user_id: 'did:privy:bob2', role: 'moderator', granted_by: 'admin' });
  r = await call('/dbc/image/hide', { method: 'POST', body: { mint: L4.mint, hidden: true } }); check('image/hide sin sesión -> 401', r.status === 401);
  r = await call('/dbc/image/hide', { method: 'POST', token: aliceTok, body: { mint: L4.mint, hidden: true } }); check('image/hide: usuario normal -> 403', r.status === 403);
  r = await call('/dbc/image/hide', { method: 'POST', token: carolTok, body: { mint: L4.mint, hidden: true } }); check('image/hide: ni el propio creador puede moderarse (403)', r.status === 403);
  const storedBeforeHide = STORED.length;
  r = await call('/dbc/image/hide', { method: 'POST', token: bobTok, body: { mint: L4.mint, hidden: true } }); check('image/hide: un moderador oculta la imagen', r.status === 200 && r.json.hidden === true && db.dbc_launches.find((x) => x.mint === L4.mint).image_hidden === true && db.dbc_launches.find((x) => x.mint === L4.mint).image_hidden_by === 'did:privy:bob2', JSON.stringify(r));
  const hideMeta = STORED.slice(storedBeforeHide).find((o) => o.type?.includes('json'));
  check('image/hide: los metadatos pasan al logo de CLEOPAD', hideMeta && /pwa-512\.png$/.test(JSON.parse(hideMeta.text).image), hideMeta?.text);
  r = await fetch(`${B0}/api/logo/${L4.mint}`, { redirect: 'manual' }); check('/api/logo/:mint: imagen oculta -> 404 (se ven las iniciales de color en toda la app)', r.status === 404, String(r.status));
  r = await call(`/dbc/token/${L4.mint}`); check('dbc/token: imagen oculta -> sin imageUrl y marcada', r.status === 200 && r.json.imageUrl === null && r.json.launchpad.imageHidden === true, JSON.stringify(r.json).slice(0, 200));
  r = await call('/dbc/image/hide', { method: 'POST', token: adminTok, body: { mint: L4.mint, hidden: false } }); check('image/hide: el admin vuelve a mostrarla', r.status === 200 && db.dbc_launches.find((x) => x.mint === L4.mint).image_hidden === false);
  r = await call('/dbc/image/hide', { method: 'POST', token: adminTok, body: { mint: addrOf(), hidden: true } }); check('image/hide: moneda que no es de CLEOPAD -> 404', r.status === 404);
  db.staff_roles.splice(db.staff_roles.findIndex((x) => x.user_id === 'did:privy:bob2'), 1);

  // ───────── Fundador: config, cobro de comisiones ─────────
  r = await call('/admin/dbc'); check('admin/dbc sin sesión -> 401', r.status === 401);
  r = await call('/admin/dbc', { token: aliceTok }); check('admin/dbc como usuario normal -> 403', r.status === 403);
  r = await call('/admin/dbc', { token: adminTok });
  check('admin/dbc: resumen (monedas, graduadas, comisiones del partner, cobro manual)', r.status === 200 && r.json.launches === 4 && r.json.graduated === 1 && r.json.autoClaim === false && r.json.claimMode === 'treasury' && Math.abs(r.json.claimableTradingSol - 0.05) < 1e-9 && r.json.creationUnclaimed === 4 && Math.abs(r.json.claimableCreationSol - 4 * 0.009) < 1e-9, JSON.stringify(r.json).slice(0, 400));
  r = await call('/admin/dbc/config/build', { method: 'POST', token: adminTok, body: { wallet: addrOf() } }); check('config/build: ya existe una config -> 409 (no se duplica)', r.status === 409, JSON.stringify(r));
  const ADMIN_W = addrOf();
  r = await call('/admin/dbc/config/build', { method: 'POST', token: adminTok, body: { wallet: ADMIN_W, force: true, claimer: 'treasury' } });
  const cb = r.status === 200 ? legacy(r.json.transaction) : null;
  check('config/build (forzado): crea la config con cobradora = tesorería, paga y firma el admin, la clave de la config firma en el servidor', r.status === 200 && r.json.feeClaimer === TREASURY && cb && hasDbc(cb) && cb.feePayer.toBase58() === ADMIN_W && cb.signatures.some((s) => s.publicKey.toBase58() === r.json.config && s.signature), JSON.stringify(r).slice(0, 300));
  r = await call('/admin/dbc/config/build', { method: 'POST', token: adminTok, body: { wallet: ADMIN_W, force: true, claimer: 'payout' } }); check('config/build con cobradora «payout»: cobro automático por la wallet de pagos', r.status === 200 && r.json.feeClaimer === HOT, JSON.stringify(r).slice(0, 200));
  r = await call('/admin/dbc/config/build', { method: 'POST', token: aliceTok, body: { wallet: ADMIN_W } }); check('config/build como usuario normal -> 403', r.status === 403);
  r = await call('/admin/dbc/config/confirm', { method: 'POST', token: adminTok, body: { config: CFG_HOT, claimer: 'treasury', force: true } }); check('config/confirm: la cobradora on-chain no coincide con la elegida -> 400', r.status === 400, JSON.stringify(r));
  r = await call('/admin/dbc/config/confirm', { method: 'POST', token: adminTok, body: { config: addrOf(), claimer: 'treasury', force: true } }); check('config/confirm: config que no existe on-chain -> error', r.status >= 400, JSON.stringify(r));
  r = await call('/admin/dbc/config/confirm', { method: 'POST', token: adminTok, body: { config: CFG_HOT, claimer: 'payout', force: true } }); check('config/confirm: verifica on-chain y guarda la dirección en Supabase', r.status === 201 && r.json.feeClaimer === HOT && db.dbc_settings.some((s) => s.key === 'config' && s.value === CFG_HOT), JSON.stringify(r));
  r = await call('/admin/dbc/claim/build', { method: 'POST', token: aliceTok, body: {} }); check('claim/build como usuario normal -> 403', r.status === 403);
  r = await call('/admin/dbc/claim/build', { method: 'POST', token: adminTok, body: {} });
  const cl = r.status === 200 ? r.json.transactions.map((x) => ({ ...x, tx: legacy(x.transaction) })) : [];
  check('claim/build: cobro de comisiones de trading y de tarifas de creación, firmado por la cobradora (tesorería)', r.status === 200 && cl.some((x) => x.kind === 'trading') && cl.some((x) => x.kind === 'creation') && cl.every((x) => hasDbc(x.tx) && x.tx.feePayer.toBase58() === TREASURY) && Math.abs(r.json.tradingSol - 0.05) < 1e-9 && r.json.creationFees === 4, JSON.stringify(r).slice(0, 300));
  const claimBody = (signature, kind, pools) => ({ signature, kind, pools, lamports: 50_000_000 });
  const signerTx = (signer) => sigTx({ payer: signer, instructions: [] });
  r = await call('/admin/dbc/claim/confirm', { method: 'POST', token: adminTok, body: claimBody(signerTx(addrOf()), 'creation', [L1.pool]) }); check('claim/confirm: la tx no la firmó la cobradora -> 400', r.status === 400, JSON.stringify(r));
  const csig = signerTx(TREASURY);
  r = await call('/admin/dbc/claim/confirm', { method: 'POST', token: adminTok, body: claimBody(csig, 'creation', [L1.pool, L2.pool]) }); check('claim/confirm: registra el cobro y marca la tarifa de creación como cobrada', r.status === 200 && db.dbc_claims.some((c) => c.signature === csig) && db.dbc_launches.filter((x) => x.creation_fee_claimed).length === 2, JSON.stringify(r));
  r = await call('/admin/dbc/claim/build', { method: 'POST', token: adminTok, body: {} }); check('claim/build: ya no vuelve a cobrar la tarifa de creación de esos pools', r.status === 200 && r.json.creationFees === 2, JSON.stringify(r).slice(0, 200));

  // ───────── Cron: sincroniza, avisa, cobra solo (cobradora = wallet de pagos) y respalda la graduación ─────────
  console.log('\n--- Lanzamientos DBC: cron ---');
  const mkRow = (symbol, mint, extra = {}) => { const id = 9000 + db.dbc_launches.length; db.dbc_launches.push({ id, user_id: 'did:privy:carol', wallet: CAROL_W, mint, pool: poolAddress(mint, CFG_HOT), config: CFG_HOT, name: symbol, symbol, description: null, image_url: 'https://x/y.png', metadata_uri: 'https://x/y.json', twitter: null, telegram: null, website: null, dev_buy_lamports: 0, status: 'live', created_at: new Date().toISOString(), confirmed_at: new Date().toISOString(), creation_fee_claimed: false, quote_reserve_lamports: 0, threshold_lamports: 0, curve_complete: false, migrated: false, completed_at: null, migrated_at: null, migration_attempted_at: null, price_sol: null, market_cap_sol: null, partner_unclaimed_lamports: 0, creator_unclaimed_lamports: 0, ...extra }); return db.dbc_launches.at(-1); };
  db.dbc_launches.length = 0; db.notifications.length = 0; SENT.length = 0;
  const C1 = addrOf(), C2 = addrOf(), C3 = addrOf(), C4 = addrOf();
  const row1 = mkRow('CRON1', C1), row2 = mkRow('CRON2', C2), row3 = mkRow('CRON3', C3, { curve_complete: true, completed_at: new Date(Date.now() - 3600_000).toISOString() });
  const row4 = mkRow('CRON4', C4, { curve_complete: true, completed_at: new Date(Date.now() - 3600_000).toISOString() });
  ACCOUNTS[row4.pool] = poolAccount({ config: CFG_HOT, mint: C4, creator: CAROL_W, reserve: THRESHOLD_LAMPORTS, finished: true });
  ACCOUNTS[row1.pool] = poolAccount({ config: CFG_HOT, mint: C1, creator: CAROL_W, reserve: 50 * LAMPORTS, partnerFee: 200_000_000, creatorFee: 100_000_000 });
  ACCOUNTS[row2.pool] = poolAccount({ config: CFG_HOT, mint: C2, creator: CAROL_W, reserve: THRESHOLD_LAMPORTS, finished: true });
  ACCOUNTS[row3.pool] = poolAccount({ config: CFG_HOT, mint: C3, creator: CAROL_W, reserve: THRESHOLD_LAMPORTS, migrated: true, finished: true });
  const tc0 = performance.now();
  RPC.hotBalance = 6_000_000_000; // colchón del cron de pruebas = 5 SOL: 1 SOL de excedente
  await runCron();
  console.log(`  ⏱ ciclo completo del cron (4 curvas, 3 cobros/migraciones firmados) ${Math.round(performance.now() - tc0)} ms de pared`);
  const r1 = db.dbc_launches.find((x) => x.id === row1.id), r2 = db.dbc_launches.find((x) => x.id === row2.id), r3 = db.dbc_launches.find((x) => x.id === row3.id);
  check('cron: sincroniza reservas, comisiones por cobrar y progreso de cada curva', Number(r1.quote_reserve_lamports) === 50 * LAMPORTS && Number(r1.threshold_lamports) === THRESHOLD_LAMPORTS && Number(r1.creator_unclaimed_lamports) === 100_000_000 && r1.synced_at, JSON.stringify(r1));
  check('cron: marca la curva llena (con fecha) y la graduada', r2.curve_complete === true && r2.completed_at && r3.migrated === true && r3.migrated_at, JSON.stringify([r2, r3]));
  check('cron: avisa al creador cuando su curva se llena y cuando se gradúa (tipo launch)', db.notifications.some((n) => n.kind === 'launch' && n.user_id === 'did:privy:carol' && /CRON2.*llenó/.test(n.title) && n.mint === C2) && db.notifications.some((n) => n.kind === 'launch' && /CRON3.*graduó/.test(n.title) && n.mint === C3), JSON.stringify(db.notifications.map((n) => n.title)));
  const decs = SENT.map((b) => t.decodeTx(b));
  const sysTransfers = (d) => d.msg.instructions.filter((ix) => d.keys[ix.programAddressIndex] === '11111111111111111111111111111111' && Buffer.from(ix.data).readUInt32LE(0) === 2).map((ix) => ({ to: d.keys[ix.accountIndices[1]], lamports: Number(Buffer.from(ix.data).readBigUInt64LE(4)) }));
  const claimTx = decs.find((d) => sysTransfers(d).some((x) => x.to === TREASURY && x.lamports === 200_000_000));
  check('cron: cobra solo las comisiones del partner (0.2 SOL) con la wallet de pagos como cobradora y las manda DIRECTO a la tesorería', claimTx && claimTx.keys[0] === HOT && claimTx.tx.signatures[HOT] instanceof Uint8Array && claimTx.keys.includes(DBC_PROGRAM), `${SENT.length} txs; ${JSON.stringify(decs.map((d) => sysTransfers(d)))}`);
  check('cron: registra el cobro automático en dbc_claims', db.dbc_claims.some((c) => c.kind === 'auto' && Number(c.lamports) === 200_000_000 && c.pools.includes(row1.pool)), JSON.stringify(db.dbc_claims));
  const creationTx = decs.find((d) => sysTransfers(d).some((x) => x.to === TREASURY && x.lamports === 9_000_000 * 4));
  check('cron: cobra una vez la tarifa de creación on-chain (90 % de 0.01 SOL por pool, 4 pools) y la manda a la tesorería', creationTx && creationTx.keys[0] === HOT && db.dbc_launches.every((x) => x.creation_fee_claimed === true), `${JSON.stringify(decs.map((d) => sysTransfers(d)))} ${JSON.stringify(db.dbc_launches.map((x) => x.creation_fee_claimed))}`);
  const migTx = decs.find((d) => d.keys[0] === HOT && d.keys.includes(DBC_PROGRAM) && sysTransfers(d).length === 0 && d !== claimTx && d !== creationTx);
  check('cron: respaldo de graduación — migra a DAMM v2 una curva llena que Meteora no migró en 10 min (firma la wallet de pagos)', migTx && db.dbc_claims.some((c) => c.kind === 'migration' && c.pools.includes(row4.pool)) && db.dbc_launches.find((x) => x.id === row4.id).migration_attempted_at, `${SENT.length} ${JSON.stringify(db.dbc_claims.map((c) => c.kind))}`);
  const migCount = SENT.length;
  const attempted = db.dbc_launches.find((x) => x.id === row3.id);
  check('cron: la curva graduada no se intenta migrar otra vez', !attempted.migration_attempted_at);
  const beforeSent = SENT.length; void migCount;
  const sweepTx = decs.find((d) => d.keys[0] === HOT && sysTransfers(d).length === 1 && sysTransfers(d)[0].to === TREASURY && !d.keys.includes(DBC_PROGRAM));
  check('cron: barre a la tesorería el excedente sobre el colchón (6 SOL − 5 SOL de colchón − deuda a referidores) y lo registra', sweepTx && sysTransfers(sweepTx)[0].lamports > 500_000_000 && sysTransfers(sweepTx)[0].lamports < 1_000_000_000 && db.dbc_claims.some((c) => c.kind === 'sweep'), JSON.stringify(decs.map((d) => sysTransfers(d))));
  ACCOUNTS[row1.pool] = poolAccount({ config: CFG_HOT, mint: C1, creator: CAROL_W, reserve: 50 * LAMPORTS, partnerFee: 0, creatorFee: 100_000_000 });
  RPC.hotBalance = 5_000_000_000; // justo el colchón: nada que barrer
  await runCron();
  check('cron: sin comisiones nuevas, sin excedente ni curvas atascadas no envía nada (la migración no se reintenta antes de 30 min)', SENT.length === beforeSent, `${SENT.length} vs ${beforeSent}`);
  check('cron: el panel del cron registró la tarea dbc', db.cron_runs.some((c) => c.task === 'dbc' && c.ok === true), JSON.stringify(db.cron_runs.map((c) => [c.task, c.ok])));

  // Cobro con la wallet de pagos POR DEBAJO de su colchón: lo cobrado primero rellena el colchón; solo se reenvía el resto a la tesorería.
  ACCOUNTS[row1.pool] = poolAccount({ config: CFG_HOT, mint: C1, creator: CAROL_W, reserve: 50 * LAMPORTS, partnerFee: 200_000_000, creatorFee: 100_000_000 });
  RPC.hotBalance = 4_950_000_000; // 0.05 SOL por debajo del colchón
  const beforeC = SENT.length;
  await runCron();
  const decC = SENT.slice(beforeC).map((b) => t.decodeTx(b));
  const claimC = decC.find((d) => d.keys.includes(DBC_PROGRAM) && sysTransfers(d).some((x) => x.to === TREASURY));
  const fwd = claimC ? sysTransfers(claimC).find((x) => x.to === TREASURY).lamports : -1;
  check('cron: con la wallet de pagos bajo su colchón, se queda con lo necesario del cobro (0.05 SOL) y reenvía solo el resto a la tesorería', fwd > 100_000_000 && fwd < 200_000_000, `reenviado=${fwd} txs=${decC.length}`);
  RPC.hotBalance = 5_000_000_000;

  // ───────── Auto-arranque: el cron crea SOLO la config (pagador y cobradora = wallet de pagos) y la guarda en Supabase ─────────
  console.log('\n--- Lanzamientos DBC: auto-arranque (config creada por el cron) ---');
  db.dbc_launches.length = 0; db.dbc_settings.length = 0; db.dbc_claims.length = 0;
  const summaryOf = () => db.cron_runs.find((c) => c.task === 'dbc')?.summary;
  RPC.hotBalance = 2_000_000; // 0.002 SOL: no alcanza para el rent de la config
  let b0 = SENT.length;
  await runCron2();
  check('auto-arranque: con la wallet de pagos casi vacía espera (no envía nada) y lo explica', SENT.length === b0 && /se rellena sola/.test(summaryOf()?.skipped ?? ''), JSON.stringify(summaryOf()));
  RPC.hotBalance = 5_000_000_000;
  db.dbc_settings.push({ key: 'config_lock', value: `${new Date().toISOString()}|${addrOf()}` });
  b0 = SENT.length;
  await runCron2();
  check('auto-arranque: con un candado reciente (otra ejecución creándola) no duplica la config', !SENT.slice(b0).some((x) => t.decodeTx(x).keys.includes(DBC_PROGRAM)) && !db.dbc_settings.some((x) => x.key === 'config'), JSON.stringify(db.dbc_settings));
  db.dbc_settings.length = 0;
  RPC.onSend = (b64) => { // al "confirmarse", la config existe on-chain en la dirección que generó el servidor
    const tx = Transaction.from(Buffer.from(b64, 'base64'));
    if (tx.signatures.length === 2 && tx.instructions.some((ix) => ix.programId.toBase58() === DBC_PROGRAM)) {
      const signers = tx.signatures.map((x) => x.publicKey.toBase58()).filter((k) => k !== HOT);
      for (const k of signers) ACCOUNTS[k] = configAccount({ feeClaimer: HOT, leftover: TREASURY });
      RPC.createdConfig = signers[0];
    }
  };
  b0 = SENT.length;
  await runCron2();
  const created = SENT.slice(b0).map((b) => t.decodeTx(b)).find((d) => d.keys.includes(DBC_PROGRAM) && RPC.createdConfig && d.keys.includes(RPC.createdConfig));
  const saved = db.dbc_settings.find((x) => x.key === 'config');
  check('auto-arranque: crea la config con la wallet de pagos como pagadora y firmante, y la clave de la config', created && created.keys[0] === HOT && created.tx.signatures[HOT] instanceof Uint8Array && created.tx.signatures[RPC.createdConfig] instanceof Uint8Array, `${RPC.createdConfig} ${SENT.length - b0}`);
  check('auto-arranque: guarda DBC_CONFIG en dbc_settings, libera el candado y registra la creación', saved && saved.value === RPC.createdConfig && !db.dbc_settings.some((x) => x.key === 'config_lock') && db.dbc_claims.some((c) => c.kind === 'config') && summaryOf()?.configCreated === RPC.createdConfig, JSON.stringify([db.dbc_settings, summaryOf()]));
  b0 = SENT.length;
  await runCron2();
  const metaTx = SENT.slice(b0).map((b) => t.decodeTx(b));
  check('auto-arranque: en el siguiente ciclo publica el perfil de socio de CLEOPAD en Meteora (también firmado por la wallet de pagos) y no repite la config', metaTx.length >= 1 && metaTx.every((d) => d.keys[0] === HOT) && db.dbc_settings.find((x) => x.key === 'partner_metadata')?.value === 'done' && db.dbc_settings.filter((x) => x.key === 'config').length === 1, JSON.stringify([db.dbc_settings, summaryOf()]));
  RPC.onSend = null;
  r = await call('/dbc/config', { }); void r;
}
