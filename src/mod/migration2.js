// NUV-035: manifesto de capacidades do importador (o que o pacote tentacle-migration/1 carrega e o que NAO carrega) e relatorio de perdas por pacote.
// Nada e lido de plataformas externas: o pacote e fornecido pelo lojista; "platform" apenas rotula a origem. O manifesto descreve o importador do Tentacle,
// nao as capacidades de exportacao de terceiros (nao verificadas aqui).
import { register } from './router.js';
import { S, rec, bad } from './kit.js';
import {migrationShape} from '../migration-contract.js';

const FMT = 'tentacle-migration/1';
const CARRIED = {
  products: ['sku', 'title', 'description', 'priceCents', 'status', 'handle', 'variants', 'images', 'tags', 'categories', 'category', 'seo', 'originalPath','editor','source'],
  variants: ['sku', 'option', 'priceCents', 'stock'], images: ['url', 'alt'], seo: ['title', 'description', 'canonical', 'noindex'],
  categories: ['slug', 'name', 'parent', 'position'], collections: ['slug', 'name', 'products'], customers: ['email', 'name', 'document', 'phone','source'],
  orders: ['id', 'email', 'totalCents', 'status', 'placedAt', 'items','source'], pages: ['slug', 'title', 'body', 'originalPath'], menus: ['name', 'items'], redirects: ['from', 'to'],
};
const TOP = [...Object.keys(CARRIED).filter((k) => !['variants', 'images', 'seo'].includes(k)), 'format', 'platform'];
const NEVER = [
  { item: 'Aplicativos e plugins instalados na origem', why: 'dependem do ecossistema da plataforma de origem' }, { item: 'Tema e código da vitrine de origem', why: 'o tema é recriado/instalado no Tentacle (Liquid subset); nada é convertido automaticamente' },
  { item: 'Regras de desconto, cupons e promoções', why: 'recriar em Marketing; regras diferem entre plataformas' }, { item: 'Senhas e dados de pagamento de clientes', why: 'nunca migrados' },
  { item: 'Consentimento de marketing', why: 'nunca presumido; clientes entram sem consentimento' }, { item: 'Assinaturas, vales-presente e programa de pontos', why: 'fora do pacote v1' },
  { item: 'Avaliações', why: 'use a importação de avaliações com atestado de origem (Avaliações)' }, { item: 'Arquivos de imagem', why: 'apenas a URL https é referenciada; os arquivos não são copiados' },
  { item: 'Credenciais de gateway/transportadora', why: 'conexões reais exigem credenciais e contrato do lojista' }, { item: 'Domínio e DNS', why: 'alteração de DNS é ação manual do lojista' },
];
export const manifest = () => ({ format: FMT, carried: CARRIED, limits: { products: 2000, customers: 5000, orders: 5000, pages: 200, redirects: 5000 },
  behaviors: ['produtos entram como rascunho (preserveStatus opcional)', 'estoque inicial só para variantes com stock inteiro > 0', 'pedidos históricos ficam em consulta: não geram estoque, cobrança nem e-mail', 'importação idempotente por hash do pacote', 'reversível (rollback)', 'redirecionamentos 301 gerados por originalPath/redirects'],
  notCarried: NEVER, disclaimer: 'Descreve o importador do Tentacle. Não afirma o que cada plataforma de origem consegue exportar.' });
const unknownKeys = (arr, known) => { const m = new Map(); for (const o of arr ?? []) for (const k of Object.keys(o ?? {})) if (!known.includes(k)) { const e = m.get(k) ?? { count: 0, examples: [] }; e.count += 1; if (e.examples.length < 3) e.examples.push(String(o.sku ?? o.id ?? o.slug ?? o.email ?? o.name ?? '?')); m.set(k, e); } return m; };
export function lossReport(pkg, opts = {}) {
  migrationShape(pkg);
  if (pkg?.format !== FMT) throw bad('BAD_REQUEST', `formato esperado: ${FMT}`);
  const losses = []; const add = (entity, field, count, examples, effect, severity = 'warn') => losses.push({ entity, field, count, examples, effect, severity });
  for (const [ent, known] of Object.entries(CARRIED)) {
    if (['variants', 'images', 'seo'].includes(ent)) continue;
    for (const [k, v] of unknownKeys(pkg[ent], known)) add(ent, k, v.count, v.examples, 'campo desconhecido: descartado na importação');
  }
  const prods = pkg.products ?? [];
  for (const [k, v] of unknownKeys(prods.flatMap((p) => p.variants ?? []), CARRIED.variants)) add('variants', k, v.count, v.examples, 'campo desconhecido: descartado');
  for (const [k, v] of unknownKeys(prods.flatMap((p) => p.images ?? []), CARRIED.images)) add('images', k, v.count, v.examples, 'campo desconhecido: descartado');
  for (const [k, v] of unknownKeys(prods.map((p) => p.seo).filter(Boolean), CARRIED.seo)) add('seo', k, v.count, v.examples, 'campo desconhecido: descartado');
  for (const k of Object.keys(pkg)) if (!TOP.includes(k)) add('pacote', k, 1, [k], 'seção desconhecida: ignorada por inteiro', 'error');
  const active = prods.filter((p) => p.status === 'active'); if (active.length && !opts.preserveStatus) add('products', 'status', active.length, active.slice(0, 3).map((p) => p.sku), 'produtos ativos na origem entram como rascunho (ative após revisar)', 'info');
  const noImg = prods.filter((p) => !(p.images ?? []).length); if (noImg.length) add('products', 'images', noImg.length, noImg.slice(0, 3).map((p) => p.sku), 'produtos sem imagem', 'info');
  const imgs = prods.reduce((n, p) => n + (p.images ?? []).length, 0); if (imgs) add('images', 'arquivo', imgs, [], 'somente a URL é referenciada; o arquivo não é copiado', 'info');
  const cu = (pkg.customers ?? []).length; if (cu) add('customers', 'consentimento', cu, [], 'consentimento de marketing não é migrado: clientes entram sem consentimento', 'info');
  const orders = (pkg.orders ?? []).length; if (orders) add('orders', 'efeitos', orders, [], 'pedidos históricos entram apenas para consulta (sem estoque, cobrança ou e-mail)', 'info');
  const noStock = prods.flatMap((p) => p.variants ?? []).filter((v) => !(Number.isInteger(v.stock) && v.stock > 0)).length; if (noStock) add('variants', 'stock', noStock, [], 'variantes sem estoque informado entram com estoque 0', 'info');
  const order = { error: 0, warn: 1, info: 2 }; losses.sort((a, b) => order[a.severity] - order[b.severity]);
  return { format: FMT, platform: typeof pkg.platform === 'string' ? pkg.platform.slice(0, 40) : null, losses, counts: { error: losses.filter((l) => l.severity === 'error').length, warn: losses.filter((l) => l.severity === 'warn').length, info: losses.filter((l) => l.severity === 'info').length }, notCarried: NEVER, summary: losses.length ? `${losses.length} ponto(s) de perda ou atenção; revise antes de importar.` : 'nenhuma perda além das limitações permanentes do importador.' };
}
register([
  ['GET', '/api/stores/:sid/migration/manifest', (c) => { S(c, 'commerce.read', 'settings'); return manifest(); }],
  ['POST', '/api/stores/:sid/migration/loss-report', (c) => { const s = S(c, 'commerce.write', 'settings'); const r = lossReport(c.body.package, { preserveStatus: c.body.preserveStatus === true }); rec(c, s, 'migration.loss_report', s.id, { errors: r.counts.error }); return { __status: 200, body: r }; },{max:2000000}],
]);
