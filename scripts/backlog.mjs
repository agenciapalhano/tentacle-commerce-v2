// Backlog do TDC: as 94 capacidades do TDC-MAP-01 / Caderno 18 classificadas AS-IS pelo codigo existente.
// Estados: funcional | parcial | ausente | nao_verificado. "parcial" exige evidencia em arquivo REAL do repositorio (conferida por teste).
// Nenhuma capacidade esta "funcional": nenhuma foi homologada com modelo real nem em ambiente de servidor.
// Uso: node scripts/backlog.mjs  (regenera backlog/capabilities.json e docs/BACKLOG-TDC.md)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FAMILIES = {
  '01': 'Core', '02': 'Desenvolvimento', '03': 'Profissionais', '04': 'Integrações', '05': 'Infraestrutura',
  '06': 'Custódia e conhecimento', '07': 'Gestão e qualidade', '08': 'Criação', '09': 'Sites e comércio', '10': 'Marketing',
};
const A = 'ausente'; const P = 'parcial';
// [id, nome, estado, evidencia (arquivo), proximo incremento, prioridade]
const ROWS = [
  ['01-01', 'Identity Core', P, 'src/secops.js', 'SSO/OIDC, convite e recuperação de senha, passkeys (hoje: usuários, MFA e sessões com revogação)', 'P1'],
  ['01-02', 'Security Core', P, 'src/secops.js', 'ABAC aplicado (as políticas são simuladas, não aplicadas)', 'P1'],
  ['01-03', 'Privacy & Compliance', P, 'src/secops.js', 'parecer jurídico, DPIA completa e canal do titular externo', 'P2'],
  ['01-04', 'Organization Registry', P, 'src/center.js', 'convites, papéis por projeto, suspensão/retomada pela interface', 'P1'],
  ['01-05', 'Project Registry', P, 'src/registry.js', 'importação, vínculo com repositório/Drive, Product Tree', 'P1'],
  ['01-06', 'Product Tree', P, 'src/producttree.js', 'permissões por nó e templates de árvore; homologação', 'P2'],
  ['01-07', 'Design System', P, 'src/studios3.js', 'comparação visual com os originais aprovados (não anexados), biblioteca de componentes navegável com pré-visualização', 'P2'],
  ['01-08', 'Event Engine', P, 'src/events.js', 'consumidores externos (webhook de saída) e política de retenção de eventos', 'P2'],
  ['01-09', 'Audit Engine', P, 'src/secops.js', 'assinatura/encadeamento de hash dos eventos e exportação agendada', 'P2'],
  ['02-01', 'AI Workspace', P, 'src/studios3.js', 'execução da conversa com o provedor (depende de chave do proprietário), voz e anexos', 'P2'],
  ['02-02', 'Code Workspace', P, 'src/workspace.js', 'chat contextual comprovado com provedor real; terminal interativo em container; homologação', 'P1'],
  ['02-03', 'Manual Development Studio', P, 'src/studios3.js', 'execução de testes do ticket em isolamento e revisão por diff', 'P3'], ['02-04', 'Project Factory', P, 'src/factory.js', 'modelos adicionais, repositório remoto privado criado de fato, homologação', 'P2'],
  ['02-05', 'System Builder', P, 'src/studios3.js', 'implantação do pacote gerado em ambiente (hoje só gera e assina)', 'P3'], ['02-06', 'Panel Studio', P, 'src/studios.js', 'widgets avançados, dados reais por API, edição visual; homologação', 'P3'], ['02-07', 'Module Studio', P, 'src/studios.js', 'execução/empacotamento de módulos e registro de eventos; homologação', 'P3'],
  ['02-08', 'Plugin Studio', P, 'src/studios3.js', 'sandbox endurecida para código não confiável e catálogo de permissões', 'P3'], ['02-09', 'Chat Studio', P, 'src/ai.js', 'comprovar chamada real ao provedor (chave do proprietário); streaming; voz', 'P3'], ['02-10', 'API Studio', P, 'src/studios.js', 'mock server dedicado e testes de contrato executados contra o serviço; homologação', 'P3'],
  ['02-11', 'Database Studio', P, 'src/studios3.js', 'execução de migrações em banco real (somente após backup verificado)', 'P3'], ['02-12', 'Automation Studio', P, 'src/events.js', 'gatilhos externos (webhook de entrada) e calendário por horário/fuso', 'P3'], ['02-13', 'Workflow Studio', P, 'src/events.js', 'editor visual de grafo, ações com conectores aprovados e tempo-limite de aprovação', 'P3'],
  ['03-01', 'Agent Factory', P, 'src/agents.js', 'agentes executando tarefas reais com grants por projeto; homologação', 'P1'],
  ['03-02', 'Skill Center', P, 'src/agents.js', 'instalação real de skills externas (Impeccable pendente de decisão); distribuição por projeto', 'P2'],
  ['03-03', 'Training Center', P, 'src/agents.js', 'banco de exercícios maior; avaliação por modelo comprovada com provedor real', 'P2'],
  ['03-04', 'Team Assignment', P, 'src/agents.js', 'atribuição automática encadeada à orquestração de sessões', 'P1'],
  ['03-05', 'Supervision Center', P, 'src/agents.js', 'integração das decisões ao motor de sessões; políticas por projeto', 'P1'],
  ['03-06', 'Evaluation Center', P, 'src/agents.js', 'métricas de produção; recertificação periódica', 'P3'],
  ['03-07', 'Work Center', P, 'src/engine.js', 'agenda, estimativas, capacidade e checkpoints na interface', 'P1'],
  ['03-08', 'AI Orchestrator', P, 'src/ai.js', 'chamada real ao OpenRouter ainda não comprovada neste ambiente; roteamento automático por custo/latência', 'P1'],
  ['04-01', 'Integration Center', P, 'src/integ2.js', 'conexão real por parceiro (exige conta/app OAuth de teste); 98 provedores catalogados não são 98 integrações', 'P1'],
  ['04-02', 'Connector Builder', P, 'src/integ3.js', 'chamada live (sem egress/credencial homologada), importação de OpenAPI de terceiros e OAuth por conector', 'P2'], ['04-03', 'API Center', P, 'src/integ3.js', 'documentação interativa (Swagger UI) e versionamento paralelo de APIs', 'P2'],
  ['04-04', 'API Gateway', P, 'src/integ3.js', 'proxy para upstream externo, mTLS e cota por plano (hoje só handlers internos allowlisted)', 'P2'], ['04-05', 'Credential Engine', P, 'src/vault.js', 'chave-mestra em KMS/HSM, rotação agendada, expiração e escopo por projeto', 'P1'],
  ['04-06', 'MCP Gateway', P, 'src/integ3.js', 'transporte stdio/SSE, ferramentas de escrita e servidores MCP externos', 'P2'], ['04-07', 'Technology Center', P, 'src/integ3.js', 'detecção de licença por SBOM e checagem de compatibilidade automatizada', 'P2'],
  ['04-08', 'Biblioteca universal', P, 'src/integ3.js', 'busca semântica e dependências entre itens', 'P2'], ['04-09', 'Marketplace privado', P, 'src/integ3.js', 'distribuição entre organizações e pacotes assinados (hoje catálogo privado por organização)', 'P3'],
  ['05-01', 'Infrastructure Center', P, 'src/infra.js', 'coleta contínua agendada, múltiplos nós e traces distribuídos (hoje amostra manual do processo)', 'P1'],
  ['05-02', 'Hosting Center', P, 'src/infra.js', 'aplicar a stack em servidor real (depende de servidor e autorização)', 'P3'], ['05-03', 'Storage Center', P, 'src/custody.js', 'destinos Drive/S3 reais (sem credenciais) e deduplicação entre organizações', 'P2'],
  ['05-04', 'Data Center', P, 'src/infra.js', 'réplica/PITR e outros engines (hoje SQLite com integrity_check)', 'P3'], ['05-05', 'Terminal Center', P, 'src/termcenter.js', 'terminal interativo em container dedicado por sessão (fora do escopo atual)', 'P2'],
  ['05-06', 'Cloud Terminal Engine', P, 'src/tools.js', 'sessões interativas, reconexão e cancelamento por API', 'P2'],
  ['05-07', 'Domain Center', P, 'src/infra.js', 'consulta DNS e emissão TLS reais (dependem de domínio e autorização)', 'P1'], ['05-08', 'Mail Center', P, 'src/infra.js', 'envio/leitura de e-mail e provisionamento de caixas (só validação de registros)', 'P3'],
  ['05-09', 'Migration Center', P, 'src/infra.js', 'execução automatizada dos passos (hoje plano, gates e evidência manual)', 'P3'], ['05-10', 'Backup & Recovery', P, 'src/custody.js', 'destino remoto, agendamento e restauração sobre produção (hoje criar/verificar/provar em área isolada)', 'P1'],
  ['05-11', 'Auto Deploy', P, 'deploy/install.sh', 'rodar no servidor real (depende de servidor e subdomínio) e integrar ao painel', 'P1'],
  ['05-12', 'AI FinOps', P, 'src/infra.js', 'custo por modelo pago (não utilizado) e alertas por e-mail', 'P2'],
  ['06-01', 'Drive Manager', P, 'src/custody.js', 'acesso real ao Drive por OAuth (hoje registro e verificação de hash informado)', 'P2'],
  ['06-02', 'Repository Center', P, 'src/center.js', 'criação/clonagem por conector autorizado, branches e commits vinculados a versões', 'P1'],
  ['06-03', 'Version Center', P, 'src/versions.js', 'tags/releases por organização, integração com promoção de ambiente', 'P2'],
  ['06-04', 'Document Center', P, 'src/custody.js', 'edição colaborativa em tempo real e anexos por documento', 'P3'], ['06-05', 'Recall AI', P, 'src/custody.js', 'recuperação semântica por embeddings e resposta gerada (hoje TF-IDF com fonte)', 'P2'],
  ['06-06', 'Prompt Center', P, 'src/custody.js', 'execução do prompt em modelo e avaliação automática (hoje versão, aprovação e renderização)', 'P2'], ['06-07', 'Intranet', P, 'src/custody.js', 'comentários, busca por página e navegação em árvore', 'P3'],
  ['07-01', 'Painel central', P, 'src/overview.js', 'filtros por projeto/departamento, gráficos e cronograma', 'P1'],
  ['07-02', 'Painel executivo', P, 'src/studios3.js', 'estimativa por capacidade e previsão dinâmica dependem de tarefas registradas no Architecture Center', 'P2'],
  ['07-03', 'Architecture Center', P, 'src/arch.js', 'telemetria OpenTelemetry (dependências observadas em runtime), layout automático ELK, renderer interativo com zoom/pan e PDF', 'P2'], ['07-04', 'Security Center', P, 'src/secops.js', 'varredura de vulnerabilidades de dependências (sem base offline) e integração com SIEM', 'P1'],
  ['07-05', 'Sandbox', P, 'src/runtime.js', 'isolamento de rede por container, URL por subdomínio do ambiente, cotas de CPU', 'P1'],
  ['07-06', 'Staging', P, 'src/runtime.js', 'dados e banco próprios do ambiente, URL por subdomínio, janela de promoção', 'P1'],
  ['07-07', 'Testing Center', P, 'src/testing.js', 'execução de testes pelo próprio ambiente (hoje só registro e importação do operador), testes de interface gravados', 'P1'], ['07-08', 'Publish Center', P, 'src/studios3.js', 'publicação externa real (bloqueada: Q50 NO-GO), gates com evidências de homologação', 'P1'],
  ...['Design & Creative Factory', 'Brand Studio', 'Graphic Studio', 'UI/UX Studio', 'Image Studio', 'Web Design', 'Video Studio', 'Motion Studio', '3D Studio', 'Audio Studio', 'Social Design', 'Presentation Studio', 'Campaign Studio', 'Template Studio', 'Prototype Studio'].map((n, i) => [`08-${String(i + 1).padStart(2, '0')}`, n, P, 'src/design.js', 'IA generativa (sem chave), ferramentas externas citadas (Penpot/Whisper/Lottie) não integradas', 'P3']),
  ['09-01', 'Site Studio', P, 'src/builder.js', 'publicação em destino de teste com domínio, tags/SEO por IA (depende da chave), várias páginas e biblioteca de seções do site', 'P1'],
  ['09-02', 'Commerce Studio', P, 'src/commerce.js', 'conectores reais com conta de teste, Checkout/Product Page/Mobile Studio, App Store, aprovação visual das famílias de temas pelo proprietário', 'P1'],
  ['09-03', 'Checkout Studio', P, 'src/checkout.js', 'PSP real com conta de teste; Q38 final do proprietário; interface de edição de campos', 'P1'],
  ['09-04', 'Theme Studio', P, 'src/themelab.js', 'adaptadores Twig/Stencil, regressão visual, aprovação estética das famílias (src/families.js)', 'P1'],
  ['09-05', 'Store Builder', P, 'src/builder.js', 'páginas por rota ligadas ao tema, vitrines com dados reais da loja, publicação em destino de teste', 'P2'],
  ['09-06', 'Commerce App Store', P, 'src/apps.js', 'Q37 (planos mínimos) e envio real de mensagens (exige provedor)', 'P2'],
  ['10-01', 'Marketing Factory', P, 'src/marketing.js', 'integração real com provedores (publicação/envio/gasto ficam bloqueados por política N1), pesquisa de mercado automatizada', 'P2'],
  ['10-02', 'Brand Center', P, 'src/marketing.js', 'distribuição automática ao Design Studio e verificação visual do kit', 'P2'],
  ['10-03', 'Creative Studio', P, 'src/marketing.js', 'geração de criativos por IA (depende de chave OpenRouter) e edição visual', 'P2'],
  ['10-04', 'Analytics', P, 'src/marketing.js', 'conectores de API dos provedores (hoje só importação CSV) e atribuição multi-toque', 'P2'],
  ['10-05', 'SEO e conteúdo', P, 'src/marketing.js', 'rastreamento externo, ranqueamento e velocidade (hoje auditoria de HTML fornecido)', 'P2'],
  ['10-06', 'CRM e relacionamento', P, 'src/marketing.js', 'envio real de mensagens (hoje simulado, com consentimento e opt-out aplicados)', 'P2'],
  ['10-07', 'Mídia e publicidade', P, 'src/marketing.js', 'contas de anúncio conectadas e gasto real (bloqueados; verba proposta ≠ autorizada ≠ gasta)', 'P2'],
];

export const CAPABILITIES = ROWS.map(([id, name, state, evidence, next, priority]) => ({ id: `TDC-CAP-${id}`, family: FAMILIES[id.slice(0, 2)], name, as_is: state, evidence, next_increment: next, priority }));

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  fs.mkdirSync(path.join(root, 'backlog'), { recursive: true });
  fs.writeFileSync(path.join(root, 'backlog/capabilities.json'), JSON.stringify(CAPABILITIES, null, 2));
  const count = (f) => CAPABILITIES.filter(f).length;
  const lines = [
    '# Backlog do TDC: estado as-is das 94 capacidades', '',
    'Classificado pelo **código existente** (não pela documentação). "Parcial" aponta para um arquivo real do repositório. **Nenhuma capacidade está "funcional"**: nenhuma foi homologada com modelo real nem em ambiente de servidor.', '',
    `**Totais:** ${CAPABILITIES.length} capacidades · ${count((c) => c.as_is === 'funcional')} funcionais · ${count((c) => c.as_is === 'parcial')} parciais · ${count((c) => c.as_is === 'ausente')} ausentes · ${count((c) => c.as_is === 'nao_verificado')} não verificadas.`, '',
    ...Object.values(FAMILIES).flatMap((fam) => {
      const rows = CAPABILITIES.filter((c) => c.family === fam);
      return [`## ${fam} (${rows.filter((r) => r.as_is === 'parcial').length} de ${rows.length} com alguma implementação)`, '', '| ID | Capacidade | Estado | Evidência no código | Próximo incremento | Prioridade |', '|---|---|---|---|---|---|', ...rows.map((r) => `| ${r.id} | ${r.name} | ${r.as_is} | ${r.evidence ? `\`${r.evidence}\`` : '-'} | ${r.next_increment || '-'} | ${r.priority} |`), ''];
    }),
    '## Critério de prioridade', '', 'P1 = fundação e jornada real até ambiente; P2 = depende da fundação; P3 = estúdios e módulos de criação, importação e marketing (só após a plataforma operar). O proprietário decide a ordem de importação de projetos e produtos; nada foi pré-cadastrado.', '',
  ];
  fs.writeFileSync(path.join(root, 'docs/BACKLOG-TDC.md'), lines.join('\n'));
  console.log(lines.slice(4, 5)[0]);
}
