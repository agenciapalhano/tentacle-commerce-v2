// Stand-in minimo do "Painel Geral": projetos de teste (sinteticos) por organizacao.
export const ENVIRONMENTS = Object.freeze(['sandbox', 'testing', 'staging']);

export function addProject(store, { id, orgId, name, synthetic }) {
  if (!id || !orgId) throw new Error('id e orgId obrigatorios');
  store.data.projects[id] = { id, orgId, name: name ?? id, synthetic: synthetic === true };
  store.save();
}

export function listProjects(store, orgId) {
  return Object.values(store.data.projects).filter((p) => p.orgId === orgId);
}

export function placementsOf(store, projectId) {
  return Object.keys(store.data.placements[projectId] ?? {}).sort();
}
