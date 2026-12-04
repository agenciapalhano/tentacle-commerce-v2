// Executa somente apos clique do usuario. Le JSON-LD "Product" da aba ativa; nao navega, nao pagina, nao varre outras URLs.
const $ = (id) => document.getElementById(id);
chrome.storage?.local.get(['api', 'tok']).then((v) => { if (v?.api) $('api').value = v.api; if (v?.tok) $('tok').value = v.tok; });
function readProduct() {
  const out = []; for (const el of document.querySelectorAll('script[type="application/ld+json"]')) { try { const j = JSON.parse(el.textContent); for (const n of [].concat(j['@graph'] ?? j)) if (n && n['@type'] === 'Product') out.push(n); } catch { /* ignora */ } }
  const p = out[0]; if (!p) return null; const o = [].concat(p.offers ?? [])[0] ?? {};
  return { sourceUrl: location.href, title: p.name, description: p.description ?? '', sku: p.sku, price: o.price != null ? String(o.price) : null, currency: o.priceCurrency ?? 'BRL', images: [].concat(p.image ?? []).filter((u) => typeof u === 'string') };
}
$('go').addEventListener('click', async () => {
  if (!$('ok').checked) { $('out').textContent = 'Confirme a autorizacao.'; return; }
  const api = $('api').value.trim(); if (!/^https:\/\//.test(api)) { $('out').textContent = 'A URL da API deve ser https.'; return; }
  await chrome.storage.local.set({ api, tok: $('tok').value });
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const [res] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: readProduct });
  if (!res?.result) { $('out').textContent = 'Nenhum produto estruturado (JSON-LD) nesta pagina.'; return; }
  const r = await fetch(`${api.replace(/\/$/, '')}/api/public/import/extension/submit`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${$('tok').value}` }, body: JSON.stringify({ schemaVersion: 1, consent: { ownerAuthorized: true }, items: [res.result] }) });
  $('out').textContent = r.status === 202 ? 'Enviado para revisao no painel Tentacle.' : `Falha (${r.status}).`;
});
