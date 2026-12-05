// V12: guia de entrada por lojista/loja. Não altera a sessão ou dados comerciais.
// Ativar somente após a entrega e aprovação do MP4 institucional.
const WELCOME_VIDEO = false;
const VIDEO_PATH = '/v2/welcome.mp4';
const preferenceKey = (user, store) => `commerce.welcome.v1:${encodeURIComponent(user)}:${encodeURIComponent(store)}`;
function make(tag, attrs={}, ...children) {
  const e=document.createElement(tag);
  for(const [k,v] of Object.entries(attrs)) e.setAttribute(k,String(v));
  e.append(...children);return e;
}
export function closeWelcome(){const d=document.getElementById('commerce-welcome');if(d?.open)d.close();d?.remove();}
export function showWelcome({user,store,force=false,preview=false}={}) {
  if(!user||!store||document.getElementById('commerce-welcome'))return;
  const key=preferenceKey(user,store);
  if(!force)try{if(localStorage.getItem(key)==='hidden')return;}catch{}
  const previous=document.activeElement;
  const dialog=make('dialog',{id:'commerce-welcome',class:'commerce-welcome','aria-labelledby':'welcome-heading','aria-describedby':'welcome-description'});
  const close=make('button',{type:'button',class:'welcome-close','aria-label':'Fechar boas-vindas'},'×');
  const heading=make('h2',{id:'welcome-heading'},'Bem-vindo ao Tentacle Commerce!');
  const description=make('p',{id:'welcome-description'},'Conheça o painel e os primeiros passos para configurar sua loja.');
  const placeholder=make('div',{class:'welcome-video-placeholder'},make('span',{class:'welcome-play','aria-hidden':'true'},'▶'),make('strong',{},'Vídeo de apresentação'),make('small',{},'Em breve, o guia de boas-vindas estará disponível aqui.'));
  const media=make('div',{class:'welcome-media'},placeholder);
  if(WELCOME_VIDEO&&!preview){
    const video=make('video',{controls:'',preload:'metadata',playsinline:'','aria-label':'Vídeo de apresentação do Tentacle Commerce'});
    video.addEventListener('error',()=>{media.replaceChildren(placeholder);});
    video.src=VIDEO_PATH;media.replaceChildren(video);
  }
  const hide=make('input',{type:'checkbox',id:'welcome-hide'});
  try{hide.checked=localStorage.getItem(key)==='hidden';}catch{}
  const label=make('label',{for:'welcome-hide',class:'welcome-optout'},hide,'Não mostrar novamente');
  const proceed=make('button',{type:'button',class:'btn pri'},'Acessar painel');
  const finish=()=>dialog.close();
  close.addEventListener('click',finish);proceed.addEventListener('click',finish);
  dialog.addEventListener('close',()=>{try{if(hide.checked)localStorage.setItem(key,'hidden');else localStorage.removeItem(key);}catch{}dialog.querySelector('video')?.pause();dialog.remove();if(previous?.isConnected)previous.focus();},{once:true});
  dialog.append(make('div',{class:'welcome-head'},heading,close),description,media,make('div',{class:'welcome-footer'},label,proceed));
  document.body.append(dialog);dialog.showModal();close.focus();
}
