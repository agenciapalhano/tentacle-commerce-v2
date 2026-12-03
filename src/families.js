// Biblioteca de lojas premium AUTORAIS (R01 secao 12): quatro familias com direcao de arte, identidade demonstrativa, composicao propria de home/categoria/produto/busca/
// carrinho/checkout/conta e configuracao mobile. NAO reutiliza Atelier Ambar nem Nocturne Cobre (reprovados). Todas nascem como "proposta": a aprovacao estetica e do proprietario.
// Honestidade: marcas, textos e identidades sao FICTICIOS e demonstrativos; as referencias R04/R05 nao foram lidas integralmente nesta etapa (alinhamento so por categoria).
import { createTheme } from './themes.js';
import { validateTheme, SCHEMA_VERSION } from './theme-schema.js';
import { PDP_LAYOUTS } from './pdp.js';
import { contrastRatio } from './design/scene.js';

const sec = (id, type, props = {}, extra = {}) => ({ id, type, props, ...extra });
const nav = (b) => [{ label: 'Início', href: '/' }, { label: 'Coleção', href: '/colecao' }, { label: b, href: '/sobre' }];
const hdr = (p, brand, extra = {}) => sec(`${p}-hd`, 'header', { brand, links: nav('Sobre'), ...extra });
const foot = (p, brand, legal) => sec(`${p}-ft`, 'footer-columns', { brand, columns: [{ title: 'Loja', links: [{ label: 'Coleção', href: '/colecao' }, { label: 'Busca', href: '/busca' }] }, { title: 'Ajuda', links: [{ label: 'Trocas e devoluções', href: '/sobre' }, { label: 'Contato', href: '/sobre' }] }], legal });

export const FAMILIES = Object.freeze({
  'mare-salina': {
    name: 'Maré Salina', segment: 'cosmeticos', pdp: 'cosmeticos', brand: 'Maré Salina', tagline: 'Cuidado de pele inspirado no litoral',
    art: { concept: 'Laboratório de maresia: superfícies limpas e frias, tipografia serifada de revista de ciência, produtos tratados como espécimes.', palette: { bg: '#F2F7F7', fg: '#0B2545', accent: '#0B6E7A', muted: '#4B5F6E' }, accent2: '#F2C14E', type: 'Georgia para títulos; sistema para texto', layout: 'grade editorial assimétrica, imagem à direita, muito respiro', mood: ['sal', 'vidro fosco', 'rebentação', 'bancada de laboratório', 'âmbar de farmácia'], avoid: ['bege+terracota', 'tipografia manuscrita'] },
    style: { radius: 4, font: { body: 'system-ui', heading: 'Georgia, serif' } },
    pages: { home: (b) => [sec('h-an', 'announcement-bar', { messages: [{ text: 'Rotina em 3 passos — frete calculado no checkout' }] }), hdr('h', b), sec('h-hero', 'hero', { title: 'Pele em equilíbrio, sem excesso', subtitle: 'Fórmulas curtas, rótulos claros.', ctaLabel: 'Ver coleção', ctaHref: '/colecao', align: 'left' }), sec('h-cat', 'category-grid', { title: 'Por necessidade', items: [{ name: 'Limpeza', href: '/colecao' }, { name: 'Hidratação', href: '/colecao' }, { name: 'Proteção solar', href: '/colecao' }], columns: 3 }), sec('h-ed', 'editorial', { title: 'Ingredientes que você consegue pronunciar', body: 'Cada fórmula lista função e concentração.', imageSide: 'right' }), sec('h-pg', 'product-grid', { title: 'Mais pedidos', limit: 4, columns: 4 }), sec('h-ts', 'testimonials', {}), sec('h-nl', 'newsletter', {}), foot('h', b, 'Demonstração autoral Tentacle.')],
    collection: (b) => [hdr('c', b), sec('c-bc', 'breadcrumbs', { items: [{ label: 'Início', href: '/' }] }), sec('c-fl', 'search-filters', { facets: [{ name: 'Tipo de pele', kind: 'option' }, { name: 'Preço', kind: 'price' }] }), sec('c-gr', 'product-grid', { title: 'Coleção', limit: 24, columns: 3 }), foot('c', b, '')],
    search: (b) => [hdr('s', b), sec('s-bar', 'search-bar', { suggestions: [{ term: 'hidratante' }, { term: 'protetor' }] }), sec('s-res', 'search-results', { columns: 3 }), foot('s', b, '')],
    cart: (b) => [hdr('k', b), sec('k-cart', 'cart-summary'), sec('k-xs', 'cross-sell', { title: 'Completa a rotina' }), foot('k', b, '')] },
  },
  'ferro-fino': {
    name: 'Ferro Fino', segment: 'moda', pdp: 'moda', brand: 'Ferro Fino', tagline: 'Alfaiataria urbana em séries curtas',
    art: { concept: 'Etiqueta de oficina: tipografia pesada, grade rígida, azul elétrico como única cor, fotografia em preto e branco.', palette: { bg: '#F4F4F2', fg: '#101010', accent: '#2347FF', muted: '#555555' }, type: 'Impact/system para títulos, sistema para texto', layout: 'blocos retos, bordas retas, numeração de lote', mood: ['oficina', 'etiqueta de lote', 'concreto', 'linha de produção'], avoid: ['gradientes', 'cantos arredondados'] },
    style: { radius: 0, font: { body: 'system-ui', heading: 'Impact, system-ui' } },
    pages: { home: (b) => [hdr('h', b, { sticky: true }), sec('h-cr', 'carousel', { slides: [{ title: 'Lote 07', text: 'Sarja pesada, corte reto.', href: '/colecao' }, { title: 'Lote 08', text: 'Jaquetas de trabalho.', href: '/colecao' }] }), sec('h-pg', 'product-grid', { title: 'Em estoque agora', limit: 6, columns: 3 }), sec('h-lb', 'lookbook', { title: 'Lookbook do lote' }), sec('h-cd', 'countdown-offer', { title: 'Reposição do lote 06', note: 'Prazo validado no servidor.' }), sec('h-tb', 'trust-badges', {}), sec('h-lc', 'logo-cloud', { title: 'Feito com' }), foot('h', b, 'Demonstração autoral Tentacle.')],
      collection: (b) => [hdr('c', b), sec('c-fl', 'search-filters', { facets: [{ name: 'Tamanho', kind: 'option' }, { name: 'Preço', kind: 'price' }, { name: 'Disponibilidade', kind: 'availability' }] }), sec('c-gr', 'product-grid', { title: 'Todos os lotes', limit: 24, columns: 4 }), foot('c', b, '')],
      search: (b) => [hdr('s', b), sec('s-bar', 'search-bar'), sec('s-res', 'search-results', { columns: 4 }), foot('s', b, '')], cart: (b) => [hdr('k', b), sec('k-cart', 'cart-summary'), sec('k-pt', 'promo-tiers', { tiers: [{ minQty: 2, discountBps: 500 }] }), foot('k', b, '')] },
  },
  'quintal-vivo': {
    name: 'Quintal Vivo', segment: 'casa', pdp: 'casa', brand: 'Quintal Vivo', tagline: 'Plantas e vasos para varandas pequenas',
    art: { concept: 'Estufa de bairro: verdes profundos com lilás pálido e verde-limão, cantos generosos, texto de guia de cultivo.', palette: { bg: '#F7F5FB', fg: '#17301F', accent: '#1F5E3B', muted: '#566A5D' }, accent2: '#C5E063', type: 'sistema; títulos com peso alto', layout: 'blocos arredondados, perguntas e respostas de cultivo próximas do produto', mood: ['estufa', 'varanda', 'terra úmida', 'etiqueta de muda'], avoid: ['verde-sálvia genérico', 'fundo bege'] },
    style: { radius: 20, font: { body: 'system-ui', heading: 'system-ui' } },
    pages: { home: (b) => [hdr('h', b), sec('h-hero', 'hero', { title: 'Plantas que cabem na sua varanda', subtitle: 'Guia de luz e rega em cada produto.', ctaLabel: 'Escolher plantas', ctaHref: '/colecao' }), sec('h-ed', 'editorial', { title: 'Comece pelo nível de luz', body: 'Sol pleno, meia-sombra ou sombra: filtramos para você.', imageSide: 'left' }), sec('h-rc', 'recommendations', { title: 'Fáceis de cuidar', limit: 4 }), sec('h-st', 'stats', { items: [{ value: '12', label: 'espécies resistentes' }, { value: '3', label: 'níveis de luz' }] }), sec('h-fq', 'rich-faq', { groups: [{ name: 'Rega', items: [{ q: 'Quanto regar?', a: 'Depende da espécie; veja a ficha.' }] }] }), sec('h-cta', 'cta-band', { title: 'Monte seu kit de varanda', label: 'Montar kit', href: '/colecao', tone: 'dark' }), foot('h', b, 'Demonstração autoral Tentacle.')],
      collection: (b) => [hdr('c', b), sec('c-fl', 'search-filters', { facets: [{ name: 'Luz', kind: 'option' }, { name: 'Preço', kind: 'price' }] }), sec('c-gr', 'product-grid', { title: 'Plantas e vasos', limit: 12, columns: 3 }), foot('c', b, '')],
      search: (b) => [hdr('s', b), sec('s-bar', 'search-bar'), sec('s-res', 'search-results'), foot('s', b, '')], cart: (b) => [hdr('k', b), sec('k-cart', 'cart-summary'), sec('k-bt', 'buy-together', { title: 'Vaso combina com a planta' }), foot('k', b, '')] },
  },
  'prumo-b2b': {
    name: 'Prumo B2B', segment: 'b2b', pdp: 'b2b', brand: 'Prumo Atacado', tagline: 'Insumos para pequenas indústrias, com preço por volume',
    art: { concept: 'Catálogo técnico de balcão: cinza-ardósia e azul cobalto, tabelas protagonistas, contraste alto e zero ornamento.', palette: { bg: '#FFFFFF', fg: '#1F2A37', accent: '#1D4ED8', muted: '#4B5563' }, type: 'sistema; números tabulares', layout: 'tabelas e formulários acima da dobra, preços só para clientes aprovados', mood: ['catálogo técnico', 'balcão', 'nota de pedido'], avoid: ['hero com foto de banco de imagens', 'animações'] },
    style: { radius: 6, font: { body: 'system-ui', heading: 'system-ui' } },
    pages: { home: (b) => [hdr('h', b), sec('h-gate', 'b2b-account-gate', {}), sec('h-hero', 'hero', { title: 'Compre por volume, pague menos por unidade', subtitle: 'Cadastro com CNPJ e condições por faixa.', ctaLabel: 'Solicitar cotação', ctaHref: '/sobre', align: 'left' }), sec('h-pt', 'b2b-price-table', { tiers: [{ minQty: 10, priceCents: 0 }, { minQty: 100, priceCents: 0 }] }), sec('h-st', 'stats', { items: [{ value: '48h', label: 'prazo de separação' }] }), sec('h-qf', 'b2b-quote-form', { fields: [{ name: 'cnpj', label: 'CNPJ', kind: 'cnpj', required: true }, { name: 'email', label: 'E-mail', kind: 'email', required: true }, { name: 'itens', label: 'Itens e quantidades', kind: 'textarea', required: true }] }), sec('h-fq', 'rich-faq', { groups: [{ name: 'Pedido mínimo', items: [{ q: 'Existe pedido mínimo?', a: 'Defina em Configurações.' }] }] }), foot('h', b, 'Demonstração autoral Tentacle.')],
      collection: (b) => [hdr('c', b), sec('c-fl', 'search-filters', { facets: [{ name: 'Categoria', kind: 'category' }, { name: 'Disponibilidade', kind: 'availability' }] }), sec('c-gr', 'search-results', { title: 'Catálogo', limit: 24, columns: 2 }), foot('c', b, '')],
      search: (b) => [hdr('s', b), sec('s-bar', 'search-bar'), sec('s-res', 'search-results', { columns: 2 }), foot('s', b, '')], cart: (b) => [hdr('k', b), sec('k-cart', 'cart-summary'), sec('k-qf', 'b2b-quote-form', { title: 'Pedir condição especial' }), foot('k', b, '')] },
  },
});

export const listFamilies = () => Object.entries(FAMILIES).map(([id, f]) => ({ id, name: f.name, segment: f.segment, tagline: f.tagline, art: f.art, ownerApproval: 'pendente', status: 'proposta', notReused: ['Atelier Âmbar', 'Nocturne Cobre'], contrast: { text: contrastRatio(f.art.palette.fg, f.art.palette.bg), button: contrastRatio('#ffffff', f.art.palette.accent) } }));

export function instantiateFamily(engine, principal, id, { name } = {}) {
  const f = FAMILIES[id]; if (!f) throw Object.assign(new Error('NOT_FOUND'), { code: 'NOT_FOUND' }); const b = f.brand; const p = f.pages;
  const common = (pre) => [hdr(pre, b)];
  const pages = [
    { route: '/', type: 'home', sections: p.home(b) }, { route: '/colecao', type: 'collection', sections: (p.collection ?? (() => []))(b) },
    { route: '/produto', type: 'product', sections: [hdr('p', b), ...PDP_LAYOUTS[f.pdp].sections(), foot('p', b, '')] }, { route: '/busca', type: 'search', sections: p.search(b) }, { route: '/carrinho', type: 'cart', sections: p.cart(b) },
    { route: '/checkout', type: 'checkout', sections: [sec('x-ch', 'checkout-summary', { model: id === 'ferro-fino' ? 'express' : id === 'prumo-b2b' ? 'multistep' : 'one-step' }), sec('x-pm', 'payment-methods', { methods: [{ kind: 'pix', label: 'Pix' }, { kind: 'card', label: 'Cartão' }, ...(id === 'prumo-b2b' ? [{ kind: 'boleto', label: 'Boleto' }] : [])] })] },
    { route: '/sobre', type: 'content', sections: [...common('a'), sec('a-bs', 'brand-story', { title: `Sobre ${b}`, body: f.art.concept }), foot('a', b, '')] }, { route: '/conta', type: 'account', sections: [...common('u'), sec('u-ac', 'account-area'), sec('u-ot', 'order-tracking'), foot('u', b, '')] },
  ];
  const colors = { ...f.art.palette }; const theme = { schemaVersion: SCHEMA_VERSION, themeId: id, source: { provider: 'tentacle', format: 'canonical-json', version: '1', licenseRef: 'autoral-tentacle' }, tokens: { colors, font: f.style.font, radius: f.style.radius, mobile: { menu: id === 'ferro-fino' ? 'bottom-bar' : 'drawer', header: 'sticky', fontScale: id === 'ferro-fino' ? 1.05 : 1, spacingScale: 0.85 } }, pages, diagnostics: [] };
  const { theme: clean } = validateTheme(theme); const t = createTheme(engine, principal, { name: (name ?? f.name).slice(0, 80), platform: 'tentacle', segment: f.segment, theme: clean });
  return { themeId: t.id, version: t.version, family: id, visualStatus: 'proposta', ownerApproval: 'pendente', brand: { name: b, tagline: f.tagline, fictitious: true }, art: f.art, pages: clean.pages.map((x) => ({ route: x.route, type: x.type, sections: x.sections.length })) };
}
