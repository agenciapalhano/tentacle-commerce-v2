# Confere cada Google Doc baixado (texto exportado) contra o HTML de origem: titulo, tamanho de texto e CAUDA do documento.
import json,glob,re,html,sys,os
root='/home/user/tentacle-digital'
tr='/root/.claude/projects/-home-user-tentacle-digital/348d02ff-ae51-50bb-b88f-6ae6fb280c3d/tool-results/'
m=json.load(open(root+'/docs/oficial/manifest.json')); led=json.load(open(root+'/docs/oficial/ledger.json'))
def plain(h):
    h=re.sub(r'</t[dh]>',' ',h); h=re.sub(r'<[^>]+>',' ',h); return re.sub(r'\s+',' ',html.unescape(h)).strip()
norm=lambda s: re.sub(r'[\s|*#\\`_-]+','',s)
out={}
for f in glob.glob(tr+'mcp-Google_Drive-blob-*.txt'):
    t=open(f,errors='ignore').read()
    for d in m['docs']:
        if d.get('binary'): continue
        title=d['title']
        if norm(title)[:60] in norm(t[:400]):
            src=plain(open(root+'/'+d['file']).read()); a=norm(src); b=norm(t)
            tail=a[-80:]; ok_tail=tail in b; ratio=len(b)/max(1,len(a))
            out[d['file']]=(ok_tail,round(ratio,3),len(src),len(t),os.path.basename(f))
res=json.load(open(root+'/docs/oficial/verify.json')) if os.path.exists(root+'/docs/oficial/verify.json') else {}
for k,v in out.items(): res[k]={'tail_ok':v[0],'text_ratio':v[1],'src_chars':v[2],'doc_chars':v[3],'drive_id':led.get(k.replace('docs/oficial/',''))}
json.dump(res,open(root+'/docs/oficial/verify.json','w'),indent=1,ensure_ascii=False)
for k,v in out.items(): print(k,v[:4])
print(len(res),'verificados;', sum(1 for v in res.values() if v['tail_ok'] and v['text_ratio']>0.85),'ok')
