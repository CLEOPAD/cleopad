// Pruebas de seguridad: matriz de autenticación de TODOS los endpoints privados/admin, límites, nombres reservados, avatar y cuerpo grande.
export async function runSecuritySuite(t) {
  const { call, check, sign, adminTok } = t;
  console.log('\n--- Seguridad ---');
  const carol = await sign('did:privy:carol');
  const eve = await sign('did:privy:eve-sec');
  const VALID = '11111111111111111111111111111112';
  const PRIVATE = [
    ['POST', '/calls'], ['POST', '/calls/1/like'], ['DELETE', '/calls/1/like'], ['POST', '/calls/1/boost'],
    ['GET', '/saved-tokens'], ['POST', '/saved-tokens'], ['DELETE', `/saved-tokens/${VALID}`],
    ['GET', '/launch-drafts'], ['POST', '/launch-drafts'], ['POST', '/launch-drafts/1/submit'],
    ['GET', '/profile'], ['PUT', '/profile'], ['POST', '/profile/avatar'], 
    ['POST', '/fees/intent'], ['GET', '/verification-requests'], ['POST', '/verification-requests'],
    ['POST', '/swap/build'], ['POST', '/trades'], ['GET', '/trades'],
    ['GET', '/follows'], ['POST', '/follows/did:privy:x'], ['DELETE', '/follows/did:privy:x'],
    ['GET', '/alerts'], ['POST', '/alerts'], ['DELETE', '/alerts/1'], ['GET', '/notifications'], ['POST', '/notifications/read'],
    ['GET', '/referrals/me'], ['POST', '/referrals/claim'], ['POST', '/push/subscribe'], ['DELETE', '/push/subscribe'],
    ['POST', '/dbc/prepare'], ['POST', '/dbc/confirm'], ['GET', '/dbc/mine'], ['POST', '/dbc/claim-creator'], ['POST', '/dbc/update'], ['POST', '/dbc/image/hide'],
  ];
  const ADMIN = [
    ['GET', '/admin/overview'], ['POST', '/admin/tokens'], ['POST', '/admin/users'], ['POST', '/admin/requests/1/approve'], ['POST', '/admin/requests/1/reject'],
    ['GET', '/admin/staff'], ['POST', '/admin/staff'], ['DELETE', '/admin/staff/did:privy:x'],
    ['GET', '/admin/dbc'], ['POST', '/admin/dbc/config/build'], ['POST', '/admin/dbc/config/confirm'], ['POST', '/admin/dbc/partner-metadata/build'],
    ['POST', '/admin/dbc/claim/build'], ['POST', '/admin/dbc/claim/confirm'],
  ];
  const bad = [];
  for (const [method, path] of PRIVATE) {
    const none = await call(path, { method, body: method === 'GET' ? undefined : {} });
    const junk = await call(path, { method, token: 'eyJhbGciOiJFUzI1NiJ9.e30.x', body: method === 'GET' ? undefined : {} });
    if (none.status !== 401 || junk.status !== 401) bad.push(`${method} ${path} → ${none.status}/${junk.status}`);
  }
  check(`auth: ${PRIVATE.length} endpoints privados responden 401 sin sesión y con token falso`, bad.length === 0, bad.join('; '));
  const bad2 = [];
  for (const [method, path] of ADMIN) {
    const none = await call(path, { method, body: method === 'GET' ? undefined : {} });
    const user = await call(path, { method, token: carol, body: method === 'GET' ? undefined : {} });
    if (none.status !== 401 || user.status !== 403) bad2.push(`${method} ${path} → ${none.status}/${user.status}`);
  }
  check(`auth: ${ADMIN.length} endpoints de admin → 401 sin sesión y 403 para un usuario normal`, bad2.length === 0, bad2.join('; '));

  // Cuerpo gigante (por la cabecera content-length)
  const big = await fetch(`${process.env.BASE}/api/calls`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${carol}` }, body: JSON.stringify({ text: 'x'.repeat(2_100_000) }) });
  check('cuerpo JSON > 2 MB → 413', big.status === 413, String(big.status));

  // Nombres reservados
  let r = await call('/calls', { method: 'POST', token: eve, body: { text: 'hola', authorHandle: 'CLEOPAD Soporte' } });
  check('calls: un usuario normal no puede publicar como "CLEOPAD Soporte" (400)', r.status === 400, `${r.status}`);
  r = await call('/calls', { method: 'POST', token: eve, body: { text: 'hola', authorHandle: 'C l e o p a d' } });
  check('calls: variantes con espacios también se bloquean', r.status === 400, `${r.status}`);
  r = await call('/profile', { method: 'PUT', token: eve, body: { wallet_address: VALID, username: 'Fundador' } });
  check('profile: username reservado → 400', r.status === 400, `${r.status}`);
  r = await call('/profile', { method: 'PUT', token: eve, body: { wallet_address: VALID, username: 'mario_cripto' } });
  check('profile: username normal → 200', r.status === 200, `${r.status}`);
  r = await call('/profile', { method: 'PUT', token: adminTok, body: { wallet_address: VALID, username: 'CLEOPAD Oficial' } });
  check('profile: el equipo SÍ puede usar nombres reservados', r.status === 200, `${r.status}`);

  // Avatar externo (rastreo)
  r = await call('/profile', { method: 'PUT', token: eve, body: { wallet_address: VALID, avatar_url: 'https://evil.example/pixel.png?x=1' } });
  check('profile: avatar en dominio externo → 400', r.status === 400, `${r.status}`);
  r = await call('/profile', { method: 'PUT', token: eve, body: { wallet_address: VALID, avatar_url: '/avatars/03.svg' } });
  check('profile: avatar de CLEOPAD → 200', r.status === 200, `${r.status}`);

  // Límite de calls: 10 por 10 min
  const spam = await sign('did:privy:spammer');
  let last = 0; let n = 0;
  for (let i = 0; i < 12; i++) { r = await call('/calls', { method: 'POST', token: spam, body: { text: `spam ${i}` } }); if (r.status === 201) n++; last = r.status; }
  check('calls: máximo 10 publicaciones cada 10 min (429 después)', n === 10 && last === 429, `${n} ok, último ${last}`);
  // Límite de borradores
  let nd = 0; let lastd = 0;
  for (let i = 0; i < 12; i++) { r = await call('/launch-drafts', { method: 'POST', token: spam, body: { name: `N${i}`, symbol: 'AB' } }); if (r.status === 201) nd++; lastd = r.status; }
  check('launch-drafts: máximo 10 por hora (429 después)', nd === 10 && lastd === 429, `${nd} ok, último ${lastd}`);

  // Validaciones de entrada que llegan a URLs externas (SSRF)
  for (const p of ['/tokens/..%2F..%2Fx/safety', '/portfolio/not_base58!', '/tokens/%2e%2e/chart']) {
    r = await call(p);
    check(`entrada maliciosa ${p} → 4xx sin llamar a terceros`, r.status >= 400 && r.status < 500, `${r.status}`);
  }
}
