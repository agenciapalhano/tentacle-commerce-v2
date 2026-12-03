import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { bootApi } from './api-helper.js';
import { encodePng, decodePng, solid } from '../src/design/media.js';

const J = (r) => r.json;
async function setup() {
  const a = await bootApi();
  const T = { owner: await a.login('owner-a'), member: await a.login('member-a'), viewer: await a.login('viewer-a'), other: await a.login('owner-b') };
  await a.mfa(T.owner, 'owner-a');
  const d = (m, p, body, t = T.member) => a.call(m, `/api/design/${p}`, { token: t, body });
  const mk = async (env, title, data = {}, extra = {}) => { const r = await d('POST', 'docs', { env, title, data, ...extra }); assert.equal(r.status, 201, JSON.stringify(r.json)); return r.json; };
  const cmd = (id, base, commands) => d('POST', `docs/${id}/commands`, { baseVersion: base, commands });
  const exp = async (id, q) => { const r = await d('GET', `docs/${id}/export?${q}`); assert.equal(r.status, 200, JSON.stringify(r.json)); return { ...r.json, bytes: Buffer.from(r.json.dataBase64, 'base64') }; };
  const approve = async (id) => { await d('POST', `docs/${id}/submit`); const r = await d('POST', `docs/${id}/decision`, { decision: 'approved' }, T.owner); assert.equal(r.status, 200, JSON.stringify(r.json)); return r.json; };
  return { a, T, d, mk, cmd, exp, approve };
}
const tmp = (name, buf) => { const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'dstest-')), name); fs.writeFileSync(f, buf); return f; };
const py = (code, file) => spawnSync('python3', ['-I', '-c', code, file], { encoding: 'utf8' });
const rect = (id, extra = {}) => ({ id, type: 'rect', x: 10, y: 10, w: 100, h: 50, fill: '#ff0000', ...extra });

test('[DS-CORE-01] documentos: criar, editar por comandos, versionar, undo/redo, restaurar, conflito de revisao, itens bloqueados', async () => {
  const { a, T, d, mk, cmd } = await setup();
  try {
    const doc = await mk('DS-03', 'Peca', { canvas: { w: 400, h: 300 }, items: [rect('r1')] }); assert.equal(doc.version, 1); assert.equal(doc.canUndo, false);
    const v2 = J(await cmd(doc.id, 1, [{ op: 'add', value: { id: 't1', type: 'text', x: 20, y: 100, text: 'Ola', fontSize: 24, fill: '#000000' } }, { op: 'update', id: 'r1', props: { fill: '#00ff00' } }])); assert.equal(v2.version, 2); assert.equal(v2.data.items.length, 2); assert.equal(v2.data.items[0].fill, '#00ff00'); assert.equal(v2.canUndo, true);
    assert.equal((await cmd(doc.id, 1, [{ op: 'remove', id: 't1' }])).status, 409, 'base desatualizada'); assert.equal(J(await cmd(doc.id, 1, [{ op: 'remove', id: 't1' }])).error.code, 'REVISION_CONFLICT');
    const mv = J(await cmd(doc.id, 2, [{ op: 'move', id: 't1', to: 0 }])); assert.equal(mv.data.items[0].id, 't1');
    const un = J(await d('POST', `docs/${doc.id}/undo`)); assert.equal(un.version, 2); assert.equal(un.data.items[0].id, 'r1'); assert.equal(un.canRedo, true);
    const rd = J(await d('POST', `docs/${doc.id}/redo`)); assert.equal(rd.version, 3); assert.equal(rd.data.items[0].id, 't1');
    await d('POST', `docs/${doc.id}/undo`); await d('POST', `docs/${doc.id}/undo`); assert.equal((await d('POST', `docs/${doc.id}/undo`)).status, 409, 'nada a desfazer na versao 1'); assert.equal((await d('POST', `docs/${doc.id}/undo`)).json.error.code, 'NOTHING_TO_UNDO');
    const afterEdit = J(await cmd(doc.id, 1, [{ op: 'add', value: rect('r2') }])); assert.equal(afterEdit.canRedo, false, 'nova edicao limpa refazer'); assert.equal(afterEdit.version, 4);
    const rs = J(await d('POST', `docs/${doc.id}/versions/2`)); assert.equal(rs.data.items.length, 2); assert.equal(rs.version, 5);
    assert.ok(J(await d('GET', `docs/${doc.id}/versions`)).items.length >= 5); assert.equal(J(await d('GET', `docs/${doc.id}?version=1`)).data.items.length, 1, 'versao antiga reabre');
    await cmd(doc.id, 5, [{ op: 'update', id: 'r1', props: { locked: true } }]);
    assert.equal(J(await cmd(doc.id, 6, [{ op: 'update', id: 'r1', props: { x: 5 } }])).error.code, 'ITEM_LOCKED'); assert.equal(J(await cmd(doc.id, 6, [{ op: 'remove', id: 'r1' }])).error.code, 'ITEM_LOCKED');
    assert.equal((await cmd(doc.id, 6, [{ op: 'update', id: 'r1', props: { locked: false } }])).status, 200);
    assert.equal((await d('POST', `docs/${doc.id}/commands`, { baseVersion: 7, commands: [{ op: 'add', value: rect('r1') }] })).status, 400, 'id duplicado');
  } finally { await a.close(); }
});

test('[DS-CORE-02] validacao e seguranca: path/cor/texto invalidos, perfil viewer, outra organizacao, ativo inexistente, limites', async () => {
  const { a, T, d, mk, cmd } = await setup();
  try {
    const doc = await mk('DS-03', 'X', { canvas: { w: 100, h: 100 }, items: [] });
    for (const bad of [{ id: 'p', type: 'path', d: 'M0 0 <script>' }, { id: 'c', type: 'rect', w: 1, h: 1, fill: 'url(javascript:1)' }, { id: 'n', type: 'rect', w: 1e9, h: 1 }, { id: 'a b', type: 'rect', w: 1, h: 1 }, { id: 'z', type: 'video' }, { id: 'i', type: 'image', assetId: 'ast_inexistente', w: 1, h: 1 }]) assert.ok([400, 404].includes((await cmd(doc.id, 1, [{ op: 'add', value: bad }])).status), JSON.stringify(bad));
    assert.equal((await d('POST', 'docs', { env: 'DS-03', title: 'x', data: { canvas: { w: 0, h: 5 } } })).status, 400); assert.equal((await d('POST', 'docs', { env: 'DS-99', title: 'x' })).status, 400);
    assert.equal((await cmd(doc.id, 1, [{ op: 'set', key: '__proto__', value: {} }])).status, 400);
    assert.equal((await d('POST', 'docs', { env: 'DS-03', title: 'x' }, T.viewer)).status, 403); assert.equal((await d('GET', `docs/${doc.id}`, undefined, T.viewer)).status, 200);
    assert.equal((await d('GET', `docs/${doc.id}`, undefined, T.other)).status, 404); assert.deepEqual(J(await d('GET', 'docs', undefined, T.other)).items, []);
    assert.equal((await cmd(doc.id, 1, Array.from({ length: 201 }, (_, i) => ({ op: 'add', value: rect(`q${i}`) })))).status, 400);
    const t = await mk('DS-03', 'texto', { canvas: { w: 50, h: 50 }, items: [{ id: 't', type: 'text', x: 0, y: 0, text: '<b>&"x"</b>', fontSize: 10 }] }); const svg = await (async () => (await d('GET', `docs/${t.id}/export?format=svg`)).json)();
    assert.ok(!Buffer.from(svg.dataBase64, 'base64').toString().includes('<b>'), 'texto escapado no SVG');
  } finally { await a.close(); }
});

test('[DS-ASSET-01] ativos: assinatura real do arquivo, hash, deduplicacao, licenca; sem direitos o export e recusado', async () => {
  const { a, T, d, mk, cmd, exp } = await setup();
  try {
    const png = encodePng(solid(8, 8, [10, 200, 30])); const up = (b, extra = {}) => d('POST', 'assets', { name: 'foto.png', dataBase64: b.toString('base64'), license: 'owned', owner: 'Estudio', ...extra });
    const r1 = await up(png); assert.equal(r1.status, 201); assert.equal(r1.json.mime, 'image/png'); assert.equal(r1.json.rightsStatus, 'declared');
    const dup = await up(png); assert.equal(dup.status, 200); assert.equal(dup.json.duplicate, true); assert.equal(dup.json.id, r1.json.id);
    assert.equal((await up(Buffer.from('MZ\x90\x00 executavel disfarcado'))).status, 400, 'executavel com nome .png'); assert.equal((await up(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'))).status, 400, 'SVG nao e aceito como ativo');
    assert.equal((await up(png, { license: 'inventada' })).status, 400); assert.equal((await d('POST', 'assets', { name: '../x.png', dataBase64: png.toString('base64'), license: 'owned' })).status, 400);
    assert.equal((await d('POST', 'assets', { name: 'x.png', dataBase64: Buffer.alloc(2_100_000, 1).toString('base64'), license: 'owned' })).status, 400, 'limite de tamanho');
    const unk = J(await up(encodePng(solid(4, 4, [1, 2, 3])), { license: 'unknown', name: 'sem-direito.png' })); assert.equal(unk.rightsStatus, 'unverified');
    const doc = await mk('DS-03', 'Com imagem', { canvas: { w: 100, h: 100 }, items: [{ id: 'im', type: 'image', x: 0, y: 0, w: 50, h: 50, assetId: unk.id }] });
    assert.equal((await d('GET', `docs/${doc.id}/export?format=svg`)).status, 409); assert.equal((await d('GET', `docs/${doc.id}/export?format=svg`)).json.error.code, 'RIGHTS_UNVERIFIED');
    assert.equal((await d('POST', `assets/${unk.id}/license`, { license: 'licensed', owner: 'Banco', ref: 'LIC-1' })).status, 200); assert.equal((await d('GET', `docs/${doc.id}/export?format=svg`)).status, 200);
    assert.equal((await d('POST', `assets/${unk.id}/license`, { license: 'owned' }, T.other)).status, 404);
    assert.equal(J(await d('GET', 'assets', undefined, T.other)).items.length, 0);
  } finally { await a.close(); }
});

test('[DS-BRAND-01] kit de marca: tokens versionados, restauracao, referencia $brand, token/fonte ausentes avisam, fonte exige licenca', async () => {
  const { a, T, d, mk, cmd, exp } = await setup();
  try {
    assert.equal((await d('POST', 'brands', { name: 'M', tokens: { colors: { primary: 'azul' } } })).status, 400); assert.equal((await d('POST', 'brands', { name: 'M', tokens: { fonts: [{ family: 'Fonte X', license: 'unknown' }] } })).status, 400, 'fonte sem licenca');
    const b = J(await d('POST', 'brands', { name: 'Tentacle Demo', tokens: { colors: { primary: '#0b6e4f', ink: '#111827' }, spacing: { md: 16 }, fonts: [{ family: 'Lora', license: 'owned' }] } })); assert.equal(b.version, 1);
    assert.equal((await d('POST', 'brands', { name: 'Tentacle Demo', tokens: {} })).status, 409);
    const doc = await mk('DS-02', 'Logo', { canvas: { w: 200, h: 100 }, brand: { name: 'Demo' }, items: [{ id: 'bg', type: 'rect', x: 0, y: 0, w: 200, h: 100, fill: '$brand.primary' }, { id: 'tx', type: 'text', x: 10, y: 10, text: 'Demo', fontSize: 20, fill: '$brand.ink', fontFamily: 'Lora' }] }, { brandId: b.id });
    let svg = (await exp(doc.id, 'format=svg')); assert.ok(svg.bytes.toString().includes('#0b6e4f')); assert.deepEqual(svg.warnings, []);
    await d('PUT', `brands/${b.id}`, { tokens: { colors: { primary: '#ff00aa', ink: '#111827' }, fonts: [] } }); svg = await exp(doc.id, 'format=svg'); assert.ok(svg.bytes.toString().includes('#ff00aa'), 'marca atualizada reflete'); assert.ok(svg.warnings.some((w) => w.startsWith('FONT_MISSING:Lora')), 'fonte removida do kit avisa');
    await d('POST', `brands/${b.id}/restore/1`); svg = await exp(doc.id, 'format=svg'); assert.ok(svg.bytes.toString().includes('#0b6e4f')); assert.equal(J(await d('GET', 'brands')).items[0].version, 3);
    const kit = J(await d('GET', `brands/${b.id}/kit`)); assert.equal(kit.kit.schema, 'tentacle-brand-kit/1'); assert.match(kit.css, /--color-primary: #0b6e4f;/);
    const semMarca = await mk('DS-03', 'SemMarca', { canvas: { w: 10, h: 10 }, items: [{ id: 'x', type: 'rect', x: 0, y: 0, w: 5, h: 5, fill: '$brand.inexistente' }] }); assert.ok((await exp(semMarca.id, 'format=svg')).warnings.some((w) => w.startsWith('TOKEN_MISSING')));
    assert.equal((await d('GET', `brands/${b.id}/kit`, undefined, T.other)).status, 404); assert.equal((await d('POST', 'docs', { env: 'DS-02', title: 'x', brandId: b.id }, T.other)).status, 404, 'marca de outra organizacao');
    const tcss = await exp(doc.id, 'format=tokens-css'); assert.match(tcss.bytes.toString(), /--color-primary/);
  } finally { await a.close(); }
});

test('[DS-02/03] Brand e Graphic: SVG valido (leitor XML independente), PNG com pixels corretos, PDF legivel (pdftotext), reabre editavel', async () => {
  const { a, d, mk, cmd, exp } = await setup();
  try {
    const doc = await mk('DS-03', 'Cartaz', { canvas: { w: 200, h: 100, bg: '#ffffff' }, items: [rect('r', { x: 0, y: 0, w: 100, h: 100, fill: '#ff0000' }), { id: 'e', type: 'ellipse', x: 100, y: 0, w: 100, h: 100, fill: '#0000ff' }, { id: 't', type: 'text', x: 5, y: 5, text: 'Cartaz Tentacle', fontSize: 14, fill: '#ffffff' }, { id: 'p', type: 'path', x: 0, y: 0, d: 'M0 0 L10 10', stroke: '#000000' }] });
    const svg = await exp(doc.id, 'format=svg'); const f = tmp('a.svg', svg.bytes); const x = py('import sys,xml.etree.ElementTree as E;r=E.parse(sys.argv[1]).getroot();print(r.tag.split("}")[1],len(list(r)))', f); assert.equal(x.status, 0, x.stderr); assert.match(x.stdout, /svg 5/);
    const png = await exp(doc.id, 'format=png'); const img = decodePng(png.bytes); assert.equal(img.w, 200); assert.equal(img.h, 100); assert.deepEqual([...img.data.subarray((50 * 200 + 20) * 4, (50 * 200 + 20) * 4 + 4)], [255, 0, 0, 255], 'retangulo vermelho'); assert.deepEqual([...img.data.subarray((50 * 200 + 150) * 4, (50 * 200 + 150) * 4 + 4)], [0, 0, 255, 255], 'elipse azul'); assert.deepEqual([...img.data.subarray((2 * 200 + 198) * 4, (2 * 200 + 198) * 4 + 4)], [255, 255, 255, 255], 'canto fora da elipse = fundo');
    assert.ok(png.warnings.some((w) => w.startsWith('ITEM_NOT_RASTERIZED:text')), 'aviso honesto de texto nao rasterizado');
    const png2 = decodePng((await exp(doc.id, 'format=png&scale=2')).bytes); assert.equal(png2.w, 400);
    const pdf = await exp(doc.id, 'format=pdf'); const pf = tmp('a.pdf', pdf.bytes); const tx = spawnSync('pdftotext', [pf, '-'], { encoding: 'utf8' }); assert.equal(tx.status, 0, tx.stderr); assert.match(tx.stdout, /Cartaz Tentacle/); assert.ok(pdf.warnings.some((w) => w.startsWith('PDF_ITEMS_OMITTED')));
    const re = J(await d('GET', `docs/${doc.id}`)); assert.equal(re.data.items.length, 4, 'reabre com camadas'); assert.equal(re.data.items[1].type, 'ellipse');
    const bd = await mk('DS-02', 'Marca', { canvas: { w: 100, h: 100 }, brand: { name: 'Tentacle' }, items: [], manual: { sections: [{ title: 'Uso do logotipo', body: 'Mantenha area de respiro minima em torno do simbolo.' }] } });
    const man = await exp(bd.id, 'format=manual-pdf'); const mt = spawnSync('pdftotext', [tmp('m.pdf', man.bytes), '-'], { encoding: 'utf8' }); assert.match(mt.stdout, /Uso do logotipo/); assert.match(mt.stdout, /respiro/);
    assert.equal((await d('GET', `docs/${doc.id}/export?format=docx`)).status, 400);
  } finally { await a.close(); }
});

test('[DS-04] UI/UX: artboards, componentes/variantes, contraste WCAG calculado, handoff de tokens', async () => {
  const { a, d, mk, exp } = await setup();
  try {
    const b = J(await d('POST', 'brands', { name: 'UI', tokens: { colors: { brand: '#1d4ed8' }, spacing: { md: 16 } } }));
    const doc = await mk('DS-04', 'App', { canvas: { w: 800, h: 600 }, artboards: [{ id: 'home', name: 'Home', x: 0, y: 0, w: 375, h: 667, bg: '#ffffff' }], components: [{ id: 'btn', name: 'Botao', variants: [{ id: 'primary', fill: '$brand' }] }], items: [{ id: 'b1', type: 'rect', x: 10, y: 10, w: 100, h: 40, fill: '$brand', artboard: 'home', component: 'btn', variant: 'primary' }, { id: 'ok', type: 'text', x: 10, y: 80, text: 'Texto legivel', fontSize: 16, fill: '#111111', artboard: 'home' }, { id: 'ruim', type: 'text', x: 10, y: 120, text: 'Baixo contraste', fontSize: 16, fill: '#bbbbbb', artboard: 'home' }] }, { brandId: b.id });
    const c = J(await d('GET', `docs/${doc.id}/contrast`)).items; assert.equal(c.find((x) => x.item === 'ok').passesAA, true); assert.equal(c.find((x) => x.item === 'ruim').passesAA, false); assert.ok(c.find((x) => x.item === 'ok').ratio > 15);
    const h = JSON.parse((await exp(doc.id, 'format=handoff-json')).bytes); assert.equal(h.artboards[0].items[0].fill, '#1d4ed8'); assert.equal(h.tokens.spacing.md, 16); assert.equal(h.components[0].variants[0].id, 'primary');
    assert.equal((await d('POST', 'docs', { env: 'DS-04', title: 'x', data: { canvas: { w: 1, h: 1 }, artboards: [], items: [{ id: 'q', type: 'rect', w: 1, h: 1, artboard: 'nao-existe' }] } })).status, 400);
    assert.equal((await d('GET', `docs/${(await mk('DS-03', 'g', { canvas: { w: 5, h: 5 } })).id}/contrast`)).status, 400);
  } finally { await a.close(); }
});

test('[DS-05] Image: operacoes locais nao destrutivas, antes/depois, undo, origem enviada, falhas claras, sem IA', async () => {
  const { a, d, mk, cmd, exp } = await setup();
  try {
    const doc = await mk('DS-05', 'Foto', { source: { kind: 'synthetic', w: 100, h: 60, from: [255, 0, 0], to: [0, 0, 255] }, ops: [], rights: { owner: 'Estudio', license: 'owned' } });
    const v2 = J(await cmd(doc.id, 1, [{ op: 'add', value: { op: 'crop', x: 10, y: 10, w: 40, h: 20 } }, { op: 'add', value: { op: 'mask', shape: 'ellipse' } }, { op: 'add', value: { op: 'grayscale' } }]));
    const out = await exp(doc.id, 'format=png'); assert.deepEqual(out.after, { w: 40, h: 20 }); assert.deepEqual(out.before, { w: 100, h: 60 }); const img = decodePng(out.bytes); assert.equal(img.data[3], 0, 'canto fora da mascara transparente'); const mid = (10 * 40 + 20) * 4; assert.equal(img.data[mid], img.data[mid + 1], 'tons de cinza'); assert.equal(img.data[mid + 3], 255);
    assert.equal(decodePng((await exp(doc.id, 'format=before-png')).bytes).w, 100, 'original intacto');
    await d('POST', `docs/${doc.id}/undo`); assert.equal((await exp(doc.id, 'format=png')).after.w, 100, 'undo remove operacoes');
    assert.equal((await cmd(doc.id, 1, [{ op: 'add', value: { op: 'crop', x: 90, y: 0, w: 50, h: 10 } }])).status, 200); assert.equal((await d('GET', `docs/${doc.id}/export?format=png`)).status, 400, 'crop fora da imagem falha sem estado parcial');
    assert.equal((await cmd(doc.id, 3, [{ op: 'add', value: { op: 'generative-fill' } }])).status, 400, 'sem operacoes de IA');
    const up = J(await d('POST', 'assets', { name: 's.png', dataBase64: encodePng(solid(30, 30, [0, 255, 0])).toString('base64'), license: 'owned' }));
    const d2 = await mk('DS-05', 'Upload', { source: { kind: 'asset', assetId: up.id }, ops: [{ op: 'resize', w: 15, h: 15 }, { op: 'rotate90' }, { op: 'flip', axis: 'h' }, { op: 'brightness', value: -100 }, { op: 'blur', passes: 2 }] }); const r = await exp(d2.id, 'format=png'); assert.deepEqual(r.after, { w: 15, h: 15 }); assert.equal(decodePng(r.bytes).data[1], 155);
    assert.equal((await d('POST', 'assets', { name: 'f.jpg', dataBase64: Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1]).toString('base64'), license: 'owned' })).status, 201);
  } finally { await a.close(); }
});

test('[DS-06] Web Design: pagina saneada (sem script/evento/formulario), breakpoint em CSS, reabre e exporta HTML', async () => {
  const { a, d, mk, exp } = await setup();
  try {
    const doc = await mk('DS-06', 'Landing', { pages: [{ id: 'home', title: 'Casa', html: '<main><h1 onclick="x()">Oi</h1><script>alert(1)</script><form action="https://evil.test"><input name="a"></form><a href="javascript:alert(1)">x</a><p>texto</p></main>', css: '@media (max-width: 600px){h1{font-size:20px}} body{background:url(javascript:alert(1))}' }] });
    const h = (await exp(doc.id, 'format=html')).bytes.toString(); for (const bad of ['<script', 'onclick', '<form', 'evil.test', 'javascript:']) assert.ok(!h.includes(bad), bad); assert.ok(h.includes('<h1') && h.includes('texto')); assert.ok(h.includes('@media (max-width: 600px)'), 'breakpoint preservado');
    assert.ok(J(await d('GET', `docs/${doc.id}`)).limits.some((l) => /formulario/.test(l)), 'limite de formulario declarado');
  } finally { await a.close(); }
});

test('[DS-07] Video: timeline sem sobreposicao, EDL, SRT/VTT, render real com ffmpeg verificado por ffprobe, bloqueio honesto, retomada', async () => {
  const { a, d, mk, cmd, exp } = await setup();
  try {
    const data = { fps: 10, w: 160, h: 90, tracks: [{ id: 'v1', type: 'video', clips: [{ id: 'c1', kind: 'color', start: 0, dur: 1, color: '#ff0000' }, { id: 'c2', kind: 'color', start: 1, dur: 1, color: '#0000ff' }] }, { id: 'a1', type: 'audio', clips: [{ id: 't1', kind: 'tone', start: 0, dur: 3, freq: 440 }] }, { id: 'cap', type: 'caption', clips: [{ id: 'k1', kind: 'caption', start: 0.5, dur: 1.2, text: 'Primeira legenda' }, { id: 'k2', kind: 'caption', start: 2, dur: 1, text: 'Segunda' }] }] };
    const doc = await mk('DS-07', 'Clipe', data);
    assert.equal((await d('POST', 'docs', { env: 'DS-07', title: 'x', data: { tracks: [{ id: 'v', type: 'video', clips: [{ id: 'a', kind: 'color', start: 0, dur: 2 }, { id: 'b', kind: 'color', start: 1, dur: 2 }] }] } })).status, 400, 'sobreposicao');
    const srt = (await exp(doc.id, 'format=srt')).bytes.toString(); assert.match(srt, /1\n00:00:00,500 --> 00:00:01,700\nPrimeira legenda/); assert.match(srt, /2\n00:00:02,000 --> 00:00:03,000\nSegunda/);
    assert.match((await exp(doc.id, 'format=vtt')).bytes.toString(), /^WEBVTT\n\n00:00:00\.500 --> 00:00:01\.700/); assert.equal(JSON.parse((await exp(doc.id, 'format=edl')).bytes).duration, 3);
    const r = J(await d('POST', `docs/${doc.id}/renders`, { kind: 'video-mp4' })); assert.equal(r.status, 'queued');
    const done = await d('POST', `renders/${r.id}/step`, {}); assert.equal(done.status, 200, JSON.stringify(done.json)); assert.equal(done.json.status, 'succeeded');
    const res = J(await d('GET', `renders/${r.id}/result`)); const f = tmp('o.mp4', Buffer.from(res.dataBase64, 'base64'));
    const pr = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_type,width,height:format=duration', '-of', 'json', f], { encoding: 'utf8' }); assert.equal(pr.status, 0, pr.stderr); const info = JSON.parse(pr.stdout);
    assert.ok(info.streams.some((s) => s.codec_type === 'video' && s.width === 160 && s.height === 90)); assert.ok(info.streams.some((s) => s.codec_type === 'audio')); assert.ok(Math.abs(Number(info.format.duration) - 3) < 0.6, `duracao ${info.format.duration}`);
    a.engine.disableFfmpeg = true; const blocked = J(await d('POST', `docs/${doc.id}/renders`, { kind: 'video-mp4' })); assert.equal(blocked.status, 'blocked'); assert.equal(blocked.error, 'FFMPEG_UNAVAILABLE');
    const st = await d('POST', `renders/${blocked.id}/step`, {}); assert.equal(st.status, 409); assert.equal(st.json.error.code, 'RENDER_BLOCKED');
    assert.equal((await d('POST', `docs/${(await mk('DS-03', 'g', { canvas: { w: 5, h: 5 } })).id}/renders`, { kind: 'video-mp4' })).status, 400);
  } finally { await a.close(); }
});

test('[DS-08] Motion: keyframes e easing, SVG animado valido, render por quadros com cancelamento e retomada, determinismo', async () => {
  const { a, d, mk, cmd, exp } = await setup();
  try {
    const doc = await mk('DS-08', 'Logo animado', { canvas: { w: 100, h: 100, bg: '#000000' }, duration: 1, fps: 4, loop: true, layers: [{ id: 'box', shape: { type: 'rect', x: 0, y: 40, w: 20, h: 20, fill: '#ffffff' }, keyframes: { x: [{ t: 0, v: 0 }, { t: 1, v: 80, ease: 'linear' }], opacity: [{ t: 0, v: 0 }, { t: 1, v: 1, ease: 'out' }] } }] });
    const svg = await exp(doc.id, 'format=svg'); const x = py('import sys,xml.etree.ElementTree as E;r=E.parse(sys.argv[1]).getroot();n=[e.tag.split("}")[1] for e in r.iter()];print(n.count("animate"))', tmp('m.svg', svg.bytes)); assert.equal(x.stdout.trim(), '2'); assert.ok(svg.bytes.toString().includes('repeatCount="indefinite"'));
    const half = decodePng((await exp(doc.id, 'format=frame-png&time=0.5')).bytes); assert.deepEqual([...half.data.subarray((50 * 100 + 50) * 4, (50 * 100 + 50) * 4 + 3)].map((v) => v > 0), [true, true, true], 'em t=0.5 a caixa esta no centro'); assert.equal(half.data[(50 * 100 + 5) * 4], 0, 'em t=0.5 a origem ja esta vazia');
    assert.equal((await d('POST', 'docs', { env: 'DS-08', title: 'x', data: { layers: [{ id: 'l', shape: { type: 'rect', w: 1, h: 1 }, keyframes: { cor: [] } }] } })).status, 400);
    const run = async () => { const r = J(await d('POST', `docs/${doc.id}/renders`, { kind: 'motion-frames' })); assert.equal(r.total, 5); return r; };
    const r1 = await run(); let s = J(await d('POST', `renders/${r1.id}/step`, { frames: 2 })); assert.equal(s.progress, 2); assert.equal(s.status, 'queued');
    const c = J(await d('POST', `renders/${r1.id}/cancel`)); assert.equal(c.status, 'canceled'); assert.equal((await d('POST', `renders/${r1.id}/step`, {})).status, 409, 'cancelado nao avanca');
    assert.equal(J(await d('POST', `renders/${r1.id}/resume`)).progress, 2, 'retomada parte do checkpoint'); s = J(await d('POST', `renders/${r1.id}/step`, { frames: 10 })); assert.equal(s.status, 'succeeded'); assert.equal(s.progress, 5);
    const r2 = await run(); const s2 = J(await d('POST', `renders/${r2.id}/step`, { frames: 10 })); assert.equal(s2.resultHash, s.resultHash, 'render deterministico, mesmo com interrupcao');
    assert.equal(decodePng(Buffer.from(J(await d('GET', `renders/${r1.id}/frames/4`)).dataBase64, 'base64')).w, 100); assert.equal((await d('GET', `renders/${r1.id}`)).status, 200);
  } finally { await a.close(); }
});

test('[DS-09] 3D: cena de primitivas exporta glTF 2.0 consistente (limites de acessores e indices verificados)', async () => {
  const { a, d, mk, cmd, exp } = await setup();
  try {
    const doc = await mk('DS-09', 'Cena', { objects: [{ id: 'cubo', type: 'box', position: [0, 0.5, 0], material: { color: '#ff0000' } }, { id: 'chao', type: 'plane', scale: [10, 1, 10], material: { color: '#cccccc' } }, { id: 'bola', type: 'sphere', position: [2, 0.5, 0], rotation: [0, 45, 0], material: { color: '#0000ff', metallic: 1, roughness: 0.2 } }], camera: { position: [0, 2, 6], fov: 45 } });
    const g = JSON.parse((await exp(doc.id, 'format=gltf')).bytes); assert.equal(g.asset.version, '2.0'); assert.equal(g.meshes.length, 3); assert.equal(g.nodes.filter((n) => n.mesh != null).length, 3); assert.equal(g.materials[2].pbrMetallicRoughness.metallicFactor, 1);
    const bin = Buffer.from(g.buffers[0].uri.split(',')[1], 'base64'); assert.equal(bin.length, g.buffers[0].byteLength); for (const v of g.bufferViews) assert.ok(v.byteOffset + v.byteLength <= bin.length);
    const box = g.accessors[g.meshes[0].primitives[0].attributes.POSITION]; assert.equal(box.count, 24); assert.deepEqual(box.max, [0.5, 0.5, 0.5]);
    const f = tmp('s.gltf', JSON.stringify(g)); const v = py('import sys,json;g=json.load(open(sys.argv[1]));print(len(g["nodes"]),g["asset"]["version"])', f); assert.match(v.stdout, /^4 2\.0/);
    assert.equal((await d('POST', 'docs', { env: 'DS-09', title: 'x', data: { objects: [{ id: 'k', type: 'cone' }] } })).status, 400);
    assert.ok(J(await d('GET', `docs/${doc.id}`)).limits.some((l) => /viewport/.test(l)), 'limite do viewport declarado');
  } finally { await a.close(); }
});

test('[DS-10] Audio: mixagem multitrack com fades, WAV lido por leitor independente (python wave), picos, silencio e mudo', async () => {
  const { a, d, mk, exp } = await setup();
  try {
    const doc = await mk('DS-10', 'Jingle', { sampleRate: 22050, tracks: [{ id: 'a', gain: 1, clips: [{ id: 'c1', kind: 'tone', start: 0, dur: 1, freq: 440, fadeIn: 0.2, fadeOut: 0.2, gain: 0.5 }, { id: 's', kind: 'silence', start: 1, dur: 0.5 }, { id: 'c2', kind: 'tone', start: 1.5, dur: 0.5, freq: 880, gain: 0.5 }] }, { id: 'b', mute: true, clips: [{ id: 'c3', kind: 'tone', start: 0, dur: 2, freq: 100 }] }] });
    const w = await exp(doc.id, 'format=wav'); assert.equal(w.durationSec, 2); const x = py('import sys,wave;w=wave.open(sys.argv[1]);print(w.getnchannels(),w.getframerate(),w.getnframes(),w.getsampwidth())', tmp('j.wav', w.bytes)); assert.equal(x.stdout.trim(), '1 22050 44100 2');
    const pr = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', tmp('j2.wav', w.bytes)], { encoding: 'utf8' }); assert.ok(Math.abs(Number(pr.stdout) - 2) < 0.05);
    assert.equal(w.peaks.length, 32); assert.ok(w.peaks[0] < 0.2, 'fade in comeca baixo'); assert.ok(w.peaks[10] > 0.4 && w.peaks[10] < 0.52, 'trecho com ganho 0.5'); assert.equal(w.peaks[18], 0, 'silencio'); assert.ok(!w.warnings.includes('CLIPPING'));
    assert.equal((await d('POST', 'docs', { env: 'DS-10', title: 'x', data: { tracks: [{ id: 't', clips: [{ id: 'c', kind: 'asset', start: 0, dur: 1 }] }] } })).status, 400, 'sem importacao de audio externo');
    assert.equal((await d('POST', 'docs', { env: 'DS-10', title: 'x', data: { tracks: [{ id: 't', clips: [{ id: 'c', kind: 'tone', start: 0, dur: 200 }] }] } })).status, 400);
  } finally { await a.close(); }
});

test('[DS-11] Social: formatos e areas seguras, variantes por formato, SVG por formato, texto na zona perigosa e sinalizado', async () => {
  const { a, d, mk, exp } = await setup();
  try {
    const doc = await mk('DS-11', 'Post', { format: 'post-quadrado', items: [rect('fundo', { x: 0, y: 0, w: 1080, h: 1080, fill: '#111111' }), { id: 'titulo', type: 'text', x: 100, y: 500, text: 'Promocao', fontSize: 80, fill: '#ffffff' }, { id: 'rodape', type: 'text', x: 20, y: 1040, text: 'rodape', fontSize: 20, fill: '#ffffff' }] });
    assert.equal(doc.data.canvas.w, 1080); const v = JSON.parse((await exp(doc.id, 'format=variants-json')).bytes); assert.deepEqual(Object.keys(v).sort(), ['capa', 'carrossel', 'post-quadrado', 'post-retrato', 'story']);
    assert.equal(v.story.width, 1080); assert.equal(v.story.height, 1920); assert.ok(v['post-quadrado'].safeAreaViolations.includes('rodape')); assert.ok(!v['post-quadrado'].safeAreaViolations.includes('titulo')); assert.ok(v.story.svg.includes('viewBox="0 0 1080 1920"'));
    const story = await exp(doc.id, 'format=svg&variant=story'); assert.ok(story.bytes.toString().includes('height="1920"')); assert.equal((await d('GET', `docs/${doc.id}/export?format=svg&variant=x`)).status, 400);
    assert.equal((await d('POST', 'docs', { env: 'DS-11', title: 'x', data: { format: 'tiktok' } })).status, 400);
  } finally { await a.close(); }
});

test('[DS-12] Presentation: slides, HTML autonomo, PDF com uma pagina por slide (pdftotext), notas fora do slide', async () => {
  const { a, d, mk, exp } = await setup();
  try {
    const doc = await mk('DS-12', 'Deck', { slides: [{ id: 's1', layout: 'title', items: [{ id: 't', type: 'text', x: 60, y: 200, text: 'Titulo da apresentacao', fontSize: 40, fill: '#111111' }], notes: 'falar devagar' }, { id: 's2', layout: 'content', items: [{ id: 'b', type: 'text', x: 60, y: 80, text: 'Segundo slide', fontSize: 28 }, rect('r')] }] });
    const html = (await exp(doc.id, 'format=html')).bytes.toString(); assert.ok(html.includes('Titulo da apresentacao') && html.includes('Segundo slide')); assert.ok(!/<script/i.test(html)); assert.equal((html.match(/<section /g) ?? []).length, 2);
    const pdf = await exp(doc.id, 'format=pdf'); const t = spawnSync('pdftotext', ['-layout', tmp('d.pdf', pdf.bytes), '-'], { encoding: 'utf8' }); assert.match(t.stdout, /Titulo da apresentacao/); assert.match(t.stdout, /Segundo slide/); assert.equal((t.stdout.match(/\f/g) ?? []).length, 2, 'duas paginas');
    assert.equal((await d('GET', `docs/${doc.id}/export?format=pptx`)).status, 200); assert.ok(J(await d('GET', `docs/${doc.id}`)).limits.some((l) => /PPTX nativo/.test(l)));
  } finally { await a.close(); }
});

test('[DS-13] Campaign: briefing, pecas multicanal ligadas a documentos, revisao; nenhum disparo ou publicacao existe', async () => {
  const { a, d, mk, cmd, approve } = await setup();
  try {
    const post = await mk('DS-11', 'Post da campanha', { format: 'post-quadrado', items: [] });
    const c = await mk('DS-13', 'Lancamento', { brief: { objective: 'Divulgar colecao', audience: 'Jovens', message: 'Nova colecao' }, pieces: [{ id: 'p1', channel: 'social', docId: post.id, status: 'em_producao' }, { id: 'p2', channel: 'email', status: 'planejada' }] });
    assert.equal(c.data.pieces.length, 2); assert.equal((await d('POST', 'docs', { env: 'DS-13', title: 'x', data: { pieces: [{ id: 'p', channel: 'tiktok' }] } })).status, 400);
    const v2 = J(await cmd(c.id, 1, [{ op: 'update', id: 'p2', props: { status: 'em_revisao' } }, { op: 'add', value: { id: 'p3', channel: 'video', status: 'planejada' } }])); assert.equal(v2.data.pieces.length, 3);
    const dsp = await d('POST', `docs/${c.id}/dispatch`, {}); assert.equal(dsp.status, 409); assert.equal(dsp.json.error.code, 'NO_DISPATCH');
    const done = await approve(c.id); assert.equal(done.status, 'approved');
  } finally { await a.close(); }
});

test('[DS-14] Template: slots tipados, instancia independente (editar o modelo nao altera a peca), slot inexistente recusado, direitos registrados', async () => {
  const { a, d, mk, cmd, exp } = await setup();
  try {
    const t = await mk('DS-14', 'Modelo promo', { targetEnv: 'DS-11', rights: { license: 'owned', owner: 'Estudio' }, canvas: { w: 1080, h: 1080 }, items: [{ id: 'bg', type: 'rect', x: 0, y: 0, w: 1080, h: 1080, fill: '#222222', slot: { name: 'fundo', kind: 'color' } }, { id: 'h', type: 'text', x: 80, y: 400, text: 'Titulo padrao', fontSize: 72, fill: '#ffffff', slot: { name: 'titulo', kind: 'text' } }] });
    assert.equal(t.data.rights.license, 'owned'); assert.equal((await d('POST', `docs/${t.id}/instantiate`, { values: { inexistente: 'x' } })).status, 400);
    const inst = J(await d('POST', `docs/${t.id}/instantiate`, { title: 'Promo Natal', values: { titulo: 'Natal 30% off', fundo: '#aa0000' } })); assert.equal(inst.env, 'DS-11'); assert.equal(inst.sourceDocId, t.id); assert.equal(inst.data.items[1].text, 'Natal 30% off'); assert.equal(inst.data.items[0].fill, '#aa0000'); assert.ok(!('slot' in inst.data.items[0]), 'instancia nao e mais um modelo');
    await cmd(t.id, 1, [{ op: 'update', id: 'h', props: { text: 'Mudou no modelo' } }]); assert.equal(J(await d('GET', `docs/${inst.id}`)).data.items[1].text, 'Natal 30% off', 'instancia independente');
    assert.ok((await exp(inst.id, 'format=svg')).bytes.toString().includes('Natal 30% off')); assert.equal((await d('POST', `docs/${inst.id}/instantiate`, {})).status, 400, 'so DS-14 instancia');
    assert.equal((await d('POST', 'docs', { env: 'DS-14', title: 'x', data: { targetEnv: 'DS-07' } })).status, 400, 'modelo de video nao e 2D');
  } finally { await a.close(); }
});

test('[DS-15] Prototype: telas e links validados, alcancabilidade, HTML navegavel sem JavaScript, rotulado como simulacao', async () => {
  const { a, d, mk, cmd, exp } = await setup();
  try {
    const p = await mk('DS-15', 'Fluxo', { start: 'home', screens: [{ id: 'home', name: 'Home', body: 'Bem-vindo', hotspots: [{ id: 'h1', label: 'Entrar', target: 'login' }] }, { id: 'login', name: 'Login', body: 'Acesse', hotspots: [{ id: 'h2', label: 'Voltar', target: 'home' }] }, { id: 'orfa', name: 'Orfa', body: '', hotspots: [] }] });
    assert.equal((await d('POST', 'docs', { env: 'DS-15', title: 'x', data: { screens: [{ id: 'a', hotspots: [{ id: 'h', target: 'nada' }] }] } })).status, 400, 'link quebrado');
    const rep = J(await d('GET', `docs/${p.id}/prototype-check`)); assert.deepEqual(rep.reachable.sort(), ['home', 'login']); assert.deepEqual(rep.unreachable, ['orfa']); assert.deepEqual(rep.deadEnds, ['orfa']); assert.equal(rep.simulation, true);
    const e = await exp(p.id, 'format=html'); const h = e.bytes.toString(); assert.ok(h.includes('href="#login"') && h.includes('Simulacao de prototipo')); assert.ok(!/<script/i.test(h)); assert.equal(e.simulation, true);
    const v2 = J(await cmd(p.id, 1, [{ op: 'update', id: 'orfa', props: { hotspots: [{ id: 'h3', label: 'Home', target: 'home' }] } }, { op: 'update', id: 'login', props: { hotspots: [{ id: 'h2', label: 'Voltar', target: 'home' }, { id: 'h4', label: 'Orfa', target: 'orfa' }] } }])); assert.equal(J(await d('GET', `docs/${p.id}/prototype-check`)).unreachable.length, 0);
  } finally { await a.close(); }
});

test('[DS-01] Factory: briefing -> roteamento ao editor -> revisao -> encaminhamento a outro estudio sem duplicar marca/briefing -> entrega', async () => {
  const { a, T, d, mk, approve } = await setup();
  try {
    const brand = J(await d('POST', 'brands', { name: 'Cliente X', tokens: { colors: { primary: '#123456' } } }));
    assert.equal((await d('POST', 'briefs', { title: 'Campanha verao', env: 'DS-99' })).status, 400); assert.equal((await d('POST', 'briefs', { title: 'x', env: 'DS-11', brandId: 'brd_nao' })).status, 404);
    const b = J(await d('POST', 'briefs', { title: 'Campanha verao', env: 'DS-11', brandId: brand.id, requirements: 'Post quadrado com titulo e logotipo' })); assert.equal(b.status, 'aberto');
    assert.equal((await d('POST', `briefs/${b.id}/deliver`, {}, T.owner)).status, 409, 'sem pecas nao entrega');
    const routed = J(await d('POST', `briefs/${b.id}/route`, {})); assert.equal(routed.brief.status, 'em_andamento'); const doc = J(await d('GET', `docs/${routed.doc.id}`)); assert.equal(doc.briefId, b.id); assert.equal(doc.brandId, brand.id); assert.equal(doc.env, 'DS-11');
    assert.equal((await d('POST', `docs/${doc.id}/forward`, { toEnv: 'DS-12' })).status, 409, 'so peca aprovada encaminha');
    await d('POST', `docs/${doc.id}/commands`, { baseVersion: 1, commands: [{ op: 'add', value: { id: 't', type: 'text', x: 100, y: 400, text: 'Verao', fontSize: 80, fill: '$brand.primary' } }] }); await approve(doc.id);
    const slides = J(await d('POST', `docs/${doc.id}/forward`, { toEnv: 'DS-12' })); assert.equal(slides.env, 'DS-12'); assert.equal(slides.briefId, b.id); assert.equal(slides.brandId, brand.id); assert.equal(slides.sourceDocId, doc.id); assert.equal(slides.data.slides[0].items[0].text, 'Verao');
    assert.equal(J(await d('GET', 'briefs')).items.length, 1, 'nao duplicou o briefing'); assert.equal(J(await d('GET', `briefs/${b.id}`)).docs.length, 2);
    assert.equal((await d('POST', `briefs/${b.id}/deliver`, {}, T.owner)).status, 409, 'peca nova ainda nao aprovada'); await approve(slides.id);
    const del = J(await d('POST', `briefs/${b.id}/deliver`, {}, T.owner)); assert.equal(del.status, 'entregue'); assert.equal(del.manifest.length, 2); assert.ok(del.manifest.every((m) => m.approvedVersion >= 1));
    const cat = J(await d('GET', 'catalog')); assert.equal(cat.items.length, 15); assert.deepEqual(cat.items.map((x) => x.id), Array.from({ length: 15 }, (_, i) => `DS-${String(i + 1).padStart(2, '0')}`)); assert.ok(cat.roles.length >= 16); assert.ok(cat.items.every((x) => x.limits.length));
    assert.equal(J(await d('GET', 'briefs', undefined, T.other)).items.length, 0);
  } finally { await a.close(); }
});

test('[DS-REV-01] revisao: comentario aberto bloqueia aprovacao, aprovacao exige MFA e papel, edicao depois da aprovacao volta a rascunho, IA indisponivel', async () => {
  const { a, T, d, mk, cmd } = await setup();
  try {
    const doc = await mk('DS-03', 'Rev', { canvas: { w: 100, h: 100 }, items: [rect('r')] });
    assert.equal((await d('POST', `docs/${doc.id}/decision`, { decision: 'approved' }, T.owner)).status, 409, 'fora de revisao');
    const cm = J(await d('POST', `docs/${doc.id}/comments`, { body: 'Ajustar o contraste', objectId: 'r' }, T.viewer)); assert.equal(cm.status, 'open'); assert.equal((await d('POST', `docs/${doc.id}/comments`, { body: '<script>' }, T.viewer)).status, 400);
    await d('POST', `docs/${doc.id}/submit`); assert.equal((await d('POST', `docs/${doc.id}/decision`, { decision: 'approved' }, T.member)).status, 403, 'membro nao aprova');
    const nomfa = await a.login('owner-a'); assert.equal((await d('POST', `docs/${doc.id}/decision`, { decision: 'approved' }, nomfa)).status, 403, 'sem MFA recente');
    assert.equal((await d('POST', `docs/${doc.id}/decision`, { decision: 'approved' }, T.owner)).status, 409, 'comentario aberto'); assert.equal((await d('POST', `docs/${doc.id}/comments/${cm.id}`, {})).status, 200);
    const ok = J(await d('POST', `docs/${doc.id}/decision`, { decision: 'approved', note: 'ok' }, T.owner)); assert.equal(ok.status, 'approved'); assert.equal(ok.approvedVersion, 1);
    const ed = J(await cmd(doc.id, 1, [{ op: 'update', id: 'r', props: { fill: '#00ff00' } }])); assert.equal(ed.status, 'draft'); assert.equal(ed.approvedVersion, 1, 'versao aprovada permanece registrada');
    assert.equal(J(await d('GET', `docs/${doc.id}/comments`)).items.length, 1);
    const ai = await d('POST', `docs/${doc.id}/ai`, { prompt: 'gerar logo' }); assert.equal(ai.status, 503); assert.equal(ai.json.error.code, 'AI_UNAVAILABLE');
    assert.equal(J(await d('GET', `docs/${doc.id}`)).data.items.length, 1, 'edicao manual segue funcionando');
  } finally { await a.close(); }
});

test('[DS-12b] PPTX editavel: pacote OOXML valido, texto/formas/tabela/imagem NATIVOS (nao rasterizados), LibreOffice abre e converte, notas declaradas como limite', async () => {
  const { a, d, mk, exp } = await setup();
  try {
    const png = encodePng(solid(8, 8, [10, 200, 30])); const up = await d('POST', 'assets', { name: 'foto.png', dataBase64: png.toString('base64'), license: 'owned', owner: 'Estudio' }); assert.equal(up.status, 201);
    const doc = await mk('DS-12', 'Deck PPTX', { slides: [
      { id: 's1', layout: 'title', notes: 'fala', items: [{ id: 't', type: 'text', x: 60, y: 80, text: 'Titulo editavel\nSegunda linha', fontSize: 40, fontWeight: 700, fill: '#112233' }, rect('r', { radius: 12, stroke: '#ff0000', strokeWidth: 2 }), { id: 'e', type: 'ellipse', x: 300, y: 200, w: 80, h: 60, fill: '#00ff00', opacity: 0.5 }, { id: 'l', type: 'line', x: 10, y: 400, x2: 300, y2: 350, stroke: '#0000ff', strokeWidth: 3 }, { id: 'p', type: 'path', x: 500, y: 100, d: 'M0 0 L100 0 L50 80 Z', fill: '#ff00ff' }] },
      { id: 's2', layout: 'content', items: [{ id: 'tb', type: 'table', x: 40, y: 60, w: 600, rowH: 40, fontSize: 18, headerFill: '#1f6feb', rows: [['Item', 'Qtd', 'Preco'], ['Camiseta', '2', 'R$ 59,90'], ['Bone', '1', 'R$ 39,90']] }, { id: 'im', type: 'image', x: 700, y: 60, w: 120, h: 120, assetId: up.json.id }] },
    ] });
    const r = await exp(doc.id, 'format=pptx'); assert.equal(r.bytes.subarray(0, 2).toString(), 'PK'); const f = tmp('deck.pptx', r.bytes);
    const py = spawnSync('python3', ['-I', '-c', `
import zipfile, sys, xml.dom.minidom as md, json
z = zipfile.ZipFile(sys.argv[1]); assert z.testzip() is None
names = z.namelist()
for n in names:
    if n.endswith('.xml') or n.endswith('.rels'): md.parseString(z.read(n))
s1 = z.read('ppt/slides/slide1.xml').decode(); s2 = z.read('ppt/slides/slide2.xml').decode()
print(json.dumps({'parts': len(names), 'texts1': s1.count('<a:t>'), 'sp1': s1.count('<p:sp>'), 'cxn': s1.count('<p:cxnSp>'), 'cust': s1.count('<a:custGeom>'), 'tbl': s2.count('<a:tbl>'), 'tc': s2.count('<a:tc>'), 'pic': s2.count('<p:pic>'), 'media': [n for n in names if n.startswith('ppt/media/')], 'round': 'roundRect' in s1, 'ellipse': 'prst="ellipse"' in s1, 'alpha': 'alpha val="50000"' in s1, 'sz': 'sz="3000"' in s1, 'bold': 'b="1"' in s1, 'ct': '[Content_Types].xml' in names}))
`, f], { encoding: 'utf8' }); assert.equal(py.status, 0, py.stderr); const o = JSON.parse(py.stdout);
    assert.equal(o.texts1, 2); assert.equal(o.cxn, 1); assert.equal(o.cust, 1); assert.equal(o.tbl, 1); assert.equal(o.tc, 9); assert.equal(o.pic, 1); assert.deepEqual(o.media, ['ppt/media/image1.png']); assert.ok(o.round && o.ellipse && o.alpha && o.sz && o.bold && o.ct);
    assert.ok(o.sp1 >= 4, 'formas nativas');
    // leitor independente: LibreOffice abre e converte para PDF; texto e tabela aparecem
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pptx-')); const conv = spawnSync('soffice', ['--headless', '--convert-to', 'pdf', '--outdir', dir, f], { encoding: 'utf8', timeout: 120000, env: { ...process.env, HOME: dir } });
    assert.equal(conv.status, 0, conv.stderr); const pdf = path.join(dir, 'deck.pdf'); assert.ok(fs.existsSync(pdf)); const t = spawnSync('pdftotext', ['-layout', pdf, '-'], { encoding: 'utf8' }).stdout;
    assert.match(t, /Titulo editavel/); assert.match(t, /Segunda linha/); assert.match(t, /Camiseta/); assert.match(t, /R\$ 59,90/); assert.equal((t.match(/\f/g) ?? []).length, 2);
    assert.ok((r.warnings ?? []).some((x) => /PPTX_NOTES_NOT_EXPORTED/.test(x)), 'limite de notas declarado no export');
  } finally { await a.close(); }
});

test('[DS-09b] 3D: export GLB binario valido (cabecalho, chunks JSON/BIN, acessores dentro do buffer) e coerente com o glTF', async () => {
  const { a, d, mk, exp } = await setup();
  try {
    const doc = await mk('DS-09', 'Cena GLB', { objects: [{ id: 'cubo', type: 'box', position: [1, 0, 0], material: { color: '#ff0000' } }, { id: 'bola', type: 'sphere', position: [-1, 0, 0], scale: [2, 2, 2] }, { id: 'chao', type: 'plane' }], camera: { position: [0, 2, 6], fov: 40 }, lights: [{ id: 'l1', intensity: 2 }] });
    const glb = (await exp(doc.id, 'format=glb')).bytes; const gltf = JSON.parse((await exp(doc.id, 'format=gltf')).bytes.toString());
    assert.equal(glb.readUInt32LE(0), 0x46546c67); assert.equal(glb.readUInt32LE(4), 2); assert.equal(glb.readUInt32LE(8), glb.length); assert.equal(glb.length % 4, 0);
    const jl = glb.readUInt32LE(12); assert.equal(glb.readUInt32LE(16), 0x4e4f534a); const j = JSON.parse(glb.subarray(20, 20 + jl).toString()); const bo = 20 + jl; const bl = glb.readUInt32LE(bo); assert.equal(glb.readUInt32LE(bo + 4), 0x004e4942); assert.equal(bo + 8 + bl, glb.length);
    assert.equal(j.buffers[0].byteLength <= bl, true); assert.equal(j.buffers[0].uri, undefined); assert.equal(j.meshes.length, 3); assert.deepEqual(j.nodes.map((n) => n.name), gltf.nodes.map((n) => n.name));
    for (const v of j.bufferViews) assert.ok(v.byteOffset + v.byteLength <= j.buffers[0].byteLength); assert.equal(j.materials[0].pbrMetallicRoughness.baseColorFactor[0], 1);
  } finally { await a.close(); }
});
