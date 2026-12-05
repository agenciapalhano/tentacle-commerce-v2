#!/usr/bin/env python3
# Ensaio local isolado: não usa dados, credenciais ou portas da operação.
import os, subprocess, tempfile, pathlib, socket, time, json, urllib.request, urllib.error, re, hashlib
root=pathlib.Path(__file__).resolve().parents[2]; results=[]
with tempfile.TemporaryDirectory(prefix='commerce-smoke-') as home:
 env={k:v for k,v in os.environ.items() if k in ('PATH','HOME','LANG','LC_ALL','TZ')};env.update(TDC_PILOT_HOME=home,TDC_ENV='sandbox',TDC_BIND='127.0.0.1',TDC_HTTPS='0',TDC_COLLECTOR='0',TDC_BUILD_ID='commerce-v08-smoke')
 def cli(*args): return subprocess.check_output(['node','--disable-warning=ExperimentalWarning','src/cli.js',*args],cwd=root,env=env,text=True,stderr=subprocess.DEVNULL)
 with socket.socket() as s:s.bind(('127.0.0.1',0));port=s.getsockname()[1]
 op=cli('operator:provision','--id','operadora-teste','--name','Operadora sintética','--owner','master-teste','--confirm');pw=re.search(r'Senha temporaria \(troque no primeiro acesso\): (\S+)',op)[1];secret=re.search(r'Segredo TOTP \(cadastre no autenticador\): (\S+)',op)[1]
 mer=cli('user:add','--id','lojista-teste','--roles','owner','--synthetic');mpw=re.search(r'Senha \(exibida uma unica vez\): (\S+)',mer)[1]
 p=subprocess.Popen(['node','--disable-warning=ExperimentalWarning','src/cli.js','serve','--no-inline-worker','--port',str(port)],cwd=root,env=env,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
 def req(method,path,body=None,token=None,expect=(200,),record=True):
  h={'Content-Type':'application/json'} if body is not None else {};h.update({'Authorization':'Bearer '+token} if token else {})
  q=urllib.request.Request('http://127.0.0.1:'+str(port)+path,data=json.dumps(body).encode() if body is not None else None,headers=h,method=method)
  try:
   with urllib.request.urlopen(q,timeout=5) as r: status=r.status;raw=r.read();headers=dict(r.headers)
  except urllib.error.HTTPError as e:status=e.code;raw=e.read();headers=dict(e.headers)
  if record:results.append({'method':method,'path':path,'status':status,'expected':list(expect),'pass':status in expect})
  if status not in expect:raise RuntimeError(f'{method} {path}: HTTP {status}, esperado {expect}')
  try: parsed=json.loads(raw)
  except (ValueError,UnicodeError):parsed=None
  return parsed,raw,headers
 try:
  for i in range(60):
   if p.poll() is not None:raise RuntimeError('Servidor encerrou antes de responder')
   try:req('GET','/healthz');break
   except OSError:time.sleep(.2)
  else:raise RuntimeError('Sem resposta do servidor')
  b=req('POST','/api/login',{'userId':'lojista-teste','password':mpw})[0]['token']
  store=req('POST','/api/stores',{'name':'Loja de demonstração','environment':'sandbox'},b,(201,))[0];sid=store['id'];base='/api/stores/'+sid
  for period in ['today','yesterday','week','month','year','all']:
   d=req('GET',base+'/dashboard?period='+period,token=b)[0]; assert 'quick' in d and len(d['hourly']['points'])==24
  req('GET','/painel');req('GET','/v2/refinamento.css');req('GET','/v2/core.js');req('GET','/v2/visual-main.js')
  print(json.dumps({'api_checks':len(results),'pass':sum(r['pass'] for r in results),'browser':None}))
  from playwright.sync_api import sync_playwright
  with sync_playwright() as pwb:
   browser=pwb.chromium.launch(executable_path='/usr/bin/chromium',headless=True,args=['--no-sandbox','--disable-dev-shm-usage'])
   page=browser.new_page(viewport={'width':1440,'height':1000},device_scale_factor=1); errors=[]
   page.on('pageerror',lambda e:errors.append(str(e)))
   page.goto('http://127.0.0.1:'+str(port)+'/painel',timeout=15000)
   page.locator('#u').fill('lojista-teste');page.locator('#p').fill(mpw);page.locator('#login-btn').click();page.locator('.n-dashboard .n-top-grid').wait_for(timeout=15000)
   page.screenshot(path='/mnt/data/commerce-v10/Dashboard-V10.png',full_page=True)
   page.get_by_role('button',name='Semana',exact=True).click();page.locator('.n-top-grid').wait_for();assert page.get_by_role('button',name='Semana',exact=True).get_attribute('aria-pressed')=='true'
   page.locator('.side a[href="#/produtos"]').click();page.locator('.catalog').wait_for(timeout=15000);page.screenshot(path='/mnt/data/commerce-v10/Produtos-V10.png',full_page=True)
   page.locator('#theme-btn').click();page.screenshot(path='/mnt/data/commerce-v10/Produtos-Escuro-V10.png',full_page=True)
   page.locator('#theme-btn').click();page.set_viewport_size({'width':390,'height':844});page.evaluate("location.hash='#/dashboard'");page.locator('.n-top-grid').wait_for();page.screenshot(path='/mnt/data/commerce-v10/Mobile-V10.png',full_page=True)
   print(json.dumps({'browser':'pass','errors':errors,'screenshots':4}));browser.close()

 finally:
  p.terminate()
  try:p.wait(timeout=5)
  except subprocess.TimeoutExpired:p.kill();p.wait()
