// Project Factory (TDC-CAP-02-04): cria o projeto NO Project Registry (mesmo motor), o posiciona na Product Tree, registra briefing, requisitos e escopo,
// semeia o workspace com um modelo versionado (commit inicial) e vincula repositorio, tudo numa unica transacao: ou cria tudo ou nada.
// Nao ha IA aqui: os documentos gerados sao deterministicos a partir do que a pessoa informou. Etapas sem central real ficam "pendente".
import { tx } from './db.js';
import { audit } from './audit.js';
import { createProject } from './registry.js';
import { createNode } from './producttree.js';
import { commitChanges } from './workspace.js';
import { setMeta, addLink } from './projectx.js';

const bad = (code, m) => Object.assign(new Error(m ?? code), { code, detail: { reason: m ?? code } });
const slug = (s) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'app';

export const TEMPLATES = Object.freeze({
  blank: { name: 'Em branco', about: 'README e documentos do projeto', kind: ['project', 'module', 'tool', 'plugin', 'integration', 'own_technology'] },
  'node-api': { name: 'API Node.js', about: 'Servidor HTTP com /healthz e teste, compatível com os ambientes executáveis', kind: ['project', 'module'] },
  'node-lib': { name: 'Biblioteca Node.js', about: 'Módulo ESM com teste', kind: ['module', 'tool', 'plugin', 'own_technology'] },
  'static-site': { name: 'Site estático', about: 'HTML + CSS sem build', kind: ['project'] },
});
const docs = (name, b) => ({
  'README.md': `# ${name}\n\n${b.objective || 'Objetivo ainda não informado.'}\n\nCriado pela Project Factory do Tentacle Development Center.\n`,
  'docs/BRIEFING.md': `# Briefing — ${name}\n\n${b.briefing || '(sem briefing)'}\n\n## Fontes\n${(b.sources ?? []).map((s) => `- ${s}`).join('\n') || '- (nenhuma informada)'}\n`,
  'docs/REQUISITOS.md': `# Requisitos e critérios de aceite\n\n${(b.requirements ?? []).map((r, i) => `${i + 1}. ${r.text}\n   - Aceite: ${r.accept || '(a definir)'}`).join('\n') || '(nenhum requisito informado)'}\n`,
  'docs/ESCOPO.md': `# Escopo\n\n## Dentro\n${(b.scope?.in ?? []).map((x) => `- ${x}`).join('\n') || '- (a definir)'}\n\n## Fora\n${(b.scope?.out ?? []).map((x) => `- ${x}`).join('\n') || '- (a definir)'}\n`,
});
const T = {
  blank: () => ({}),
  'node-api': (n) => ({
    'package.json': JSON.stringify({ name: slug(n), version: '0.1.0', private: true, type: 'module', scripts: { start: 'node src/index.js', test: 'node test/health.test.js' } }, null, 2) + '\n',
    'src/index.js': "import http from 'node:http';\nconst port = Number(process.env.PORT ?? 3000);\nexport const handler = (req, res) => {\n  if (req.url === '/healthz') { res.writeHead(200, { 'content-type': 'text/plain' }); return res.end('ok'); }\n  res.writeHead(200, { 'content-type': 'application/json' });\n  res.end(JSON.stringify({ service: '" + slug(n) + "', env: process.env.TDC_ENV ?? 'local' }));\n};\nif (!process.env.TDC_TERMINAL) http.createServer(handler).listen(port, '127.0.0.1');\n",
    'test/health.test.js': "import test from 'node:test';\nimport assert from 'node:assert/strict';\nimport { handler } from '../src/index.js';\ntest('GET /healthz responde ok', () => {\n  let status; let body;\n  handler({ url: '/healthz' }, { writeHead: (s) => { status = s; }, end: (b) => { body = b; } });\n  assert.equal(status, 200); assert.equal(body, 'ok');\n});\n",
  }),
  'node-lib': (n) => ({
    'package.json': JSON.stringify({ name: slug(n), version: '0.1.0', private: true, type: 'module', main: 'src/index.js' }, null, 2) + '\n',
    'src/index.js': 'export const hello = (who = \'mundo\') => `olá, ${who}`;\n',
    'test/index.test.js': "import test from 'node:test';\nimport assert from 'node:assert/strict';\nimport { hello } from '../src/index.js';\ntest('hello', () => assert.equal(hello('TDC'), 'olá, TDC'));\n",
  }),
  'static-site': (n) => ({
    'index.html': `<!doctype html>\n<html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${n.replace(/[<>&"]/g, '')}</title><link rel="stylesheet" href="style.css"></head><body><main><h1>${n.replace(/[<>&"]/g, '')}</h1></main></body></html>\n`,
    'style.css': 'body { font-family: system-ui, sans-serif; margin: 2rem; }\n',
  }),
};
const PLAN = [['briefing', 'Briefing'], ['requisitos', 'Requisitos e critérios de aceite'], ['escopo', 'Escopo'], ['workspace', 'Workspace e modelo inicial'], ['repositorio', 'Repositório vinculado'], ['planejamento', 'Planejamento no Work Center'], ['equipes', 'Equipe e grants (Team Assignment)'], ['arquitetura', 'Arquitetura (Architecture Center)'], ['infraestrutura', 'Infraestrutura (Infrastructure Center)'], ['testes', 'Testes (Testing Center)'], ['documentacao', 'Documentação (Document Center)'], ['entrega', 'Versões e entrega']];

export function createFromFactory(engine, principal, input) {
  engine._assert(principal, 'project.create', { orgId: principal.orgId }); engine._assert(principal, 'ws.write', { orgId: principal.orgId });
  const { name, kind = 'project', template = 'blank', objective = '', briefing = '', sources = [], requirements = [], scope = { in: [], out: [] }, nodeParentId = null, repositoryId = null, synthetic = true } = input ?? {};
  const tpl = TEMPLATES[template]; if (!tpl) throw bad('BAD_REQUEST', 'modelo inexistente');
  if (!tpl.kind.includes(kind)) throw bad('BAD_REQUEST', `o modelo "${tpl.name}" não serve para o tipo ${kind}`);
  if (typeof name !== 'string' || !name.trim()) throw bad('BAD_REQUEST', 'nome obrigatório');
  if (typeof objective !== 'string' || objective.length > 600 || typeof briefing !== 'string' || briefing.length > 4000) throw bad('BAD_REQUEST', 'objetivo (600) e briefing (4000) acima do limite');
  if (!Array.isArray(sources) || sources.length > 20 || sources.some((s) => typeof s !== 'string' || s.length > 300)) throw bad('BAD_REQUEST', 'sources');
  const db = engine.db;
  if (nodeParentId) { const n = db.prepare('SELECT kind FROM product_nodes WHERE id=? AND org_id=?').get(nodeParentId, principal.orgId); if (!n) throw bad('NOT_FOUND', 'posição na Product Tree'); }
  if (repositoryId && !db.prepare('SELECT 1 FROM repositories WHERE id=? AND org_id=?').get(repositoryId, principal.orgId)) throw bad('NOT_FOUND', 'repositório');
  const b = { objective, briefing, sources, requirements, scope };
  const result = tx(db, () => {
    const p = createProject(engine, principal, { name, kind, origin: `Project Factory (${tpl.name})`, synthetic });
    setMeta(engine, principal, p.id, { objective, briefing, requirements, scope });
    const files = { ...T[template](name.trim()), ...docs(name.trim(), b) };
    const commit = commitChanges(engine, principal, p.id, { message: `Project Factory: modelo ${tpl.name}`, changes: Object.entries(files).map(([path, content]) => ({ op: 'write', path, content })), kind: 'factory' });
    let node = null; if (nodeParentId) node = createNode(engine, principal, { parentId: nodeParentId, kind: kind === 'project' ? 'project' : 'module', name: name.trim(), projectId: p.id });
    if (repositoryId) addLink(engine, principal, p.id, { kind: 'repository', ref: repositoryId });
    const done = new Set(['briefing', 'workspace']); if (requirements.length) done.add('requisitos'); if ((scope.in?.length ?? 0) + (scope.out?.length ?? 0)) done.add('escopo'); if (repositoryId) done.add('repositorio');
    const plan = PLAN.map(([id, label]) => ({ id, label, state: done.has(id) ? 'feito' : 'pendente' }));
    db.prepare("UPDATE project_meta SET data=? WHERE project_id=?").run(JSON.stringify({ ...JSON.parse(db.prepare('SELECT data FROM project_meta WHERE project_id=?').get(p.id).data), plan, template }), p.id);
    return { projectId: p.id, nodeId: node?.id ?? null, commit: commit.id, files: Object.keys(files).length, plan };
  });
  audit(db, { actor: principal.id, orgId: principal.orgId, action: 'factory.create', resource: result.projectId, decision: 'allow', now: engine.now() });
  return result;
}
