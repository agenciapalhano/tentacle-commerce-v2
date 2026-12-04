// Semeadura de plano SOMENTE para testes: equivale a uma atribuicao manual do Master (o endpoint do lojista nao altera plano).
export function seedPlan(db, storeId, plan) {
  const now = new Date().toISOString();
  db.prepare("INSERT INTO store_subscriptions(store_id,state,plan,version,updated_by,updated_at) VALUES (?,?,?,1,'test-seed',?) ON CONFLICT(store_id) DO UPDATE SET state=excluded.state, plan=excluded.plan, version=version+1, updated_by='test-seed', updated_at=excluded.updated_at").run(storeId, plan === 'free' ? 'free' : 'active', plan, now);
  db.prepare('UPDATE stores SET plan=? WHERE id=?').run(plan, storeId);
}
