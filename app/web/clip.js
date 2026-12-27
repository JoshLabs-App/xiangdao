// 剪切、拷贝、粘贴：⌘X / ⌘C / ⌘V，右键菜单也有。贴到选中那条里面，排最后。
// 剪切不马上拿走，贴的时候才整枝搬过去（跟「移到…」同一套，一次撤销还原）。
// 拷贝同时写成带缩进的纯文字，能贴到别的软件；别处拷来的多行文字，按缩进贴成一枝。
import { parseOutline, toOutline } from './textree.js';
export default function(S){
  let clip=null,text='',fresh=false; // fresh：拷完以后没离开过这个窗口，系统剪贴板还是我们写的
  addEventListener('blur',()=>{fresh=false});
  const pick=()=>S.top1(S.many.size>1?[...S.many]:[S.sel]).filter(n=>n!==S.root);
  const live=S.alive;
  const toText=ns=>toOutline(ns);
  async function write(t){text=t;fresh=true;try{await navigator.clipboard.writeText(t)}catch{}}
  const what=ns=>ns.length>1?' '+ns.length+' 条':'「'+ns[0].t.slice(0,12)+'」';
  function copy(){const ns=pick();if(!ns.length)return;clip={cut:false,ns};write(toText(ns));S.say('拷好'+what(ns)+'，选好地方按 ⌘V 或右键「贴到这里」')}
  // 拷成 Markdown 列表，只写系统剪贴板（图里的整枝拷贝照旧）
  async function copyMd(){const ns=pick();if(!ns.length)return;await write(toOutline(ns,true));clip=null;S.say('已拷成 Markdown 列表'+what(ns))}
  function cut(){const ns=pick();if(!ns.length)return;const bad=ns.find(n=>!S.canDel(n));if(bad)return S.say('「'+bad.t.slice(0,12)+'」不能剪，可以拷贝');if(S.fixed(ns))return;clip={cut:true,ns};write(toText(ns));S.say('剪下'+what(ns)+'，选好地方按 ⌘V 或右键「贴到这里」，贴之前原处不动',null,['不剪了',()=>{clip=null;S.say('不剪了')}])}
  // 复制出来的是新的一份，自己的字、标记、备注、链接、颜色标签都带上；原文链接不带
  const dup=(n,m)=>{const k=S.mk(n.t,n.c.map(c=>dup(c,m)),n.s,n.body);m?.set(n.id,k);Object.assign(k,{note:n.note||'',url:n.url||'',tag:n.tag||0});S.weigh(k);return k};
  // 纯文字 / Markdown：缩进、序号、标题、复选框都认，见 textree.js
  function parse(t){const build=o=>{const k=S.mk(o.t,o.c.map(build),o.s||'');S.weigh(k);return k};return parseOutline(t).map(build)}
  function into(p,ns,m){if(!ns.length)return;S.addTo(p,ns);if(m?.size>1)S.copyRels?.(m);S.say('贴进「'+p.t.slice(0,12)+'」'+(ns.length>1?ns.length+' 条':''))}
  // 手里拿着的这份（剪切的整枝搬过去，拷贝的整枝复制一份、枝内两端都在的关联线也复制）
  function use(p){if(!clip.cut){const m=new Map();return into(p,clip.ns.map(n=>dup(n,m)),m)}
    const ns=clip.ns.filter(live);if(!ns.length){clip=null;return S.say('剪下的那些已经不在了')}
    if(ns.some(n=>n===p||S.under(p,n)))return S.say('不能贴进它自己里面，换一条');clip=null;fresh=false;return S.put(ns,p,null)}
  // given：贴的内容已经由「paste」事件带来（壳里菜单贴的），不用再去读剪贴板
  async function paste(to,given){const p=to||S.sel;if(!p)return;
    if(clip&&fresh&&given==null)return use(p);
    let t=given??'';if(given==null)try{t=await navigator.clipboard.readText()}catch{if(clip)return use(p);return S.say('读不到剪贴板，先在别处拷一下')}
    if(clip&&(!t.trim()||t===text))return use(p); // 系统剪贴板还是我们写的（或读不到内容）：贴手里这份，不丢备注和标记
    if(!t.trim())return S.say('剪贴板是空的');
    if(S.onPasteLong?.(t,p))return;into(p,parse(t))}
  // 菜单项：单条、多条、空白处
  const items=n=>[['剪切',cut],['拷贝',copy],['贴到这里',()=>paste(n)]];
  let keyAt=0;
  function key(e){const k=e.key.toLowerCase();if(k==='x')cut();else if(k==='c')copy();else if(k==='v')paste();else return false;keyAt=performance.now();e.preventDefault();return true}
  // Mac 壳的「编辑」菜单会把 ⌘X/⌘C/⌘V 变成 cut/copy/paste 事件，键盘事件到不了网页：这里接住，走同一套
  const typing=t=>!!t?.closest?.('input,textarea,select,[contenteditable="true"],[contenteditable=""]');
  const onEvt=(e,f)=>{if(performance.now()-keyAt<400||typing(e.target)||typing(document.activeElement)||S.editing)return;e.preventDefault();f()};
  window.xdClip=(k,t)=>{if(typing(document.activeElement)||S.editing)return false;if(k==='cut')cut();else if(k==='copy')copy();else paste(null,t||null);return true}
  addEventListener('cut',e=>onEvt(e,cut));addEventListener('copy',e=>onEvt(e,copy));
  addEventListener('paste',e=>onEvt(e,()=>paste(null,e.clipboardData?.getData('text/plain')||'')));
  // 复制一枝（⌘D）：副本紧跟在原来那条后面，一次撤销整枝去掉
  function dupe(){const ns=pick();if(!ns.length)return;if(S.fixed(ns))return;const p=ns[0].p;if(!p||ns.some(n=>n.p!==p))return S.say('要同一级的才能一起复制');
    const at=Math.max(...ns.map(n=>p.c.indexOf(n)))+1,cs=ns.map(dup);S.addTo(p,cs,at);S.pick(cs[0]);S.say('复制了'+what(ns))}
  return{copy,copyMd,cut,dupe,paste,items,key,parse,get clip(){return clip}}}
