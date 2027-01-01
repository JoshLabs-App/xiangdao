// 第三轮画布线门禁（小地图、聚焦一枝、面包屑……）：纯逻辑和静态规则。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

export async function run(): Promise<void> {
  const web = (f: string) => fs.readFileSync(path.resolve('app/web', f), 'utf8');
  { // 导出认摆过的位置（和画布同一份位置表）：没摆过的逐条不变，摆过的连同下级整枝挪到「上级的位置 + 偏移」
    const { layout } = await import('./web/export.js');
    type T = { id: string; t: string; s: string; pend: boolean; c: T[]; p: T | null };
    const mk = (id: string, c: T[] = []): T => { const n: T = { id, t: id, s: '', pend: false, c, p: null }; c.forEach(k => k.p = n); return n; };
    const tree = mk('根', [mk('甲', [mk('甲一'), mk('甲二')]), mk('乙'), mk('丙')]), meas = (x: string): number => x.length * 14, kids = (n: T) => n.c;
    const base = layout(tree, kids, meas), same = layout(tree, kids, meas, { spots: () => null });
    assert.equal(JSON.stringify(same), JSON.stringify(base), '没摆过位置：导出逐条不变');
    const jia = tree.c[0]!, off = new Map([[jia.id, [300, 170]]]);
    const L = layout(tree, kids, meas, { spots: (n: T) => off.get(n.id) ?? null });
    const at = (L2: any, id: string) => L2.boxes.find((b: any) => b.t === id), root = at(L, '根'), j = at(L, '甲'), j1 = at(L, '甲一'), b0 = at(base, '甲'), b1 = at(base, '甲一');
    // 整张图的原点按最小 y 平移过，所以比相对关系：甲 = 根的左边 + 300、根的中线 + 170；下级和甲的相对位置不变；乙、丙相对根不动
    assert(Math.abs((j.x - root.x) - 300) < 1e-6 && Math.abs((j.y + j.h / 2) - (root.y + root.h / 2) - 170) < 1e-6, '甲摆在上级的位置 + 偏移');
    assert(Math.abs((j1.x - j.x) - (b1.x - b0.x)) < 1e-6 && Math.abs((j1.y - j.y) - (b1.y - b0.y)) < 1e-6, '下级跟着整枝走，相对位置不变');
    for (const id of ['乙', '丙']) assert(Math.abs((at(L, id).y - root.y) - (at(base, id).y - at(base, '根').y)) < 1e-6 && at(L, id).x === at(base, id).x, id + ' 不动、不补位');
    const left = layout(tree, kids, meas, { spots: (n: T) => n.id === '乙' ? [-200, 0] : null });
    assert(left.wires.some((w: number[]) => w[2] < w[0]), '摆在上级左边：线从上级左边连到它右边');
  }
  { // 小地图、跳到某条、导出：位置和画布同一份（fshift / floatRoots / placedAt）
    const pg = web('index.html');
    assert(pg.includes('function fshift(n){if(!F.spots.size||n===home||!n.p)return ZERO2;') && pg.includes('const floatRoots=()=>{const o=[];if(!F.spots.size)return o;'), '没有摆过位置时小地图、跳转一点不多算');
    assert(pg.includes("{braces:braceList,spots:n=>{const sp=placedAt(n);return sp?[sp[1],sp[2]]:null}}"), '导出图片、PDF、SVG 取画布同一份位置');
    assert(pg.includes("'|'+worldW()+'|'+F.sv,view:") && pg.includes('const fr=floatRoots(),fk=new Map()') && pg.includes('else if(!(fset&&fset.has(ks[i])))w(ks[i],'), '小地图：摆过的条目画在新位置（原位不画），抽样的点照旧');
    assert(pg.includes('sf=fshift(n),y=y0+sf[1],xx=atX(n)+sf[0]'), '跳到某条、演示走到摆过位置的条目，镜头去它现在的位置');
  }
  {
    const { tally, fromMap, toMap, stride, CELL } = await import('./web/minimap.js');
    const world = { x0: 0, y0: 0, w: 1000, h: 1 }, gw = 10, gh = 10, grid = new Float32Array(gw * gh);
    tally(grid, gw, gh, world, (add: any) => { add(0, 0); add(999, .999); add(5000, 5, 0, 3); add(-9, -9); add(500, .5, 300) });
    assert.equal(grid[0], 2, '左上角两点'); assert.equal(grid[99], 4, '越界的点夹进右下角，分量照加');
    assert([5, 6, 7, 8].every(c => grid[5 * gw + c] === 1), '带宽度的点铺开几格');
    const [mx, my] = toMap(250, .25, 200, 100, world); assert.deepEqual([mx, my], [50, 25]);
    assert.deepEqual(fromMap(50, 25, 200, 100, world), [250, .25]); assert.deepEqual(fromMap(-5, 999, 200, 100, world), [0, 1], '点到框外夹进世界');
    assert.equal(stride(10, 40), 1); assert(stride(100000, 40) >= 1000, '十万条的一层只抽样'); assert(CELL >= 2);
    const m = web('minimap.js'), pg = web('index.html'), cm = web('commands.js');
    assert(!/fillText|strokeText/.test(m), '小地图不逐条画字');
    assert(cm.includes("id: 'minimap'") && cm.includes('api.toggleMini'), '小地图进命令表（更多、⌘K 可搜）');
    assert(/localStorage\.minimap/.test(m), '开关状态记住');
    assert(pg.includes('function mapGo(') && /function mapGo[\s\S]{0,400}bound\(\)/.test(pg), '镜头只在小地图点或拖时才动（mapGo）');
    assert(!/mm\??\.go|mapGo\(/.test(pg.replace(/function mapGo[\s\S]*?\n/, '').replace(/go:mapGo/, '')), '页面别处不调用 mapGo');
    assert(fs.readFileSync(path.resolve('app/update.ts'), 'utf8').includes("'minimap.js'"), 'update.ts 的 parts 含 minimap.js');
    console.log('通过：小地图（抽样网格、坐标互转、不逐条画字、进命令表、镜头只由点拖触发）');
  }
  {
    const pg = web('index.html'), cm = web('commands.js'), fr = web('free.js');
    const sf = pg.slice(pg.indexOf('function setFocus('), pg.indexOf('const toggleFocus'));
    assert(sf.length > 100 && !/goto|cam\.|anim|layout\(|fold\(|expandTo|survey\(/.test(sf), '聚焦只改透明度：不动镜头、不动布局、不收起展开');
    assert(cm.includes("id: 'focus-branch'") && cm.includes('api.toggleFocus') && cm.includes('取消聚焦'), '聚焦进命令表，再点一次取消');
    assert(/pick=n=>\{if\(!n\)return;if\(FO&&!under\(n,FO\)\)setFocus\(null\)/.test(pg), '点了淡出的节点自动退出聚焦');
    assert(pg.includes("k==='Escape'&&FO)setFocus(null)"), 'Esc 退出聚焦');
    assert(pg.includes('id="fbtn"') && pg.includes('id="view"'), '聚焦与视角各有各的顶上小钮，互不占用');
    assert(!/viewMode\s*=.*FO|FO\s*=.*viewMode/.test(pg), '聚焦与视角状态各自独立，能叠加');
    assert(fr.includes('S.setDim(b.n)') && pg.includes('setDim,wid'), '自由布局的连线也跟着淡出');
    console.log('通过：聚焦一枝（只改透明度、进命令表、Esc 与点击退出、与视角互不占用）');
  }
  {
    const pg = web('index.html'), cm = web('commands.js');
    const cr = pg.slice(pg.indexOf('function crumb()'), pg.indexOf('function paint()'));
    assert(cr.includes("e.onclick=()=>{pick(q);cvFocus()}") && !/goto|cam\.|anim|layout\(|lock\(/.test(cr), '点路径上的祖先 = 选中它，不动镜头');
    assert(cr.includes("aria-current") && pg.includes('aria-label="路径"'), '面包屑有读屏标签');
    assert(/@media\(pointer:coarse\)\{#crumb[^}]*\}[^@]*min-height:44px/.test(pg), '手机上路径触点不小于 44px');
    assert(cm.includes("id: 'collapse-here'") && cm.includes('api.expandTo(v.level, null)') && cm.includes('[4, \'\'], [5, \'\']'), '收起到这一层、展开到第 4、5 层进命令表，仍是手动命令');
    console.log('通过：层级与路径（面包屑只选中不动镜头、手机 44px、收起到这一层、展开到第 N 层）');
  }
  {
    const pg = web('index.html');
    assert(pg.includes('n.t.length*fs*1.22<=LONG()-60-pre(n)-badgeW(n))return 1') && /if\(!n\.tw&&\(mine\[d\]==null\|\|n\.tg\)&&\(!n\.s\|\|n\.s==='no'\)/.test(pg), 'tall 快路条件完整（没量过、没拉宽、没状态点、肯定一行放得下）');
    assert(pg.includes('tk!==tieK') && pg.includes('sver++') && pg.includes('pinsVer++'), 'survey 只在结构或收紧记号变了才重走 tie');
    assert(pg.includes('趁空闲把没量过的字宽补上'), '空闲补量字宽');
    console.log('通过：性能优化（快路条件、tie 缓存键、空闲补量）');
  }
  {
    const pg = web('index.html'), wd = web('width.js'), mr = web('mirror.js');
    assert(wd.includes('e>-Math.min(16,w*.3)'), '手机上拉宽的边缘区最多占宽度三成，小节点中间留给长按和拖动');
    assert(/coarse\(\)\)\{let best=null/.test(pg) && pg.includes('44-r[2]'), '手机上点小节点按不小于 44px 的触点就近认');
    assert(/@media\(pointer:coarse\)\{#ask #in\{height:44px\}#ask \.row\{min-height:44px\}\}/.test(pg) && /@media\(pointer:coarse\)\{#side button,#side select\{min-height:44px\}/.test(mr), '手机上查找框、右栏的触点不小于 44px');
    assert(pg.includes(':root{--touch:44px;') && pg.includes('#menu.bar button.mi{width:var(--touch);min-width:var(--touch);height:var(--touch);min-height:var(--touch);flex:none}'), '手机节点工具栏按钮不小于 44×44（令牌 --touch，flex:none 防被挤窄；实测曾是 43×44）');
    assert(/const tickStep=on=>\{if\(coarse\(\)\)return 1;/.test(pg) && pg.includes("matchMedia('(prefers-reduced-motion:reduce)').matches)tickA=want") && pg.includes('tk=tickStep(act>=0)') && pg.includes("e.pointerType!=='touch'&&e.clientY<TOP+24"), '拉列宽的小把手：手机一直画；桌面只在鼠标移到顶部一条、碰到列边或正在拉时淡入，移开淡出，减少动态效果时直接显隐');
    { // 点击手势（第 76 节，2027-01-01 对齐 SimpleMind）：双击 = 改字、单击只选中；画布和大纲同一套
      const ol = web('outline.js'), cmd = web('commands.js');
      assert(pg.includes('const DBL=320;let tap=null;') && pg.includes('function tapNode(n,x,y)') && pg.includes('tapNode(n,e.clientX,e.clientY)'), '画布单击走 tapNode：单击只选中，双击改字');
      assert(pg.includes('if(near){tap={n,t,x,y,dbl:true};return edit(n)}') && pg.includes('if(near&&tap.dbl){tap=null;return}'), '双击 = 改字；双击后紧跟的第三下不算');
      assert(!pg.includes('foldT=setTimeout') && !pg.includes('tapNode(n,again'), '慢点改字（已选中再点、等过双击间隔才改字）已去掉');
      assert(pg.includes('if(r&&!r[5]){if(editing!==r[4])edit(r[4]);return}') && pg.includes("if(!r&&sel&&sel!==root&&alive(sel)&&!readonly(sel)&&!sel.ghost&&!sel.pend){none=false;grow('child')}"), '浏览器双击事件兜底改字；双击空白给选中条加子级（图根除外）');
      assert(pg.includes("end(true,v.key==='Tab'?'child':'next')"), '改字时回车 = 确认并加同级接着改，Tab = 加子级接着改');
      assert(ol.includes('const DBL = 320;') && ol.includes('if (near) { tap = { n, t, dbl: true }; if (!n.ghost) S.edit(n); return; }') && !ol.includes('editT = setTimeout') && !/dblclick[^\n]*S\.edit\(n\)/.test(ol), '大纲同一套：双击改字，单击只选中');
      assert(cmd.includes("['双击一条', '改字（也可 F2、右键）']") && cmd.includes("['双击空白', '给选中条加一条子级']"), '快捷键一览写了对齐后的点击手势');
    }
    { // 拖到任意位置（第 77 节）：整齐布局也认 spot 表，摆过的整枝刚性挪走、原来那格留着；没摆过的一点不变
      const fr = web('free.js'), cmd = web('commands.js');
      assert(pg.includes('const floaters=n=>{if(!F.spots.size)return NOF;') && pg.includes('const placedAt=n=>n!==home&&n.p&&F.spots.get(n.id)?.[0]===n.p.id?F.spots.get(n.id):null;'), '没有摆过的位置时一点不多做（空表直接返回）；位置只认记着的上级还是现在的上级');
      assert(pg.includes('x0=18-(cam.x-slide)/Z+rx+fxs;') && pg.includes('[x+bw,cy,rx,x,bw,bh],nx))shown++;') && pg.includes('fxs=x+sp[1]-x0c;flo++;const ok=visit(k,ky+(cy+sp[2]-(ky+kh/2)),kh,d+1,[x+bw,cy,rx,x,bw,bh],nx);'), '摆过的孩子：按「上级画出来的位置 + 偏移」画，整枝一起挪，原来那一格照留');
      assert(pg.includes('if(fset&&fset.has(n.c[i])&&placedAt(n.c[i]))continue;'), '主循环跳过摆过的孩子，由单独那一段画（不管原来那格在不在画面里）');
      assert(pg.includes('if(from[3]===undefined||x-from[0]>=-2)wire(from[0],from[1],x,cy,wc,ww);else if(gl>6)wire(from[3],from[1],x+bw,cy,wc,ww);'), '摆在上级左边：线从上级左边连到它右边；没摆过的连线不变');
      assert(pg.includes('const DWELL=320,WAITD=60;') && pg.includes('function candStep(D)') && pg.includes('function freePlace(D)') && !pg.includes('function unpreview(D)') && !pg.includes('function haunt(D)'), '拖动：途中不预览重排（别的一条不动、画面不动）、压在另一条上立刻亮、不在落点上就是放在这里');
      assert(pg.includes('const to=D.into||D.cand;') && pg.includes('else if(ok&&D.slot&&alive(D.slot.p)') && pg.includes("say('不能拖进它自己的下级里')") && pg.includes('if(!g&&ns.some(n=>under(p,n)))say('), '拖接：松手时压着哪条就接到哪条（不用等变蓝）；停够了的排位线松手才挪；拖进自己的下级要拒绝并说明');
      assert(pg.includes('if(drag.slot){const t=drag.slot,'), '排位只画一条静线，不改别的');
      assert(pg.includes('x>X(d)+wide(d)*Zc()||x<X(d)-30||d>base+1&&'), '换先后的落点只在孩子那一列的范围里算，范围外是放在这里');
      assert(pg.includes('else if(ok&&D.on&&D.b0&&freePlace(D)){}') && pg.includes('ok&&to&&alive(to)&&D.ns.every(n=>!under(to,n)&&n.p!==to)'), '松手：变蓝的是换上级，没有落点是放在这里，Esc 取消不留位置');
      assert(pg.includes('const b0=D.b0?.[j],at=b0?[b0[0]+D.mx-D.x,b0[1]+b0[3]/2+D.my-D.y]'), '多选一起拖：相对位置不变');
      assert(pg.includes('const locU=[],locR=[],liveTop=') && pg.includes('if(e.top!==null&&await liveTop()===e.top){locU.pop();e.undo();') && pg.includes('const e=locR.at(-1);if(e&&e.top!==null&&await liveTop()===e.top){locR.pop();e.redo();'), '摆位置不进服务端日志：⌘Z / ⌘⇧Z 自己记一份，最新一批改动还是摆的时候那一批才先撤它');
      assert(pg.includes('F=(await import(\'./free.js\')).default({onPlace,'), '摆位置的撤销重做接到自由布局的 change');
      assert(fr.includes('S.onPlace?.(undo,redo)') && fr.includes('placed:n=>n!==S.home&&!!at(n)') && fr.includes('place:x=>change(x)') && fr.includes('get sv(){return sv}') && fr.includes('if(on)hold(n===S.home?n:n.p)'), '自由布局：位置版本号、对外摆位置、还原不再只限自由布局');
      assert(!cmd.includes('v.F.on && v.F.placed') && !cmd.includes('v.F.on && v.F.any'), '位置还原、位置全部还原在整齐布局里也能用');
    }
    console.log('通过：手机与触控（边缘区、小节点触点、查找与右栏 44px）');
  }
  {
    const pg = web('index.html');
    assert(pg.includes('id="srcur" role="treeitem"') && pg.includes("'第 '+d+' 层'") && pg.includes("' 个子项，'") && pg.includes('aria-activedescendant="srcur"'), '画布节点用 role 与 aria-label 读出第几层、子项数、状态');
    { // 整窗不画蓝色外圈（JOSHUA 12-23）：占满窗口或整块区域的容器聚焦时没有 outline；按钮、输入框、大纲行等真控件仍有焦点环
      assert(!pg.includes('canvas:focus-visible{outline'), '画布不再单独画焦点环');
      const big = pg.match(/(html:focus-visible,[^{]*)\{outline:none\}/)?.[1] ?? '';
      for (const sel of ['html:focus-visible', 'body:focus-visible', '#cv:focus', '#cv:focus-visible', '#outline:focus-visible', '#sideB:focus-visible', '#menu:focus-visible', '#sheet:focus-visible', '#docB:focus-visible', '.hist:focus-visible']) assert(big.split(',').includes(sel), '整块区域聚焦不画外圈：' + sel);
      assert(/(^|\n|\})\s*:focus-visible\{outline:2px solid var\(--ai\)/.test(pg), '按钮、输入框等真控件的焦点环还在');
    }
    assert(/@media\(prefers-reduced-motion:reduce\)\{\*[^}]*animation:none!important/.test(pg), '系统减少动态效果时关掉 CSS 动画');
    assert(pg.includes("saveState('saving')") && pg.includes("saveState('saved')") && pg.includes("saveState('fail')") && pg.includes("saveState('off')") && pg.includes('id="savest" role="status"'), '自动保存提示：保存中、已保存、失败、断线');
    assert(pg.includes("没连上服务，连上后自动同步") && pg.includes("没存上，正在重试"), '断线提示说明白原因，不说成「没有」');
    console.log('通过：辅助与稳（读屏标签、焦点环、减少动态、保存与断线提示）');
  }
  {
    const pg = web('index.html'), cm = web('commands.js'), ic = web('icons.js');
    assert(pg.includes(":root[data-theme=dark]{color-scheme:dark;--paper:") && pg.includes("document.documentElement.dataset.theme=m==='dark'||m==='auto'&&matchMedia"), '深色 = 同一批颜色令牌换一套值；首帧前先定主题');
    const root = pg.slice(pg.indexOf(':root{'), pg.indexOf('*{box-sizing')), rest = pg.slice(pg.indexOf('*{box-sizing')).replace(/rgb\(27 31 35\/[.\d]+\)/g, '').replace(/'rgb\(27 31 35\/'/g, '');
    assert(!/#[0-9a-fA-F]{3,8}\b/.test(rest.replace(/&#\d+;|href="#[^"]*"/g, '').replace(/\bid="[^"]*"/g, '')), '组件里没有写死的十六进制颜色，只用令牌');
    assert(['theme-auto', 'theme-light', 'theme-dark'].every(i => cm.includes("'theme-' + m") ) && cm.includes('api.setTheme(m)') && ['sun', 'moon', 'sun-moon'].every(n => ic.includes('"' + n + '":')), '三档外观进命令表，图标齐');
    assert(pg.includes('EXP.render(L,CL,FF)') && pg.includes('EXP.toSVG(L,P,CL,FF)'), '导出图片、PDF、SVG 一律按浅色出');
    assert(pg.includes("tagInk=n=>n.tag&&!n.pend&&!n.ghost?(n.tag===2||n.tag===3?C['tag-on-dark']:C['tag-on'])"), '颜色标签上的字两套主题一样（深底上也看得清）');
    assert(Buffer.byteLength(ic) <= 24 * 1024, 'icons.js 不超过 24 KB');
    console.log('通过：深色主题（令牌、无写死颜色、三档命令、导出仍浅色、标签字色）');
  }
}
