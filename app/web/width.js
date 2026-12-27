// 每一条自己的宽度：拉右边缘就变宽变窄，字跟着折行。没拉过的照旧按字自动。只管画多宽，不算改图；存在软件的库里，两种布局通用。
import later from './later.js';
const LEAST=64,MOST=1200,BAR=3;
export default function(S){
  const{g,C}=S,own=new Map(Object.entries(S.widths)),post=later('width',S.me,()=>S.say('宽度没存上，连上后自动再存'));let over=null;
  const get=n=>own.get(n.id),take=set=>{for(const[id,w]of Object.entries(set))w?own.set(id,w):own.delete(id)};
  const pad=n=>20+S.pre(n);
  // 这么宽要折成几行
  function count(n,fs){const w=get(n)-pad(n),key=fs+'|'+w+'|'+n.t,c=n.wc??={};if(c[fs]?.[0]!==key){const{lk,ls}=n;c[fs]=[key,S.lines(n,fs,w,9).length];n.lk=lk;n.ls=ls}return c[fs][1]}
  const was=ns=>Object.fromEntries(ns.map(n=>[n.id,get(n)??null])),put=set=>{take(set);post.send(set)};
  function reset(ns){ns=ns.filter(get);if(!ns.length)return;const old=was(ns);S.change(()=>put(Object.fromEntries(ns.map(n=>[n.id,null]))),()=>put(old),ns[0],1)}
  const inside=n=>{const r=[];(function w(n){if(get(n))r.push(n);n.c.forEach(w)})(n);return r};
  // 鼠标指着哪条的边。手机上先点选，边上出现小把手再拉
  function at(x,y,touch){for(let i=S.hits.length;i--;){const[a,b,w,h,n,kind,,,hand]=S.hits[i];if(kind||hand||n.ghost||y<b-3||y>b+h+3)continue;const e=S.left(n)?a-x:x-a-w;
    if(touch?n===S.sel&&e>-Math.min(16,w*.3)&&e<=1:w>30&&e>-6&&e<=3)return n;if(x>=a&&x<=a+w)return null}return null}
  function grab(n,x){const b=S.boxOf(n),ns=S.many.has(n)?[...S.many]:[n];return{nw:n,nws:ns,x,w0:b[2]/S.z,old:was(ns),left:S.left(n),slid:[0,0],on:false}}
  function size(D,f){const s=S.still1(D.nw,D.left,f);D.slid[0]+=s[0];D.slid[1]+=s[1]}
  function move(D,x){const d=(x-D.x)*(D.left?-1:1);if(!D.on&&Math.abs(d)<3)return;D.on=true;const w=Math.round(Math.max(LEAST,Math.min(MOST,D.w0+d/S.z)));if(w===D.w)return;D.w=w;const auto=Math.abs(d)<4;/* 拉回原来那么宽，就是没拉过 */size(D,()=>D.nws.forEach(n=>take({[n.id]:auto?D.old[n.id]:w})))}
  function drop(D,ok){if(!D.on)return false;if(!ok)size(D,()=>take(D.old));else if(D.nws.some(n=>(get(n)??null)!==D.old[n.id])){post.send(was(D.nws));const back=()=>put(D.old);back.slid=D.slid;S.hist.push(back)}return true}
  // 边上的小把手：指着、拉着、选中时才有
  function paint(){const D=S.drag,n=D?.nw||(D?null:over||(S.many.size>1?null:S.sel)),b=n&&!S.editing&&S.boxOf(n);if(!b||b[2]<=30)return;const h=Math.min(16,b[3]*.6),x=S.left(n)?b[0]:b[0]+b[2];g.fillStyle=D?.nw||over===n?C.ai:C.soft;g.beginPath();g.roundRect(x-BAR/2,b[1]+b[3]/2-h/2,BAR,h,2);g.fill()}
  return{get,count,at,grab,move,drop,paint,reset,inside,point(n){if(n!==over){over=n;S.ask()}},get busy(){return post.busy},
    got(d){if(d.by===S.me)return;if(S.drag?.nw)return void setTimeout(()=>this.got(d),900);S.change(()=>take(d.set),null,S.sel,1)}}}
