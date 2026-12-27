// 排齐（arrange）、拖接（压着哪条松手就接哪条）见 HANDOFF 任务 R。
// 自由布局：拖到哪就放哪。只管「画在哪」，归属和先后不变；没摆过的照样自动排，摆过的记着离上级多远，上级搬家时跟着走。
// 一张图用整齐还是自由、看到哪里、展开了哪些，记在这台设备；位置存在软件的库里。
import later from './later.js';
import { ZMAX, FILL } from './lens.js';
const GAP=12,SEP=12/* 有下级的一组上下各多空一半，分类之间看得出 */,ARM=64,TXT=320,LESS=.02,MOST=ZMAX,WAIT=60; // WAIT：压在另一条上多久才亮起来（只防划过时一闪；松手时压着哪条就接哪条，不用等）
export default function(S){
  const{g,C}=S,spots=new Map(Object.entries(S.spots)),live=new Map,boxes=new Map;
  let st={maps:{},open:{}};try{st={...st,...JSON.parse(localStorage.free||'{}')}}catch{}
  let on=false,v={x:0,y:0,z:1},anim=null,bt=0,over=null;
  const me=()=>st.maps[S.home.id],write=()=>{clearTimeout(bt);bt=0;if(on&&me())me().v={...v};try{localStorage.free=JSON.stringify(st)}catch{}},keep=()=>{bt||=setTimeout(write,300)};
  /* 位置：[上级, 离上级多远 x, y, 原来那一格多高]。换了上级，旧位置就不算数 */
  const at=n=>{for(const s of[live.get(n.id),spots.get(n.id)])if(s&&n.p&&s[0]===n.p.id)return s};
  const open=(n,d=deep(n))=>n===S.home||n.c.length>0&&!!(st.open[n.id]??(S.done?.(n)?0:d<me().d?1:0)); // 文档来的「已完成」默认收着
  const deep=n=>{let d=0;for(;n&&n!==S.home;n=n.p)d++;return d};
  // 第一次打开：展开到大约四十条为止，再往里的点开看
  const first=()=>{let l=[S.home],all=1,d=0;for(;;){l=l.flatMap(n=>n.c);if(!l.length||d&&all+l.length>40)return Math.max(1,d);all+=l.length;d++}};
  function lay(){boxes.clear();
    const size=(n,d)=>{const fs=d?d===1?16:14:18,dot=S.pre(n),pw=S.post(n),wd=S.wid.get(n),ls=S.lines(n,fs,wd?wd-20-dot-pw:TXT-pw,9);if(n.fk!==n.lk){g.font='600 '+fs+'px '+S.FF;n.fw=Math.max(24,...ls.map(l=>g.measureText(l).width));n.fk=n.lk}
      const b={n,d,fs,ls,dot,w:wd||n.fw+20+dot+pw,h:ls.length*fs*1.3+12,x:0,y:0,dir:1,up:null,open:open(n,d)};boxes.set(n,b);b.kids=b.open?n.c.map(k=>size(k,d+1)):[];
      b.stack=b.kids.reduce((a,k)=>a+(k.slot=at(k.n)?.[3]??k.sub+(k.kids.length?SEP:0))+GAP,-GAP);b.sub=Math.max(b.h,b.stack);return b};
    (function put(b){let y=b.y-b.stack/2;for(const k of b.kids){const s=at(k.n);k.up=b;if(s){k.x=b.x+s[1];k.y=b.y+s[2]}else{k.x=b.dir>0?b.x+b.w+ARM:b.x-ARM-k.w;k.y=y+k.slot/2}
      y+=k.slot+GAP;const m=k.x+k.w/2;k.dir=m<b.x?-1:m>b.x+b.w?1:b.dir;put(k)}})(size(S.home,0))}
  const held=n=>live.size>0&&!!S.drag?.ns?.some(m=>S.under(n,m));
  function join(a,b){S.setDim(b.n);const ox=(b.n.ox||0)/v.z,oy=(b.n.oy||0)/v.z,px=(a.n.ox||0)/v.z,py=(a.n.oy||0)/v.z,ax=a.x+px,ay=a.y+py,bx=b.x+ox,by=b.y+oy,lead=live.has(b.n.id),c=lead||b.n.pend?C.ai:C.ink,w=Math.max(lead?2.4:1.8,.7/v.z),far=Math.abs(by-ay),flat=far<(a.h+b.h)/2,side=d=>d>0&&flat||d>=24&&(d*3>far||!at(b.n));
    g.setLineDash(b.n.pend?[4,4]:[]);const r=bx-ax-a.w,l=ax-bx-b.w;if(side(r))S.wire(ax+a.w,ay,bx,by,c,w);else if(side(l))S.wire(ax,ay,bx+b.w,by,c,w);else{const s=by>ay?1:-1;S.wire(ax+a.w/2,ay+s*a.h/2,bx+b.w/2,by-s*b.h/2,c,w,true)}g.setLineDash([])}
  function paint(){lay();const hits=[],{W,H}=S,z=v.z;g.fillStyle=C.paper;g.fillRect(0,0,W,H);g.save();g.scale(z,z);g.translate(-v.x,-v.y);
    const all=[...boxes.values()],hand=all.filter(b=>held(b.n)),rest=hand.length?all.filter(b=>!held(b.n)):all;
    for(const l of[rest,hand]){for(const b of l)if(b.up)join(b.up,b);
      for(const b of l){const n=b.n,x=b.x+(n.ox||0)/z,y=b.y+(n.oy||0)/z,sx=(x-v.x)*z,sy=(y-b.h/2-v.y)*z;if(sx+b.w*z<-90||sx>W+90||sy+b.h*z<0||sy>H)continue;
        const lead=live.has(n.id);S.nodeBox(n,x,y,b.w,b.h,b.ls,b.fs,{dot:b.dot,has:n.c.length>0,lead,into:lead||n===over,z});hits.push([sx,sy,b.w*z,b.h*z,n,0,0,0,0]);
        hits.push(...S.badgeHits(n,(x-v.x)*z,(y-v.y)*z,b.w*z,z));
        if(n.c.length&&!b.open){const s=n.n+' 条',w=S.chipW(s),cx=b.dir<0?x-w-6:x+b.w+6+S.knobW(n)/z;S.chip(s,cx,y,w);hits.push([(cx-v.x)*z-4,(y-v.y)*z-16,w*z+8,32,n,1])}}}
    g.restore();S.hits=hits}
  const edges=()=>{let a=1e9,b=1e9,c=-1e9,d=-1e9;for(const q of boxes.values()){a=Math.min(a,q.x);b=Math.min(b,q.y-q.h/2);c=Math.max(c,q.x+q.w+(q.open||!q.n.c.length?0:60));d=Math.max(d,q.y+q.h/2)}return[a,b,c,d]};
  // 不让整张图跑丢：屏幕中间总落在图的范围里
  function bound(){if(!boxes.size)lay();const[a,b,c,d]=edges(),mx=S.W/2/v.z,my=S.H/2/v.z;v.x=Math.max(a,Math.min(c,v.x+mx))-mx;v.y=Math.max(b,Math.min(d,v.y+my))-my;keep()}
  function go(to,snap){if(snap||S.still()){anim=null;Object.assign(v,to)}else anim={a:{...v},b:to,t:performance.now()};keep();S.ask()}
  const mid=(x,y,z)=>({x:x-S.W/2/z,y:y-(S.TOP+S.H)/2/z,z});
  function fit(snap){lay();const[a,b,c,d]=edges(),w=S.W-60,h=S.H-S.TOP-30,z=Math.min(1,w/(c-a),h/(d-b));if(z>=.08)return go(mid((a+c)/2,(b+d)/2,z),snap);
    const q=boxes.get(S.home),n=mid(0,q.y,.6);n.x=Math.max(a-20/.6,q.x+q.w-w*.5/.6);go(n,snap)} // 太大了放不下：先看主题附近，字要看得清
  function show(n,snap,always){reveal(n);lay();const b=boxes.get(n);if(!b)return;if(always)return go(mid(b.x+b.w/2,b.y,Math.max(.8,v.z)),snap);
    // 看得见就不动；露不全的，只挪刚好够的距离
    const x=(b.x-v.x)*v.z,y=(b.y-v.y)*v.z,h=b.h*v.z/2,r=x+Math.min(b.w*v.z,S.W*.6)+34,dx=x<8?x-24:r>S.W?r-S.W+12:0,dy=y-h<S.TOP-6?y-h-S.TOP-10:y+h>S.H-12?y+h-S.H+40:0;if(dx||dy)go({x:v.x+dx/v.z,y:v.y+dy/v.z,z:v.z},snap)}
  const bare=n=>{let hit=false;if(on)for(;n&&n!==S.home;n=n.p)if(n.c.length&&!open(n)||st.open[n.id]===0){st.open[n.id]=1;hit=true}if(hit)keep();return hit},reveal=n=>bare(n.p);
  let slid=[0,0]; // 上次为了让手上那条留在原处，画面挪了多少；撤销时挪回来
  function hold(n){const b=S.boxOf(n),{x,y}=v;lay();const q=boxes.get(n);if(b&&q){v.x=q.x-(b[0]-(n.ox||0))/v.z;v.y=q.y-(b[1]+b[3]/2-(n.oy||0))/v.z;keep()}slid=[v.x-x,v.y-y]}
  // 拉宽度：往左长的那条右边不动，其余左边不动；手上这条在屏幕上不挪。返回画面挪了多少
  const left=n=>{const b=boxes.get(n);return on&&!!b?.up&&b.dir<0&&!at(n)};
  function still1(n,l,f){anim=null;lay();const b=boxes.get(n),x=b.x+(l?b.w:0),y=b.y;f();lay();const q=boxes.get(n),d=[q.x+(l?q.w:0)-x,q.y-y];v.x+=d[0];v.y+=d[1];keep();S.ask();return d}
  function fold(n){if(n===S.home||!n.c.length||!S.alive(n))return;S.pick(n);S.flow(()=>{const was=open(n);if(was)S.leave(n,n,n);st.open[n.id]=was?0:1;hold(n);keep()})}
  // 展开到第 N 层：沿用 st.open 这一套状态，不另存一份；0 为全部展开
  function expandTo(target,level){const root0=target||S.home;let visited=0;
    (function w(x,d){if(!x.c.length||visited++>20000)return;if(level>0&&d>=level){st.open[x.id]=0;return}st.open[x.id]=1;for(const k of x.c)w(k,d+1)})(root0,0);keep();S.ask()}
  function fitMany(ns){lay();let a=1e9,b=1e9,c=-1e9,d=-1e9;
    for(const n of ns){const q=boxes.get(n);if(!q)continue;a=Math.min(a,q.x);b=Math.min(b,q.y-q.h/2);c=Math.max(c,q.x+q.w);d=Math.max(d,q.y+q.h/2)}
    if(a>c)return;const z=Math.min(1,(S.W-60)/(c-a),(S.H-S.TOP-30)/(d-b));go(mid((a+c)/2,(b+d)/2,Math.max(LESS,Math.min(MOST,z))))}
  // 放大看这里（适合选中，第 61 节）：选中的这一条连同画着的下级铺满屏幕（留白约 10%），只受总上限限制，不被 100% 卡住
  function zoomTo(ns){lay();let a=1e9,b=1e9,c=-1e9,d=-1e9;
    const eat=q=>{a=Math.min(a,q.x);b=Math.min(b,q.y-q.h/2);c=Math.max(c,q.x+q.w);d=Math.max(d,q.y+q.h/2);for(const k of q.kids)eat(k)};
    for(const n of ns){const q=boxes.get(n);if(q)eat(q)}
    if(a>c)return;if(ns.length===1){a-=9;b-=9;c+=9;d+=9} // 只选一条时四周的圆钮也算进去
    const w=Math.max(1,c-a),h=Math.max(1,d-b),z=Math.max(LESS,Math.min(MOST,S.W*FILL/w,(S.H-S.TOP)*FILL/h));go(mid((a+c)/2,(b+d)/2,z))}
  /* 存：断了就攒着，连上再交 */
  const post=later('place',S.me,()=>S.say('位置没存上，连上后自动再存'));
  let sv=0;const take=set=>{sv++;for(const[id,s]of Object.entries(set))s?spots.set(id,s):spots.delete(id)},set=x=>{take(x);post.send(x);S.ask()};
  const change=x=>{const was=Object.fromEntries(Object.keys(x).map(id=>[id,spots.get(id)??null])),undo=()=>set(was),redo=()=>set(x);S.hist.push(undo);S.onPlace?.(undo,redo);set(x)};
  const under=n=>{const r={};(function w(n){if(spots.has(n.id)&&n!==S.home)r[n.id]=null;n.c.forEach(w)})(n);return r};
  /* 排齐（手动一次）：把这几枝里手拖过的位置整理掉，兄弟回到自动排好的间距；画面不动，可撤销。返回整理了几条 */
  function arrange(ns){const x={};for(const n of ns)Object.assign(x,under(n));const k=Object.keys(x).length;if(!k)return 0;const t=ns[0]===S.home?ns[0]:ns[0].p||ns[0];S.flow(()=>{change(x);if(on)hold(t)});return k}
  function reset(n){const x=n===S.home?under(n):{[n.id]:null};S.flow(()=>{change(x);if(on)hold(n===S.home?n:n.p)});if(on&&n===S.home)fit()}
  /* 拖：抓哪条动哪条，里面的跟着，别的都不动 */
  const spotOf=(x,y)=>[x/v.z+v.x,y/v.z+v.y];
  function grab(D){anim=null;lay();D.free=true;D.ns=D.ns.filter(n=>boxes.get(n)?.up);D.from=D.ns.map(n=>[n,n.p]);D.w0=spotOf(D.x,D.y);D.was=D.ns.map(n=>{const b=boxes.get(n);return[b.x-b.up.x,b.y-b.up.y,b.slot]})}
  function move(D){const[x,y]=spotOf(D.mx,D.my);D.ns.forEach((n,i)=>live.set(n.id,[n.p.id,D.was[i][0]+x-D.w0[0],D.was[i][1]+y-D.w0[1],D.was[i][2]]));
    let c=null;for(const b of boxes.values())if(!held(b.n)&&x>=b.x&&x<=b.x+b.w&&Math.abs(y-b.y)<=b.h/2&&D.ns.some(n=>n.p!==b.n))c=b.n;if(c!==D.cand){D.cand=c;D.candT=performance.now();over=null}if(c&&!over){if(performance.now()-D.candT>WAIT)over=c;if(over||!document.hidden)S.ask()}}
  function drop(D,ok){const to=over||D.cand;over=null;if(!D.ns.length)return;if(!ok)return S.flow(()=>live.clear(),1);
    if(to){const q=D.ns[0].p;S.put(D.ns,to);live.clear();S.ask();S.told(D.ns,q,S.hist.at(-1));return}
    const x=Object.fromEntries(D.ns.map(n=>[n.id,live.get(n.id).map((a,i)=>i?Math.round(a*10)/10:a)]));live.clear();change(x);if(!S.many.size)S.pick(D.ns[0])}
  function tick(){if(anim){const f=Math.min(1,(performance.now()-anim.t)/320),e=1-(1-f)**3,{a,b}=anim,z=a.z*(b.z/a.z)**e,k=a.z===b.z?e:(1/a.z-1/z)/(1/a.z-1/b.z);v.z=z;v.x=a.x+(b.x-a.x)*k;v.y=a.y+(b.y-a.y)*k;if(f<1)S.ask();else{anim=null;keep()}}
    const D=S.drag;if(D?.free&&D.ns.length){const e=(p,p0,lo,hi)=>p<lo&&p<p0?-1:p>hi&&p>p0?1:0/* 往边上拖才带着走 */,ex=e(D.mx,D.x,26,S.W-26),ey=e(D.my,D.y,S.TOP-16,S.H-26);if((ex||ey)&&!document.hidden){v.x+=ex*8/v.z;v.y+=ey*8/v.z;S.ask()}move(D)}}
  /* 换图、换布局 */
  function sync(from){if(from&&!(S.home.id in st.maps)&&S.under(S.home,from))st.maps[S.home.id]={d:first()};on=!!me();anim=null}
  const seen=()=>{const w=me()?.v;if(!on||!w)return false;anim=null;v={...w};lay();bound();S.ask();return true};
  function use(yes){if(yes===on)return;if(!yes)write();S.flow(()=>{if(yes){st.maps[S.home.id]=st.was?.[S.home.id]??{d:first()};on=true;seen()||fit(true)}else{(st.was??={})[S.home.id]=me();st.maps[S.home.id]=0;on=false;S.neat()}});write();if(yes)S.say('拖到哪就放哪。停在另一条上半秒，就放进它里面')}
  addEventListener('pagehide',write);
  return{get on(){return on},get slid(){return slid},slide([x,y]){v.x-=x;v.y-=y;keep()},get z(){return v.z},get lo(){return LESS},get hi(){return MOST},get view(){return v},get busy(){return post.busy},spots,boxes,paint,tick,hold,left,still1,fold,expandTo,fit,fitMany,zoomTo,open,bare,show,sync,seen,use,grab,move,drop,reset,flush:write,fin(){if(anim){v={...anim.b};anim=null}},
    get sv(){return sv},place:x=>change(x),arrange,placed:n=>n!==S.home&&!!at(n),any:()=>Object.keys(under(S.home)).length>0,goto:(n,snap)=>n===S.home?fit(snap):show(n,snap,true),
    pan(x,y){anim=null;v.x-=x/v.z;v.y-=y/v.z;bound();S.ask()},
    zoom(f,x,y){anim=null;const z=Math.max(LESS,Math.min(MOST,v.z*f));v.x+=x/v.z-x/z;v.y+=y/v.z-y/z;v.z=z;bound();S.ask()},
    got(d){if(d.by===S.me)return;S.flow(()=>{take(d.set)})}};
}
