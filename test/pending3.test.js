import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { J } from './world.js';
import { seed } from './pend-helper.js';

test('[RPT-01] relatorios: filtros, colunas personalizadas, salvos, exportacao CSV/JSON com neutralizacao de formula, dado pessoal so com coluna explicita', async () => {
  const { a, call, P, buy, org } = await seed();
  try {
    await P('R1', { title: '=SUM(1+1)' }); await P('R2');
    await buy([{ sku: 'R1-A', qty: 2 }], { customer: { email: 'a@x.com' } }); await buy([{ sku: 'R2-A', qty: 1 }], { customer: { email: 'b@x.com' } });
    const run = (q) => call('GET', `report-builder/run?${q}`);
    const all = J(await run('type=orders')); assert.equal(all.count, 2); assert.ok(!all.columns.includes('customerEmail'), 'dado pessoal fora do padrao'); assert.ok(all.rows.every((r) => r.status === 'paid'));
    assert.equal(J(await run('type=orders&sku=R2-A')).count, 1); assert.equal(J(await run('type=orders&minCents=11000')).count, 1); assert.equal(J(await run('type=orders&method=card')).count, 2); assert.equal(J(await run('type=orders&status=refunded')).count, 0);
    const pii = J(await run('type=orders&columns=id,customerEmail')); assert.deepEqual(pii.columns, ['id', 'customerEmail']); assert.ok(pii.rows.some((r) => r.customerEmail === 'a@x.com'));
    assert.equal((await run('type=orders&columns=id,hack')).status, 400); assert.equal((await run('type=zzz')).status, 400); assert.equal((await run('type=orders&from=2030-01-01&to=2020-01-01')).status, 400);
    const prods = J(await run('type=products&columns=sku,title,unitsSold,revenueCents')); assert.equal(prods.rows.find((r) => r.sku === 'R1').unitsSold, 2);
    const csv = await run('type=products&format=csv&columns=sku,title'); assert.equal(csv.status, 200); assert.match(csv.text, /^sku,title\n/); assert.ok(!/(^|,)=SUM/m.test(csv.text), 'formula neutralizada'); assert.match(csv.text, /'=SUM/);
    assert.equal(J(await run('type=payments')).count, 2); assert.equal(J(await run('type=geography')).count, 0);
    const cat = J(await call('GET', 'report-builder/catalog')); assert.deepEqual(cat.types.map((t) => t.id).sort(), ['geography', 'orders', 'payments', 'products', 'reviews']);
    const sv = await call('POST', 'report-builder/saved', { name: 'Vendas pagas', type: 'orders', filters: { status: 'paid', minCents: 11000 }, columns: ['id', 'totalCents'], hiddenBlocks: ['graficos'] }); assert.equal(sv.status, 201);
    const sr = J(await call('GET', `report-builder/saved/${sv.json.id}/run`)); assert.equal(sr.count, 1); assert.deepEqual(sr.columns, ['id', 'totalCents']); assert.equal((await call('GET', `report-builder/saved/${sv.json.id}/run?format=csv`)).status, 200);
    assert.equal((await call('POST', 'report-builder/saved', { name: 'x', type: 'orders', columns: ['nope'] })).status, 400, 'valida ao salvar');
    const T2 = await org('org-r', 'owner-r'); const other = J(await a.call('POST', '/api/stores', { token: T2, body: { name: 'Outra', environment: 'sandbox' } })).id;
    assert.equal(J(await a.call('GET', `/api/stores/${other}/report-builder/saved`, { token: T2 })).length, 0, 'relatorios salvos isolados'); assert.equal((await a.call('GET', `/api/stores/${other}/report-builder/saved/${sv.json.id}/run`, { token: T2 })).status, 404);
    assert.equal((await call('DELETE', `report-builder/saved/${sv.json.id}`)).status, 200);
  } finally { await a.close(); }
});

test('[PRF-01] preferencias avancadas: pedido minimo, maximo de itens/quantidade aplicados no checkout; vitrine protegida por senha (scrypt, token temporario, limite de tentativas)', async () => {
  const { a, call, P } = await seed();
  try {
    await P('PF'); const bad = async (b) => (await call('PUT', 'site/preferences', { preferences: b })).status;
    assert.equal(await bad({ minOrderCents: -1 }), 400); assert.equal(await bad({ nope: 1 }), 400); assert.equal(await bad({ maxItemsPerOrder: 0 }), 400);
    assert.equal(await bad({ minOrderCents: 10000, maxItemsPerOrder: 3, maxQtyPerItem: 2 }), 200);
    const quote = async (items) => { const s = J(await call('POST', 'checkout/sessions', { items })); return call('POST', `checkout/sessions/${s.id}/quote`, { cep: '01310100', shippingId: 'pac-fixture' }); };
    const r1 = await quote([{ sku: 'PF-A', qty: 1 }]); assert.equal(r1.status, 409); assert.match(r1.text, /MIN_ORDER_NOT_MET|CONFLICT|conflito/i); assert.equal((await quote([{ sku: 'PF-A', qty: 3 }])).status, 409, 'maximo por item'); assert.equal((await quote([{ sku: 'PF-A', qty: 2 }])).status, 201, '2 x 5000 = pedido minimo atendido');
    await P('PG'); await call('PUT', 'site/preferences', { preferences: { maxItemsPerOrder: 3 } }); assert.equal((await quote([{ sku: 'PF-A', qty: 2 }, { sku: 'PG-A', qty: 2 }])).status, 409, 'maximo de itens do pedido'); await call('PUT', 'site/preferences', { preferences: {} });
    // senha da vitrine
    const get = (q = '', h = {}) => a.call('GET', `/api/public/shop/loja-p${q}`, { headers: h }); assert.equal((await get()).status, 200);
    assert.equal((await call('PUT', 'site/access', { password: '123' })).status, 400); assert.equal(J(await call('PUT', 'site/access', { password: 'segredo-123' })).protected, true); assert.equal(J(await call('GET', 'site/access')).protected, true);
    assert.equal((await get()).status, 401); assert.equal((await a.call('GET', '/api/public/shop/loja-p/p/sobre')).status, 401); assert.ok(!a.db.prepare('SELECT hash FROM store_access').get().hash.includes('segredo'), 'so hash');
    const un = (password) => a.call('POST', '/api/public/shop/loja-p/unlock', { body: { password } });
    for (let i = 0; i < 5; i += 1) assert.equal((await un('errada')).status, 401); assert.equal((await un('segredo-123')).status, 429, 'bloqueio apos 5 erros');
    a.engine.now = ((orig) => () => orig() + 6 * 60_000)(a.engine.now.bind(a.engine)); // passa o bloqueio sem expirar sessoes: apenas o relogio publico
    const ok = await un('segredo-123'); assert.equal(ok.status, 200, ok.text); const tok = J(ok).token; assert.equal((await get(`?access=${tok}`)).status, 200); assert.equal((await get('', { 'x-shop-access': tok })).status, 200); assert.equal((await get('?access=invalido')).status, 401);
    assert.equal(J(await call('PUT', 'site/access', { password: null })).protected, false); assert.equal((await get()).status, 200); assert.equal(a.db.prepare('SELECT COUNT(*) n FROM store_access_tokens').get().n, 0, 'tokens revogados');
  } finally { await a.close(); }
});

test('[NTF-01] push (campanha aprovada, confirmacao, opt-out, envio simulado), apps fixados, OAuth2 codigo+PKCE para apps de terceiros (escopo limitado, uso unico, revogavel)', async () => {
  const { a, call, org } = await seed();
  try {
    for (const [e, em] of [['https://push.exemplo.com/a', 'a@x.com'], ['https://push.exemplo.com/b', 'b@x.com'], ['https://push.exemplo.com/c', '']]) assert.equal((await call('POST', 'comms/push-subscriptions', { endpoint: e, email: em })).status, 201);
    await call('POST', 'comms/optout', { email: 'b@x.com', channel: 'push' });
    assert.equal((await call('POST', 'push/campaigns', { title: '', body: 'x' })).status, 400); assert.equal((await call('POST', 'push/campaigns', { title: 'Oferta', body: 'Corpo', url: 'javascript:alert(1)' })).status, 400);
    const cp = J(await call('POST', 'push/campaigns', { title: 'Oferta', body: 'Frete gratis hoje', url: '/produto/camiseta' })); assert.equal((await call('POST', `push/campaigns/${cp.id}/send`, { confirm: true })).status, 409, 'sem aprovacao');
    assert.equal((await call('POST', `push/campaigns/${cp.id}/approve`, {})).status, 403, 'quem cria nao aprova'); assert.equal((await call('POST', `push/campaigns/${cp.id}/approve`, { selfApprove: true })).status, 201);
    assert.equal((await call('POST', `push/campaigns/${cp.id}/send`, {})).status, 400, 'confirmacao'); const sent = J(await call('POST', `push/campaigns/${cp.id}/send`, { confirm: true })); assert.equal(sent.result.recipients, 2); assert.equal(sent.result.skippedOptOut, 1); assert.equal(sent.result.realDelivery, false); assert.equal(sent.result.delivery, 'queued_simulated');
    const again = await call('POST', `push/campaigns/${cp.id}/send`, { confirm: true }); assert.equal(again.status, 200); assert.equal(again.json.replayed, true); assert.equal(J(await call('GET', 'push/campaigns')).subscribers, 3);
    // apps fixados
    assert.equal((await call('PUT', 'apps-pins', { apps: ['carrinho-recuperacao'] })).status, 409, 'so instalado'); assert.equal((await call('POST', 'apps/carrinho-recuperacao', { config: { delayMinutes: 30 } })).status, 201);
    assert.equal((await call('PUT', 'apps-pins', { apps: ['inexistente'] })).status, 400); assert.equal((await call('PUT', 'apps-pins', { apps: ['carrinho-recuperacao'] })).status, 200); assert.equal(J(await call('GET', 'apps-pins')).apps[0].id, 'carrinho-recuperacao');
    // OAuth2 + PKCE
    const verifier = crypto.randomBytes(32).toString('base64url'); const challenge = crypto.createHash('sha256').update(verifier).digest().toString('base64url'); const redirect = 'https://app.exemplo.com/cb';
    assert.equal((await call('POST', 'oauth/clients', { name: 'App ERP', redirectUris: ['http://evil.com/cb'], scopes: ['orders.read'] })).status, 400); assert.equal((await call('POST', 'oauth/clients', { name: 'App ERP', redirectUris: [redirect], scopes: ['staff.manage'] })).status, 400, 'escopo administrativo proibido');
    const cl = await call('POST', 'oauth/clients', { name: 'App ERP', redirectUris: [redirect], scopes: ['orders.read', 'catalog.read'] }); assert.equal(cl.status, 201, cl.text); const cid = cl.json.clientId;
    const auth = (b) => call('POST', 'oauth/authorize', { clientId: cid, redirectUri: redirect, codeChallenge: challenge, consent: true, scopes: ['orders.read'], state: 'xyz', ...b });
    assert.equal((await auth({ redirectUri: 'https://outro.com/cb' })).status, 400); assert.equal((await auth({ consent: false })).status, 400); assert.equal((await auth({ scopes: ['catalog.write'] })).status, 400); assert.equal((await auth({ codeChallenge: 'curto' })).status, 400);
    const code = J(await auth({})).code; const tk = (b) => a.call('POST', '/api/oauth/token', { body: { grant_type: 'authorization_code', code, client_id: cid, redirect_uri: redirect, code_verifier: verifier, ...b } });
    assert.equal((await tk({ code_verifier: 'errado' })).status, 400, 'PKCE confere'); assert.equal((await tk({ redirect_uri: 'https://outro.com/cb' })).status, 400);
    const tok = await tk({}); assert.equal(tok.status, 200, tok.text); assert.equal(tok.json.token_type, 'Bearer'); assert.equal(tok.json.scope, 'orders.read'); assert.equal((await tk({})).status, 400, 'codigo de uso unico');
    const orders = await a.call('GET', `/api/stores/${a.db.prepare("SELECT id FROM stores WHERE name='Loja P'").get().id}/orders`, { token: tok.json.access_token }); assert.equal(orders.status, 200, 'token lê pedidos');
    const prod = await a.call('POST', `/api/stores/${a.db.prepare("SELECT id FROM stores WHERE name='Loja P'").get().id}/products`, { token: tok.json.access_token, body: { sku: 'ZZ', title: 'x', priceCents: 1 } }); assert.ok([401, 403].includes(prod.status), 'fora do escopo');
    assert.equal((await call('POST', `oauth/clients/${cid}/revoke`, {})).status, 201); assert.equal((await a.call('GET', `/api/stores/${a.db.prepare("SELECT id FROM stores WHERE name='Loja P'").get().id}/orders`, { token: tok.json.access_token })).status, 401, 'revogar cliente derruba tokens');
    const T2 = await org('org-n', 'owner-n'); const other = J(await a.call('POST', '/api/stores', { token: T2, body: { name: 'Outra', environment: 'sandbox' } })).id; assert.equal((await a.call('GET', `/api/stores/${other}/oauth/clients`, { token: T2 })).json.length, 0);
  } finally { await a.close(); }
});

test('[KRA-05] Kraken imagens: auditoria deterministica, ALT em lote com previa+confirmacao+idempotencia, geracao por IA permanece bloqueada', async () => {
  const { a, call, P } = await seed();
  try {
    await P('IMG1', { title: 'Camiseta Azul' }); await P('IMG2', { title: 'Caneca' }); await P('SEMFOTO');
    const pid = (sku) => J(await_(call('GET', 'products'))).find((p) => p.sku === sku).id; void pid;
    const prods = J(await call('GET', 'products')); const id1 = prods.find((p) => p.sku === 'IMG1').id; const id2 = prods.find((p) => p.sku === 'IMG2').id;
    const ins = (id, url, alt, pos) => a.db.prepare("INSERT INTO product_media(id,store_id,product_id,kind,url,alt,position,created_at) VALUES (?,?,?,?,?,?,?,?)").run(`m${pos}${id}`.slice(0, 20), a.db.prepare("SELECT store_id FROM products WHERE id=?").get(id).store_id, id, 'image', url, alt, pos, new Date().toISOString());
    ins(id1, 'https://c.exemplo.com/1.jpg', '', 1); ins(id1, 'https://c.exemplo.com/2.jpg', '', 2); ins(id2, 'http://c.exemplo.com/3.jpg', 'Caneca branca', 1);
    const tool = (name, input = {}) => call('POST', 'kraken/call', { tool: name, input });
    const au = J(await tool('images.audit')).data; assert.equal(au.images, 3); assert.equal(au.missingAlt.length, 2); assert.equal(au.nonHttps.length, 1); assert.deepEqual(au.productsWithoutImage, ['SEMFOTO']); assert.match(au.note, /nao e analise visual/);
    const pr = J(await tool('images.alt_batch')); assert.equal(pr.status, 'proposal'); assert.equal(pr.preview.count, 2); assert.deepEqual(pr.preview.items.map((x) => x.alt), ['Camiseta Azul', 'Camiseta Azul - foto 2']); assert.equal(a.db.prepare("SELECT COUNT(*) n FROM product_media WHERE alt=''").get().n, 2, 'proposta nao altera nada');
    const cf = await call('POST', `kraken/proposals/${pr.proposalId}/confirm`, {}); assert.equal(cf.status, 201); assert.equal(cf.json.result.updated, 2); assert.equal(a.db.prepare("SELECT COUNT(*) n FROM product_media WHERE alt=''").get().n, 0);
    const rp = await call('POST', `kraken/proposals/${pr.proposalId}/confirm`, {}); assert.equal(rp.json.replayed, true); assert.equal((await tool('images.alt_batch')).status, 409, 'nada a fazer');
    const gen = J(await tool('images.generate')); assert.equal(gen.status, 'refused'); assert.match(gen.reason, /provedor de imagem/); assert.equal(J(await tool('images.edit_background')).status, 'refused');
  } finally { await a.close(); }
});
function await_(x) { return x; }
