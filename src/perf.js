// Theme Performance Engine (R01 secao 11): medicao ANTES/DEPOIS de otimizacoes reais e auditoria de acessibilidade estatica.
// Mede bytes (bruto e gzip), DOM, imagens, CSS e problemas de a11y. Lighthouse/Web Vitals/axe-core completos rodam no navegador (scripts/browser-security-check.mjs); aqui fica o motor estatico do servidor.
import zlib from 'node:zlib';
import { parseHtml } from './themelab.js';
import { contrastRatio } from './design/scene.js';

const walk = (n, f) => { f(n); for (const c of n.children) walk(c, f); };
export const gz = (s) => zlib.gzipSync(Buffer.from(s)).length;
export function measure({ html, css = '', tokens = null }) {
  const root = parseHtml(html); let nodes = 0; let imgs = 0; let noAlt = 0; let noDims = 0; let noLazy = 0; let inlineStyles = 0; const heads = []; const landmarks = new Set(); let emptyLinks = 0; let btnNoName = 0;
  walk(root, (n) => { if (n.tag === '#root') return; nodes++; if (n.tag === 'img') { imgs++; if (n.attrs.alt == null) noAlt++; if (!n.attrs.width || !n.attrs.height) noDims++; if (n.attrs.loading !== 'lazy') noLazy++; } if (n.attrs.style) inlineStyles++; if (/^h[1-6]$/.test(n.tag)) heads.push(Number(n.tag[1])); if (['header', 'nav', 'main', 'footer'].includes(n.tag)) landmarks.add(n.tag);
    if (n.tag === 'a' && !(n.text + n.children.map((c) => c.text).join('')).trim() && !n.attrs['aria-label'] && !n.children.some((c) => c.tag === 'img' && c.attrs.alt)) emptyLinks++; if (n.tag === 'button' && !n.text.trim() && !n.attrs['aria-label'] && !n.children.length) btnNoName++; });
  let skips = 0; for (let i = 1; i < heads.length; i++) if (heads[i] - heads[i - 1] > 1) skips++;
  const contrast = tokens?.colors ? { textOnBg: contrastRatio(tokens.colors.fg, tokens.colors.bg), whiteOnAccent: contrastRatio('#ffffff', tokens.colors.accent) } : null;
  const issues = []; if (noAlt) issues.push({ code: 'A11Y_IMG_ALT', count: noAlt }); if (skips) issues.push({ code: 'A11Y_HEADING_SKIP', count: skips }); if (!landmarks.has('main')) issues.push({ code: 'A11Y_NO_MAIN', count: 1 }); if (emptyLinks) issues.push({ code: 'A11Y_EMPTY_LINK', count: emptyLinks }); if (btnNoName) issues.push({ code: 'A11Y_BUTTON_NAME', count: btnNoName });
  if (contrast && contrast.textOnBg < 4.5) issues.push({ code: 'A11Y_CONTRAST_TEXT', count: 1, ratio: contrast.textOnBg }); if (contrast && contrast.whiteOnAccent < 4.5) issues.push({ code: 'A11Y_CONTRAST_BUTTON', count: 1, ratio: contrast.whiteOnAccent });
  if (noDims) issues.push({ code: 'PERF_IMG_DIMENSIONS', count: noDims }); if (noLazy > 1) issues.push({ code: 'PERF_IMG_LAZY', count: noLazy - 1 }); if (inlineStyles) issues.push({ code: 'PERF_INLINE_STYLE', count: inlineStyles });
  const bytes = { html: Buffer.byteLength(html), css: Buffer.byteLength(css), gzip: gz(html) + gz(css) };
  const penalty = Math.min(40, Math.ceil(bytes.gzip / 4000)) + Math.min(20, nodes / 100) + issues.reduce((a, i) => a + (i.code.startsWith('A11Y') ? 6 : 3), 0);
  return { bytes, nodes, images: { total: imgs, withoutAlt: noAlt, withoutDimensions: noDims, notLazy: noLazy }, contrast, issues, score: Math.max(0, Math.round(100 - penalty)), scoreFormula: '100 - min(40, gzip/4KB) - min(20, nos/100) - 6 por problema de a11y - 3 por problema de desempenho' };
}
const minCss = (c) => String(c).replace(/\/\*[\s\S]*?\*\//g, '').replace(/\s+/g, ' ').replace(/\s*([{};:,>])\s*/g, '$1').replace(/;}/g, '}').trim();
export function optimize({ html, css = '' }) {
  let first = true; const opt = String(html).replace(/<img\b([^>]*)>/gi, (m, a) => { let attrs = a; if (!/\bloading=/i.test(attrs) && !first) attrs += ' loading="lazy"'; first = false; return `<img${attrs}>`; });
  return { html: opt.replace(/>\s+</g, '><').replace(/\s{2,}/g, ' '), css: minCss(css), applied: ['css-minify', 'html-whitespace', 'img-lazy-below-fold'] };
}
export function compare(input) { const before = measure(input); const o = optimize(input); const after = measure({ ...input, html: o.html, css: o.css }); return { before, after, applied: o.applied, gainBytes: { raw: before.bytes.html + before.bytes.css - (after.bytes.html + after.bytes.css), gzip: before.bytes.gzip - after.bytes.gzip }, optimized: { html: o.html, css: o.css } }; }
