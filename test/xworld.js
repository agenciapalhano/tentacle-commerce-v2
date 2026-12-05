// Ambiente de teste das expansoes Q40/Q45/Q46/Q47/Q48: loja com plano, produtos com estoque e pedidos pagos.
import crypto from 'node:crypto';
import { after } from 'node:test';
import { world, J } from './world.js';
const open = []; after(async () => { await Promise.all(open.map((a) => a.close())); });
export async function xsetup(plan = 'free', n = 1) {
  const w = await world(); open.push(w.a); const { a, M, org, store, prod } = w; const T = await org(`org-x${n}`, `own-x${n}`); const U = await org(`org-y${n}`, `own-y${n}`); const sid = await store(T, 'Loja X', plan);
  for (const sku of ['P1', 'P2']) { const r = await prod(T, sid, sku); if (r.status !== 201) throw new Error(`prod ${sku}: ${r.status} ${JSON.stringify(r.json)}`); }
  const C = (m, p, b, t = T, id = sid, h) => a.call(m, `/api/stores/${id}/${p}`, { token: t, body: b, headers: h });
  const paid = (sku = 'P1-A', qty = 1, unit = 1000) => { const id = `ord_${crypto.randomBytes(5).toString('hex')}`; a.db.prepare("INSERT INTO orders(id,store_id,idem_key,status,total_cents,items,created_by,created_at,updated_at) VALUES (?,?,?,'paid',?,?,?,?,?)").run(id, sid, id, unit * qty, JSON.stringify([{ sku, qty, unitCents: unit }]), 'sys', new Date().toISOString(), new Date().toISOString()); return id; };
  const mk = async (name, pl) => store(T, name, pl);
  return { ...w, T, U, sid, C, paid, mk, J };
}
export const CNPJ = '11222333000181'; export const CPF = '52998224725';
