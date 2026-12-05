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
  _,raw,headers=req('GET','/painel');assert b'/v2/core.js' in raw and headers.get('Content-Security-Policy')
  for f in sorted((root/'src/web/v2').iterdir()):
   if f.is_file():
    _,raw,_=req('GET','/v2/'+f.name);assert hashlib.sha256(raw).hexdigest()==hashlib.sha256(f.read_bytes()).hexdigest(),f.name
  for f in ['vendor/grapesjs/grapes.min.js','vendor/three/three-bundle.js','vendor/monaco/vs/loader.js']:
   _,raw,_=req('GET','/'+f);assert hashlib.sha256(raw).hexdigest()==hashlib.sha256((root/'src/web'/f).read_bytes()).hexdigest()
  req('GET','/api/me',expect=(401,));a=req('POST','/api/login',{'userId':'master-teste','password':pw})[0]['token'];b=req('POST','/api/login',{'userId':'lojista-teste','password':mpw})[0]['token']
  assert req('GET','/api/me',token=a)[0]['operator'] is True;assert req('GET','/api/me',token=b)[0]['operator'] is False
  req('GET','/api/master/overview',token=b,expect=(403,));req('GET','/api/master/overview',token=a)
  store=req('POST','/api/stores',{'name':'Loja sintética V08','environment':'sandbox'},b,(201,))[0];sid=store['id'];base='/api/stores/'+sid
  req('POST','/api/stores',{'name':'Tentativa inválida','plan':'corporate'},b,(403,));req('POST',base+'/plan',{'plan':'corporate'},b,(403,));req('GET',base+'/site/menu',token=b);req('GET',base+'/migration/manifest',token=b);req('GET',base+'/orders',token=b);req('GET',base+'/products',token=b);req('GET','/api/stores',token=b)
  req('POST','/api/public/billing/events/fixture',{},expect=(423,)); print(json.dumps({'scope':'HTTP local, banco temporário, dados sintéticos; sem navegador autenticado','checks':results,'pass':sum(r['pass'] for r in results),'total':len(results)},ensure_ascii=False,indent=2))
 finally:
  p.terminate()
  try:p.wait(timeout=5)
  except subprocess.TimeoutExpired:p.kill();p.wait()
