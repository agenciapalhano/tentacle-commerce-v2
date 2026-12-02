// Harness de aceitacao do DESTINO. Rodado pelo motor sob o modelo de permissoes do Node
// (leitura: checkout + este diretorio; escrita: somente a pasta do ambiente de destino).
// Aplica o codigo ENTREGUE (checkout) a um projeto sintetico e emite evidencia verificavel.
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const [checkout, storeFile, env, operationId, orgId] = process.argv.slice(2);
const imp = (p) => import(pathToFileURL(path.join(checkout, p)).href);
const { openStore } = await imp('src/store.js');
const { addProject, placementsOf } = await imp('src/painel.js');
const { transferProject } = await imp('src/transfer.js');

const PROJECT = 'PRJ-SINT-001';
const store = openStore(storeFile);
if (!store.data.projects[PROJECT]) addProject(store, { id: PROJECT, orgId, name: 'Projeto sintetico de teste', synthetic: true });

const before = placementsOf(store, PROJECT);
const snapshotOthers = Object.fromEntries(before.filter((e) => e !== env).map((e) => [e, JSON.stringify(store.data.placements[PROJECT][e])]));
const params = { orgId, projectId: PROJECT, environment: env, operationId, actor: 'sistema-entrega' };
const first = transferProject(store, params);
const replay = transferProject(store, params);

const reopened = openStore(storeFile);
const after = placementsOf(reopened, PROJECT);
const ledger = reopened.data.ledger[operationId];
const checks = [
  { id: 'destino-persistido', pass: Boolean(ledger) && ledger.environment === env && ledger.projectId === PROJECT, text: 'o registro do destino sobrevive a reabertura do arquivo' },
  { id: 'apenas-ambiente-escolhido', pass: after.filter((e) => !before.includes(e)).every((e) => e === env), text: 'nenhum outro ambiente recebeu o projeto' },
  { id: 'outros-ambientes-intactos', pass: Object.entries(snapshotOthers).every(([e, s]) => JSON.stringify(reopened.data.placements[PROJECT][e]) === s), text: 'ambientes previamente preenchidos nao foram alterados' },
  { id: 'repeticao-idempotente', pass: replay.replayed === true && Object.keys(reopened.data.ledger).filter((k) => k === operationId).length === 1, text: 'repetir a acao nao duplica o registro' },
];
console.log(JSON.stringify({
  project: PROJECT, environment: env, operationId, applied: first.replayed === false, alreadyApplied: first.replayed === true,
  placementsBefore: before, placementsAfter: after, ledgerEntry: ledger, checks,
}));
