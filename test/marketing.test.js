import test from 'node:test';
import assert from 'node:assert/strict';
import { bootApi } from './api-helper.js';
import { createUser } from './identity-shim.js';

async function setup() {
  const a = await bootApi();
  for (const [id, org, roles] of [['approver-a', 'org-a', ['approver']], ['approver-b', 'org-b', ['approver']]]) a.users[id] = { ...createUser(a.engine.db, { id, orgId: org, kind: 'human', roles, projects: '*', password: a.pw, synthetic: true }), orgId: org };
  const t = {}; for (const u of ['owner-a', 'member-a', 'viewer-a', 'owner-b', 'approver-a']) t[u] = await a.login(u);
  const call = (m, u, p, body) => a.call(m, p, { token: t[u], body });
  return { a, t, get: (u, p) => call('GET', u, p), post: (u, p, body = {}) => call('POST', u, p, body) };
}
const M = '/api/marketing';

test('[MKT-01] briefing → estratégia → campanha → calendário; separação de funções; nada é publicado nem gasto', async () => {
  const { a, get, post } = await setup();
  try {
    assert.equal((await post('member-a', `${M}/clients/acme`, { name: 'Cliente Sintético' })).status, 201);
    assert.equal((await post('viewer-a', `${M}/clients/x1`, { name: 'x' })).status, 403);
    const brief = { title: 'Lançamento', client: 'acme', scope: 'campanha de lançamento', objectives: [{ text: 'ROAS mínimo', metric: 'roas', target: 3, by: '2027-01-31' }], channels: ['google-ads', 'email'], personas: [{ name: 'Compradora', source: 'pesquisa interna' }], deliverables: ['3 anúncios'] };
    assert.equal((await post('member-a', `${M}/briefs/lanc`, { ...brief, objectives: [] })).status, 400, 'sem objetivo mensurável');
    assert.equal((await post('member-a', `${M}/briefs/lanc`, { ...brief, personas: [{ name: 'X', source: '' }] })).status, 400, 'persona exige fonte');
    assert.equal((await post('member-a', `${M}/briefs/lanc`, brief)).json.status, 'rascunho');
    assert.equal((await post('member-a', `${M}/briefs/lanc/advance`, { to: 'aprovado' })).status, 409, 'não pula etapas');
    await post('member-a', `${M}/briefs/lanc/advance`, { to: 'aguardando_aprovacao' });
    assert.equal((await post('member-a', `${M}/briefs/lanc/advance`, { to: 'aprovado' })).status, 403, 'membro não aprova');
    assert.equal((await post('approver-a', `${M}/briefs/lanc/advance`, { to: 'aprovado' })).json.status, 'aprovado');
    assert.equal((await post('member-a', `${M}/briefs/lanc`, brief)).status, 409, 'aprovado é imutável');
    assert.equal((await post('member-a', `${M}/strategies/est1`, { brief: 'nao-existe', summary: 's' })).status, 404);
    const st = await post('member-a', `${M}/strategies/est1`, { brief: 'lanc', summary: 'foco em performance', research: [{ finding: 'concorrente X anuncia em busca', source: 'observação manual', kind: 'hipotese' }] }); assert.equal(st.status, 201);
    assert.equal((await post('member-a', `${M}/strategies/est2`, { brief: 'lanc', summary: 's', research: [{ finding: 'f', source: '' }] })).status, 400, 'achado sem fonte');
    // conteúdo e campanha
    await post('member-a', `${M}/brands/marca-a`, { name: 'Marca A' });
    assert.equal((await post('member-a', `${M}/contents/anuncio-1`, { title: 'Anúncio 1', type: 'anuncio', brand: 'marca-a', rights: 'proprio', channels: ['google-ads'], body: 'versão 1' })).json.revisions.length, 1);
    assert.equal((await post('member-a', `${M}/contents/anuncio-1`, { title: 'Anúncio 1', type: 'anuncio', brand: 'marca-a', rights: 'proprio', channels: ['google-ads'], body: 'versão 2' })).json.revisions.length, 2, 'revisão por versão');
    await post('member-a', `${M}/campaigns/camp-1`, { name: 'Camp 1', strategy: 'est1', objective: 'vendas', channels: ['google-ads'], assets: ['anuncio-1'] });
    assert.equal((await post('member-a', `${M}/campaigns/camp-1/advance`, { to: 'aprovada' })).status, 409, 'rascunho não vai direto a aprovada');
    await post('member-a', `${M}/campaigns/camp-1/advance`, { to: 'aguardando_aprovacao' });
    assert.equal((await post('approver-a', `${M}/campaigns/camp-1/advance`, { to: 'aprovada' })).status, 409, 'ativo sem aprovação bloqueia');
    // o conteúdo só aprova com kit aprovado da marca
    assert.equal((await post('approver-a', `${M}/contents/anuncio-1/approve`, { channel: 'google-ads' })).status, 409, 'marca sem kit aprovado');
  } finally { await a.close(); }
});

test('[MKT-02] kit de marca versionado em duas marcas sem vazamento; aprovação com separação; direitos desconhecidos bloqueiam', async () => {
  const { a, get, post } = await setup();
  try {
    for (const b of ['marca-a', 'marca-b']) await post('member-a', `${M}/brands/${b}`, { name: b });
    const kit = (c) => ({ colors: { primaria: c }, fonts: ['Inter'], restrictions: ['não usar sobre fundo vermelho'] });
    assert.equal((await post('member-a', `${M}/brands/marca-a/kits`, { colors: { x: 'vermelho' } })).status, 400);
    assert.equal((await post('member-a', `${M}/brands/marca-a/kits`, kit('#0b5fff'))).json.key, 'marca-a-v1'); await post('member-a', `${M}/brands/marca-b/kits`, kit('#ff0055'));
    assert.equal((await post('member-a', `${M}/kits/marca-a-v1/approve`)).status, 403);
    assert.equal((await post('approver-a', `${M}/kits/marca-a-v1/approve`)).json.status, 'aprovado'); await post('approver-a', `${M}/kits/marca-b-v1/approve`);
    assert.equal((await get('viewer-a', `${M}/brands/marca-a/kit`)).json.colors.primaria, '#0b5fff'); assert.equal((await get('viewer-a', `${M}/brands/marca-b/kit`)).json.colors.primaria, '#ff0055', 'cada marca com seu kit');
    // v2 substitui v1
    await post('member-a', `${M}/brands/marca-a/kits`, kit('#003399')); await post('approver-a', `${M}/kits/marca-a-v2/approve`);
    const ks = (await get('viewer-a', `${M}/kits`)).json; assert.equal(ks.find((k) => k.key === 'marca-a-v1').status, 'substituido'); assert.equal(ks.find((k) => k.key === 'marca-a-v2').status, 'aprovado');
    assert.equal((await post('member-a', `${M}/kits/marca-a-v2/distribute`, { consumer: 'design' })).json.distributedTo[0], 'design'); assert.equal((await post('member-a', `${M}/kits/marca-a-v2/distribute`, { consumer: 'rede-social-x' })).status, 400);
    assert.equal((await post('member-a', `${M}/kits/marca-a-v1/distribute`, { consumer: 'design' })).status, 409, 'kit substituído não distribui');
    // outra organização não vê nada
    assert.equal((await get('owner-b', `${M}/kits`)).json.length, 0); assert.equal((await get('owner-b', `${M}/brands/marca-a/kit`)).status, 404);
    // direitos
    await post('member-a', `${M}/contents/img-1`, { title: 'Imagem', type: 'imagem', brand: 'marca-a', rights: 'desconhecido', channels: ['social'], body: 'arquivo.png' });
    assert.equal((await post('approver-a', `${M}/contents/img-1/approve`, { channel: 'social' })).status, 409, 'direitos não verificados');
    await post('member-a', `${M}/contents/img-1`, { title: 'Imagem', type: 'imagem', brand: 'marca-a', rights: 'licenciado', license: 'banco-x#123', channels: ['social'], body: 'arquivo.png' });
    const ok = await post('approver-a', `${M}/contents/img-1/approve`, { channel: 'social' }); assert.equal(ok.status, 201); assert.equal(ok.json.status, 'aprovado'); assert.equal(ok.json.approvals.social.rev, 2);
  } finally { await a.close(); }
});

test('[MKT-03] analytics: ingestão idempotente, métricas determinísticas, indisponível ≠ zero, moedas separadas, reconciliação', async () => {
  const { a, get, post } = await setup();
  try {
    await post('member-a', `${M}/datasets/ads-dez`, { name: 'Ads dezembro', source: 'export CSV sintético' });
    const csv = 'day,channel,campaign,impressions,clicks,spend,conversions,revenue\n2026-12-01,google,c1,1000,50,100,5,400\n2026-12-02,google,c1,2000,0,60,0,0\n2026-12-01,meta,c2,500,20,,,\n2026-12-01,meta,c3,0,0,10,1,30\n';
    const r1 = (await post('member-a', `${M}/datasets/ads-dez/import`, { csv })).json; assert.equal(r1.inserted, 4); assert.equal(r1.duplicates, 0);
    const r2 = (await post('member-a', `${M}/datasets/ads-dez/import`, { csv })).json; assert.equal(r2.inserted, 0); assert.equal(r2.duplicates, 4, 're-importar é idempotente');
    assert.equal((await post('member-a', `${M}/datasets/ads-dez/import`, { csv: 'day,foo\n2026-12-01,1' })).status, 400, 'coluna desconhecida');
    assert.equal((await post('member-a', `${M}/datasets/ads-dez/import`, { csv: 'day,clicks\n2026-13-99,-1\n' })).json.rejectedCount, 1);
    const m = (await get('viewer-a', `${M}/metrics?dataset=ads-dez&groupBy=channel`)).json; const g = m.groups.find((x) => x.group === 'google'); const mt = m.groups.find((x) => x.group === 'meta');
    assert.equal(g.ctr, 50 / 3000); assert.equal(g.cpc, 160 / 50); assert.equal(g.cpa, 160 / 5); assert.equal(g.roas, 400 / 160); assert.equal(g.roi, (400 - 160) / 160);
    assert.equal(mt.cpa, 10, 'só linhas informadas somam'); assert.equal(mt.revenue, 30);
    const d0 = (await get('viewer-a', `${M}/metrics?dataset=ads-dez&campaign=c3`)).json.groups[0]; assert.equal(d0.ctr, null, 'impressões 0 → indisponível'); assert.equal(d0.cpc, null, 'cliques 0 → indisponível');
    const c2 = (await get('viewer-a', `${M}/metrics?dataset=ads-dez&campaign=c2`)).json.groups[0]; assert.equal(c2.spend, null, 'sem dado de gasto → null, não zero'); assert.equal(c2.roas, null);
    // moedas
    await post('member-a', `${M}/datasets/ads-usd`, { name: 'USD', source: 'sintético', currency: 'USD' }); await post('member-a', `${M}/datasets/ads-usd/import`, { csv: 'day,channel,spend,revenue\n2026-12-01,google,10,50\n' });
    const mix = (await get('viewer-a', `${M}/metrics?groupBy=channel`)).json; assert.equal(mix.mixedCurrency, true); assert.ok(mix.groups.filter((x) => x.group === 'google').length === 2, 'BRL e USD não se somam');
    // reconciliação
    const rec = (await post('member-a', `${M}/datasets/ads-dez/reconcile`, { declared: { spend: 170, clicks: 71 } })).json; assert.equal(rec.reconciled, false); assert.equal(rec.checks.find((c) => c.metric === 'spend').ok, true); assert.equal(rec.checks.find((c) => c.metric === 'clicks').diff, -1);
    assert.equal((await post('member-a', `${M}/datasets/ads-dez/reconcile`, { declared: { spend: 170 } })).json.reconciled, true);
    assert.equal((await get('owner-b', `${M}/metrics?dataset=ads-dez`)).json.rows, 0, 'dados isolados por organização');
  } finally { await a.close(); }
});

test('[MKT-04] SEO: auditoria de fixture local, robots, sitemap e clusters (hipótese), sem crawl externo', async () => {
  const { a, get, post } = await setup();
  try {
    const bad = '<html><head><meta name="robots" content="noindex"></head><body><h1>A</h1><h1>B</h1><h4>x</h4><img src="a.png"><a href="https://x.com">x</a></body></html>';
    const r = (await post('viewer-a', `${M}/seo/audit`, { html: bad, robots: 'User-agent: *\nDisallow: /\nSitemap: https://ex.com/s.xml' })).json; const codes = r.findings.map((f) => f.code);
    for (const c of ['title.missing', 'robots.noindex', 'h1.multiple', 'headings.skip', 'img.alt', 'lang.missing', 'robots.blocks-all']) assert.ok(codes.includes(c), c); assert.ok(r.score < 40); assert.equal(r.source, 'fixture local (HTML fornecido)'); assert.ok(r.limits.some((l) => /ranqueamento/.test(l)));
    const good = '<!doctype html><html lang="pt-BR"><head><title>Título de página com tamanho bom</title><meta name="description" content="descrição"><link rel="canonical" href="https://ex.com/"><meta name="viewport" content="width=device-width"><script type="application/ld+json">{}</script></head><body><h1>Oi</h1><h2>x</h2><img src="a" alt="a"></body></html>';
    const g = (await post('viewer-a', `${M}/seo/audit`, { html: good })).json; assert.equal(g.findings.filter((f) => f.level !== 'info').length, 0); assert.equal(g.score, 100);
    assert.equal((await post('viewer-a', `${M}/seo/audit`, { html: '' })).status, 400);
    const sm = (await post('viewer-a', `${M}/seo/sitemap`, { xml: '<urlset><url><loc>https://a.com/1</loc></url><url><loc>https://a.com/1</loc></url><url><loc>ftp://x</loc></url></urlset>' })).json; assert.equal(sm.urls, 3); assert.equal(sm.duplicates, 1); assert.equal(sm.invalid.length, 1);
    const cl = (await post('viewer-a', `${M}/seo/clusters`, { keywords: ['tênis de corrida', 'tênis masculino', 'tênis feminino', 'camisa polo', 'camisa social', 'relógio'] })).json; assert.equal(cl.kind, 'hipótese'); assert.deepEqual(cl.clusters.map((c) => c.head).sort(), ['camisa', 'tênis']); assert.deepEqual(cl.unclustered, ['relógio']);
    assert.equal((await post('member-a', `${M}/editorial/pauta-1`, { title: 'Guia', keyword: 'tênis', status: 'briefing' })).status, 201); assert.equal((await post('member-a', `${M}/editorial/pauta-2`, { title: 'x', keyword: 'y', status: 'publicado' })).status, 400, 'publicação não é estado do calendário');
  } finally { await a.close(); }
});

test('[MKT-05] CRM: consentimento, opt-out bloqueia envio, dedup, isolamento, exportação e apagamento', async () => {
  const { a, t, get, post } = await setup();
  try {
    const c1 = (await post('member-a', `${M}/contacts`, { name: 'Ana', email: 'ANA@exemplo.com ', phone: '(11) 99999-0000', source: 'formulário do site', tags: ['vip'] })).json; assert.equal(c1.created, true); assert.equal(c1.email, 'ana@exemplo.com');
    const again = (await post('member-a', `${M}/contacts`, { name: 'Ana B', email: 'ana@exemplo.com', source: 'importação' })).json; assert.equal(again.created, false); assert.equal(again.key, c1.key, 'dedup por e-mail normalizado');
    const c2 = (await post('member-a', `${M}/contacts`, { name: 'Ana C', email: 'outra@exemplo.com', phone: '11999990000', source: 'balcão' })).json; assert.equal(c2.possibleDuplicateOf, c1.key, 'dedup revisável por telefone');
    assert.equal((await post('member-a', `${M}/contacts`, { name: 'X', email: 'invalido', source: 's' })).status, 400); assert.equal((await post('member-a', `${M}/contacts`, { name: 'X', email: 'x@y.com', source: '' })).status, 400);
    const send = (b) => post('member-a', `${M}/send`, { contact: c1.key, channel: 'email', purpose: 'marketing', template: 'boas-vindas', ...b });
    assert.equal((await send({})).status, 409, 'sem consentimento'); assert.equal((await post('member-a', `${M}/contacts/${c1.key}/consent`, { channel: 'email', purpose: 'marketing', granted: true })).status, 400, 'consentimento exige evidência');
    await post('member-a', `${M}/contacts/${c1.key}/consent`, { channel: 'email', purpose: 'marketing', granted: true, evidence: 'checkbox do formulário #123' });
    const ok = await send({}); assert.equal(ok.status, 201); assert.equal(ok.json.status, 'simulated'); assert.match(ok.json.reason, /nenhuma mensagem real/);
    await post('member-a', `${M}/contacts/${c1.key}/optout`, { channel: 'email' }); const blocked = await send({}); assert.equal(blocked.status, 409); assert.match(blocked.json.error.detail.reason, /opt-out/);
    assert.equal((await send({ purpose: 'transacional' })).status, 201, 'transacional não depende de marketing, mas fica simulado');
    const ob = (await get('viewer-a', `${M}/outbox`)).json; assert.ok(ob.some((o) => o.status === 'blocked') && ob.some((o) => o.status === 'simulated'));
    // segmento
    await post('member-a', `${M}/contacts/${c2.key}/consent`, { channel: 'email', purpose: 'marketing', granted: true, evidence: 'balcão assinado' }); await post('member-a', `${M}/segments/vip-email`, { name: 'VIP com e-mail', filter: { tag: 'vip', consent: { channel: 'email', purpose: 'marketing' } } });
    assert.equal((await get('viewer-a', `${M}/segments/vip-email/members`)).json.count, 0, 'Ana revogou'); await post('member-a', `${M}/segments/todos-email`, { name: 'todos', filter: { consent: { channel: 'email', purpose: 'marketing' } } }); assert.equal((await get('viewer-a', `${M}/segments/todos-email/members`)).json.count, 1);
    // isolamento
    assert.equal((await get('owner-b', `${M}/contacts`)).json.length, 0); assert.equal((await post('owner-b', `${M}/send`, { contact: c1.key, channel: 'email', purpose: 'marketing', template: 't' })).status, 404, 'acesso cruzado negado');
    // pipeline
    await post('member-a', `${M}/opportunities/neg-1`, { contact: c1.key, title: 'Contrato', value: 1000 }); await post('member-a', `${M}/opportunities/neg-1`, { contact: c1.key, title: 'Contrato', value: 1000, stage: 'ganho' }); assert.equal((await post('member-a', `${M}/opportunities/neg-1`, { contact: c1.key, title: 'Contrato', stage: 'lead' })).status, 409, 'negócio encerrado');
    const fu = (await get('viewer-a', `${M}/funnel`)).json; assert.equal(fu.stages.ganho, 1); assert.equal(fu.winRate, 1);
    // LGPD
    const ex = (await get('viewer-a', `${M}/contacts/${c1.key}/export`)).json; assert.equal(ex.contact.email, 'ana@exemplo.com'); assert.ok(ex.consents.some((c) => c.history.length >= 2));
    assert.equal((await post('member-a', `${M}/contacts/${c1.key}/erase`)).status, 403); await a.mfa(t['approver-a'], 'approver-a'); const er = await post('approver-a', `${M}/contacts/${c1.key}/erase`); assert.equal(er.status, 201);
    const after = (await get('viewer-a', `${M}/contacts/${c1.key}/export`)).json; assert.equal(after.contact.email, null); assert.ok(after.consents.length > 0, 'prova de consentimento é mantida');
    assert.equal((await send({ purpose: 'transacional' })).status, 409, 'contato apagado não recebe');
  } finally { await a.close(); }
});

test('[MKT-06] mídia: proposta ≠ autorização; gasto e publicação bloqueados; UTM; A/B sem vencedor sem amostra', async () => {
  const { a, t, get, post } = await setup();
  try {
    await post('member-a', `${M}/ad-accounts/conta-g`, { provider: 'google-ads', label: 'Conta de teste' }); assert.equal((await get('viewer-a', `${M}/ad-accounts`)).json[0].connection, 'não conectada'); assert.equal((await post('member-a', `${M}/ad-accounts/conta-x`, { provider: 'google-ads', label: 'x', access: 'escrita' })).status, 400, 'escrita desativada');
    await post('member-a', `${M}/campaigns/camp-m`, { name: 'Mídia', objective: 'vendas', channels: ['google-ads'] });
    assert.equal((await post('approver-a', `${M}/campaigns/camp-m/spend`, { amount: 10 })).status, 409, 'sem proposta');
    await post('member-a', `${M}/campaigns/camp-m/budget`, { amount: 500, period: '2027-01', rationale: 'meta de ROAS 3' }); const sp = await post('approver-a', `${M}/campaigns/camp-m/spend`, { amount: 10 }); assert.equal(sp.status, 409); assert.match(sp.json.error.detail.reason, /R\$0 sem autorização/);
    await post('member-a', `${M}/campaigns/camp-m/calendar`, { at: '2027-01-10T10:00:00Z', channel: 'google-ads', title: 'Anúncio de abertura' });
    await post('member-a', `${M}/campaigns/camp-m/advance`, { to: 'aguardando_aprovacao' }); assert.equal((await post('approver-a', `${M}/campaigns/camp-m/advance`, { to: 'aprovada' })).status, 201);
    assert.equal((await post('approver-a', `${M}/campaigns/camp-m/advance`, { to: 'programada' })).status, 409, 'orçamento não autorizado bloqueia a programação'); assert.equal((await post('approver-a', `${M}/campaigns/camp-m/budget/authorize`, {})).status, 403, 'autorização exige MFA');
    await a.mfa(t['approver-a'], 'approver-a');
    // quem propôs não autoriza: o proponente é o membro, o aprovador pode
    assert.equal((await post('approver-a', `${M}/campaigns/camp-m/budget/authorize`, { note: 'ok' })).json.budgetProposal.authorization.by, 'approver-a');
    assert.equal((await post('approver-a', `${M}/campaigns/camp-m/advance`, { to: 'programada' })).json.status, 'programada');
    const sp2 = await post('approver-a', `${M}/campaigns/camp-m/spend`, { amount: 10 }); assert.equal(sp2.status, 409); assert.match(sp2.json.error.detail.reason, /desativada/); assert.equal((await post('approver-a', `${M}/campaigns/camp-m/spend`, { amount: 9999 })).json.error.detail.reason, 'valor acima do autorizado');
    const pub = await post('approver-a', `${M}/campaigns/camp-m/publish`, { channel: 'google-ads' }); assert.equal(pub.status, 409); assert.equal(pub.json.error.code, 'EXTERNAL_BLOCKED'); const md = (await get('viewer-a', `${M}/media`)).json; assert.equal(md.intents[0].state, 'blocked'); assert.equal(md.campaigns[0].status, 'programada'); assert.ok(!md.campaigns.some((c) => c.status === 'publicada'));
    assert.equal((await post('member-a', `${M}/campaigns/camp-m/advance`, { to: 'rascunho' })).json.status, 'rascunho');
    // UTM e A/B
    assert.equal((await post('viewer-a', `${M}/utm`, { url: 'https://ex.com/p?x=1', source: 'Google', medium: 'cpc', campaign: 'Lançamento 2027' })).json.url, 'https://ex.com/p?x=1&utm_source=google&utm_medium=cpc&utm_campaign=lan-amento-2027'); assert.equal((await post('viewer-a', `${M}/utm`, { url: 'javascript:alert(1)', source: 's', medium: 'm', campaign: 'c' })).status, 400);
    const as1 = (await post('viewer-a', `${M}/ab/assign`, { test: 't1', unit: 'user-42' })).json.variant; for (let i = 0; i < 5; i++) assert.equal((await post('viewer-a', `${M}/ab/assign`, { test: 't1', unit: 'user-42' })).json.variant, as1, 'atribuição estável');
    const small = (await post('viewer-a', `${M}/ab/analyze`, { control: { n: 50, conversions: 5 }, variant: { n: 50, conversions: 15 } })).json; assert.match(small.verdict, /amostra insuficiente/);
    const big = (await post('viewer-a', `${M}/ab/analyze`, { control: { n: 2000, conversions: 100 }, variant: { n: 2000, conversions: 160 } })).json; assert.match(big.verdict, /variação superior/); assert.ok(big.pValue < 0.05);
    assert.match((await post('viewer-a', `${M}/ab/analyze`, { control: { n: 2000, conversions: 100 }, variant: { n: 2000, conversions: 104 } })).json.verdict, /sem diferença/);
    assert.ok((await get('viewer-a', `${M}/overview`)).json.autonomy.startsWith('N1'));
  } finally { await a.close(); }
});
