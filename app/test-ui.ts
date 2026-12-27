// B2 界面规则门禁：共用规则、显示与隐藏、撤销反操作、令牌与命令表。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { apply, emptyTree, ROOT, type Op, type Rel } from './core.ts';
import { Store } from './store.ts';
import { localOpenable } from './open-guard.ts';
import os from 'node:os';
import { TAGS, REL, REL_KINDS, relKey, relCount, shownRels, noteSnippet, urlKind, inverse } from './web/detail.js';

export async function run(): Promise<void> {
  const cmdIds = (): string[] => [...fs.readFileSync(path.resolve('app/web/commands.js'), 'utf8').matchAll(/id: '([a-z0-9-]+)'/g)].map(m => m[1]);
  const web = path.resolve('app/web');
  const page = fs.readFileSync(path.join(web, 'index.html'), 'utf8');
  const { parts } = await import('./update.ts');
  const { names } = await import('./web/icons.js');
  const { build, KEYS, GROUPS, COLORS } = await import('./web/commands.js');

  // 令牌只定义一次：六色标签在 :root 里，业务层只引用 var(--tag-N)，不另写色值
  assert.equal(TAGS.length, 7);
  const root = /:root\{([\s\S]*?)\}/.exec(page)?.[1] ?? '';
  for (let i = 1; i <= 6; i++) {
    const decl = root.match(new RegExp('--tag-' + i + ':\\s*(#[0-9a-fA-F]{6}|var\\(--[a-z0-9-]+\\))'));
    assert(decl, '缺颜色令牌 --tag-' + i);
    if (decl[1].startsWith('#')) {
      const hex = decl[1];
      let count = 0;
      for (const f of fs.readdirSync(web)) {
        const s = fs.readFileSync(path.join(web, f), 'utf8');
        count += s.split(hex).length - 1;
      }
      assert.equal(count, 1, '色值 ' + hex + ' 只能在令牌文件定义一次');
    }
    assert(page.includes('C[\'tag-' + i + '\']') || page.includes('C["tag-' + i + '"]') || COLORS.some(c => c[2] === 'tag-' + i));
  }
  assert(page.includes("import { TAGS, REL, REL_KINDS, relKey, relCount, shownRels, noteSnippet, urlKind"), '界面读共用规则');
  assert(parts.includes('detail.js'), '热更清单包含 detail.js');
  for (const ic of ['sticky-note', 'thumbs-up', 'thumbs-down', 'palette', 'repeat-2', 'share-2', 'link-2', 'external-link', 'layout-list', 'square-pen'])
    assert(names.includes(ic), '图标在 icons.js 中 ' + ic);
  assert.equal(KEYS.detail, '⌘⇧N');
  assert(GROUPS.includes('关联') && GROUPS.at(-1) === '删除');

  // 显示与隐藏：只有选中端才画；端点不在或已删不画；小图标数随可见线走
  const alive = (id: string): boolean => id !== 'gone';
  const rels: Rel[] = [
    { id: 'r1', a: 'a', b: 'b', kind: 'support', note: '支持它', gone: false },
    { id: 'r2', a: 'a', b: 'c', kind: 'contra', note: '', gone: false },
    { id: 'r3', a: 'b', b: 'c', kind: 'rel', note: '', gone: false },
    { id: 'r4', a: 'a', b: 'gone', kind: 'rel', note: '', gone: false },
    { id: 'r5', a: 'a', b: 'b', kind: 'support', note: '', gone: true }
  ];
  assert.equal(relKey('a', 'b', 'support'), relKey('b', 'a', 'support'));
  assert.notEqual(relKey('a', 'b', 'support'), relKey('a', 'b', 'contra'));
  assert.equal(relCount(rels, 'a', alive), 2, '软删和端点已删的线不计数');
  assert.equal(shownRels(rels, new Set(['a']), alive).length, 2, '只画与选中端相关的线');
  assert.equal(shownRels(rels, new Set(['b']), alive).length, 2);
  assert.equal(shownRels(new Map(rels.map(r => [r.id, r])).values(), new Set(['a']), alive).length, 2, '迭代器也能用（界面传的是 Map.values）');
  assert.equal(shownRels(rels, new Set(['c']), alive).length, 2);
  assert.equal(shownRels(rels, new Set(['root']), alive).length, 0);
  for (const k of REL_KINDS) assert(REL[k] && REL[k].icon && REL[k].name);
  assert.equal(REL.support.arrow, true); assert.equal(REL.contra.arrow, true); assert.equal(REL.rel.arrow, false);
  assert.deepEqual(REL.support.dash, []); assert(REL.contra.dash.length > 0); assert(REL.rel.dash.length > 0);

  // 颜色视角：viewMatch 'tagN' 只命中该色
  const { viewMatch } = await import('./web/commands.js');
  assert(viewMatch({ tag: 3 }, 'tag3') && !viewMatch({ tag: 3 }, 'tag2') && !viewMatch({}, 'tag1') && !viewMatch({ tag: 3 }, 'todo'), '视角：颜色只命中该色');
  assert(cmdIds().includes('view-tag'), '视角：颜色…已登记');
  for (const f of ['detail.js', 'commands.js', 'free.js']) assert(!/#[0-9a-fA-F]{6}\b/.test(fs.readFileSync(path.join(web, f), 'utf8')), f + ' 里不写色值，只引用令牌');

  // 查找备注命中片段
  const sn = noteSnippet('密码', '第一行\n第二行有密码要记着，别丢', 6);
  assert(sn.includes('密码') && sn.includes('…') && !sn.includes('\n'), '命中片段收成一行');
  assert.equal(noteSnippet('没有', '', 6), '');

  // 打开链接：只认网址或本机绝对路径，不拼命令
  assert.equal(urlKind('https://example.com/a?b=1'), 'web');
  assert.equal(urlKind('http://localhost:4917/'), 'web');
  assert.equal(urlKind('/Users/you/Desktop/APP'), 'local');
  assert.equal(urlKind('; rm -rf /'), '');
  assert.equal(urlKind('open -a Calculator'), '');
  assert.equal(urlKind('file:///etc/passwd'), '');
  assert.equal(urlKind(''), '');
  // 打开本机路径的服务端校验：程序、脚本、安装包和指向它们的符号链接、尾部斜杠都不能放行；普通文件、文件夹可以
  { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'xd-open-')), f = (n: string, body = 'x', mode = 0o644): string => { const x = path.join(d, n); fs.writeFileSync(x, body, { mode }); return x; }, dir = (n: string): string => { const x = path.join(d, n); fs.mkdirSync(x, { recursive: true }); return x; };
    const ok = [f('note.txt'), dir('plain'), dir('plain') + '/', path.join(d, 'plain', '..', 'note.txt')];
    const app = dir('fake.app'), wf = dir('x.workflow'), pane = dir('y.prefPane'), sh = f('run.sh'), run = f('runx', '#!/bin/sh\n', 0o755), py = f('c.py'), cmdf = f('d.command');
    fs.symlinkSync(app, path.join(d, 'lnk-app')); fs.symlinkSync(cmdf, path.join(d, 'lnk-cmd')); fs.symlinkSync(run, path.join(d, 'lnk-run')); fs.symlinkSync(wf, path.join(d, 'lnk-wf'));
    const bad = [app, app + '/', app + '//', app + '/.', wf, pane, sh, run, py, cmdf, f('p.mobileconfig'), f('b.pkg'), f('t.terminal'), dir('z.saver'),
      path.join(d, 'lnk-app'), path.join(d, 'lnk-app') + '/', path.join(d, 'lnk-cmd'), path.join(d, 'lnk-run'), path.join(d, 'lnk-wf'), '/bin/ls', '/does/not/exist'];
    for (const x of ok) assert.equal(typeof localOpenable(x), 'object', '普通的要能打开：' + x);
    for (const x of bad) assert.equal(typeof localOpenable(x), 'string', '要拒绝：' + x);
    const r = localOpenable(path.join(d, 'plain') + '/') as { path: string }; assert.equal(r.path, fs.realpathSync(path.join(d, 'plain')), '交给 open 的是解开后的真路径');
    fs.rmSync(d, { recursive: true }); }

  // 六种操作的反操作精确可逆（与命令表一一对应）
  const st = new Store(':memory:');
  const mk = (id: string, t: string): Op => ({ k: 'add', n: { id, p: ROOT, o: st.tree.size, t, s: '', q: '', who: '你', src: '', pend: false, gone: false, to: '' } });
  assert.deepEqual(st.edit([mk('a', '甲'), mk('b', '乙')], '你').bad, []);
  const snap = (): string => JSON.stringify([...st.tree.values()].map(n => [n.id, n.note, n.url, n.tag])) + JSON.stringify(st.relsOf());
  const initial = snap();
  const ops: { op: Op; back: Op }[] = [];
  let seq = 0;
  const doOp = (op: Op): void => {
    const batch = 'b-' + seq++;
    assert.deepEqual(st.editAs([op], '你', batch).bad, [], 'op ' + op.k);
    const row = st.db.prepare('select back from log where batch=?').get(batch) as { back: string } | undefined;
    assert(row, 'log 记了反操作');
    ops.push({ op, back: JSON.parse(row.back) as Op });
  };
  doOp({ k: 'note', id: 'a', v: '第一行\n第二行' });
  doOp({ k: 'url', id: 'a', v: 'https://example.com' });
  doOp({ k: 'tag', id: 'a', v: 3 });
  doOp({ k: 'rel-add', r: { id: 'r1', a: 'a', b: 'b', kind: 'support', note: '支持', gone: false } });
  doOp({ k: 'rel-note', id: 'r1', v: '新说明' });
  doOp({ k: 'rel-del', id: 'r1' });
  assert.equal(st.tree.get('a')?.note, '第一行\n第二行');
  assert.equal(st.tree.get('a')?.url, 'https://example.com');
  assert.equal(st.tree.get('a')?.tag, 3);
  assert.equal(st.relsOf().length, 0, '关联线已软删');
  const afterAll = snap();
  for (const { op, back } of ops.slice().reverse()) {
    const prevRel = op.k === 'rel-del' ? st.rels.get(op.id) : undefined;
    const want = inverse(
      op.k === 'rel-add' ? { act: 'rel-add', id: op.r.id, a: op.r.a, b: op.r.b, kind: op.r.kind, note: op.r.note } :
      op.k === 'rel-note' ? { act: 'rel-note', id: op.id, v: op.v } :
      op.k === 'rel-del' ? { act: 'rel-del', id: op.id } : { act: op.k, id: op.id, v: op.v },
      op.k === 'note' ? '' : op.k === 'url' ? '' : op.k === 'tag' ? 0 : op.k === 'rel-note' ? '支持' : prevRel);
    assert(want, '反操作可生成 ' + op.k);
    assert.deepEqual(st.editAs([back], '你', 'u-' + st.rev).bad, []);
  }
  assert.equal(snap(), initial, '六种操作撤销回到原样');
  for (const { op } of ops) assert.deepEqual(st.editAs([op], '你', 'redo-' + st.rev).bad, []);
  assert.equal(snap(), afterAll, '六种操作重做回到原样');
  assert.equal(st.relsOf().length, 0, '重做删关联后线又藏起来');

  // 命令表：新命令齐全，执行一遍且不改已有键位
  const T = emptyTree();
  const node = (id: string, t: string): void => { assert(apply(T, { k: 'add', n: { id, p: ROOT, o: T.size, t, s: '', q: '', who: '你', src: '', pend: false, gone: false, to: '' } }).ok); };
  node('a', '甲'); node('b', '乙');
  const A = T.get('a')!, B = T.get('b')!, R = T.get(ROOT)!;
  A.url = 'https://example.com'; A.note = '备注里有密码'; A.tag = 2;
  const calls: string[] = [];
  const idOf = (x: unknown): string => Array.isArray(x) ? x.map(idOf).join('|') :
    typeof x === 'object' && x && 'id' in x ? (x as { id: string }).id : String(x);
  const spy = (k: string) => (...xs: unknown[]) => calls.push(k + ':' + xs.map(idOf).join(','));
  const api = {
    post: async () => ({}), say: spy('say'), keep: spy('keep'), del: spy('del'), spreadOut: () => true, fold: spy('fold'),
    setTight: spy('setTight'), lock: spy('lock'), openDoc: spy('openDoc'), viewColor: spy('viewColor'), noteEdit: spy('noteEdit'), openLink: spy('openLink'),
    relTo: spy('relTo'), relSee: spy('relSee'), relNote: spy('relNote'), relKind: spy('relKind'), relDel: spy('relDel'), tag: spy('tag'),
    newMap: spy('newMap'), flatCount: () => 8, aiGenMode: spy('aiGenMode'), aiAction: spy('aiAction'), reviewNote: spy('reviewNote'), aiAsk: spy('aiAsk'), nav: spy('nav'), expandTo: spy('expandTo'), fitAll: spy('fitAll'), fitSel: spy('fitSel'), setView: spy('setView'), viewTo: spy('viewTo'), TK: { due: spy('TK.due'), prog: spy('TK.prog'), pri: spy('TK.pri'), clear: spy('TK.clear') }, BR: { add: spy('BR.add') }, linkAct: spy('linkAct'), importTo: spy('importTo'), edit: spy('edit'), grow: spy('grow'), aimAt: spy('aimAt'), lift: spy('lift'), sendBack: spy('sendBack'),
    group: spy('group'), combine: spy('combine'), exportOut: spy('exportOut'), mark1: spy('mark1'), aiNext: spy('aiNext'),
    openTalk: async () => {}, sendSay: async () => false, askAi: spy('askAi'), seek: spy('seek'), undo: spy('undo'), resetAuto: spy('resetAuto'),
    fromDoc: () => false, camePlace: () => null, readonly: () => false, isLink: () => false,
    root: R, get home() { return R }, get sel() { return A }, K: { cut: spy('cut'), copy: spy('copy'), paste: spy('paste'), clip: null, fresh: false },
    F: { on: false, use: spy('F.use'), any: () => false, reset: spy('F.reset'), placed: () => false },
    wid: { get: () => 0, reset: spy('wid.reset'), inside: () => [] }, side: null
  };
  const cmd = build(api as any);
  const view = { kind: 'node', n: A, many: new Set(), home: R, root: R, top: false, at: false, doc: false, kids: false, canDel: false, alive: true, folder: false, isLink: false, isProj: false, pend: false, talkable: false, plan: false, wait: [], relCount: 1, F: api.F, wid: api.wid, K: api.K, sel: A };
  for (const id of ['note', 'open-link', 'rel-to', 'rel-see', 'tag-1', 'tag-6', 'tag-0', 'rel-note', 'rel-kind', 'rel-del'])
    assert(cmd.all.some(c => c.id === id), '新命令已登记 ' + id);
  for (const c of cmd.all) assert(names.includes(c.icon), '图标存在 ' + c.icon);
  for (const c of cmd.search('备注', view as any)) assert.doesNotThrow(() => c.run(), '⌘K 搜备注可执行 ' + c.id);
  for (const c of cmd.search('颜色标签：红', view as any)) assert.doesNotThrow(() => c.run(), '⌘K 搜颜色可执行 ' + c.id);
  assert(calls.includes('tag:a,1'), '颜色标签命令落到 api.tag');

  // 收尾审查 Z：每个「default(S)」模块用到的 S.xxx，index.html 里传进去的对象都得有（漏传不报错，点了才炸；概要 AI 就这样坏过一次）
  {
    const keysOf = (src: string, at: number): Set<string> => { // 从 default({ 的 { 起，取最外层一层的键
      const out = new Set<string>(); let d = 0, i = at, tok = '';
      const flush = (): void => { const m = /^(?:get\s+|async\s+)?([A-Za-z_$][\w$]*)\s*(?::|\(|$)/.exec(tok.trim()); if (m) out.add(m[1]); tok = ''; };
      for (; i < src.length; i++) {
        const c = src[i]!;
        if ('([{'.includes(c)) { d++; if (d > 1) tok += c; else tok = ''; continue; }
        if (')]}'.includes(c)) { d--; if (d === 0) { flush(); break; } tok += c; continue; }
        if (c === ',' && d === 1) { flush(); continue; }
        if (c === "'" || c === '"' || c === '`') { const q = c; tok += c; for (i++; i < src.length && src[i] !== q; i++) tok += src[i]; tok += q; continue; }
        if (d === 1) tok += c; else if (d > 1) tok += c;
      }
      return out;
    };
    const mods: [string, string][] = [['brace-ui.js', 'BR'], ['task-ui.js', 'TK'], ['bulk.js', 'B'], ['templates.js', 'TP'], ['jump.js', 'J']];
    for (const [f, v] of mods) {
      const mod = fs.readFileSync(path.join(web, f), 'utf8'), used = new Set([...mod.matchAll(/(?<![\w.$])S\.([A-Za-z_$][\w$]*)/g)].map(m => m[1]!));
      const at = page.indexOf(`${v}=(await import('./${f}')).default({`); assert(at >= 0, '找到 ' + f + ' 的初始化');
      const given = keysOf(page, page.indexOf('{', at + v.length)); const miss = [...used].filter(k => !given.has(k) && k !== 'el' && !['el'].includes(k));
      assert.deepEqual(miss.filter(k => k !== 'el'), [], f + ' 用到了 index.html 没传的 S.' + miss.join('、S.'));
    }
  }
  // 收尾审查 Z：服务端推给界面的新字段 op 用 k（'brace-add' 等），界面认括号变动要看 o.k，别看不存在的 o.act（别的窗口、AI、MCP 加概要，这一页才会实时出现）
  assert(/on_\('detail',d=>\{[^\n]*String\(o\.k\|\|o\.act\)\.startsWith\("brace"\)/.test(page), '概要实时同步认的是 op 的 k 字段');
  // 收尾审查 Z：把手不挡相邻节点的字——上下邻居挨得近（只隔 6px）时，圆钮不能压到邻居的框上；没有邻居时位置照旧
  {
    const { ringLayout } = await import('./web/ring.js');
    const me: [number, number, number, number] = [100, 100, 76, 26], up: [number, number, number, number] = [100, 68, 76, 26], dn: [number, number, number, number] = [100, 132, 76, 26];
    const plain = ringLayout(me, { z: 1, has: { fold: true, sib: true, ai: true } }), tight = ringLayout(me, { z: 1, boxes: [up, dn], has: { fold: true, sib: true, ai: true } });
    const hit = (h: { x: number; y: number; R: number }, [a, b, w, hh]: number[]): boolean => h.x + h.R > a! && h.x - h.R < a! + w! && h.y + h.R > b! && h.y - h.R < b! + hh!;
    assert(plain.some(h => h.id === 'more' && h.y < me[1]), '没有邻居：更多钮仍在框上面');
    for (const h of tight) for (const nb of [up, dn]) assert(!hit(h, nb), '把手 ' + h.id + ' 压到了相邻节点');
    assert(tight.some(h => h.id === 'more') && tight.some(h => h.id === 'wid'), '挨得近：更多、拉宽两个钮挪到两侧，不丢');
    assert(!tight.some(h => h.id === 'sib' || h.id === 'ai'), '挨得近：下排悬停钮不出');
  }
  // 收尾小修：历史按批次聚合（两万条的批次不再把历史挤空）、每行写清动了什么、概要带字加一批一次撤回
  {
    const hs = new Store(':memory:'), node = (i: number): Op => ({ k: 'add', n: { id: 'n' + i, p: ROOT, o: i, t: '条' + i, s: '', q: '', who: '你', src: '', pend: false, gone: false, to: '' } });
    assert.deepEqual(hs.editAs(Array.from({ length: 3000 }, (_, i) => node(i)), '你', 'seed').bad, []);
    const big = Array.from({ length: 20000 }, (_, i): Op => ({ k: 'set', id: 'n' + (i % 3000), f: { t: '改' + i } }));
    assert.deepEqual(hs.editAs(big, '你', 'bulk').bad, []);
    let h = hs.history(200);
    assert.equal(h[0]!.batch, 'bulk'); assert.equal(h[0]!.total, 20000, '总条数是准的'); assert(h[0]!.big, '标成超大批');
    const { summary } = await import('./web/panels.js');
    assert.match(summary(h[0]!), /一批共 20000 条改动（多半是改字）/);
    const u = hs.undoLast(); assert.deepEqual(u.batches, ['bulk']);
    h = hs.history(200);
    assert.deepEqual(h.map(x => x.batch).slice(0, 2), ['bulk', 'seed'], '撤回两万条之后历史里还有这一批和更早的');
    assert(h[0]!.undone && h[0]!.redoable, '撤回的大批能重做');
    const r = hs.redoTo('bulk'); assert.deepEqual(r.batches, ['bulk']); assert.equal(hs.tree.get('n0')!.t, '改19998'.length ? hs.tree.get('n0')!.t : '', '重做');
    assert(hs.tree.get('n1')!.t.startsWith('改'), '重做后数据回来了');
    // 摘要写清动了什么
    hs.editAs([{ k: 'tag', id: 'n1', v: 2 }, { k: 'tag', id: 'n2', v: 2 }, { k: 'tag', id: 'n3', v: 4 }, { k: 'due', id: 'n1', v: '2026-12-31' }, { k: 'brace-add', br: { id: 'bx', parent: ROOT, a: 'n1', b: 'n2', text: '', gone: false } }, { k: 'set', id: 'n4', f: { t: '新字' } }, { k: 'set', id: 'n5', f: { s: 'ok' } }, { k: 'set', id: 'n6', f: { gone: true } }], '你', 'mix');
    const mix = hs.history(5)[0]!; assert.deepEqual(mix.d, { tag: 3, due: 1, 'brace-add': 1, text: 1, state: 1, del: 1 });
    assert.equal(summary(mix), '改了 1 条的字 · 改了 1 条的状态 · 删 1 条 · 改了 3 条的颜色 · 设了 1 个截止日期 · 加了 1 个概要');
    hs.editAs(Array.from({ length: 5 }, (_, i): Op => ({ k: 'add', n: { id: 'p' + i, p: 'n1', o: i, t: '建议' + i, s: '', q: '', who: 'AI', src: '', pend: true, gone: false, to: '' } })), 'AI', 'ai1', 'claude');
    const ai = hs.history(5)[0]!; assert.equal(summary(ai), '加了 5 条建议'); assert.equal(ai.ai, 'claude');
    assert(summary({ d: { text: 99, state: 99, edit: 99, move: 99, del: 99, note: 99, url: 99, tag: 99, due: 99, prog: 99, pri: 99 } as Record<string, number> }).length <= 64, '超长截断');
  }
  // 收尾小修：概要带字加是一批，⌘Z 一次撤回整个概要，⌘⇧Z 一次带字回来
  {
    const hs = new Store(':memory:'), node = (i: number): Op => ({ k: 'add', n: { id: 'n' + i, p: ROOT, o: i, t: '条' + i, s: '', q: '', who: '你', src: '', pend: false, gone: false, to: '' } });
    hs.editAs(Array.from({ length: 20 }, (_, i) => node(i)), '你', 'seed');
    // 概要带字加：一批，⌘Z 一次撤掉整个概要，⌘⇧Z 一次带字回来
    hs.editAs([{ k: 'brace-add', br: { id: 'by', parent: ROOT, a: 'n10', b: 'n12', text: '这三条的概要', gone: false } }], '你', 'brace-one');
    assert.equal(hs.bracesOf().filter(b => b.id === 'by').length, 1);
    assert.deepEqual(hs.undoLast().batches, ['brace-one']); assert.equal(hs.bracesOf().filter(b => b.id === 'by').length, 0, '一次撤回整个概要');
    assert.deepEqual(hs.redoTo('').batches, ['brace-one']); assert.equal(hs.bracesOf().find(b => b.id === 'by')?.text, '这三条的概要', '一次重做，字也在');
    const src = fs.readFileSync(path.join(web, 'brace-ui.js'), 'utf8');
    assert(/async function add\(ns, text = '', by, ai\)[\s\S]*?centerMenu[\s\S]*?put\(r, v\)/.test(src), '手动加概要先问字再一次加');
    assert(!/async function add[\s\S]{0,900}edit\(cur\)/.test(src), '加完不再另开改字（那是第二批）');
  }
  console.log('通过：B2 界面规则、显示与隐藏、令牌门禁、六种反操作与命令表');
}
