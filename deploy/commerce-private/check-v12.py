#!/usr/bin/env python3
# Ensaio local isolado: não usa dados, credenciais ou portas da operação.
import os, subprocess, tempfile, pathlib, socket, time, json, urllib.request, urllib.error, re, hashlib
root=pathlib.Path(__file__).resolve().parents[2]; results=[]
with tempfile.TemporaryDirectory(prefix='commerce-smoke-') as home:
 env={k:v for k,v in os.environ.items() if k in ('PATH','HOME','LANG','LC_ALL','TZ')};env.update(TDC_PILOT_HOME=home,TDC_ENV='sandbox',TDC_BIND='127.0.0.1',TDC_HTTPS='0',TDC_COLLECTOR='0',TDC_BUILD_ID='commerce-v12-smoke')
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
  _,html,headers=req('GET','/painel');assert b'brand-welcome.css' in html and "media-src 'self'" in headers['Content-Security-Policy'];
  for asset in ['logo-claro.png','logo-escuro.png','welcome.js','brand-welcome.css']:
   _,raw,_=req('GET','/v2/'+asset);assert raw==(root/'src/web/v2'/asset).read_bytes()
  req('GET','/v2/welcome.mp4',expect=(404,));req('GET','/v2/refinamento.css');_,css,_=req('GET','/v2/design-system.css');assert b'tailwindcss v4.1.10' in css;req('GET','/v2/core.js');req('GET','/v2/visual-main.js')
  print(json.dumps({'api_checks':len(results),'pass':sum(r['pass'] for r in results),'browser':None}))

 finally:
  p.terminate()
  try:p.wait(timeout=5)
  except subprocess.TimeoutExpired:p.kill();p.wait()
