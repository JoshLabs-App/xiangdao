// 右栏：点项目，看它正在聊的 AI 线程（Claude、WorkBuddy…哪家都行），直接在这里接着说。两边是同一个线程。
// 主页面只接六处：点了哪条（pick）、选中换了（at）、图变了（fresh）、占多宽（w）、收到推送（on）、菜单里的「看对话」（show）。
const CSS=`
#side{position:fixed;right:0;top:0;bottom:0;width:var(--side);background:var(--paper);border-left:1px solid var(--line);display:flex;flex-direction:column;z-index:1}
#sideH{display:flex;align-items:center;gap:2px;padding:8px 8px 8px 12px;border-bottom:1px solid var(--hair)}
#sideP{flex:1;min-width:0;font:inherit;font-weight:600;color:inherit;background:none;border:0;min-height:36px;text-overflow:ellipsis;border-radius:8px;cursor:pointer}
#sideW{flex:none;color:var(--soft)}#sideW:hover{color:var(--ink)}#sideH .icon-btn{color:var(--soft)}#sideH .icon-btn:hover{color:var(--ink)}
#sideB{flex:1;overflow:auto;padding:14px 16px;font-size:14px;line-height:1.6;overflow-wrap:anywhere}
#sideB>*{margin:0 0 14px}#sideB p{margin:0 0 8px;white-space:pre-wrap}#sideB .you{background:var(--hair);border-radius:10px;padding:8px 11px;white-space:pre-wrap}
#sideB .wait{background:none;border:1px dashed var(--line)}#sideB small,#sideB summary{color:var(--soft);font-size:13px}#sideB summary{cursor:pointer}#sideB details div{color:var(--soft);font-size:13px;padding-left:14px}
#sideB pre{margin:0 0 8px;padding:8px 10px;background:var(--hair);border-radius:8px;overflow:auto;font:12px/1.5 ui-monospace,Menlo,monospace;white-space:pre}#sideB code{font:12.5px ui-monospace,Menlo,monospace;background:var(--hair);border-radius:4px;padding:1px 4px}
#sideB .asks{border:1px solid var(--line);border-radius:10px;padding:8px 11px}#sideB .asks ul{margin:4px 0;padding-left:20px}#sideB button{color:var(--ai)}#sideB .wait button{margin:0 0 0 4px;min-height:30px;padding:2px 8px}
#sideF{padding:8px 12px 12px;border-top:1px solid var(--hair)}#sideS{display:block;color:var(--soft);font-size:13px;margin:0 2px 6px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}#sideS.ready{color:var(--yes)}
#sideN,#sideC{display:flex;align-items:flex-start;gap:4px;margin:0 2px 6px;font-size:13px}#sideN[hidden],#sideC[hidden]{display:none}#sideN{border:1px solid var(--line);border-radius:10px;padding:4px 4px 4px 11px}#sideN details,#sideC span{flex:1;min-width:0;padding:6px 0;overflow-wrap:anywhere}#sideC span{color:var(--soft);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}#sideN summary{cursor:pointer;font-weight:600}#sideN ul{margin:4px 0 0;padding-left:18px;max-height:130px;overflow:auto;white-space:pre-wrap}#sideN button,#sideC button{flex:none;min-height:32px;padding:4px 8px;color:var(--ai)}
#sideE{margin:0 2px 6px;font-size:13px;border:1px solid var(--line);border-radius:10px;padding:6px 6px 6px 11px;display:flex;gap:4px;align-items:flex-start}#sideE[hidden]{display:none}#sideE div{flex:1;min-width:0;padding:4px 0;overflow-wrap:anywhere}#sideE small{display:block;color:var(--soft)}#sideE button{flex:none;min-height:30px;padding:2px 8px;color:var(--ai)}#sideC.edit span{color:var(--ink);font-weight:600}
#sideF form{display:flex;align-items:flex-end;gap:4px;border:1px solid var(--line);border-radius:10px;padding:4px}#sideF form:focus-within{border-color:var(--ai)}
#sideT{flex:1;min-width:0;height:64px;border:0;outline:0;resize:none;background:none;color:inherit;font:inherit;font-size:16px;padding:6px 8px}
#sideO{position:fixed;right:0;top:50%;margin-top:-32px;width:28px;min-width:0;height:64px;padding:0;display:grid;place-items:center;color:var(--soft);background:var(--paper);border:1px solid var(--line);border-right:0;border-radius:10px 0 0 10px}#sideO:hover{color:var(--ink);background:var(--hair)}#sideO[hidden],body:has(#doc:not([hidden])) #sideO{display:none}
#sideR{position:absolute;left:-5px;top:0;bottom:0;width:10px;cursor:col-resize;touch-action:none;z-index:2}#sideR:hover,#sideR.on{background:linear-gradient(90deg,transparent 4px,var(--ai) 4px,var(--ai) 6px,transparent 6px)}#side.gone{opacity:.45}@media(max-width:899px){#sideR{display:none}}
body.side #top,body.side #doc{margin-right:var(--side)}@media(max-width:899px){body.side #top,body.side #doc{margin-right:0}}
@media(pointer:coarse){#side button,#side select{min-height:44px}#side .icon-btn,#sideW,#sideH .icon-btn{min-width:44px;width:44px;height:44px}#sideO{width:44px}}`;
import { icon } from './icons.js';
const NEW='+new',opt=(v,t)=>{const o=document.createElement('option');o.value=v;o.textContent=t;return o};
const iconBtn=(b,ic,name)=>{b.classList.add('icon-btn');b.dataset.tip=name;b.setAttribute('aria-label',name);b.innerHTML=icon(ic,17);return b};
const el=(t,c,x)=>{const e=document.createElement(t);if(c)e.className=c;if(x!=null)e.textContent=x;return e};
/** 只认粗体、行内代码、代码块、标题、表格原样；其余照字显示。不拼 HTML */
function rich(s){
  const box=el('div'),line=(p,t)=>t.split(/(\*\*[^*\n]+\*\*|`[^`\n]+`)/).forEach(x=>p.append(/^\*\*.+\*\*$/.test(x)?el('b','',x.slice(2,-2)):/^`.+`$/.test(x)?el('code','',x.slice(1,-1)):x));
  s.split(/(```[\s\S]*?(?:```|$))/).forEach(b=>{if(b.startsWith('```'))return void box.append(el('pre','',b.replace(/^```[^\n]*\n?/,'').replace(/\n?```$/,'')));
    for(const t of b.split(/\n{2,}/)){if(!t.trim())continue;if(/^\s*\|/.test(t)){box.append(el('pre','',t.trim()));continue}
      const p=el('p');line(p,t.trim().replace(/^#{1,6} +(.+)$/gm,'**$1**').replace(/\[([^\]]+)\]\([^)]+\)/g,'$1'));box.append(p)}});
  return box}
export default function({post,say,resize,focusMap,nameOf,askAi}){
  document.head.append(el('style','',CSS));
  const AIN={claude:'Claude',codebuddy:'WorkBuddy',codex:'Codex',opencode:'OpenCode'},hostOf=id=>{const i=id.indexOf(':');return i>0&&AIN[id.slice(0,i)]?id.slice(0,i):'claude'};
  const s=el('aside');s.id='side';s.hidden=true;s.setAttribute('aria-label','AI 对话');
  const H=el('div');H.id='sideH';const P=el('select');P.id='sideP';P.setAttribute('aria-label','换一个对话');const W=el('button');W.id='sideW';iconBtn(W,'bot','用哪家 AI：谁装好、登录好就用谁，也可以指定一家');const O=el('button'),X=el('button');iconBtn(O,'external-link','在 AI 应用里打开');iconBtn(X,'panel-right-close','收起来');H.append(P,W,O,X);
  const B=el('div');B.id='sideB';B.tabIndex=0;const F=el('div');F.id='sideF';const S=el('small');S.id='sideS';S.setAttribute('role','status');
  const form=el('form'),T=el('textarea');T.id='sideT';T.setAttribute('aria-label','跟这个对话接着说');const go1=el('button');iconBtn(go1,'send','发');const N=el('div'),C=el('div');N.id='sideN';C.id='sideC';const E=el('div');E.id='sideE';N.hidden=C.hidden=E.hidden=true;form.append(T,go1);F.append(N,E,S,C,form);s.append(H,B,F);document.body.append(s);
  // 收起来以后，边上留一个小把手；点它回到刚点的那个项目
  const tab=el('button');tab.id='sideO';tab.hidden=true;iconBtn(tab,'panel-right-open','展开对话');document.body.append(tab);let next='';
  const handle=()=>{tab.hidden=!s.hidden||!(next||top)};
  let sid='',list=[],items=[],mail=[],state='away',hooked=false,more=false,kept=new Map(),top='',drafts={},spot='',news=[],about='',bring=true,mine={},seq=0,atT,newT,footSig,edit=true,doing='',done={},picks=[],born='',note=''; // 没发的字各归各的对话，不会发错地方
  // 宽度自己拉：拉左边缘，记在这台设备；拉到太窄松手就收起来，双击边缘回默认
  const MIN=300,SHUT=220,auto=()=>Math.round(Math.min(480,innerWidth*.42)),most=()=>Math.round(innerWidth*.7);
  let mineW=+localStorage.sideW||0;
  const wide=()=>innerWidth<900?innerWidth:Math.max(Math.min(MIN,most()),Math.min(mineW||auto(),most()));
  const me={w:()=>s.hidden||innerWidth<900?0:wide()};
  const lay=()=>{document.documentElement.style.setProperty('--side',wide()+'px');document.body.classList.toggle('side',!s.hidden);resize()};
  const keep=()=>{if(sid)drafts[sid]=T.value;try{sessionStorage.side=JSON.stringify({top,sid,spot,mine,drafts,shut:s.hidden})}catch{}};
  function groups(){const out=[];for(const x of items){const g=out.at(-1);if(x.who==='做'&&g?.who==='做')g.all.push(x);else out.push(x.who==='做'?{who:'做',id:x.id,all:[x]}:x)}return out}
  function one(x){
    if(x.who==='你')return el('div','you',x.text);if(x.who==='AI')return rich(x.text);
    if(x.who==='问'){const d=el('div','asks');d.append(el('b','',x.text));const u=el('ul');x.pick.forEach(t=>u.append(el('li','',t)));d.append(u,el('small','',x.done?'已经答了':'它在等你选，请到 Claude 里点'));return d}
    const d=el('details'),last=x.all.at(-1).text;d.append(el('summary','',x.all.length>1?`做了 ${x.all.length} 步，最近：${last}`:last));x.all.forEach(a=>d.append(el('div','',a.text)));return d}
  function draw(end){
    const low=end||B.scrollHeight-B.scrollTop-B.clientHeight<80,next=new Map(),out=[];
    if(more){const b=el('button','','看更早的');b.onclick=()=>load(true);out.push(b)}
    for(const x of groups()){const sig=x.who+(x.all?x.all.length:x.text.length)+(x.done?1:0),was=kept.get(x.id);let e=was?.sig===sig?was.e:one(x);if(was&&was.e!==e&&was.e.open)e.open=true;next.set(x.id,{sig,e});out.push(e)}
    kept=next;
    for(const w of mail){const d=el('div','you wait',w.text),lost=w.sent&&Date.now()-w.sent>30000;d.append(el('br'),el('small','',!w.sent?state==='busy'?'等它这步做完就送到':'它没在听，几秒后软件自己接着跑':lost?'可能没送到':'正在送'));
      if(!w.sent||lost){const b=el('button','',lost?'拿掉':'收回');b.onclick=async()=>{const r=await post('thread-drop',{id:w.id});if(r.bad)say(r.bad);else{if(!T.value.trim()&&w.text!=='照我在图上改的做')T.value=w.text;me.fresh()}};d.append(b)}
      out.push(d)}
    if(!out.length)out.push(el('small','','这个对话里还没有内容'));
    // 没变的不拆下来重装，免得选中的字、展开的步骤丢了
    out.forEach((e,i)=>{if(B.children[i]!==e)B.insertBefore(e,B.children[i]??null)});while(B.children.length>out.length)B.lastChild.remove();
    if(low)B.scrollTop=B.scrollHeight;
    const doing=items.at(-1);S.className=hooked?state:'';S.textContent=note||(state==='busy'?'正在做'+(doing?.who==='做'?'：'+doing.text:''):!hooked?'现在只能看，还没接通说话':state==='ready'?'在听，发了马上接着做':sid?'它没在听。发了软件会在后台接着这条对话做，结果照常出现在这里':'这个项目最近没有对话，开一个就会出现');
    T.disabled=go1.disabled=!hooked||!sid;T.placeholder=hooked?'接着说，跟在它自己窗口里打字一样':'还没接通';foot()}
  async function load(old){if(!sid){hooked=true;return draw(true)}const id=sid,h=B.scrollHeight,r=await fetch('thread?sid='+encodeURIComponent(id)+(old?'&more':'')).then(r=>r.json()).catch(()=>({bad:'软件没连上'}));if(id!==sid)return;
    if(r.bad){items=[];mail=[];more=false;state='away';draw(true);return say(r.bad)}
    ({items,mail,more,state,hooked}=r);if(r.can!==undefined)hooked=r.can;draw(!old);if(old)B.scrollTop=B.scrollHeight-h}
  function open(id){if(id!==sid){if(sid)drafts[sid]=T.value;sid=id;T.value=drafts[id]||'';items=[];mail=[];kept=new Map();B.replaceChildren()}P.value=id;
    const h=hostOf(id);O.hidden=!id||!(h==='claude'||h==='codebuddy');O.dataset.tip=h==='claude'?'在 Claude 里打开':'在 WorkBuddy 里打开';O.setAttribute('aria-label',O.dataset.tip);load();keep()}
  /** 跟着图走：点着哪条，就换到它那张图的对话；同一张图里换一条，对话不动，只换「说的是」 */
  async function go(id,open1){const n=++seq,r=await fetch('threads?node='+encodeURIComponent(id)).then(r=>r.json()).catch(()=>undefined);if(n!==seq)return false;if(r===undefined)return null; // 取不到（服务没连上）和「这个项目没有对话」不是一回事：返回 null，调用方别说没有对话
   
    if(!r){if(!s.hidden&&id!=='root'){if(id!==spot)edit=true;spot=id;footSig='';foot()}else{spot='';foot()}return false} // 大类：没有自己的对话，右栏不换，但能改这条
    if(!r.list.length&&s.hidden)return false;if(s.hidden&&!open1)return false;
    const moved=r.anchor!==top,has=x=>!!x&&(x===born||r.list.some(t=>t.id===x));list=r.list;top=r.anchor;about=r.about;news=r.news;if(id!==spot){bring=true;edit=true}spot=id;
    const want=id.includes('/对话/')?r.want:has(mine[top])?mine[top]:!moved&&has(sid)?sid:r.want;
    P.replaceChildren(...list.map(t=>{const o=el('option','',t.title+(t.ai?' · '+t.ai:''));o.value=t.id;return o}),...(born&&!list.some(t=>t.id===born)?[opt(born,'新对话（正在开）')]:[]),opt(NEW,'新开一个对话'));const was=s.hidden;s.hidden=false;handle();if(was)lay();
    if(want){if(want!==sid||was)open(want)}else{open('');P.replaceChildren(el('option','',r.name),opt(NEW,'新开一个对话'))}foot();keep();return !!want}
  /** 输入框上面两条：图上改了还没交的、这句话说的是哪条 */
  function foot(){const key=at();if(editing()){T.disabled=go1.disabled=doing===key;T.placeholder=picks.length>1?'说这几条怎么一起改，AI 会先看懂它们各自的整条思路':"说怎么改这条，AI 会先看懂它所在的整条思路"}else{T.disabled=go1.disabled=!hooked||!sid;T.placeholder=hooked?'接着说，跟在 Claude 里打字一样':'还没接通'}
    const sig=JSON.stringify([news,spot,top,sid,hooked,bring,nameOf(spot),edit,doing,picks,picks.map(nameOf)]);if(sig===footSig)return;footSig=sig; // 没变就不重画，免得正要点的按钮换掉
    N.hidden=!news.length||!hooked||!sid;if(!N.hidden){const d=el('details'),u=el('ul');d.open=N.firstChild?.open??news.length<3;d.append(el('summary','',`你在图上改了 ${news.length} 处，还没告诉它`));news.forEach(t=>u.append(el('li','',t)));d.append(u);const b=el('button','','交给它去做');b.onclick=()=>send(true);N.replaceChildren(d,b)}
    const n=picks.length,t=n>1?picks.slice(0,3).map(id=>'「'+nameOf(id).slice(0,14)+'」').join('')+(n>3?` 等 ${n} 条`:''):spot&&!spot.includes('/对话/')&&!(spot===top&&sid)?'「'+nameOf(spot)+'」':'',ed=editing();C.hidden=!t;C.classList.toggle('edit',ed);
    if(t){const sw=el('button','',ed?'跟对话说':n>1?'一起改':'改这条');sw.title=ed?'不改图，跟这个项目的 Claude 对话说':'让 AI 看懂这条所在的整条思路，直接改这一块';sw.onclick=()=>{edit=!edit;footSig='';foot();T.focus()};
      if(ed)C.replaceChildren(el('span','',(n>1?'一起改':'改')+t),sw);else{const b=el('button','',bring?(n>1?'不带这几条':'不带这条'):'带上');b.onclick=()=>{bring=!bring;foot()};C.replaceChildren(el('span','',(bring?'说的是':'没带')+t),b,sw)}}
    const r=done[key];E.hidden=!ed||!(doing===key||r);if(!E.hidden){const d=el('div');if(doing===key)d.append('正在看整条思路，改'+t+'…');else{d.append(r.bad||r.reply);if(r.sum)d.append(el('small','',r.sum+(r.ai?' · '+r.ai:'')));if(r.miss?.length)d.append(el('small','','有 '+r.miss.length+' 处没改成：'+r.miss[0]))}
      E.replaceChildren(d);if(r?.batch&&doing!==key){const b=el('button','','撤回');b.onclick=async()=>{const x=await post('undo-ai',{batch:r.batch});if(!x.n)say('已经撤过了');delete done[key];footSig='';foot()};E.append(b)}}
}
  const editing=()=>edit&&(picks.length>1||!!spot&&!spot.includes('/对话/')&&!(spot===top&&sid));
  /** 说的是哪几条：多选时是选中的全部，否则是点着的那条 */
  const at=()=>picks.length>1?picks.join(','):spot,which=()=>picks.length>1?{nodes:picks}:{node:spot};
  /** 改这条：AI 看懂整条线，只改这一块，图上立刻变，能撤回 */
  async function change(){const v=T.value.trim(),k=at();if(!v||doing)return;doing=k;footSig='';foot();
    const r=await post('node-edit',{...which(),text:v}).catch(()=>({bad:'软件没连上'}));doing='';done[k]=r;if(!r.bad&&k===at())T.value='';footSig='';foot();if(r.bad)say(r.bad)}
  async function send(hand){if(!hand&&editing())return change();const v=T.value.trim();if(!v&&!hand||go1.disabled)return;go1.disabled=true;const to=sid;
    const r=await post('thread-say',{sid:to,text:v,...(bring&&!C.hidden?which():{node:''}),hand:hand?top:''}).catch(()=>({bad:'没发出去，软件没连上'}));go1.disabled=false;if(r.bad)return say(r.bad);
    drafts[to]='';if(to===sid)T.value='';keep();me.fresh();B.scrollTop=B.scrollHeight}
  /** 新开一个对话：软件在项目文件夹里开，先读交接；输入框里有字就当第一句，点着的条目一起带上 */
  async function fresh(){const v=T.value.trim(),r=await post('thread-new',{node:spot||top,...(picks.length>1?{nodes:picks}:{}),text:v}).catch(()=>({bad:'软件没连上'}));if(r.bad)return say(r.bad);
    born=r.sid;mine[top]=r.sid;if(sid)drafts[sid]='';T.value='';if(![...P.options].some(o=>o.value===r.sid))P.insertBefore(opt(r.sid,'新对话（正在开）'),P.firstChild);edit=false;open(r.sid);footSig='';foot();say('新开了一个对话，它先读交接文档');setTimeout(()=>me.fresh(),8000)}
  const openIn=async()=>{const r=await post('thread-open',{sid}).catch(()=>({bad:'软件没连上'}));if(r.bad)say(r.bad);else if(r.done)say(r.done)};
  me.has=id=>/^d:[^/:]+\/[^/:]+(\/对话\/[^/]+)?$/.test(id)||/^d:(c\d+~)?loose\/对话\//.test(id);
  // 点项目、点对话会自己打开右栏；点图里的别的条目只跟着换，不突然弹出来
  me.pick=id=>{next=id;if(me.has(id)&&localStorage.side!=='0')go(id,true);else handle()};
  me.at=id=>{next=id;clearTimeout(atT);if(!s.hidden)atT=setTimeout(()=>go(id),120)};
  me.show=(id,type)=>{localStorage.side='1';clearTimeout(atT);go(id,true).then(ok=>{if(ok===null)say('没连上想到的服务，稍等几秒');else if(!ok)say('这个项目最近没有对话');else if(type)T.focus()})};
  me.openFor=id=>{if(s.hidden){s.hidden=false;handle();lay()}spot=id;footSig='';foot()};
  me.busy=d=>{if(d.busy&&(d.node===at()||d.node===spot)){doing=d.node;footSig='';foot()}else if(!d.busy&&doing===d.node){doing='';footSig='';foot()}};
  me.result=(id,r)=>{done[id]=r;doing='';footSig='';foot()};
  me.fresh=()=>{clearTimeout(newT);if(!s.hidden&&spot)newT=setTimeout(()=>go(spot),400)};
  me.on=d=>{if(s.hidden||d.sid!==sid)return;const at=new Map(items.map((x,i)=>[x.id,i]));for(const x of d.items)at.has(x.id)?items[at.get(x.id)]=x:items.push(x);mail=d.mail;state=d.state;draw()};
  me.bad=d=>{if(d.sid===sid)say(d.bad)};
  /** 换了家接着做：右栏跳到接手的新对话，并把换家的话亮几秒 */
  me.switch=d=>{if(d.sid!==sid)return;mine[top]=d.to;if(![...P.options].some(o=>o.value===d.to))P.insertBefore(opt(d.to,'接手的对话'),P.firstChild);note=d.note;open(d.to);draw();setTimeout(()=>{note='';foot()},6000)};
  me.pickAi=()=>{const b=W.getBoundingClientRect();askAi(b.left,b.top,b.bottom)};
  /** 图上多选了几条：右栏显示全部，说的、改的都是这几条 */
  me.many=ids=>{const v=ids&&ids.length>1?ids:[];if(v.join()===picks.join())return;picks=v;bring=true;if(v.length)edit=true;footSig='';foot()};
  me.again=()=>{if(!s.hidden){load();me.fresh()}}; // 断线重连后补上漏的
  X.onclick=()=>{localStorage.side='0';s.hidden=true;next=spot;keep();lay();handle();focusMap()};
  const R=el('div');R.id='sideR';R.title='拉动改宽度，拉到很窄就收起来；双击回默认';s.append(R);let pull=null;
  R.onpointerdown=e=>{if(e.button)return;e.preventDefault();R.setPointerCapture(e.pointerId);pull={id:e.pointerId,w:wide()};R.classList.add('on');document.body.style.cursor='col-resize'};
  R.onpointermove=e=>{if(!pull||e.pointerId!==pull.id)return;const w=innerWidth-e.clientX,gone=w<SHUT;s.classList.toggle('gone',gone);mineW=Math.max(MIN,Math.min(w,most()));lay()};
  const letGo=e=>{if(!pull||e.pointerId!==pull.id)return;const was=pull.w,gone=s.classList.contains('gone');pull=null;R.classList.remove('on','gone');s.classList.remove('gone');document.body.style.cursor='';
    if(gone){mineW=was;try{localStorage.sideW=was}catch{}X.onclick();return}try{localStorage.sideW=mineW}catch{}lay()};
  R.onpointerup=R.onpointercancel=letGo;
  R.ondblclick=()=>{mineW=0;localStorage.removeItem('sideW');lay()};
  tab.onclick=()=>me.show(next||spot||top);
  O.onclick=()=>sid&&openIn();
  W.onclick=()=>me.pickAi();
  P.onchange=()=>{if(P.value===NEW){P.value=sid;return fresh()}if(!sid)return;mine[top]=P.value;open(P.value)};T.oninput=keep;
  form.onsubmit=e=>{e.preventDefault();send(false)};
  T.onkeydown=e=>{if(e.isComposing||e.keyCode===229)return;if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();form.requestSubmit()}};
  addEventListener('resize',()=>{if(!s.hidden)lay()});
  // 软件自己换新后，停在原来那段，没发的字还在
  try{const w=JSON.parse(sessionStorage.side||'null');if(w){drafts=w.drafts||{};mine=w.mine||{};if(w.top&&w.sid)mine[w.top]??=w.sid;if(!w.shut&&w.top)go(w.spot||w.top,true);else if(w.top){top=w.top;sid=w.sid||'';T.value=drafts[sid]||'';handle()}}}catch{}
  return me}
