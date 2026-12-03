// Auditoria funcional individual das 94 capacidades e correspondencia das 404 linhas de navegacao (Bloco 4, itens 02 e 09).
// Campos automaticos vem do codigo/registro (visao existe no painel, modulo, tabelas/rec usados, testes que referenciam o modulo, rotas do registro).
// Campos semanticos (real x simulado x efetivo, dependencias externas, pendencias) vem da tabela FACTS abaixo, escrita a partir do codigo e dos testes.
// Uso: node scripts/audit-b4.mjs   (gera docs/bloco4/MATRIZ-94-CAPACIDADES.{md,json} e CORRESPONDENCIA-404-LINHAS.{md,json})
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const J = (f) => JSON.parse(fs.readFileSync(path.join(root, f), 'utf8'));
const caps = J('backlog/capabilities.json'); const reg = J('backlog/route-registry.json');
const read = (f) => { try { return fs.readFileSync(path.join(root, f), 'utf8'); } catch { return ''; } };
const webSrc = fs.readdirSync(path.join(root, 'src/web')).filter((f) => f.endsWith('.js')).map((f) => read(`src/web/${f}`)).join('\n');
const tests = fs.readdirSync(path.join(root, 'test')).filter((f) => f.endsWith('.test.js')).map((f) => ({ f, t: read(`test/${f}`) }));
const browser = fs.readdirSync(path.join(root, 'scripts')).filter((f) => /^browser-.*\.mjs$/.test(f)).map((f) => read(`scripts/${f}`)).join('\n');

const REAL = (s) => s; // marcador de leitura
// FACTS: [intervalo/ids, efetivo, simulado, externo, pendente]. Ultimo que casa por ID sobrescreve o campo informado.
const FACTS = [
  [['01-01'], 'Usuários com senha em hash, MFA TOTP, sessões revogáveis, limite de tentativas, auditoria.', '—', 'IdP externo (SSO/OIDC)', 'SSO/OIDC, convite e recuperação de senha, passkeys; homologação com usuários reais.'],
  [['01-02'], 'RBAC por ação aplicado em todo o motor; políticas da organização APLICADAS no motor (Bloco 4: só restringem — negar ou exigir MFA recente; ações protegidas contra auto-bloqueio); MFA recente nas críticas.', 'Simulador de decisão (explica o resultado; não é a barreira).', '—', 'ABAC por atributos de recurso; homologação por revisão externa.'],
  [['01-03'], 'Registro de tratamentos, solicitações do titular com prazo calculado, retenção.', '—', 'Parecer jurídico; canal externo do titular', 'Parecer jurídico, DPIA completa e canal do titular externo.'],
  [['01-04', '01-05', '01-06'], 'Cadastros persistidos em SQLite com isolamento por organização; árvore de produto com regras de hierarquia; registro de projetos com promoção a ambientes.', '—', '—', 'Convites e papéis por projeto na interface; permissões por nó; homologação.'],
  [['01-07'], 'Design System versionado (tokens, componentes) no banco.', '—', '—', 'Comparação visual com os originais aprovados (não disponíveis).'],
  [['01-08', '02-12', '02-13'], 'Barramento de eventos persistente com entregas, replay e idempotência; workflows e automações com aprovação.', 'Ações de saída externas ficam bloqueadas (EXTERNAL_BLOCKED).', 'Webhooks de saída para terceiros', 'Webhook de entrada, calendário por fuso, editor visual de grafo.'],
  [['01-09'], 'Trilha de auditoria append-only por organização com alertas por regra.', '—', 'SIEM externo', 'Encadeamento de hash dos eventos e exportação agendada.'],
  [['02-01', '02-09'], 'Conversas persistidas com contexto; chamada ao provedor só pelo backend (roteador Bloco 4: Ollama local + OpenRouter gratuito, custo zero).', 'Sem chave OpenRouter nem Ollama instalado neste ambiente: resposta de IA não comprovada contra provedor real.', 'Ollama da VPS; chave OpenRouter do proprietário', 'Prova com Ollama real e OpenRouter; streaming; voz.'],
  [['02-02'], 'Workspace com commits versionados (SHA-256), verificação de integridade, terminal contido (Node --permission, netns, prlimit).', '—', '—', 'Chat contextual comprovado com provedor real; homologação.'],
  [['02-03', '02-05', '02-08', '02-11'], 'Estúdios com registros versionados, geração e assinatura de pacotes.', 'Implantação/execução de migrações em banco real não ocorre sem autorização.', '—', 'Execução em isolamento de testes do ticket; implantação do pacote; sandbox para código não confiável.'],
  [['02-04'], 'Project Factory gera projeto a partir de modelo com commit inicial.', 'Repositório remoto privado não é criado de fato.', 'GitHub (conta autorizada)', 'Mais modelos; criação remota; homologação.'],
  [['02-06', '02-07', '02-10'], 'Estúdios Panel/Module/API com definições versionadas e validação.', 'Mock server e testes de contrato contra serviço externo não executam.', '—', 'Widgets com dados reais, empacotamento de módulos, mock server; homologação.'],
  [['03-01', '03-02', '03-03', '03-04', '03-05', '03-06'], 'Agentes, skills, treinos, equipes, supervisão e avaliação persistidos; grants por projeto; aprovação humana.', 'Treino/avaliação por modelo sem provedor real comprovado.', 'Provedor de IA', 'Agentes em tarefas reais com grants por projeto; recertificação; homologação.'],
  [['03-07'], 'Fila de sessões/tarefas com orçamento, suspensão, retomada e ledger idempotente.', '—', '—', 'Agenda, estimativas e checkpoints na interface.'],
  [['03-08'], 'Roteador de IA (Bloco 4) + missões com ferramentas MCP, memória, delegação, checkpoints e aprovação; só custo zero (Ollama local + OpenRouter free); retomada após reinício.', 'Ollama provado só contra servidor fiel ao protocolo; OpenRouter sem chave.', 'Ollama da VPS; chave OpenRouter', 'Prova com modelos reais; roteamento por custo/latência.'],
  [['04-01', '04-02'], 'Catálogo e ficha de integrações, credenciais pelo cofre, construtor de conectores com validação.', 'Chamada live a parceiros não ocorre sem credencial homologada.', 'Contas/OAuth dos parceiros', 'Conexão real por parceiro; OAuth por conector.'],
  [['04-03', '04-04'], 'API Center e Gateway com handlers internos allowlisted, cotas e auditoria.', 'Proxy para upstream externo não existe.', '—', 'Swagger UI; upstream externo, mTLS.'],
  [['04-05'], 'Cofre AES-256-GCM com AAD, rotação, revogação, uso só no servidor.', '—', 'KMS/HSM', 'Chave-mestra em KMS/HSM, expiração e escopo por projeto.'],
  [['04-06'], 'MCP Gateway com ferramentas somente leitura concedidas por organização, usadas pelas missões de agentes.', 'Servidores MCP externos não conectados.', 'Servidores MCP externos', 'Transporte stdio/SSE, ferramentas de escrita.'],
  [['04-07', '04-08', '04-09'], 'Catálogos privados por organização persistidos.', '—', '—', 'SBOM/licenças, busca semântica, distribuição entre organizações.'],
  [['05-01'], 'Coletor periódico (Bloco 4) de processo, banco, disco e métricas por organização; alertas avaliados automaticamente; exposição Prometheus autenticada.', '—', 'Prometheus/Grafana externos', 'Múltiplos nós e traces distribuídos.'],
  [['05-02', '05-11'], 'Stack Docker/Traefik e instalador preparados em deploy/ e validados estaticamente (scripts/validate-deploy.mjs).', 'Nada foi aplicado em servidor real.', 'VPS e autorização do proprietário', 'Aplicar na VPS; homologação do auto deploy.'],
  [['05-03'], 'Custódia local com SHA-256 relido, versões, cota; conector S3 real (SigV4 provado contra vetor oficial da AWS e mock que verifica assinatura): replicar, verificar, restaurar, excluir.', 'Sem credenciais S3 reais: operação externa bloqueada (EXTERNAL_BLOCKED).', 'Bucket S3 e chaves no cofre', 'Prova contra S3 real; deduplicação.'],
  [['05-04'], 'SQLite com integrity_check/foreign_key_check e contagens por organização.', '—', '—', 'Réplica/PITR e outros engines.'],
  [['05-05'], 'Terminal contido com allowlist, redação de segredos, limites e histórico.', '—', '—', 'Container dedicado por sessão.'],
  [['05-06'], 'Sessões persistentes, fila serial, saída com cursor (reconexão), cancelamento, processos, reconciliação no reinício; reaproveita o terminal contido.', 'CPU limitada por tempo acumulado (prlimit), não por cgroup.', '—', 'Terminal interativo em PTY/container; homologação.'],
  [['05-07', '05-08', '05-09'], 'Planos DNS/e-mail/migração com validação e gates.', 'Consulta DNS, TLS e e-mail reais não ocorrem.', 'Domínio, DNS, provedor de e-mail', 'Execução automatizada dos passos; verificação externa.'],
  [['05-10'], 'Backup do sistema com manifesto SHA-256, verificação e prova de restauração em área isolada.', '—', 'Destino remoto (S3 via conector)', 'Agendamento e restauração sobre produção.'],
  [['05-12'], 'Orçamento e custo por projeto/modelo com travas.', 'Modelos pagos nunca habilitados.', '—', 'Alertas por e-mail.'],
  [['06-01'], 'Registro de arquivos do Drive com verificação de hash; upload multipart real (conector Bloco 4) e importação de pasta.', 'Sem token do Drive: operação externa bloqueada.', 'Token OAuth do Google', 'Prova contra o Drive real.'],
  [['06-02'], 'Repositórios registrados; push de arquivo por Contents API (conector Bloco 4); importação zipball.', 'Sem token do GitHub: bloqueado.', 'Token do GitHub', 'Prova contra o GitHub real; branches e commits ligados a versões.'],
  [['06-03'], 'Canais candidata/homologada/oficial com evidência de teste exigida e rollback.', '—', '—', 'Tags/releases por organização.'],
  [['06-04', '06-05', '06-06', '06-07'], 'Documentos, prompts, páginas e recall (TF-IDF) persistidos com versões.', 'Recall sem embeddings; prompts não executados em modelo.', '—', 'Embeddings, execução de prompt, colaboração em tempo real.'],
  [['07-01', '07-02'], 'Painéis calculados a partir dos dados reais do banco.', '—', '—', 'Filtros, gráficos e previsões.'],
  [['07-03'], 'Grafo de arquitetura descoberto do banco, snapshots, diff, impacto, ADR, riscos.', '—', '—', 'Telemetria OpenTelemetry e layout automático.'],
  [['07-04'], 'Postura com evidência real; revogação de sessões; varredura de segredos no repositório.', '—', 'SIEM, base de vulnerabilidades', 'Varredura de dependências e SIEM.'],
  [['07-05', '07-06', '07-07'], 'Ambientes independentes: perfil/variáveis/janela próprios e versionados, banco SQLite por ambiente, URL por subdomínio via proxy, execução contida, testes registrados; distribuição privada recebida, verificada e executada (Bloco 4).', 'Isolamento de rede por app é do container (netns do terminal; apps usam --permission + proxy); sem DNS/TLS público.', 'DNS e TLS do domínio', 'Egress por app; cgroups; prova no servidor real.'],
  [['07-08'], 'Gates de publicação com evidências.', 'Publicação externa bloqueada (Q50 NO-GO).', 'Destino externo', 'Publicação externa após Q50.'],
  [['08-01', '08-02', '08-03', '08-04', '08-05', '08-06', '08-07', '08-08', '08-09', '08-10', '08-11', '08-12', '08-13', '08-14', '08-15'], 'Editores determinísticos locais com versões, exportação (SVG/HTML/PPTX/glTF) e ambientes DS.', 'Sem IA generativa (sem chave).', 'IA generativa; Penpot/Whisper/Lottie', 'Recuperação visual dos originais aprovados.'],
  [['09-01'], 'Site Studio (Bloco 4): biblioteca de seções, até 30 páginas, auditoria SEO/links, sitemap/robots, publicação em ambiente de teste do TDC com release imutável.', 'Sugestão de SEO por IA cai para regra determinística sem provedor; domínio não verificado externamente.', 'Domínio e DNS', 'Domínio real; IA para SEO.'],
  [['09-02', '09-03', '09-04', '09-05', '09-06'], 'Lojas, produtos, estoque, pedidos, checkout com máquina de estados, temas versionados, App Store privada.', 'Pagamento é sandbox; envio de mensagens simulado.', 'PSP com conta de teste', 'PSP real; Q37/Q38; aprovação estética das famílias.'],
  [['10-01', '10-02', '10-03', '10-04', '10-05', '10-06', '10-07'], 'Brand kit, briefing, campanhas com gate, analytics por CSV, auditoria SEO, CRM com consentimento/opt-out aplicados.', 'Publicação, envio e gasto bloqueados por política (N1); mensagens simuladas.', 'Provedores de mídia/e-mail/ads', 'Integração real após autorização; criativos por IA.'],
];
const inRange = (id, list) => list.includes(id.slice(8));
const factOf = (id) => { const f = FACTS.find((x) => inRange(id, x[0])); return f ? { efetivo: f[1], simulado: f[2], externo: f[3], pendente: f[4] } : null; };

const regByCap = new Map(reg.routes.filter((r) => r.capabilityId && r.surface !== undefined && r.component).map((r) => [r.capabilityId, r])); // rota principal por capacidade
const modOf = (c) => c.evidence.split(/[ ,;]/).find((x) => x.startsWith('src/')) ?? '';
const persistence = (mod) => { const t = read(mod); const p = []; if (/recPut\(/.test(t)) p.push('rec versionado (rec/rec_ver)'); const tb = [...new Set([...t.matchAll(/(?:INSERT INTO|UPDATE|DELETE FROM)\s+([a-z_]+)/g)].map((m) => m[1]))].filter((x) => x !== 'rec' && x !== 'rec_ver'); if (tb.length) p.push(`tabelas: ${tb.slice(0, 6).join(', ')}`); if (/writeFileSync|writeFile\(/.test(t)) p.push('arquivos em disco'); return p.length ? p.join(' · ') : 'sem escrita própria no módulo (usa o motor/outros módulos)'; };
const testsFor = (mod, c) => { const base = path.basename(mod, '.js'); const num = c.id.slice(8); return tests.filter((x) => x.t.includes(`/${base}.js`) || x.t.includes(`[${num}]`) || x.t.includes(`TDC-CAP-${num}`) || x.t.includes(c.name)).map((x) => x.f); };

const rows = caps.map((c) => {
  const r = regByCap.get(c.id) ?? reg.routes.find((x) => x.capabilityId === c.id && x.component === 'capability-page'); const views = r?.legacyViews ?? []; const mod = modOf(c); const ft = factOf(c.id);
  const viewExists = views.length ? views.filter((v) => /^ds-ds-\d\d$/.test(v) ? webSrc.includes('ds-ds-${n}') : new RegExp(`['"]?${v.replace(/[-]/g, '\\-')}['"]?\\s*[:,=]|\\b${v}\\b`).test(webSrc)) : [];
  const ts = testsFor(mod, c);
  return {
    id: c.id, nome: c.name, familia: c.family, rota: r?.path ?? null, modulo: mod || null,
    interface: { visoes: views, visoesNoPainel: viewExists, verificadaNoNavegador: views.some((v) => new RegExp(`['"\`]${v}['"\`]|${v}`).test(browser)), tela: views.length ? 'visão dedicada no painel' : 'página de capacidade (contrato/especificação), sem visão dedicada' },
    backend: { modulo: mod || null, rotasNoRegistro: (r?.api ?? []).length, testesQueReferenciamModulo: ts },
    persistencia: mod ? persistence(mod) : '—',
    operacoesEfetivas: ft?.efetivo ?? c.as_is, operacoesSimuladas: ft?.simulado ?? '—', dependenciasExternas: ft?.externo ?? '—',
    pendenciasHomologacao: [ft?.pendente ?? c.next_increment, 'Homologação funcional integrada no ambiente real do proprietário', 'Recuperação visual das interfaces originalmente aprovadas'].filter(Boolean),
    estado: { asIs: c.as_is, homologacao: 'nao_homologada', prioridade: c.priority },
    notaDeFonte: ft ? 'efetivo/simulado/externo/pendência: tabela FACTS do script (codigo+testes)' : 'sem fato específico: usa o estado e o próximo incremento do backlog',
  };
});

const out = path.join(root, 'docs/bloco4'); fs.mkdirSync(out, { recursive: true });
const esc = (s) => String(s).replace(/\|/g, '\\|').replace(/\n/g, ' ');
const hdr = '# Matriz funcional das 94 capacidades — Bloco 4\n\nGerada por `node scripts/audit-b4.mjs` a partir de `backlog/capabilities.json`, `backlog/route-registry.json`, do código (`src/`, `src/web/`) e dos testes. **Nenhuma capacidade está homologada**; ter tela, API, banco e teste sintético não equivale a "pronta". Q50 permanece NO-GO comercial.\n\nAtenção: a contagem de arquivos de teste é uma referência automática (importam o módulo ou citam a capacidade); **0 não significa ausência de teste** — muitos testes exercitam o módulo apenas por HTTP sem citá-lo. A prova por capacidade continua sendo a suíte completa (npm test) e a jornada B4-10.\n\nColunas: interface · backend/rotas · persistência · operações efetivas (reais, exercitadas em teste) · simuladas · dependências externas · pendências de homologação.\n\n';
const md = `${hdr}| ID | Capacidade | Interface | Backend | Persistência | Efetivo | Simulado | Externo | Pendências |\n|---|---|---|---|---|---|---|---|---|\n${rows.map((r) => `| ${r.id.slice(8)} | ${esc(r.nome)} | ${esc(r.interface.tela)}${r.interface.verificadaNoNavegador ? ' (verificada no navegador)' : ''} | ${esc(r.modulo ?? '—')}; ${r.backend.rotasNoRegistro} rotas no registro; ${r.backend.testesQueReferenciamModulo.length} arquivo(s) de teste (importam o módulo ou citam a capacidade) | ${esc(r.persistencia)} | ${esc(r.operacoesEfetivas)} | ${esc(r.operacoesSimuladas)} | ${esc(r.dependenciasExternas)} | ${esc(r.pendenciasHomologacao.join(' • '))} |`).join('\n')}\n`;
fs.writeFileSync(path.join(out, 'MATRIZ-94-CAPACIDADES.md'), md); fs.writeFileSync(path.join(out, 'MATRIZ-94-CAPACIDADES.json'), `${JSON.stringify({ geradoPor: 'scripts/audit-b4.mjs', total: rows.length, capacidades: rows }, null, 1)}\n`);

// ---- 404 linhas ----
const routeByKey = new Map(reg.routes.map((r) => [r.routeKey, r]));
const lines = reg.entries.map((e) => {
  const own = routeByKey.get(e.routeKey); const dest = e.destRouteKey ? routeByKey.get(e.destRouteKey) : null;
  const view = own?.legacyViews?.[0] ?? null; const viewOk = view ? new RegExp(`\\b${view}\\b`).test(webSrc) : false;
  const cls = viewOk ? (dest ? 'A — rota preservada, visão dedicada e destino resolvido' : 'B — rota preservada e visão dedicada; destino do anexo não resolvido a outra rota') : (own ? (dest ? 'C — rota preservada (página de capacidade), destino resolvido' : 'D — rota preservada (página de capacidade), sem visão dedicada nem destino') : 'E — sem rota');
  return { navId: e.navId, capacidade: e.capabilityId, rotulo: e.label, origem: e.origem, acao: e.acao, destinoAprovado: e.destino, rotaAtual: own?.path ?? null, visaoAtual: view, destinoResolvido: dest?.path ?? null, destinoInferido: !!e.destInferred, classe: cls, statusDeTeste: e.status, classificacaoAnteriorBloco1: e.estadoHeuristico };
});
const byCls = {}; for (const l of lines) byCls[l.classe] = (byCls[l.classe] ?? 0) + 1;
const nmd = `# Correspondência das 404 linhas de navegação (Caderno 18) — Bloco 4\n\nGerada por \`node scripts/audit-b4.mjs\`. Todas as rotas, menus e submenus aprovados foram **preservados** (registro canônico, teste NAV-01..08). Esta tabela diz, linha a linha, onde cada item aprovado está hoje. Estado de teste de cada linha: NOT_TESTED (nenhuma linha foi homologada). A coluna "classificação anterior" é a heurística do Bloco 1, mantida para rastreio (não representa o estado atual).\n\n**Totais:** ${lines.length} linhas · ${Object.entries(byCls).map(([k, v]) => `${v} × ${k}`).join(' · ')}\n\n| Linha | Capacidade | Rótulo aprovado | Ação | Destino aprovado | Rota atual | Visão | Destino resolvido | Classe |\n|---|---|---|---|---|---|---|---|---|\n${lines.map((l) => `| ${l.navId} | ${l.capacidade.slice(8)} | ${esc(l.rotulo)} | ${esc(l.acao)} | ${esc(l.destinoAprovado)} | ${l.rotaAtual ?? '—'} | ${l.visaoAtual ?? '—'} | ${l.destinoResolvido ?? '—'}${l.destinoInferido ? ' (inferido)' : ''} | ${l.classe.slice(0, 1)} |`).join('\n')}\n\nLegenda das classes: ${Object.keys(byCls).sort().join('; ')}.\n`;
fs.writeFileSync(path.join(out, 'CORRESPONDENCIA-404-LINHAS.md'), nmd); fs.writeFileSync(path.join(out, 'CORRESPONDENCIA-404-LINHAS.json'), `${JSON.stringify({ geradoPor: 'scripts/audit-b4.mjs', total: lines.length, porClasse: byCls, linhas: lines }, null, 1)}\n`);
const semFato = rows.filter((r) => r.notaDeFonte.startsWith('sem fato')).map((r) => r.id.slice(8));
console.log(JSON.stringify({ capacidades: rows.length, linhas: lines.length, porClasse: byCls, semFatoEspecifico: semFato, comVisaoDedicada: rows.filter((r) => r.interface.visoes.length).length, verificadasNoNavegador: rows.filter((r) => r.interface.verificadaNoNavegador).length, sha: crypto.createHash('sha256').update(md).digest('hex').slice(0, 12) }, null, 1));
void REAL;
