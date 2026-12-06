// Preenche a região marcada usando a fronteira de pixels vizinhos conhecidos.
// Método determinístico local: não é segmentação ou IA generativa.
export function fillMaskedPixels(data,width,height,mask){
 const n=width*height;if(!Number.isSafeInteger(n)||n<1||data.length!==n*4||mask.length!==n)throw Error('Dimensões inválidas');
 const q=new Int32Array(n),queued=new Uint8Array(n),known=new Uint8Array(n);let head=0,tail=0;
 for(let i=0;i<n;i++)known[i]=mask[i]?0:1;
 const neighbors=i=>{const x=i%width,y=Math.floor(i/width),out=[];for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++)if((dx||dy)&&x+dx>=0&&x+dx<width&&y+dy>=0&&y+dy<height)out.push([(y+dy)*width+x+dx,dx&&dy?0.7071:1]);return out;};
 const push=i=>{if(!known[i]&&!queued[i]){queued[i]=1;q[tail++]=i;}};
 for(let i=0;i<n;i++)if(!known[i]&&neighbors(i).some(([j])=>known[j]))push(i);
 while(head<tail){const i=q[head++],s=[0,0,0,0];let w=0;for(const [j,k] of neighbors(i))if(known[j]){w+=k;for(let c=0;c<4;c++)s[c]+=data[j*4+c]*k;}if(!w)continue;for(let c=0;c<4;c++)data[i*4+c]=Math.round(s[c]/w);known[i]=1;for(const [j] of neighbors(i))push(j);}
 return data;
}
