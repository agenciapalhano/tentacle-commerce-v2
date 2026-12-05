from playwright.sync_api import sync_playwright
from pathlib import Path
import json
root=Path(__file__).resolve().parents[2];out=root/'evidencias/v13';out.mkdir(exist_ok=True)
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox'],headless=True);p=b.new_page(viewport={'width':1440,'height':1000});errors=[];p.on('pageerror',lambda e:errors.append(str(e)));p.set_content((root/'deploy/commerce-private/PREVIA-V13.html').read_text(),wait_until='load');p.locator('#commerce-welcome').wait_for(timeout=10000);p.get_by_role('button',name='Acessar painel').click();p.get_by_role('button',name='Expandir Descontos').click();p.locator('.side a[href="#/marketing/order-bumps"]').wait_for();checks=['menu expansível'];p.locator('.side a[href="#/produtos/todos"]').click();p.locator('h1').filter(has_text='Produtos').wait_for();checks.append('Produtos preservado')
 for frag,title,shot in [('marketing/order-bumps','Order Bumps','Order-Bumps'),('marketing/upsell','Upsell','Upsell'),('marketing/downsell','Downsell','Downsell'),('vendas/mensagens','Clientes','Mensagens'),('vendas/abandonados','Carrinhos abandonados','Abandonados'),('equipe/convites','Convites de funcionários','Convites'),('checkouts/links','Produtos e links','Links'),('conta/perfil','Minha conta','Minha-Conta')]:
  p.evaluate('(hash)=>location.hash=hash','#/'+frag);p.locator('h1').filter(has_text=title).wait_for(timeout=8000);p.screenshot(path=str(out/(shot+'-V13.png')));checks.append(frag)
 assert not errors,errors
 (out/'preview-check.json').write_text(json.dumps({'mode':'offline actual modules, synthetic read-only data','checks':checks,'errors':errors},ensure_ascii=False));print(checks);b.close()
