import {showWelcome,closeWelcome} from './welcome.js';
import {renderFinal} from './visual-final.js';
import { renderMasterOverview,renderMasterOrgs,renderMasterOrgDetail,renderMasterPlans,renderCommercial,renderMasterCountries } from './visual-master.js';
import { CENTERS,renderCenter,renderMigration,renderPos,renderInternational } from './visual-centers.js';
import { renderOrders,renderOrder,renderCustomers,renderCustomer,renderApps,renderAppDetail,renderMessages,renderAbandoned,renderOffers,renderInvites,renderCartLinks,renderAccount } from './visual-operations.js';
import { renderOnboarding, renderThemes, renderThemeEditor, renderCheckouts, renderCheckoutEditor } from './visual-commerce.js';
import { icon, navIcon } from './icons.js';
import { renderDashboard, renderProducts, renderProductEditor } from './visual-main.js';
// Tentacle Full Commerce — Painel V02: shell, login/MFA, roteamento por hash, menu recolhivel, tema claro/escuro.
import { S, h, api, sp, act, toast, hooks, pageHeader, errorState, loading, empty, formModal, badge, modal } from './ui.js';
import { renderTab } from './kit.js';
import { STORE } from './pages-a.js';
import { STORE_B } from './pages-b.js';
import { MASTER } from './pages-m.js';
import { krakenOpen, krakenSync } from './kraken.js';
const root = document.getElementById('root');
const brandPath = () => dark ? '/v2/logo-escuro.png' : '/v2/logo-claro.png';
const welcome = (force=false) => { if(S.me&&!S.me.operator&&S.storeId) showWelcome({user:S.me.id,store:S.storeId,force}); };
const ALL = () => (S.me?.operator ? MASTER : [...STORE, ...STORE_B]);
const pages = () => ALL().flatMap((g) => g.items);
const readPref = (key) => { try { return localStorage.getItem(key); } catch { return null; } };
const savePref = (key,value) => { try { localStorage.setItem(key,value); } catch {} };
const expanded = new Map();
let collapsed = readPref("commerce.nav") === "compact"; let navOpen = false; let dark = readPref("commerce.theme") === "dark";
const mobile = () => matchMedia("(max-width: 860px)").matches;
function closeNav(){navOpen=false;document.getElementById("app")?.classList.remove("open");document.querySelector(".menu-btn")?.setAttribute("aria-expanded","false");}
function toggleNav(){navOpen=!navOpen;document.getElementById("app")?.classList.toggle("open",navOpen);document.querySelector(".menu-btn")?.setAttribute("aria-expanded",String(navOpen));}
const main = () => document.getElementById('main');
const loginView = () => {
  const u = h('input', { id: 'u', autocomplete: 'username', 'aria-label': 'Usuário' }); const p = h('input', { id: 'p', type: 'password', autocomplete: 'current-password', 'aria-label': 'Senha' });
  const go = async () => { try { const r = await api('POST', '/api/login', { userId: u.value, password: p.value }); S.token = r.token; await start(); } catch (e) { toast(e.status === 401 ? 'Usuário ou senha inválidos.' : e.message, true); } };

  document.body.classList.toggle('dark',dark); root.replaceChildren(h('div',{class:'login-layout'},h('section',{class:'login-intro'},h('img',{class:'logo',src:'/v2/logo-escuro.png',alt:'Tentacle Commerce'}),h('div',{class:'eyebrow'},'TENTACLE FULL COMMERCE'),h('h2',{},'Seu negócio. Toda a operação em um só lugar.'),h('p',{},'Gerencie seu catálogo, suas vendas e suas lojas com uma experiência integrada.')),h('main',{class:'login-wrap'},h('form',{class:'login',onsubmit:e=>{e.preventDefault();go();}},h('div',{class:'eyebrow'},'ACESSO À PLATAFORMA'),h('h1',{},'Entrar no Commerce'),h('p',{class:'mu'},'Use o usuário criado pela operadora ou pelo seu convite.'),h('div',{class:'fld'},h('label',{for:'u'},'Usuário'),u),h('div',{class:'fld'},h('label',{for:'p'},'Senha'),p),h('button',{class:'btn pri',id:'login-btn',type:'submit'},'Entrar'),h('div',{class:'login-note'},icon('shield',16),'Ambiente privado · acesso autorizado')))),h('div',{id:'kw'}));
};
hooks.logout = () => { closeWelcome(); S.token = null; S.me = null; S.stores = []; S.storeId = null; S.retry = null; location.hash = ''; loginView(); };
hooks.mfa = () => { const c = h('input', { id: 'mfa-code', inputmode: 'numeric', maxlength: '6', autocomplete: 'one-time-code', 'aria-label': 'Código' });
  modal('Confirme sua identidade', h('div', {}, h('p', {}, 'Digite o código de 6 dígitos do autenticador para continuar.'), c), { actions: [{ label: 'Cancelar', on: (x) => { S.retry = null; x(); } }, { label: 'Confirmar', cls: 'pri', on: async (x) => { try { await api('POST', '/api/mfa', { code: c.value }); x(); const f = S.retry; S.retry = null; if (f) await act(f, 'Ação concluída.'); route(); } catch (e) { toast(e.message, true); } } }] }); };
async function loadPerms() { S.perm = new Set(); S.profile = ''; if (!S.storeId) return; try { const m = await api('GET', sp('/me')); S.perm = new Set(m.permissions); S.profile = m.profile; } catch (e) { toast(e.message, true); } }
async function loadStores() { S.stores = S.me.operator ? [] : await api('GET', '/api/stores'); if (!S.stores.some((s) => s.id === S.storeId)) S.storeId = S.stores[0]?.id ?? null; await loadPerms(); }
async function start() { S.me = await api('GET', '/api/me'); await loadStores(); shell(); const key=location.hash.match(/^#\/([^/]+)/)?.[1]; if (!key || !((pages().some(p=>p.k===key))||(!S.me.operator&&['onboarding','convite'].includes(key)))) location.hash = S.me.operator ? '#/m-visao' : '#/dashboard'; route(); krakenSync(); welcome(); }
const can = (perm) => !perm || S.me?.operator || S.perm.has(perm);
const hashOf = (pg, tab) => `#/${pg.k}${tab ? `/${tab}` : ''}`;
function menu() {
 const side=h('nav',{class:'side','aria-label':'Menu principal'}), parts=location.hash.slice(2).split('/'),cur=parts[0],tab=parts[1];
 const groups=ALL(),all=pages(),used=new Set();
 const activate=()=>{closeNav();if(collapsed&&!mobile()){collapsed=false;savePref('commerce.nav','expanded');document.getElementById('app')?.classList.remove('collapsed');shell();route();}};
 const entry=(pg,id,label,ico,sub=false,forceActive)=>{const active=forceActive??(cur===pg.k&&(id?((tab||pg.tabs[0].id)===id||(id==='pedidos'&&tab==='pedido')||(id==='clientes'&&tab==='cliente')):true));return h('a',{href:hashOf(pg,id),class:(active?'on ':'')+(sub?'nav-child':''),'aria-current':active?'page':null,title:label,onclick:activate},h('span',{class:'ico'},icon(ico)),h('span',{class:'lb'},label));};
 const full=(pg,label=pg.t)=>{if(!can(pg.perm))return;used.add(pg.k);const visible=pg.tabs.filter(t=>can(t.perm)&&!((pg.k==='produtos'&&['todos','ativos','rascunho','arquivados'].includes(t.id))||(pg.k==='loja'&&t.id==='dominios')||(pg.k==='marketing'&&['pixels','push'].includes(t.id)))); if(S.me.operator||visible.length<2){side.append(entry(pg,null,label,navIcon(pg.k)));if(cur===pg.k&&visible.length>0&&pg.tabs.length>1&&(!collapsed||mobile()))side.append(h('div',{class:'sub'},visible.map(t=>h('a',{href:hashOf(pg,t.id),class:(tab||pg.tabs[0].id)===t.id?'on':'',onclick:activate},t.label))));return;} branch(pg,label,visible,pg.k,navIcon(pg.k));};
 const branch=(pg,label,tabs,key,ico)=>{const dest=pg.k==='produtos'?pg.tabs[0].id:tabs[0].id;const active=cur===pg.k&&(tabs.some(t=>t.id===(tab||pg.tabs[0].id))||(pg.k==='produtos'&&['todos','ativos','rascunho','arquivados','novo','editar',''].includes(tab||''))||(key==='vendas'&&tab==='pedido')||(key==='clientes'&&tab==='cliente'));const open=expanded.get(key)??active;const row=h('div',{class:'nav-branch'},entry(pg,dest,label,ico,false,active),h('button',{class:'nav-expander',type:'button','aria-label':(open?'Recolher ':'Expandir ')+label,'aria-expanded':String(open),onclick:()=>{if(collapsed&&!mobile()){collapsed=false;savePref('commerce.nav','expanded');expanded.set(key,true);shell();route();return;}expanded.set(key,!open);const sc=side.scrollTop;const n=menu();side.replaceWith(n);n.scrollTop=sc;}},icon('chevron',14)));side.append(row);if(open&&(!collapsed||mobile()))side.append(h('div',{class:'sub'},tabs.map(t=>h('a',{href:hashOf(pg,t.id),class:(tab||pg.tabs[0].id)===t.id&&cur===pg.k?'on':'',onclick:activate},t.label))));};
 const group=(name)=>side.append(h('div',{class:'grp'},name));
 const one=(k,label)=>{const p=all.find(x=>x.k===k);if(p)full(p,label??p.t);};
 if(!S.me.operator){
  const sel=h('select',{class:'store-sel','aria-label':'Loja ativa',onchange:async()=>{S.storeId=sel.value;await loadPerms();shell();route();krakenSync();welcome();}},S.stores.map(x=>h('option',{value:x.id},x.name+(x.state==='blocked'?' (bloqueada)':''))));sel.value=S.storeId??'';side.append(h('div',{class:'n-store-context'},h('span',{class:'n-store-symbol'},icon('store',19)),h('div',{class:'grow'},h('small',{},'Sua loja'),sel)));
  group('Principal');one('dashboard');one('produtos');
  const v=all.find(p=>p.k==='vendas');if(v&&can(v.perm)){used.add(v.k);const sales=v.tabs.filter(t=>!['clientes','mensagens','segmentos'].includes(t.id)&&can(t.perm||'orders.read'));const clients=v.tabs.filter(t=>['clientes','mensagens','segmentos'].includes(t.id)&&can(t.perm||'customers.read'));if(sales.length)branch(v,'Vendas',sales,'vendas','cart');if(clients.length)branch(v,'Clientes',clients,'clientes','users');}
  group('Loja');one('loja','Loja virtual');one('checkouts');one('logistica','Fretes');const shop=all.find(p=>p.k==='loja');if(shop&&can(shop.perm))side.append(entry(shop,'dominios','Domínios','globe'));
  group('Marketing');one('marketing','Descontos');one('analytics','Relatórios');const mk=all.find(p=>p.k==='marketing');if(mk&&can(mk.perm)){const pix=mk.tabs.find(t=>t.id==='pixels');if(pix&&can(pix.perm))side.append(entry(mk,'pixels','Pixels','activity'));}
  group('Sistema');for(const k of ['pagamentos','equipe','planos','webhooks','comunicacao','apps','conta','seguranca','suporte'])one(k);if(mk&&can(mk.perm)){const push=mk.tabs.find(t=>t.id==='push');if(push&&can(push.perm))side.append(entry(mk,'push','Notificações Push','bell'));}
  for(const g of groups){const rest=g.items.filter(p=>!used.has(p.k)&&can(p.perm));if(rest.length){group(g.g);rest.forEach(p=>full(p));}}
 }else{for(const g of groups){group(g.g);for(const p of g.items)full(p);}}
 side.append(h('div',{class:'foot'},S.me.operator?null:h('a',{href:'#/onboarding',title:'Configuração inicial'},h('span',{class:'ico'},icon('check')),h('span',{class:'lb'},'Configuração inicial')),S.me.operator?null:(collapsed?h('a',{href:'#/convite',title:'Convide e ganhe'},h('span',{class:'ico'},icon('gift'))):h('div',{class:'n-referral-card'},h('b',{},'Convide e ganhe'),h('p',{},'Conheça o programa de indicações.'),h('a',{href:'#/convite'},icon('gift',16),'Convidar lojistas'))),h('button',{class:'nv',onclick:()=>{if(mobile()){closeNav();return;}collapsed=!collapsed;savePref('commerce.nav',collapsed?'compact':'expanded');shell();route();}},h('span',{class:'ico'},icon(collapsed?'chevron':'left')),h('span',{class:'lb'},'Recolher menu'))));return side;
}
function shell() {
  document.body.classList.toggle('dark', dark); const s = S.stores.find((x) => x.id === S.storeId);
  const sel = h('select', { class: 'store-sel', 'aria-label': 'Loja ativa', onchange: async () => { S.storeId = sel.value; await loadPerms(); shell(); route(); krakenSync(); welcome(); } }, S.stores.map((x) => h('option', { value: x.id }, `${x.name}${x.state === 'blocked' ? ' (bloqueada)' : ''}`))); sel.value = S.storeId ?? '';
  
  const app = h('div', { class: `app${collapsed ? ' collapsed' : ''}${navOpen ? ' open' : ''}`, id: 'app' },
    h('header', { class: 'top' }, h('button', { class: 'ib menu-btn', 'aria-label': 'Abrir ou fechar o menu', 'aria-expanded':String(navOpen), onclick: toggleNav }, icon('menu')), h('img', { class: 'logo', src: brandPath(), alt: 'Tentacle Commerce' }),
      S.me.operator ? h('span', { class: 'bd in' }, 'Master') : (collapsed && !mobile() && S.stores.length ? sel : null), h('span', { class: 'grow' }), h('button',{class:'nav-search-btn',type:'button','aria-label':'Buscar no menu',onclick:navSearch},icon('search',17),h('span',{},'Buscar no painel'),h('span',{class:'keyhint'},'Ctrl K')),
      S.me.operator ? null : h('a', {class:'workspace-status', href:'#/onboarding'}, icon('shield',15), s?.environment==='sandbox'||s?.environment==='testing'||s?.environment==='staging'?'Ambiente privado':'Ambiente '+(s?.environment??'não definido'), h('span',{class:'status-dot'})),
      S.me.operator ? null : h('button', { class: 'ib', id: 'kw-help', title: 'Iniciar Kraken (Ctrl+Shift+L)', 'aria-label': 'Iniciar Kraken', onclick: krakenOpen }, icon('help'), h('span', {class:'kraken-top-label'}, 'Kraken')),
      S.me.operator ? null : h('a', { href: s ? `/api/public/shop/${s.slug ?? ''}` : '#', title: 'Pré-visualizar loja', 'aria-label': 'Pré-visualizar loja', class: 'ib eye', target: '_blank', rel: 'noopener' }, icon('eye')),
      h('button', { class: 'ib', id: 'theme-btn', title: 'Tema claro/escuro', 'aria-label': 'Alternar tema claro e escuro', onclick: () => { dark = !dark; savePref('commerce.theme',dark?'dark':'light'); document.body.classList.toggle('dark', dark); document.querySelector('.top .logo').src=brandPath(); } }, icon('moon')),
      h('button', { class: 'ib', title: 'Notificações', 'aria-label': 'Notificações', onclick: notifications }, icon('bell')),
      h('button', { class: 'ib profile-btn', 'aria-label': 'Perfil', title: S.me.id, onclick: () => modal('Perfil', h('div', {}, h('p', {}, `Usuário: ${S.me.id}`), h('p', {}, `Perfil na loja: ${S.profile || (S.me.operator ? 'operadora' : '—')}`)), { actions: [...(!S.me.operator&&S.storeId?[{label:'Minha conta',on:c=>{c();location.hash='#/conta/perfil';}},{label:'Guia de boas-vindas',on:c=>{c();welcome(true);}}]:[]), { label: 'Sair', cls: 'dng', on: async (c) => { c(); await api('POST', '/api/logout').catch(() => {}); hooks.logout(); } }, { label: 'Fechar', on: (c) => c() }] }) }, icon('user'))),
    menu(), h('main', { class: 'main', id: 'main', tabindex: '-1' }), h('button',{class:'nav-backdrop','aria-label':'Fechar menu',onclick:closeNav}));

  root.replaceChildren(app, h('div', { id: 'kw', class: 'help' })); krakenSync();
}
function navSearch(){
 const rows=ALL().flatMap(group=>group.items.filter(p=>can(p.perm)).flatMap(p=>[{label:p.t,group:group.g,k:p.k,href:hashOf(p)},...p.tabs.map(t=>({label:t.label,group:p.t,k:p.k,href:hashOf(p,t.id)}))]));
 const q=h('input',{type:'search',placeholder:'Ex.: pedidos, produtos, pagamentos…','aria-label':'Buscar páginas'}),list=h('div',{class:'nav-results'});const content=h('div',{},h('div',{class:'searchfield'},icon('search',18),q),list);let dialog;
 const norm=x=>String(x).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
 const draw=()=>{const term=norm(q.value.trim());const matches=rows.filter(r=>norm(r.label+' '+r.group).includes(term)).slice(0,30);list.replaceChildren(...(matches.length?matches.map(r=>h('a',{class:'nav-result',href:r.href,onclick:()=>{dialog.close();closeNav();}},icon(navIcon(r.k)),h('div',{class:'grow'},h('b',{},r.label),h('small',{},r.group)),icon('chevron',15))):[h('p',{class:'mu'},'Nenhuma página encontrada.')]));};
 q.addEventListener('input',draw);q.addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();list.querySelector('a')?.click();}});dialog=modal('Localizar no painel',content);draw();q.focus();
}
window.addEventListener('keydown',e=>{if((e.ctrlKey||e.metaKey)&&e.shiftKey&&e.key.toLowerCase()==='l'&&S.token&&S.storeId&&!S.me?.operator&&!document.querySelector('.ov')){e.preventDefault();krakenOpen();return;}if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'&&S.token&&!document.querySelector('.ov')){e.preventDefault();navSearch();}else if(e.key==='Escape'&&navOpen)closeNav();});
async function notifications() { const c = h('div', {}, loading()); modal('Notificações', c); try { const a = await api('GET', sp('/alerts')); const rows = Array.isArray(a) ? a : Object.values(a).find(Array.isArray) ?? []; c.replaceChildren(rows.length ? h('ul', {}, rows.slice(0, 20).map((x) => h('li', {}, x.message ?? x.title ?? JSON.stringify(x).slice(0, 120)))) : h('p', { class: 'mu' }, 'Nenhuma notificação.')); } catch (e) { c.replaceChildren(errorState(e)); } }
async function onboarding(m) {
  const o = await api('GET', sp('/onboarding')); m.append(pageHeader('Configuração inicial da loja', 'Checklist de abertura: perfil, presença, negócio, identidade, tema e confirmação. Concluir NÃO publica a loja.'));
  m.append(h('div', { class: 'row' }, o.steps.map((s) => h('span', { class: `bd ${o.done.includes(s) ? 'ok' : o.next === s ? 'in' : ''}` }, s))));
  if (o.status === 'provisioned') return m.append(h('div', { class: 'alert in', style: null }, 'Configuração concluída (privada, não publicada).'));
  const FF = { profile: [['fullName', 'Nome completo'], ['email', 'E-mail'], ['phone', 'Telefone'], ['document', 'CPF/CNPJ (opcional)']], presence: [['website', 'Site (https, opcional)'], ['instagram', 'Instagram (https, opcional)']], billing: [['monthlyRevenue', 'Faturamento mensal (0-5k, 5k-20k, 20k-100k, 100k-500k, 500k+)']], business: [['type', 'Modalidade (physical, digital, dropshipping, services, mixed)'], ['category', 'Segmento']], identity: [['storeName', 'Nome da loja'], ['primaryColor', 'Cor principal (#rrggbb)'], ['slogan', 'Slogan']], theme: [['family', 'Tema'], ['mode', 'Modo (light, dark, auto)']], confirm: [] };
  const step = o.next; if (!step) return; const D = o.data ?? {};
  const fields = FF[step].map(([n, label]) => ({ n, label, def: D[step]?.[n] }));
  m.append(h('div', { class: 'card pad', style: null }, h('h3', {}, `Etapa: ${step}`), step === 'confirm' ? h('p', {}, 'Ao confirmar, a loja é provisionada em modo privado. Nada é publicado, cobrado ou conectado.') : null, h('button', { class: 'btn pri', id: 'onb-go', onclick: () => step === 'confirm' ? act(() => api('POST', sp('/onboarding/confirm'), { confirm: true }), 'Loja provisionada (privada).').then(async (r) => { if (r) { await loadStores(); shell(); route(); } }) : formModal({ title: `Etapa: ${step}`, fields, submit: async (b) => { if (step === 'presence') b.sellsOnline = true; await api('POST', sp(`/onboarding/${step}`), b); await loadStores(); shell(); route(); } }) }, step === 'confirm' ? 'Confirmar e provisionar (privado)' : 'Preencher etapa')));
}
async function referral(m) { m.append(pageHeader('Convide e ganhe', 'Programa de indicação da loja.')); const box = h('div', {}); m.append(box); const { renderTab: rt } = await import('./kit.js'); await rt(box, { path: '/referrals' }, {}); }
async function route() {
  const m = main(); if (!m) return; const [, k, tid] = location.hash.match(/^#\/([^/]+)\/?([^/]*)/) ?? []; const wrap = h('div', { class: 'wrap' }); const current=pages().find(p=>p.k===k); const subsection=current?.tabs.find(t=>t.id===tid); const trail=h('div',{class:'context-strip','aria-label':'Localização no painel'},h('a',{href:S.me.operator?'#/m-visao':'#/dashboard'},S.me.operator?'Administração Master':'Minha loja'),icon('chevron',12),h('strong',{},current?.t??(k==='onboarding'?'Configuração inicial':k==='convite'?'Convide e ganhe':'Painel')),subsection&&subsection.label!==current?.t?icon('chevron',12):null,subsection&&subsection.label!==current?.t?h('span',{},subsection.label):null); m.replaceChildren(trail,wrap);m.scrollTop=0; const prevSide=document.querySelector('.side'); const scroll=prevSide?.scrollTop||0; const newSide=menu(); prevSide?.replaceWith(newSide); newSide.scrollTop=scroll; document.getElementById('app')?.classList.toggle('open',navOpen);
  if (k === 'onboarding' && !S.me.operator) { if(!S.storeId)return wrap.append(pageHeader('Configuração inicial'),empty({title:'Nenhuma loja disponível',text:'Crie uma loja pelo fluxo autorizado da operadora.'})); try { await renderOnboarding(wrap,async()=>{await loadStores();shell();route();}); } catch (e) { wrap.append(errorState(e)); } return; }
  if (k === 'convite' && !S.me.operator) return referral(wrap);
  const pg = pages().find((p) => p.k === k); if (!pg) return wrap.append(h('h1', {}, 'Página não encontrada'));
  if (!can(pg.perm)) return wrap.append(pageHeader(pg.t), h('div', { class: 'alert' }, 'Seu perfil nesta loja não tem permissão para esta área. O servidor também bloqueia o acesso direto.'));
  if (!S.me.operator && !S.storeId) return wrap.append(pageHeader(pg.t), empty({ icon: '🏬', title: 'Nenhuma loja disponível', text: 'Este usuário não tem loja ativa.' }));
  const selected=pg.tabs.find(t=>t.id===tid);if(selected&&!can(selected.perm))return wrap.append(errorState({status:403}));
  if(!S.me.operator){
    if(k==='vendas'&&tid==='mensagens')return renderMessages(wrap);
    if(k==='vendas'&&tid==='abandonados')return renderAbandoned(wrap);
    if(k==='marketing'&&['order-bumps','upsell','downsell'].includes(tid))return renderOffers(wrap,tid);
    if(k==='equipe'&&tid==='convites')return renderInvites(wrap);
    if(k==='checkouts'&&tid==='links')return renderCartLinks(wrap);
    if(k==='conta'&&tid==='perfil')return renderAccount(wrap);
  }
  if(k==='vendas' && (!tid||tid==='pedidos'||tid==='pedido')) { if(!can('orders.read'))return wrap.append(errorState({status:403}));return tid==='pedido'?renderOrder(wrap,decodeURIComponent(location.hash.split('/')[3]||'')):renderOrders(wrap); }
  if(k==='vendas' && ['clientes','cliente'].includes(tid)) { if(!can('customers.read'))return wrap.append(errorState({status:403}));return tid==='cliente'?renderCustomer(wrap,decodeURIComponent(location.hash.split('/')[3]||'')):renderCustomers(wrap); }
  if(k==='apps' && (!tid||['explorar','meus','detalhe'].includes(tid)))return tid==='detalhe'?renderAppDetail(wrap,decodeURIComponent(location.hash.split('/')[3]||'')):renderApps(wrap,tid||'explorar');
  if(k==='dashboard') { await renderDashboard(wrap); return; }
  if(k==='produtos' && (tid==='novo'||tid==='editar')) { await renderProductEditor(wrap,tid==='editar'?location.hash.split('/')[3]:null); return; }
  if(k==='produtos' && (!tid||['todos','ativos','rascunho','arquivados'].includes(tid))) { await renderProducts(wrap,tid||'todos'); return; }
  if(k==='loja' && tid==='editor-tema') return renderThemeEditor(wrap,location.hash.split('/')[3]);
  if(k==='loja' && (!tid||['temas','biblioteca'].includes(tid))) return renderThemes(wrap,tid||'temas');
  if(k==='checkouts' && tid==='editor') return renderCheckoutEditor(wrap,location.hash.split('/')[3]);
  if(k==='checkouts' && (!tid||tid==='lista')) return renderCheckouts(wrap);
  if(S.me.operator){if(k==='m-visao'&&(!tid||tid==='v'))return renderMasterOverview(wrap);if(k==='m-orgs'&&(!tid||['orgs','lojas'].includes(tid)))return renderMasterOrgs(wrap,tid||'orgs');if(k==='m-orgs'&&['org','loja'].includes(tid))return renderMasterOrgDetail(wrap,tid,decodeURIComponent(location.hash.split('/')[3]||''));if(k==='m-planos'&&(!tid||tid==='planos'))return renderMasterPlans(wrap);if(k==='m-planos'&&tid==='params')return renderCommercial(wrap);if(k==='m-paises')return renderMasterCountries(wrap);}
  if(!S.me.operator&&k==='produtos'&&tid==='migracao')return renderMigration(wrap);
  if(!S.me.operator&&k==='pdv'&&(!tid||tid==='visao'))return renderPos(wrap);
  if(!S.me.operator&&k==='internacional'&&(!tid||tid==='visao'))return renderInternational(wrap);
  const tab = pg.tabs.find((t) => t.id === tid) ?? pg.tabs[0];
  if(!S.me.operator&&await renderFinal(wrap,pg,tab,location.hash.split('/').slice(3)))return;
  if(!S.me.operator&&CENTERS.has(k)&&await renderCenter(wrap,pg,tab,location.hash.split('/').slice(3)))return;
  wrap.append(pageHeader(pg.t, pg.d));
  if (pg.tabs.length > 1 && collapsed) wrap.append(h('nav', { class: 'tabs route-tabs', 'aria-label': 'Seções' }, pg.tabs.map((t) => h('a', { href: hashOf(pg, t.id), class: t.id === tab.id ? 'on' : '', 'aria-current': t.id === tab.id ? 'page' : null }, t.label))));
  const box = h('div', { id: 'tab-box' }); wrap.append(box); await renderTab(box, tab, { page: pg });
}
window.addEventListener('hashchange', () => { if (S.token) { navOpen=false; route(); } });
loginView();
