// 任务 R 门禁：拖接不用等、拖的途中别的不动、剪切粘贴不依赖「窗口没失焦」、排齐一次性可撤销。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

export async function run(): Promise<void> {
  const G = globalThis as any, saved = { fetch: G.fetch, addEventListener: G.addEventListener, window: G.window, document: G.document, navigator: Object.getOwnPropertyDescriptor(globalThis, 'navigator') };
  try { await body(); } finally { // 别的测试要用真的 fetch / navigator，还原
    G.fetch = saved.fetch; for (const k of ['addEventListener', 'window', 'document'] as const) { if (saved[k] === undefined) delete G[k]; else G[k] = saved[k]; } if (saved.navigator) Object.defineProperty(globalThis, 'navigator', saved.navigator); }
}
async function body(): Promise<void> {
  const web = (f: string) => fs.readFileSync(path.resolve('app/web', f), 'utf8'), pg = web('index.html');
  { // 拖：途中只动被拖的，松手才落位
    const fn = pg.slice(pg.indexOf('function dragTo(){'), pg.indexOf('function candStep(D)'));
    assert(!fn.includes('flow(') && !fn.includes('link(') && !fn.includes('cutOff('), '拖的途中不改树、不重排（dragTo 里没有 flow / link / cutOff）');
    assert(fn.includes('D.slot=t'), '停够了只记排位，不挪');
    const cs = pg.slice(pg.indexOf('function candStep(D)'), pg.indexOf('const shiftOf=D=>'));
    assert(cs.includes('const P=6;') && !cs.includes('flow('), '命中判断加了几像素容差，划过一条只亮不重排');
    assert(web('free.js').includes('WAIT=60') && web('free.js').includes('const to=over||D.cand;'), '自由布局里同样：压着哪条松手就接哪条');
    assert(pg.includes('function dragEnd(D,ok){const to=D.into||D.cand;'), '松手按当前压着的算');
  }
  { // 剪切粘贴：手里这份不因窗口失焦而丢；拷贝整枝连枝内关联线
    const listeners: Record<string, (e: any) => void> = {};
    Object.assign(globalThis, { addEventListener: (k: string, f: (e: any) => void) => { listeners[k] = f }, window: globalThis, document: { activeElement: null } });
    Object.defineProperty(globalThis, 'navigator', { value: { clipboard: { writeText: async () => { throw new Error('壳里写不进') }, readText: async () => { throw new Error('读不到') } } }, configurable: true });
    type N = { id: string; t: string; c: N[]; p: N | null; s: string; body: string; note: string; url: string; tag: number };
    let seq = 0; const mk = (t: string, c: N[] = [], s = '', body = ''): N => { const n: N = { id: 'n' + seq++, t, c, p: null, s, body, note: '', url: '', tag: 0 }; c.forEach(k => k.p = n); return n; };
    const root = mk('根'), a = mk('甲', [mk('甲一'), mk('甲二')]), b = mk('乙'); root.c.push(a, b); a.p = b.p = root; a.note = '备注'; a.tag = 2; a.c[0]!.note = '子备注';
    const said: string[] = [], put: any[] = [], added: any[] = [], rels: Map<string, N>[] = [];
    const under = (n: N | null, m: N): boolean => { for (; n; n = n.p) if (n === m) return true; return false; };
    let sel = b; const many = new Set<N>();
    const { default: make } = await import('./web/clip.js');
    const K = make({ mk, weigh() {}, addTo: (p: N, ns: N[]) => { added.push([p, ns]); ns.forEach(n => n.p = p); p.c.push(...ns) }, put: (ns: N[], p: N) => put.push([ns, p]), fixed: () => false, canDel: () => true, under, alive: () => true, say: (t: string) => said.push(t), top1: (x: N[]) => x, pick() {}, many, get sel() { return sel }, root, editing: null, copyRels: (m: Map<string, N>) => rels.push(m), onPasteLong: null });
    sel = a; K.cut(); sel = b;
    await K.paste();
    assert.equal(put.length, 1, '剪下的整枝搬过去（读不到系统剪贴板也行，不丢）'); assert.equal(put[0][0][0], a, '搬的就是那一枝本身（备注、颜色、子孙、关联都在原条目上）'); assert.equal(put[0][1], b);
    sel = a; K.cut(); sel = a.c[0]!; await K.paste(); assert(said.some(t => t.includes('不能贴进它自己里面')), '剪下的枝不能贴进自己的下级');
    sel = a; K.copy(); sel = b; await K.paste();
    assert.equal(added.length, 1); const copy = added[0][1][0] as N;
    assert(copy !== a && copy.t === '甲' && copy.note === '备注' && copy.tag === 2 && copy.c.length === 2 && copy.c[0]!.note === '子备注' && copy.c[0] !== a.c[0], '拷贝：整枝复制，备注、颜色、子孙都带上');
    assert.equal(rels.length, 1); assert(rels[0]!.has(a.id) && rels[0]!.has(a.c[0]!.id) && rels[0]!.get(a.id) === copy, '拷贝：枝内关联线按旧条目对应新条目复制');
    assert(typeof K.items(a)[2]?.[0] === 'string' && K.items(a).map((x: any) => x[0]).join() === '剪切,拷贝,贴到这里', '右键菜单里剪切、拷贝、贴到这里都在');
    assert(typeof listeners.cut === 'function' && typeof listeners.copy === 'function' && typeof listeners.paste === 'function' && typeof (globalThis as any).xdClip === 'function', '壳的编辑菜单把 ⌘X/C/V 变成 cut/copy/paste 事件时也接得住');
    sel = a; (globalThis as any).document.activeElement = { closest: () => ({}) }; assert.equal((globalThis as any).xdClip('copy'), false, '正在输入框里打字：不抢，交给系统');
    (globalThis as any).document.activeElement = null;
    const mac = path.resolve('mac/main.swift'); if (fs.existsSync(mac)) { const m = fs.readFileSync(mac, 'utf8'); assert(m.includes('window.xdClip') && m.includes('#selector(clipPaste)'), 'Mac 壳编辑菜单：先交给画布，不是画布的事再走系统'); } // 上线闸门的快照里没有 mac/
  }
  { // 排齐：只清手摆的位置，一次撤销回来；画面不动
    const posts: any[] = []; (globalThis as any).fetch = async (_u: string, o: any) => { posts.push(JSON.parse(o.body)); return { ok: true } };
    type N = { id: string; c: N[]; p: N | null }; const mkn = (id: string, c: N[] = []): N => { const n: N = { id, c, p: null }; c.forEach(k => k.p = n); return n; };
    const home = mkn('h', [mkn('a', [mkn('a1')]), mkn('b')]), flows: number[] = [], hist: any[] = [];
    const { default: free } = await import('./web/free.js');
    const F = free({ g: {}, C: {}, spots: { a: ['h', 100, 40, 30], a1: ['a', 10, 20, 30], b: ['h', 5, 5, 30] }, hist, home, me: 'me', say() {}, ask() {}, flow: (f: () => void) => { flows.push(1); f() }, onPlace() {}, wid: {}, under: () => false, alive: () => true });
    assert.equal(F.arrange([home]), 3, '整张图：三条手摆过的都整理掉'); assert.equal(hist.length, 1, '进撤销，一步回来'); assert.equal(F.spots.size, 0);
    hist.pop()(); assert.equal(F.spots.size, 3, '撤销后位置都回来');
    assert.equal(F.arrange([home.c[0]!]), 2, '只排选中那一枝（它自己和下级），别的枝不动'); assert(F.spots.has('b'));
    assert.equal(F.arrange([home.c[1]!]), 1); assert.equal(F.arrange([home.c[1]!]), 0, '已经整齐：什么都不做、不进撤销');
    assert(pg.includes("e.code==='KeyL'") && pg.includes('function arrange(from)') && web('commands.js').includes("id: 'arrange'") && web('commands.js').includes("arrange: '⌘⌥L'") && pg.includes("iconBtn($('#arrange'),'arrange'"), '排齐：快捷键、命令表（右键 / ⌘K）、顶栏按钮三处都有');
    assert(!pg.slice(pg.indexOf('function arrange(from)'), pg.indexOf('const neat=()=>')).includes('fit('), '排齐不自动居中、不缩放');
  }
  console.log('通过：任务 R 拖接不等、拖时别的不动、剪切粘贴、排齐');
}
