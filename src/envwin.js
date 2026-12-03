// Janela de promocao (puro, sem imports): usado por registry.promote e por envs4. Horas e dias em UTC.
export const DEFAULT_WINDOW = Object.freeze({ days: [1, 2, 3, 4, 5], fromHour: 9, toHour: 18 });
export function windowOpen(win, date = new Date()) {
  if (!win) return true; const d = date.getUTCDay(); const h = date.getUTCHours();
  return win.days.includes(d) && h >= win.fromHour && h < win.toHour;
}
export function stagingWindow(db, orgId) {
  const r = db.prepare("SELECT data FROM rec WHERE org_id=? AND kind='envprof' AND key='staging'").get(orgId);
  if (!r) return null; try { return JSON.parse(r.data).window ?? null; } catch { return null; }
}
