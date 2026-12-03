// Site Studio (TDC-CAP-09-01): sites de VARIAS paginas montadas a partir de uma biblioteca de secoes, com SEO verificado, sitemap/robots,
// versoes imutaveis e PUBLICACAO EM AMBIENTE DE TESTE do TDC (release estatica -> promocao -> processo contido -> URL por subdominio).
// Reaproveita builder.js (higienizacao allowlist e relatorio SEO), runtime.js/registry.js (release, promocao, execucao) e o registro rec.
// LIMITES HONESTOS: nao publica em dominio publico; o dominio apenas e registrado e o plano de DNS e gerado (sem verificacao externa);
// sugestoes de SEO por IA dependem de provedor configurado — sem ele, o gerador deterministico (a partir do conteudo) e usado e identificado como tal.
import crypto from 'node:crypto';
import { cleanPage, seoReport } from './builder.js';
import { createRelease, startRuntime } from './runtime.js';
import { promote } from './registry.js';
import { ENVIRONMENTS } from './config.js';
import { bad, need, str, oneOf, KEY, recGet, recMust, recPut, recList, recHistory, aud } from './kit.js';

const SITE = 'site'; const SEC = 'sitesec'; const MAXP = 30;
const SLUG = /^(index|[a-z0-9][a-z0-9-]{0,40})$/;
export const BUILTIN_SECTIONS = Object.freeze([
  { key: 'hero', name: 'Destaque', category: 'topo', html: '<section class="hero"><h1>{{title}}</h1><p>{{lead}}</p><a class="btn" href="{{cta_href}}">{{cta}}</a></section>', css: '.hero{padding:64px 24px;text-align:center}.hero .btn{display:inline-block;padding:12px 24px;background:var(--brand);color:#fff;border-radius:6px;text-decoration:none}' },
  { key: 'features', name: 'Diferenciais', category: 'conteudo', html: '<section class="features"><h2>{{title}}</h2><ul><li>{{f1}}</li><li>{{f2}}</li><li>{{f3}}</li></ul></section>', css: '.features{padding:48px 24px}.features ul{display:grid;gap:16px;list-style:none;padding:0}' },
  { key: 'cta', name: 'Chamada final', category: 'conversao', html: '<section class="cta"><h2>{{title}}</h2><a class="btn" href="{{cta_href}}">{{cta}}</a></section>', css: '.cta{padding:48px 24px;text-align:center}' },
  { key: 'footer', name: 'Rodapé', category: 'rodape', html: '<footer><p>{{title}}</p></footer>', css: 'footer{padding:24px;text-align:center;font-size:14px}' },
]);
// Marcadores {{nome}} atravessam a higienizacao (em href/src a allowlist recusaria "{"): viram tokens alfanumericos e voltam depois.
const cleanTpl = ({ html, css }) => { const c = cleanPage({ html: String(html).replace(/\{\{([a-z0-9_]{1,30})\}\}/g, 'zzph$1zz'), css }); return { html: c.html.replace(/zzph([a-z0-9_]{1,30}?)zz/g, '{{$1}}'), css: c.css }; };
const fill = (html, vars = {}) => html.replace(/\{\{([a-z0-9_]{1,30})\}\}/g, (_, k) => String(vars[k] ?? '').replace(/[<>&"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c])));

// ---------- biblioteca de secoes ----------
export function seedSections(engine, principal) {
  engine._assert(principal, 'stu.write', { orgId: principal.orgId });
  for (const s of BUILTIN_SECTIONS) if (!recGet(engine, principal, SEC, s.key)) recPut(engine, principal, SEC, s.key, { name: s.name, category: s.category, ...cleanTpl({ html: s.html, css: s.css }), builtin: true }, { auditAction: 'site.section.seed' });
  return sections(engine, principal);
}
export function sections(engine, principal) { engine._assert(principal, 'stu.read', { orgId: principal.orgId }); return recList(engine, principal, SEC); }
export function putSection(engine, principal, key, b = {}) {
  engine._assert(principal, 'stu.write', { orgId: principal.orgId }); need(KEY.test(key), 'BAD_REQUEST', 'chave inválida');
  const clean = cleanTpl({ html: str(b.html, 'html', { max: 20_000 }), css: typeof b.css === 'string' ? b.css.slice(0, 8000) : '' });
  need(clean.html.length > 0, 'BAD_REQUEST', 'html vazio após higienização');
  return recPut(engine, principal, SEC, key, { name: str(b.name, 'name', { max: 80 }), category: str(b.category ?? 'conteudo', 'category', { max: 30 }), ...clean }, { auditAction: 'site.section.put' });
}

// ---------- sites ----------
function normPages(engine, principal, pages) {
  need(Array.isArray(pages) && pages.length >= 1 && pages.length <= MAXP, 'BAD_REQUEST', `pages: 1 a ${MAXP} páginas`);
  const seen = new Set(); const out = [];
  for (const pg of pages) {
    const slug = str(pg.slug, 'slug', { max: 41 }); need(SLUG.test(slug) && !seen.has(slug), 'BAD_REQUEST', `slug inválido ou repetido: ${slug}`); seen.add(slug);
    const blocks = Array.isArray(pg.sections) ? pg.sections : []; need(blocks.length <= 30, 'BAD_REQUEST', 'seções demais na página');
    const norm = blocks.map((b) => { const sec = recGet(engine, principal, SEC, String(b.section)); need(sec, 'NOT_FOUND', `seção inexistente: ${b.section}`); const vars = {}; for (const [k, v] of Object.entries(b.vars ?? {})) if (/^[a-z0-9_]{1,30}$/.test(k)) vars[k] = String(v).slice(0, 300); return { section: sec.key, vars }; });
    out.push({ slug, title: str(pg.title, 'title', { max: 80 }), seo: { title: String(pg.seo?.title ?? '').slice(0, 120), description: String(pg.seo?.description ?? '').slice(0, 320) }, sections: norm, nav: pg.nav !== false });
  }
  need(seen.has('index'), 'BAD_REQUEST', 'o site precisa de uma página "index"');
  return out;
}
export function putSite(engine, principal, key, b = {}) {
  engine._assert(principal, 'stu.write', { orgId: principal.orgId }); need(KEY.test(key), 'BAD_REQUEST', 'chave inválida');
  if (b.projectId !== undefined) { const p = engine.db.prepare('SELECT id FROM projects WHERE id=? AND org_id=?').get(b.projectId, principal.orgId); need(p, 'NOT_FOUND', 'projeto'); }
  const cur = recGet(engine, principal, SITE, key);
  const theme = { brand: /^#[0-9a-fA-F]{6}$/.test(b.theme?.brand ?? '') ? b.theme.brand : (cur?.theme?.brand ?? '#1f4fd8'), bg: /^#[0-9a-fA-F]{6}$/.test(b.theme?.bg ?? '') ? b.theme.bg : (cur?.theme?.bg ?? '#ffffff'), text: /^#[0-9a-fA-F]{6}$/.test(b.theme?.text ?? '') ? b.theme.text : (cur?.theme?.text ?? '#111111') };
  let domain = b.domain === undefined ? (cur?.domain ?? null) : b.domain; if (domain !== null) { need(/^(?=.{4,120}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$/.test(String(domain)), 'BAD_REQUEST', 'domínio inválido'); domain = String(domain).toLowerCase(); }
  const data = { name: str(b.name ?? cur?.name, 'name', { max: 80 }), projectId: b.projectId ?? cur?.projectId ?? null, theme, domain, lang: /^[a-z]{2}(-[A-Z]{2})?$/.test(b.lang ?? '') ? b.lang : (cur?.lang ?? 'pt-BR'), pages: normPages(engine, principal, b.pages ?? cur?.pages), publications: cur?.publications ?? [] };
  return recPut(engine, principal, SITE, key, data, { expectVer: b.expectVer, auditAction: 'site.put' });
}
export const sites = (engine, principal) => { engine._assert(principal, 'stu.read', { orgId: principal.orgId }); return recList(engine, principal, SITE); };
export const site = (engine, principal, key) => { engine._assert(principal, 'stu.read', { orgId: principal.orgId }); return recMust(engine, principal, SITE, key); };
export const siteHistory = (engine, principal, key) => { engine._assert(principal, 'stu.read', { orgId: principal.orgId }); return recHistory(engine, principal, SITE, key); };

// ---------- renderizacao (estatica, determinista) ----------
const escA = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
export function render(engine, principal, s) {
  const secs = new Map(recList(engine, principal, SEC).map((x) => [x.key, x])); const files = {}; const css = new Set(); const base = s.domain ? `https://${s.domain}` : '';
  const nav = s.pages.filter((p) => p.nav).map((p) => `<a href="${p.slug === 'index' ? 'index.html' : `${p.slug}.html`}">${escA(p.title)}</a>`).join('');
  for (const pg of s.pages) {
    let body = ''; for (const b of pg.sections) { const sec = secs.get(b.section); if (!sec) throw bad('NOT_FOUND', `seção removida da biblioteca: ${b.section}`); body += cleanPage({ html: fill(sec.html, { title: pg.title, ...b.vars }), css: '' }).html; css.add(sec.css); }
    const title = pg.seo.title || `${pg.title} — ${s.name}`; const desc = pg.seo.description; const file = pg.slug === 'index' ? 'index.html' : `${pg.slug}.html`;
    files[file] = `<!doctype html>\n<html lang="${escA(s.lang)}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escA(title)}</title>${desc ? `<meta name="description" content="${escA(desc)}">` : ''}${base ? `<link rel="canonical" href="${escA(`${base}/${file}`)}">` : ''}<meta property="og:title" content="${escA(title)}">${desc ? `<meta property="og:description" content="${escA(desc)}">` : ''}<link rel="stylesheet" href="site.css"></head><body><nav>${nav}</nav><main>${body}</main></body></html>\n`;
  }
  files['site.css'] = cleanPage({ html: '<p></p>', css: `:root{--brand:${s.theme.brand}}body{margin:0;font-family:system-ui,sans-serif;background:${s.theme.bg};color:${s.theme.text}}nav{display:flex;gap:16px;padding:16px 24px}nav a{color:var(--brand)}` + [...css].join('\n') }).css;
  files['robots.txt'] = `User-agent: *\nAllow: /\n${base ? `Sitemap: ${base}/sitemap.xml\n` : ''}`;
  files['sitemap.xml'] = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${s.pages.map((p) => `<url><loc>${escA(`${base}/${p.slug === 'index' ? '' : `${p.slug}.html`}`)}</loc></url>`).join('\n')}\n</urlset>\n`;
  files['server.mjs'] = SERVER;
  return files;
}
// Servidor estatico minimo da release (so le a propria pasta; /healthz; sem listagem; traversal impossivel por mapa fechado).
const SERVER = `import http from 'node:http';import fs from 'node:fs';
const dir=new URL('.',import.meta.url);const T={html:'text/html; charset=utf-8',css:'text/css; charset=utf-8',xml:'application/xml',txt:'text/plain; charset=utf-8'};
const ok=new Set(fs.readdirSync(dir).filter((f)=>/\\.(html|css|xml|txt)$/.test(f)));
http.createServer((q,r)=>{const u=new URL(q.url,'http://x').pathname;if(u==='/healthz'){r.writeHead(200);return r.end('ok')}
let f=u==='/'?'index.html':u.slice(1);if(!ok.has(f)){r.writeHead(404,{'Content-Type':'text/plain'});return r.end('nao encontrado')}
r.writeHead(200,{'Content-Type':T[f.split('.').pop()],'X-Content-Type-Options':'nosniff'});r.end(fs.readFileSync(new URL(f,dir)))}).listen(Number(process.env.PORT),'127.0.0.1');
`;

// ---------- auditoria SEO/qualidade do site (deterministica) ----------
export function audit(engine, principal, key) {
  const s = site(engine, principal, key); const files = render(engine, principal, s); const issues = []; const slugs = new Set(s.pages.map((p) => p.slug)); const titles = new Map();
  for (const pg of s.pages) {
    const file = pg.slug === 'index' ? 'index.html' : `${pg.slug}.html`; const html = files[file].replace(/^[\s\S]*?<main>/, '').replace(/<\/main>[\s\S]*$/, '');
    const eff = { title: pg.seo.title || `${pg.title} — ${s.name}`, description: pg.seo.description };
    for (const i of seoReport({ html, seo: eff }).issues) issues.push({ page: pg.slug, ...i });
    (titles.get(eff.title) ?? titles.set(eff.title, []).get(eff.title)).push(pg.slug);
    for (const m of html.matchAll(/href="([^"#?]+)"/g)) { const h = m[1]; if (/^(https?:|mailto:|tel:|\/\/)/.test(h)) continue; const t = h.replace(/^\.?\//, '').replace(/\.html$/, '') || 'index'; if (!slugs.has(t)) issues.push({ page: pg.slug, id: 'link-quebrado', level: 'erro', msg: `Link interno para página inexistente: ${h}` }); }
  }
  for (const [t, ps] of titles) if (ps.length > 1) issues.push({ page: ps.join(','), id: 'titulo-duplicado', level: 'aviso', msg: `Título repetido em ${ps.join(', ')}: "${t}"` });
  if (!s.domain) issues.push({ page: '*', id: 'dominio', level: 'aviso', msg: 'Sem domínio definido: canonical e sitemap saem sem URL absoluta.' });
  return { ok: !issues.some((i) => i.level === 'erro'), pages: s.pages.length, files: Object.keys(files).length, issues };
}
// ---------- SEO sugerido ----------
export function suggestSeo(engine, principal, key, slug) {
  const s = site(engine, principal, key); const pg = s.pages.find((p) => p.slug === slug); need(pg, 'NOT_FOUND', 'página');
  const files = render(engine, principal, s); const html = files[pg.slug === 'index' ? 'index.html' : `${pg.slug}.html`]; const text = (re) => (html.match(re)?.[1] ?? '').replace(/<[^>]+>/g, '').trim();
  const h1 = text(/<h1[^>]*>([\s\S]*?)<\/h1>/) || pg.title; const p1 = text(/<p[^>]*>([\s\S]*?)<\/p>/);
  const cut = (t, n) => (t.length <= n ? t : `${t.slice(0, n - 1).replace(/\s+\S*$/, '')}…`);
  return { source: 'deterministico', title: cut(`${h1} — ${s.name}`, 60), description: cut(p1 || `${h1}. ${s.name}.`, 155), keywords: [...new Set(`${h1} ${p1}`.toLowerCase().match(/[a-zà-ú]{5,}/g) ?? [])].slice(0, 8), ai: { available: Boolean(engine.aiComplete), note: engine.aiComplete ? 'provedor configurado' : 'sem provedor de IA configurado (OpenRouter sem chave / Ollama não alcançável): sugestão gerada do próprio conteúdo' } };
}
export const domainPlan = (engine, principal, key) => { const s = site(engine, principal, key); need(s.domain, 'CONFLICT', 'defina um domínio'); return { domain: s.domain, records: [{ type: 'CNAME', name: s.domain, value: '<host do ambiente de teste do TDC>', note: 'valor real depende do proxy/DNS do ambiente; nada foi verificado externamente' }, { type: 'TXT', name: `_tdc.${s.domain}`, value: `tdc-site=${crypto.createHash('sha256').update(`${principal.orgId}:${key}:${s.domain}`).digest('hex').slice(0, 24)}` }], verified: false }; };

// ---------- publicacao em ambiente de teste ----------
export async function publish(engine, principal, key, { environment = 'testing', operationId } = {}) {
  engine._assert(principal, 'build.publish', { orgId: principal.orgId, critical: true }); oneOf(environment, ENVIRONMENTS, 'ambiente');
  const s = site(engine, principal, key); need(s.projectId, 'CONFLICT', 'vincule o site a um projeto (projectId) antes de publicar');
  const a = audit(engine, principal, key); need(a.ok, 'CONFLICT', `auditoria do site reprovada: ${a.issues.filter((i) => i.level === 'erro').map((i) => i.msg).join(' | ')}`);
  const files = render(engine, principal, s); const sha = crypto.createHash('sha256'); for (const n of Object.keys(files).sort()) sha.update(`${n}\0${files[n]}\0`);
  const version = `site-${sha.digest("hex").slice(0, 12)}`; const op = operationId ?? `site-${key}-${version}-${environment}`;
  let rel; try { rel = createRelease(engine, principal, s.projectId, { version, entry: 'server.mjs', files }); } catch (e) { if (e.code !== 'CONFLICT') throw e; rel = { version, replayed: true }; } // mesma versao = mesmo conteudo (imutavel)
  promote(engine, principal, { projectId: s.projectId, environment, version, operationId: op });
  const rt = await startRuntime(engine, principal, s.projectId, environment);
  const pubs = [...(s.publications ?? []), { version, environment, at: new Date(engine.now()).toISOString(), by: principal.id }].slice(-20);
  recPut(engine, principal, SITE, key, { ...Object.fromEntries(Object.entries(s).filter(([k]) => !['id', 'kind', 'key', 'status', 'ver', 'createdBy', 'createdAt', 'updatedBy', 'updatedAt'].includes(k))), publications: pubs }, { auditAction: 'site.publish' });
  aud(engine, principal, 'site.publish.env', `${key}@${environment}:${version}`);
  return { version, environment, runtime: rt, files: Object.keys(files).length, note: 'Publicado no ambiente de teste do TDC (não é publicação pública).' };
}
