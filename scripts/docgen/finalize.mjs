// Etapa final do confronto: gera EVD corrigido (fase 1) e IDX/REL (fase 2). uso: node finalize.mjs evd|idx
import fs from 'node:fs'; import { execSync } from 'node:child_process';
const r = 'docs/oficial/'; const J = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
const e = (s) => String(s ?? '').replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
const ev = J(r + 'evidence-parts.json'), evd = J(r + 'evidence-drive.json'), led = J(r + 'ledger.json'), man = J(r + 'manifest.json'), cm = J(r + 'conf-manifest.json');
const head = execSync('git rev-parse --short HEAD').toString().trim();
const src = fs.readFileSync('scripts/docgen/extra.mjs', 'utf8'); const m = /const WHAT = (\{.*?\});\n/s.exec(src); const WHAT = new Function('return ' + m[1])();
const fv = (id) => `https://drive.google.com/file/d/${id}/view`; const dv = (id) => `https://docs.google.com/document/d/${id}/edit`;
const sheets = { trc: '1xUKC-McIGQA7UgnNKPJjatw5JAraRywOm-HU5Ws9o24', nav1: '1M1mPiJMdGEll5lU1_vXKhwURxJQritGIS9m8w49Bbvw', nav2: '1R_J2gRH5pXHorDB_uJWdav3DUJcJf4yPnJYL9wjPUAo' };
const sh = (id) => `https://docs.google.com/spreadsheets/d/${id}/edit`;
const t = (hd, rows) => `<table><tr>${hd.map((h) => `<td><b>${e(h)}</b></td>`).join('')}</tr>${rows.join('')}</table>`;
const hd = (t0, sub) => `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>${e(t0)}</title></head><body><h1>${e(t0)}</h1><p><em>${e(sub)}</em></p>`;
const mode = process.argv[2];
if (mode === 'evd') {
  const rows = ev.individuais.map((x) => { const b = x.f.replace(/\.[^.]+$/, ''); const id = evd.itens[x.f]; return `<tr><td><a href="${fv(id)}">${e(x.f)}</a></td><td>${e(WHAT[b] ?? (x.f.endsWith('.json') ? 'Resultado de verificação automatizada (JSON)' : '-'))}</td><td>${x.bytes}</td><td>${x.sha256}</td></tr>`; });
  const zr = ev.pacotes.map((p, i) => `<tr><td><a href="${fv(i ? evd.zipPartes.parte2 : evd.zipPartes.parte1)}">${e(p.name)}</a></td><td>${p.bytes}</td><td>${p.sha256}</td><td>${e(p.arquivos.join(', '))}</td></tr>`);
  const body = hd('TDC-EVD-01 — Índice de Evidências (revisão 2)', `Revisão 2 · ${new Date().toISOString().slice(0, 10)} · commit ${head}`) +
`<p>Substitui a revisão 1, que afirmava incorretamente que o ZIP das capturas estava na pasta 13 (excedia o limite de 10 MB do conector e não havia sido gravado). Agora: (a) as 27 evidências estão disponíveis <b>individualmente</b> na pasta 13 do Drive, com link; (b) o pacote ZIP foi dividido em 2 partes de até 5 MB, preservando os arquivos originais e os hashes (cada parte contém MANIFEST com SHA-256 por arquivo).</p>
<p>Origem: capturas produzidas por Chromium/Playwright sobre a aplicação real em execução local (dados sintéticos), via <code>scripts/browser-security-check.mjs</code>; nenhuma captura é fictícia. Cobertura mobile: 1 captura. As telas novas (Product Page/Mobile Studio, editor de código, Analyzer/Generator/Famílias, ficha do Integration Center) não existem como tela construída e não têm captura. Captura não é homologação.</p>
<h2>Arquivos individuais (27)</h2>${t(['Arquivo (link no Drive)', 'O que mostra', 'Bytes', 'SHA-256'], rows)}
<h2>Pacotes ZIP (2 partes ≤ 5 MB)</h2>${t(['Pacote', 'Bytes', 'SHA-256', 'Arquivos'], zr)}
<h2>Registros de teste e custódia</h2><p>Contagens 198/201/202 reconciliadas em TDC-CONF-TST (pasta 12): 198 = <code>npm test</code>; 202 = <code>node --test</code> por auto-descoberta (inclui 1 caso-base e 3 módulos auxiliares); 201 = mesma descoberta antes do FAM-01. Os 198 testes aprovados são aprovação local, não homologação.</p></body></html>`;
  fs.mkdirSync(r + '13', { recursive: true }); fs.writeFileSync(r + '13/EVIDENCIAS.html', body); console.log('evd ok', body.length);
} else {
  const titles = {}; man.docs.forEach((d) => { titles[d.file.replace('docs/oficial/', '')] = d.title; });
  cm.familias.forEach((f) => { titles[f.f.replace('docs/oficial/', '')] = f.title; });
  Object.assign(titles, { '11/PROCESSO.html': 'TDC-PROC-01 — Processo de documentação contínua', '13/EVIDENCIAS.html': 'TDC-EVD-01 — Índice de Evidências (revisão 2)', '11/CONF-NAV.html': 'TDC-CONF-NAV — Confronto de navegação', '11/CONF-TEC.html': 'TDC-CONF-TEC — Confronto de tecnologias', '12/CONF-TST.html': 'TDC-CONF-TST — Conciliação de testes e commits', '05/CONF-94.html': 'TDC-CONF-94 — Caderno de Conformidade das 94 Capacidades' });
  for (const k of Object.keys(led)) if (!titles[k]) { try { const h = fs.readFileSync(r + k, 'utf8'); titles[k] = /<title>(.*?)<\/title>/s.exec(h)?.[1] ?? k; } catch { titles[k] = k; } }
  const caps = J('backlog/capabilities.json'); const cnt = {}; caps.forEach((c) => { cnt[c.as_is] = (cnt[c.as_is] || 0) + 1; });
  const C = J('docs/conformidade/conformidade.json');
  const names = { '00': 'Índice Mestre', '02': 'Decisões', '05': 'Requisitos', '06': 'Arquitetura', '07': 'Inventário', '08': 'Integrações', '09': 'Agentes', '10': 'Segurança', '11': 'Documentação técnica', '12': 'Testes', '13': 'Evidências', '14': 'Consolidado' };
  const rows = Object.keys(led).sort().map((f) => `<tr><td>${f.slice(0, 2)} ${names[f.slice(0, 2)] || ''}</td><td><a href="${dv(led[f])}">${e(titles[f])}</a></td></tr>`);
  const caprows = caps.map((c) => `<tr><td>${c.id}</td><td>${e(c.name)}</td><td>${c.as_is}</td><td>${e(c.evidence || '-')}</td></tr>`);
  const sub = `Revisão 2 · ${new Date().toISOString().slice(0, 10)} · commit ${head}`;
  const zipc = '1_MLRLrugOJE1qCSl4vlc0QOIkLILv4D7';
  const pngs = Object.entries(evd.itens).map(([f, id]) => `<li><a href="${fv(id)}">${e(f)}</a></li>`).join('');
  const idx = hd('TDC-IDX-01 — Índice Mestre da Documentação', sub) + `<p>Mapa único dos documentos oficiais do Tentacle Development Center, com links diretos. Revisão 2: corrige títulos, inclui o confronto integral (TDC-CONF-*), as planilhas de navegação e as evidências individuais. Documentação não é implementação; teste local não é homologação.</p>
<h2>Documentos (${Object.keys(led).length} Google Docs)</h2>${t(['Pasta', 'Documento'], rows)}
<h2>Planilhas</h2><ul><li><a href="${sh(sheets.trc)}">TDC-TRC-01 rev.2 — Matriz de rastreabilidade</a> (pasta 00)</li><li><a href="${sh(sheets.nav1)}">TDC-NAV-01 — Confronto de navegação especificado (404 linhas)</a> (pasta 00)</li><li><a href="${sh(sheets.nav2)}">TDC-NAV-02 — Elementos atuais da interface (160 linhas)</a> (pasta 00)</li></ul>
<h2>Pacotes</h2><ul><li><a href="${fv(zipc)}">Código-fonte 785be37</a> (pasta 13; SHA-256 adb63071851638095efdbb72f4fb578b83ef774537ba8ebee4ce16e5b1f45e4e)</li><li><a href="${fv(evd.zipPartes.parte1)}">Capturas parte 1/2</a> · <a href="${fv(evd.zipPartes.parte2)}">parte 2/2</a> (pasta 13, ≤5 MB cada)</li><li>Repositório: github.com/agenciapalhano/tentacle-digital (privado, main)</li></ul>
<h2>Evidências individuais (pasta 13)</h2><ul>${pngs}</ul>
<h2>Capacidades (94)</h2><p>Parcial: ${cnt.parcial || 0} · Ausente: ${cnt.ausente || 0} · Homologada: 0. Detalhe e confronto em TDC-CONF-94.</p>${t(['ID', 'Capacidade', 'Situação', 'Evidência'], caprows)}</body></html>`;
  const rep = hd('TDC-REL-01 — Relatório Consolidado (revisão 2: regularização e confronto)', sub) + `<h2>1. Produzido</h2><ul><li>${Object.keys(led).length} Google Docs nos folders oficiais, incluindo 14 do confronto: Caderno de Conformidade das 94 Capacidades (pasta 05), 10 cadernos por família, confronto de navegação, de tecnologias e conciliação de testes.</li><li>3 planilhas: TRC-01 rev.2, NAV-01 (404 linhas do Caderno 18), NAV-02 (160 elementos atuais).</li><li>Evidências: 27 arquivos individuais na pasta 13 e ZIP dividido em 2 partes ≤5 MB, hashes preservados.</li><li>Código-fonte e geradores no Git privado (scripts/docgen, docs/conformidade).</li></ul>
<h2>2. Resultado do confronto (94 capacidades)</h2><ul><li>Parciais: ${cnt.parcial || 0}; ausentes: ${cnt.ausente || 0}; homologadas: 0.</li><li>Capacidades com menu/tela no painel: 12 de 94; 82 sem menu.</li><li>Navegação especificada: 404 linhas — ${C.nav.filter((x) => x).length ? '77 com indício, 57 com pendência documentada, 87 sem indício, 183 inexistentes (heurística textual; ver NAV-01)' : ''}.</li><li>Interfaces originais aprovadas não foram recuperadas; a interface atual não é reconstrução fiel dos protótipos aprovados. Nenhuma reorganização de painel foi feita; depende da validação do proprietário.</li></ul>
<h2>3. Testes</h2><p>198 (npm test) aprovados, 0 falhas; 202 = node --test por auto-descoberta; 201 = antes do FAM-01 (explicação em TDC-CONF-TST). Aprovação local, sintética; não é homologação.</p>
<h2>4. Limites declarados</h2><ul><li>“Leitura integral” = processamento e indexação do texto completo (~800 KB); análise semântica concentrada em AD07, Caderno 18 e trechos citados; cobertura por item é heurística textual.</li><li>Bloqueios BLK-01..10 permanecem (chave OpenRouter recusada, parceiros, Twig/Stencil, Monaco, ferramentas externas, C28, estética das famílias, Q27/Q37/DS-06, servidor real/KMS, 98 provedores só catalogados).</li><li>Q50 permanece NO-GO comercial. Orçamento zero preservado.</li></ul></body></html>`;
  fs.writeFileSync(r + '00/INDICE-MESTRE.html', idx); fs.writeFileSync(r + '14/RELATORIO.html', rep); console.log('idx/rel ok', idx.length, rep.length);
}
