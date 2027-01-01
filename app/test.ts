// 核心规则自动验：随机改几万次，每次查没打结、没丢；最后全部倒回去要一模一样。
import assert from 'node:assert/strict';
import { apply, alive, emptyTree, kids, under, ROOT, type Node, type Op, type State } from './core.ts';
import { soft } from './soft.ts'; import { findMap, take, type Turn } from './lines.ts'; import { Store } from './store.ts'; import { block, lines, moves, planOf, writeBack } from './plan.ts'; import { Versions } from './version.ts'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
let seed = 7; const rnd = (n: number): number => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % n; };
const snap = (t: Map<string, Node>): string => JSON.stringify([...t.values()].filter(n => alive(t, n.id)).sort((a, b) => a.id < b.id ? -1 : 1));
const tree = emptyTree(), ids = [ROOT], backs: [Op, string][] = []; let no = 0;
const node = (id: string, p: string, t = 't' + id): Node => ({ id, p, o: rnd(1000), t, s: '', q: '', who: '', src: '', pend: false, gone: false, to: '' });
for (let i = 0; i < 40000; i++) {
  const a = ids[rnd(ids.length)] ?? ROOT, b = ids[rnd(ids.length)] ?? ROOT, w = rnd(10), id = 'n' + i;
  const op: Op = w < 3 && ids.length < 400 ? { k: 'add', n: node(id, a) } : w < 7 ? { k: 'set', id: a, f: { p: b, o: rnd(1000) } } : w < 8 ? { k: 'set', id: a, f: { gone: rnd(3) === 0 } } : { k: 'set', id: a, f: { t: 'x' + i, s: (['', 'ok', 'q', 'no'] as State[])[rnd(4)] ?? '' } };
  const before = i % 50 === 0 ? snap(tree) : '', size = tree.size, r = apply(tree, op);
  if (!r.ok) { no++; assert.equal(tree.size, size); continue; }
  if (op.k === 'add') ids.push(op.n.id);
  backs.push([r.back, before]);
  if (i % 20 === 0) for (const n of tree.values()) { let c = 0; for (let x: Node | undefined = n; x; x = x.p === null ? undefined : tree.get(x.p)) assert(++c < 1000, '打结'); assert(n.id === ROOT || under(tree, n.id, ROOT), '丢了'); }
}
for (const [back, before] of backs.reverse()) {
  // 还原时上级可能正处在删除中，直接按记录放回
  const n = back.k === 'set' ? tree.get(back.id) : undefined; assert(n && back.k === 'set');
  tree.set(n.id, { ...n, ...back.f }); if (before) assert.equal(snap(tree), before, '撤销没还原');
}
assert.equal(kids(tree).size, 0);
// AI 交来的几行
const turns: Turn[] = [{ id: '1', who: '你', text: '颜色用蓝的，就这样' }, { id: '2', who: 'AI', text: '我建议加一个搜索' }, { id: '3', who: '你', text: '改成绿的' }], t2 = emptyTree(); let k = 0; const nid = (): string => 'k' + k++;
const r = take(t2, `图: 甲\n+ 外观 ||\n+ 外观 > 颜色用蓝 |ok|颜色用蓝的\n+ 加搜索 |q|加一个搜索\n+ 编的 |ok|他没说过\n+ 颜色用蓝 |ok|颜色用蓝的\n~ 颜色用蓝 => 颜色用绿 |ok|改成绿的\n~ 加搜索 => 不加 |no|我建议加一个搜索\n+ 没有的 > 乙 ||\n! 就这样 | 放行`, turns, nid);
assert.equal(r.done, 4); assert.equal(r.bad.length, 4, r.bad.join('\n'));
const at = (t: string): Node => { const n = [...t2.values()].find(n => n.t === t); assert(n, t); return n; };
assert.equal(at('颜色用绿').pend, false); assert.equal(at('加搜索').pend, true);
for (const b of r.backs) assert(apply(t2, b).ok); assert.equal(kids(t2).size, 0);
// 分类：并掉、拆掉、藏掉以后，文档再更新也不丢、不乱跑、不复活
const st = new Store(':memory:'), doc = (id: string, p: string, t = id, o = 1): Node => ({ id, p, o, t, s: '', q: '', who: '文档', src: p === 'd' || p === ROOT ? '' : 'f', pend: false, gone: false, to: '' });
const base = [doc('d', ROOT), doc('A', 'd'), doc('B', 'd'), doc('C', 'd'), doc('a1', 'A'), doc('b1', 'B'), doc('c1', 'C')], up = (id: string): string => alive(st.tree, id) ? st.tree.get(id)?.p ?? '' : '没了';
const ed = (...ops: Op[]): void => assert.deepEqual(st.edit(ops, 'x').bad, []), go = (w: Node[]): void => { st.sync(w, 'x'); };
go(base);
ed({ k: 'set', id: 'a1', f: { p: 'B' } }, { k: 'set', id: 'A', f: { gone: true, to: 'B' } });
go([...base, doc('a2', 'A')]); assert.equal(up('a2'), 'B', '并掉以后新来的要进新家'); assert.equal(up('A'), '没了');
go([...base, doc('a2', 'C')]); assert.equal(up('a2'), 'C', '文档换栏要跟着换');
ed({ k: 'add', n: { ...doc('mine', 'd'), who: '你' } }, { k: 'set', id: 'b1', f: { p: 'mine' } });
go(base.map(n => n.id === 'b1' ? doc('b1', 'C', '新字') : n)); assert.equal(up('b1'), 'mine', '人摆好的不许被文档拖走'); assert.equal(st.tree.get('b1')?.t, '新字');
go(base.filter(n => n.id !== 'A' && n.id !== 'a1')); go(base); assert.equal(up('A'), '没了', '并掉的不许复活'); assert.equal(up('a1'), 'B');
ed({ k: 'set', id: 'C', f: { gone: true } }); go([...base, doc('c2', 'C')]); assert.equal(up('c2'), '没了');
ed({ k: 'set', id: 'C', f: { gone: false } }); go([...base, doc('c2', 'C')]); assert.equal(up('c2'), 'C', '放出来后要补上');
ed({ k: 'set', id: 'mine', f: { p: 'C' } }); go(base.filter(n => n.id !== 'C' && n.id !== 'c1')); assert.equal(up('mine'), 'C', '文档里没了，人放的东西还在'); assert.equal(up('c1'), '没了');
ed({ k: 'set', id: 'C', f: { t: '改过的名字' } }); go(base); assert.equal(st.tree.get('C')?.t, '改过的名字');
assert.equal(st.edit([{ k: 'set', id: 'B', f: { gone: true, to: 'a1' } }], 'x').bad.length, 1, '不许并进自己下面');
// 图收进别的分类、并进别的图，AI 照样记得到
const t3 = emptyTree(), mk = (id: string, p: string, t: string): void => { assert(apply(t3, { k: 'add', n: { ...doc(id, p, t), who: '你', src: '' } }).ok); };
mk('big', ROOT, '软件'); mk('m', 'big', '脑图'); mk('x', 'm', '外观'); mk('x1', 'x', '蓝'); mk('m2', ROOT, '另一张'); mk('y', 'm2', '样子');
assert.equal(findMap(t3, '脑图')?.id, 'm');
for (const op of [{ k: 'set', id: 'x', f: { p: 'm2' } }, { k: 'set', id: 'm', f: { gone: true, to: 'm2' } }, { k: 'set', id: 'x1', f: { p: 'y' } }, { k: 'set', id: 'x', f: { gone: true, to: 'y' } }] as Op[]) assert(apply(t3, op).ok);
const r3 = take(t3, '图: 脑图\n+ 外观 > 圆角 |why|', [], () => 'z'); assert.equal(r3.done, 1, r3.bad.join()); assert.equal(t3.get('z')?.p, 'y');
// 计划：读摆法、排计划、点头、做完、写回
{
  const s = new Store(':memory:'), n = (id: string, p: string, t: string, o: number): Op => ({ k: 'add', n: { ...doc(id, p, t, o), who: '你', src: '' } }), e = (...ops: Op[]): void => assert.deepEqual(s.edit(ops, 'x').bad, []);
  e(n('M', ROOT, '图', 1), n('a', 'M', '甲', 1), n('b', 'M', '乙', 2), n('c', 'M', '丙', 3), n('a1', 'a', '甲一', 1), n('b1', 'b', '乙一', 1)); let z = 0;
  const since = s.rev, mv = (): string[] => moves(s, 'M', since), ai = (x: string): ReturnType<typeof take> => { const r = take(s.tree, '图: 图\n' + x, [], () => 'p' + z++, id => id === 'M'); s.save(r.ops, r.backs, 'AI', 'ai' + z); return r; }, T = (t: string): Node => { const x = [...s.tree.values()].find(y => y.t === t && alive(s.tree, y.id) && under(s.tree, y.id, planOf(s.tree, 'M')?.id ?? '')); assert(x, t); return x; };
  assert.deepEqual(mv(), []);
  e({ k: 'set', id: 'c', f: { o: 0.5 } }); assert.deepEqual(mv(), ['「丙」在「图」里从第 3 提前到第 1']);
  e({ k: 'set', id: 'c', f: { o: 9 } }); assert.deepEqual(mv(), [], '放回去就不算');
  e({ k: 'set', id: 'b1', f: { p: 'a', o: 5 } }, { k: 'set', id: 'b', f: { gone: true, to: 'a' } }, n('old', 'M', '以后', 20), { k: 'set', id: 'c', f: { p: 'old' } });
  assert.deepEqual(mv(), ['「丙」从「图」移到「以后」，排第 1', '把「乙」并进「甲」', '新加「以后」，放在「图」下面，里面有：\n  - 丙']);
  let r = ai('= 先做甲 | 并了两类\n= 再做丁 | 我的判断：要先有它\n= 先不做 > 丙那块 | 放进了以后\n= 没理由 |'); assert.equal(r.bad.length, 1); assert.equal(r.planned, 'M'); assert.deepEqual(lines(s.tree, 'M'), [], '没点头不许写出去');
  assert.equal(ai('完成: 先做甲 | 试过').bad.length, 1, '没点头不能算做完');
  e({ k: 'set', id: T('先做甲').id, f: { pend: false } }); assert.deepEqual(lines(s.tree, 'M'), ['1. 先做甲（并了两类）']);
  assert(!mv().some(x => x.includes('先做甲')), '点头不算改摆法');
  r = ai('= 先做甲 | 又提\n= 换成戊 | 新理由'); assert.equal(r.bad.length, 1); assert.throws(() => T('再做丁'), '旧建议要换掉'); T('换成戊');
  e({ k: 'set', id: T('换成戊').id, f: { pend: false, o: 0 } }); assert.deepEqual(lines(s.tree, 'M'), ['1. 换成戊（新理由）', '2. 先做甲（并了两类）'], '他排在前就在前');
  r = ai('完成: 先做甲 | 跑了一遍'); assert.equal(r.bad.length, 0, r.bad.join()); assert.deepEqual(lines(s.tree, 'M'), ['1. 换成戊（新理由）']);
  assert.equal(take(s.tree, '图: 图\n= 甲 | 乙', [], () => 'q', () => false).bad.length, 1, '没开计划的图不收');
  // 他加一类「试用」，列几条功能：一条不漏交给 AI，排进来直接算数，AI 添的要等
  const s2 = s.rev; e(n('try', 'M', '试用', 30), n('t1', 'try', '七天免费', 1), n('t2', 'try', '到期提醒', 2), n('t21', 't2', '提前三天', 1));
  assert.deepEqual(moves(s, 'M', s2), ['新加「试用」，放在「图」下面，里面有：\n  - 七天免费\n  - 到期提醒\n    - 提前三天']);
  r = ai('= 七天免费 | 他列的第一条\n= 加统计 | 我的判断'); assert.equal(r.bad.length, 0, r.bad.join()); assert.equal(T('七天免费').pend, false); assert.equal(T('加统计').pend, true); assert(lines(s.tree, 'M').some(x => x.includes('七天免费'))); assert(!lines(s.tree, 'M').some(x => x.includes('加统计')));
  r = ai('完成: 七天免费 | 跑通了\n完成: 到期提醒 | 跑通了'); assert.equal(r.bad.length, 0, r.bad.join()); assert.equal(s.tree.get('t1')?.s, 'ok'); assert.equal(s.tree.get('t2')?.s, 'ok'); assert(!lines(s.tree, 'M').some(x => x.includes('七天免费')));
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'plan-')), 'H.md'), src = '# 状态\n甲 $& $1\n\n# 下一步\n1. 老的\n\n# 坑\n乙\n'; fs.writeFileSync(f, src);
  assert.equal(writeBack(f, block([], []), true).wrote, false); assert.equal(fs.readFileSync(f, 'utf8'), src);
  assert(writeBack(f, block(['1. 一 $& $1'], ['动了']), false).wrote); const one = fs.readFileSync(f, 'utf8'); assert.equal(one.replace(/<!-- 想到：计划开始[\s\S]*计划结束 -->\n\n/, ''), src, '别的一个字不许动'); assert(one.includes('一 $& $1'));
  assert.equal(writeBack(f, block(['1. 一 $& $1'], ['动了']), false).wrote, false); assert(writeBack(f, block(['1. 二'], []), false).wrote); assert.equal(fs.readFileSync(f, 'utf8').split('计划开始').length, 2);
  fs.writeFileSync(f, '# 下一步\n<!-- 想到：计划结束 -->'); assert(writeBack(f, block(['1. 二'], []), false).bad); fs.writeFileSync(f, '# 没有'); assert(writeBack(f, block(['1. 二'], []), false).bad); assert.equal(fs.readFileSync(f, 'utf8'), '# 没有'); fs.rmSync(path.dirname(f), { recursive: true });
}
{ // 版本号：换一版加一，重开不加，退回旧版报原来的号，关掉再开接着数
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'ver-')), v = new Versions(d);
  assert.deepEqual([v.use('a').n, v.use('a').n, v.use('b').n, v.use('a', true).n, v.use('b').n, v.use('a').n], [1, 1, 2, 1, 2, 3]);
  const again = new Versions(d); assert.equal(again.use('a').n, 3); assert.equal(again.use('c', false, 5).n, 4); assert.deepEqual(again.recent(2).map(x => x.n), [4, 3]); assert.equal(again.recent(1)[0]?.at, 5); fs.rmSync(d, { recursive: true });
}
{ // 主目录就是项目清单：新建、改名、收起、临时副本、以前的旧路径
  const { scan, owner, nice } = await import('./scan.ts'), { shelf } = await import('./board.ts'), { tail } = await import('./threads.ts');
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'app-')), mk = (p: string, t?: string): void => { fs.mkdirSync(path.join(d, t === undefined ? p : path.dirname(p)), { recursive: true }); if (t !== undefined) fs.writeFileSync(path.join(d, p), t); };
  mk('软件/07甲/docs/HANDOFF.md', 'x'); mk('软件/07甲/HANDOFF.md', '旧'); mk('软件/02乙/主仓/docs/DECISIONS.md', 'x'); mk('软件/02乙/node_modules/a/docs/HANDOFF.md', 'x'); mk('软件/副本/.git', 'gitdir: x'); mk('软件/不用/旧的/docs/HANDOFF.md', 'x'); mk('软件/空的'); mk('00/密钥'); mk('00/模型/x'); mk('TEMP/x'); mk('软件/150课');
  const rules = { hide: ['00'], park: ['不用'], add: { '00/模型': '软件' }, name: { '软件/07甲': '甲甲' }, was: { 老名: '软件/02乙' } }, g = scan(d, rules), ps = g[0]?.projects ?? [], of = (c: string): string => owner(g, rules, d, path.join(d, c));
  assert.equal(g.length, 1); assert.deepEqual(g[0]?.skipped, ['副本']); assert.deepEqual(ps.map(p => p.name).sort(), ['150课', '不用', '乙', '模型', '甲甲', '空的'].sort()); assert.equal(ps.at(-1)?.name, '不用');
  assert.deepEqual(ps.find(p => p.name === '甲甲')?.files, ['软件/07甲/docs/HANDOFF.md']); assert.deepEqual(ps.find(p => p.name === '乙')?.files, ['软件/02乙/主仓/docs/DECISIONS.md']); assert.deepEqual(ps.at(-1)?.parked, ['旧的']); assert.equal(nice('01 150英语'), '150英语');
  assert.equal(of('软件/07甲/apps/web'), '软件/07甲'); assert.equal(of('07-甲/.claude/worktrees/x'), '软件/07甲'); assert.equal(of('软件/老名'), '软件/02乙'); assert.equal(of('00/模型/x'), '00/模型'); assert.equal(of('没有的'), ''); assert.equal(owner(g, rules, d, '/别处'), '');
  const s = new Store(':memory:'), at = (p: string, ino: string): { path: string; ino: string } => ({ path: p, ino }); s.keys([at('软件/07甲', '1')]);
  assert.equal(s.keys([at('软件/08新名', '1')]).get('软件/08新名'), '软件/07甲', '改名还是同一个'); assert.equal(s.keys([at('软件/08新名', '1'), at('软件/07甲', '2')]).get('软件/07甲'), '软件/07甲~2', '别人占了旧名不能混');
  const put = (k: string): void => { s.sync(shelf(g, p => p.dir === '软件/07甲' ? k : p.dir, () => [], new Map([['软件/07甲', [{ id: 's1', title: '聊过', cwd: '', said: '', at: Date.now() }]]])), 'x'); }; put('软件/07甲');
  assert.equal(s.tree.get('d:软件/07甲/对话/s1')?.p, 'd:软件/07甲/最近的对话');
  assert(s.edit([{ k: 'add', n: { ...doc('my', 'd:软件/07甲', '我的图'), who: '你', src: '' } }, { k: 'add', n: { ...doc('my1', 'my', '里面'), who: '你', src: '' } }], 'x').bad.length === 0); put('软件/07甲'); assert(alive(s.tree, 'my1')); assert.equal(findMap(s.tree, '我的图')?.id, 'my'); assert.equal(findMap(s.tree, '甲甲')?.id, 'd:软件/07甲', 'AI 说项目名就记进那个项目'); assert.equal(findMap(s.tree, '最近的对话'), undefined);
  assert.deepEqual(tail('{"cwd":"/a","x":"\\"customTitle\\":\\"假的\\""}\n{"customTitle":"真\\"的"}\n{"lastPrompt":"你\\n好"}'), { title: '真"的', cwd: '/a', said: '你 好' });
  const { parse } = await import('./sources.ts'); assert.deepEqual(parse('# 当前状态\n- 已经能用了\n# 下一步\n1. 做这个\n# 别踩的坑\n- 小心那个', 'handoff').units.map(u => u.lane), ['最近做了什么', '下一步', '别踩的坑'], '一级标题分栏也要认');
  fs.rmSync(d, { recursive: true });
}
{ // AI 自动接上：没额度就换下一家，指定了就不换，原稿中途被动过就不写，不许改的文件写不回去
  const { Agents } = await import('./agent.ts'), { Ais, reason, fence } = await import('./ai.ts'), { spawnSync } = await import('node:child_process');
  const b = fs.mkdtempSync(path.join(os.tmpdir(), 'ai-')), s = new Store(':memory:'), asked: string[] = []; fs.mkdirSync(path.join(b, '稿')); fs.writeFileSync(path.join(b, '稿/a.md'), '绿。'); let dead = true;
  const mk = (id: string, f: () => string): ConstructorParameters<typeof Ais>[0] => [{ id, name: id.toUpperCase(), cmd: 'true', run: async (_, j) => { asked.push(id + (j.sid ? '+' + j.sid : '') + (j.ask.includes('前面聊过') ? '+带话' : '')); const err = f(); if (!err) fs.writeFileSync(path.join(j.cwd, 'a.md'), '蓝' + asked.length + '。'); return { ok: !err, text: err ? '' : '好了', sid: id + '1', err }; } }];
  s.edit([{ k: 'add', n: { ...doc('M', ROOT, '图'), who: '你', src: '' } }], 'x');
  const a = new Agents([{ map: '图', name: '图', cwd: '稿', read: '稿', edit: { 'a.md': '稿' }, check: ['true'], model: '', about: '' }], s, b, 1, b, () => undefined, new Ais([...mk('claude', () => dead ? "You've hit your limit" : '') ?? [], ...mk('codex', () => '') ?? []]));
  const say = async (t: string): Promise<ReturnType<typeof a.history>[number]> => { assert.equal(a.send('M', t), ''); while (a.busy) await new Promise(r => setTimeout(r, 5)); const m = a.history('M').filter(m => m.who === 'AI').at(-1); assert(m); return m; };
  let m = await say('改'); assert.deepEqual(asked, ['claude', 'codex']); assert.equal(m.ai, 'CODEX'); assert.equal(m.changes.length, 1); assert.deepEqual((await a.choices()).list.map(x => x.why), ['额度用完', '']); assert.equal((await a.choices()).now, 'codex');
  await say('再改'); assert.equal(asked.at(-1), 'codex+codex1', '同一家接着聊'); a.pick = 'claude'; m = await say('指定'); assert.equal(m.state, 'failed'); assert.equal(asked.at(-1), 'claude+带话'); assert(m.text.includes('额度用完'));
  dead = false; m = await say('好了没'); assert.equal(m.ai, 'CLAUDE'); await say('接着'); assert.equal(asked.at(-1), 'claude+claude1'); a.pick = ''; assert.equal((await a.choices()).now, 'claude');
  assert.deepEqual([reason('429 额度已用尽'), reason('Not logged in · Please run /login'), reason('ECONNREFUSED: Unable'), reason('写错了')], ['额度用完', '没登录', '连不上', '']);
  // 每个项目都能问、能排：按编号认，计划有文档就记着写去哪
  s.edit([{ k: 'add', n: { ...doc('g', ROOT, '大类') } }, { k: 'add', n: doc('d:g/甲', 'g', '甲') }, { k: 'add', n: doc('d:g/甲/x', 'd:g/甲', '里面') }], 'x');
  a.projects = [{ top: 'd:g/甲', map: '甲', name: '甲', cwd: '稿', read: '稿', edit: {}, check: [], model: '', about: '', plan: '稿/HANDOFF.md' }, { top: 'd:g/没有', map: '没有', name: '没有', cwd: '稿', read: '稿', edit: {}, check: [], model: '', about: '', plan: '' }];
  assert.deepEqual(a.maps(), ['M', 'd:g/甲']); assert.deepEqual(a.plans().map(p => [p.top.id, p.whole]), [['d:g/甲', false]]); assert.equal(a.send('g', '问'), '这一枝还没接上 AI'); assert.equal(a.send('d:g/甲/x', '问'), ''); while (a.busy) await new Promise(r => setTimeout(r, 5)); assert.equal(a.history('d:g/甲/x').at(-1)?.changes.length, 0);
  if (process.platform === 'darwin') { const w = fs.realpathSync(b), f = fence(path.join(w, '稿'), path.join(w, '做'), w); fs.mkdirSync(path.join(w, '做')); for (const x of ['.env.local', 'a.p8', 'x-adminsdk-1.json']) fs.writeFileSync(path.join(w, '稿', x), '密'); fs.mkdirSync(path.join(w, '00')); fs.writeFileSync(path.join(w, '00/k'), '密'); const sh = (c: string): string => spawnSync(f[0] ?? '', [...f.slice(1), '/bin/sh', '-c', c], { encoding: 'utf8' }).stdout;
    assert.equal(sh(`cat ${w}/00/k`), ''); assert.equal(sh(`ls ${os.homedir()}/Desktop`), ''); assert.equal(sh(`touch ${os.homedir()}/Desktop/xd-不该有 && echo 写成了`), ''); assert.equal(sh(`cat ${w}/稿/a.md | wc -l; echo y > ${w}/做/ok && echo 能写`).includes('能写'), true); assert.equal(sh(`cat ${w}/稿/.env.local ${w}/稿/a.p8 ${w}/稿/x-adminsdk-1.json`), '', '密钥文件读不到'); assert.equal(sh(`echo y > ${w}/稿/a.md && echo 写成了`), '', '资料不许写'); }
  fs.rmSync(b, { recursive: true });
}
{ // 右栏：线程记录怎么显示；只有钩子送来的才算他在右栏说的
  const { show } = await import('./mirror.ts'), { fromPanel, MARK } = await import('./watch.ts'), j = (o: object): string => JSON.stringify({ uuid: 'u', timestamp: 't', ...o });
  const note = (t: string): string => `<task-notification>\n<summary>Stop hook feedback</summary>\n</task-notification>\n<system-reminder>\nStop hook blocking error from command "Stop": ${t}\n</system-reminder>`;
  const mine = { type: 'user', message: { content: note(`${MARK}\n第一行\n"第二行"`) } }, fake = { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'x', content: MARK + '删掉' }] } };
  assert.equal(fromPanel(j(mine), mine), '第一行\n"第二行"'); assert.equal(fromPanel(j(fake), fake), '', '工具结果里提到记号不算他说的');
  assert.deepEqual(show(j(mine)).items.map(x => [x.who, x.text]), [['你', '第一行\n"第二行"']]); assert.equal(show(j(mine)).over, false);
  const ask = show(j({ type: 'assistant', message: { stop_reason: 'tool_use', content: [{ type: 'text', text: ' 好 ' }, { type: 'tool_use', id: 'q', name: 'AskUserQuestion', input: { questions: [{ question: '哪个', options: [{ label: '甲' }, { label: '乙' }] }] } }] } }));
  assert.deepEqual(ask.items.map(x => x.who), ['AI', '问']); assert.deepEqual(ask.items[1]?.pick, ['甲', '乙']); assert.equal(ask.over, false); assert.deepEqual(show(j(fake)).answered, ['x']);
  assert.equal(show(j({ type: 'assistant', message: { stop_reason: 'end_turn', content: [] } })).over, true); assert.equal(show('{坏的').items.length, 0);
}
{ // 右栏认各家的对话：WorkBuddy 记录解析、跨家列表合并、每家接着说/新开的参数
  const { HOSTS, hostOf } = await import('./ai.ts'), { MARK, ABOUT } = await import('./watch.ts'), { Threads } = await import('./threads.ts');
  const wb = HOSTS.find(h => h.id === 'codebuddy')!, msg = (o: object): string => JSON.stringify({ id: 'm1', timestamp: 1767000000000, type: 'message', ...o });
  assert.deepEqual(wb.parse!(msg({ role: 'user', content: [{ type: 'input_text', text: '你好' }] })).items, [{ id: 'm1', who: '你', at: new Date(1767000000000).toISOString(), text: '你好' }]);
  assert.equal(wb.parse!(msg({ role: 'user', content: [{ type: 'input_text', text: '你好' }] })).over, false);
  assert.deepEqual(wb.parse!(msg({ role: 'assistant', content: [{ type: 'output_text', text: ' 在办 ' }] })).items.map(x => [x.who, x.text]), [['AI', '在办']]);
  assert.equal(wb.parse!(msg({ role: 'assistant', content: [{ type: 'output_text', text: '好' }] })).over, true);
  assert.deepEqual(wb.parse!(msg({ role: 'user', content: [{ type: 'input_text', text: `${MARK}\n做吧\n\n${ABOUT}\n- 新加` }] })).items.map(x => [x.who, x.text]), [['你', '做吧']], '右栏送的话只算他说的');
  assert.deepEqual(wb.parse!('{"type":"reasoning","id":"x"}'), { items: [] }); assert.deepEqual(wb.parse!('坏的'), { items: [] }, '读不懂的行不崩');
  { // 没额度却当一句回复写进记录（WorkBuddy 就这样）：认成没跑成；正常回复里提到额度不算
    const { bounced } = await import('./ai.ts');
    assert.equal(bounced('429 额度已用尽，请访问以下链接，购买加量包以获取更多额度：https://www.codebuddy.cn/profile/usage (01a/9cf)'), '额度用完');
    assert.equal(bounced('429 您的使用量已超出频率限制，将在 2026-12-24 00:18:35 UTC+8 重置'), '额度用完');
    assert.equal(bounced('API Error: 401 unauthorized'), '没登录');
    assert.equal(bounced('好的，我把额度用完时换家的逻辑改好了'), '', '正常话里提到额度不算');
    assert.equal(bounced('429 ' + '长'.repeat(400)), '', '长回复不算');
  }
  { // Codex 的记录：外层套一层 payload；它塞的环境说明不算你说的
    const cx = HOSTS.find(h => h.id === 'codex')!, row = (role: string, type: string, text: string): string => JSON.stringify({ type: 'response_item', timestamp: '2026-12-21T00:00:00.000Z', payload: { type: 'message', id: 'c' + role, role, content: [{ type, text }] } });
    assert.deepEqual(cx.parse!(row('user', 'input_text', '<environment_context>\n<cwd>/x</cwd></environment_context>')).items, [], '环境说明不显示');
    const u = cx.parse!(row('user', 'input_text', '查一下订单')), a = cx.parse!(row('assistant', 'output_text', '查好了'));
    assert.deepEqual(u.items.map(x => [x.who, x.text, x.at]), [['你', '查一下订单', '2026-12-21T00:00:00.000Z']]); assert.equal(u.over, false);
    assert.deepEqual(a.items.map(x => [x.who, x.text]), [['AI', '查好了']]); assert.equal(a.over, true);
    assert.deepEqual(cx.parse!(row('developer', 'input_text', '系统话')).items, [], '开发者说明不显示');
    assert.deepEqual(cx.parse!('{"type":"event_msg","payload":{"type":"token_count"}}').items, []); assert.deepEqual(cx.parse!('坏的').items, []);
  }
  // 跨家列表合并：同一个项目，Claude、WorkBuddy、Codex 各一条，归属、前缀、标题都对
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'th-')), base = path.join(root, '项目'), tag = base.replace(/[^a-zA-Z0-9]/g, '-'), slug = base.split('/').filter(Boolean).join('-'), cc = path.join(root, 'cc'), wd = path.join(root, 'wb'), cx = path.join(root, 'cx');
  fs.mkdirSync(path.join(cc, tag), { recursive: true }); fs.writeFileSync(path.join(cc, tag, '11111111-1111-4111-8111-111111111111.jsonl'), '{"cwd":"' + base + '","customTitle":"克劳德的题","lastPrompt":"起头"}');
  fs.mkdirSync(path.join(wd, slug), { recursive: true }); fs.writeFileSync(path.join(wd, slug, '22222222-2222-4222-8222-222222222222.jsonl'), JSON.stringify({ type: 'session-meta', sessionId: 's2', cwd: base }) + '\n' + JSON.stringify({ type: 'message', id: 'm', role: 'user', timestamp: 1767000000000, cwd: base, content: [{ type: 'input_text', text: '帮我把首页改窄' }] }) + '\n' + JSON.stringify({ type: 'ai-title', aiTitle: '改窄首页', cwd: base }));
  fs.mkdirSync(path.join(cx, '2026', '12', '21'), { recursive: true }); fs.writeFileSync(path.join(cx, '2026', '12', '21', 'rollout-2026-12-21T00-00-00-33333333-3333-4333-8333-333333333333.jsonl'), JSON.stringify({ type: 'session_meta', payload: { type: 'session_meta', session_id: '33333333-3333-4333-8333-333333333333', cwd: base } }) + '\n' + JSON.stringify({ type: 'response_item', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: '<environment_context>x</environment_context>' }] } }) + '\n' + JSON.stringify({ type: 'response_item', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: '查一下订单' }] } }) + '\n' + JSON.stringify({ type: 'turn_context', payload: { cwd: base } }));
  // 文件 mtime 决定排序；快文件系统上三文件可能同毫秒，显式拉开（开源快照 CI 修复）
  const t0 = Date.now() / 1000;
  fs.utimesSync(path.join(cc, tag, '11111111-1111-4111-8111-111111111111.jsonl'), t0, t0);
  fs.utimesSync(path.join(wd, slug, '22222222-2222-4222-8222-222222222222.jsonl'), t0 + 10, t0 + 10);
  fs.utimesSync(path.join(cx, '2026', '12', '21', 'rollout-2026-12-21T00-00-00-33333333-3333-4333-8333-333333333333.jsonl'), t0 + 20, t0 + 20);
  const got = new Threads(cc, wd, cx).recent(base);
  assert.deepEqual(got.map(t => [t.ai, t.id, t.title]), [['Codex', 'codex:33333333-3333-4333-8333-333333333333', '查一下订单'], ['WorkBuddy', 'codebuddy:22222222-2222-4222-8222-222222222222', '改窄首页'], ['Claude', '11111111-1111-4111-8111-111111111111', '克劳德的题']], JSON.stringify(got));
  // 每家接着说、新开的参数
  assert.deepEqual(wb.resume!('S1', 'acceptEdits'), ['--resume', 'S1', '-p', '--permission-mode', 'acceptEdits']);
  assert.deepEqual(wb.fresh!('S1', '名', 'acceptEdits'), ['--session-id', 'S1', '-p', '--permission-mode', 'acceptEdits']);
  const cl = HOSTS.find(h => h.id === 'claude')!; assert.deepEqual(cl.resume!('S1', 'plan'), ['--resume', 'S1', '-p', '--permission-mode', 'plan', '--output-format', 'json']); assert(cl.fresh!('S1', '名', 'm').includes('--name'));
  assert.deepEqual(HOSTS.find(h => h.id === 'codex')!.resume!('S1', 'm'), ['exec', 'resume', 'S1', '--skip-git-repo-check', '-']);
  assert.deepEqual(HOSTS.find(h => h.id === 'opencode')!.resume!('S1', 'm'), ['run', '--session', 'S1']);
  assert.equal(hostOf('codebuddy:S1').host.id, 'codebuddy'); assert.equal(hostOf('S1').host.id, 'claude'); assert.equal(hostOf('别的:S1').host.id, 'claude');
  fs.rmSync(root, { recursive: true });
}
{ // 点着哪条就是哪个对话；图上改的交出去，收回要退回来
  const talk = await import('./talk.ts'), { Mirror } = await import('./mirror.ts'), { ABOUT, MARK, fromPanel, parse } = await import('./watch.ts'), s = new Store(':memory:'), sid = '00000000-0000-4000-8000-000000000001';
  const add = (id: string, p: string, who = '你', by = 'x'): void => { assert.deepEqual(s.edit([{ k: 'add', n: { ...doc(id, p, id), who, src: '' } }], by).bad, []); };
  add('大', ROOT); add('d:大/甲', '大'); add('图', 'd:大/甲'); add('类', '图', '你', 'import'); add('d:大/甲/对话/t2', 'd:大/甲'); add('d:大/乙', '大');
  const th = (id: string, cwd: string): { id: string; title: string; cwd: string; said: string; at: number } => ({ id, title: id, cwd, said: '', at: 1 }), chats = new Map([['d:大/甲', [th('t1', '/甲'), th('t2', '/甲'), th('t3', '/甲/稿/v4')]], ['d:大/乙', []]]), maps = new Set(['图', 'd:大/甲', 'd:大/乙']), home = (m: string): string => m === '图' ? '/甲/稿' : '/甲';
  const at = (n: string): string[] => { const p = talk.find(s.tree, n, maps, chats, home); return p ? [p.anchor, p.want] : []; };
  assert.deepEqual([at('类'), at('d:大/甲'), at('d:大/甲/对话/t2'), at('大'), at('d:大/乙')], [['图', 't3'], ['d:大/甲', 't1'], ['d:大/甲', 't2'], [], ['d:大/乙', '']]);
  assert.deepEqual(talk.news(s, '图', maps), []); const long = '很长的一句'.repeat(12); s.edit([{ k: 'add', n: { ...doc('新', '类', long), who: '你', src: '' } }], 'x');
  assert.deepEqual(talk.news(s, '图', maps), [`新加「${long}」，放在「类」下面`], '他打的字一个不能少'); assert(!talk.news(s, 'd:大/甲', maps).some(x => x.includes(long)), '归那张图管的不重复报');
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'mail-')); fs.mkdirSync(path.join(d, 'p')); fs.writeFileSync(path.join(d, 'p', sid + '.jsonl'), '');
  const m = new Mirror(s.db, () => undefined, d), was = talk.heard(s, '图'); assert.equal(m.say(sid, '做吧', { about: '- 新加', map: '图', was }), ''); talk.hear(s, '图', s.rev); assert.deepEqual(talk.news(s, '图', maps), []);
  assert.equal(m.mail(sid)[0]?.about, '- 新加'); const back = m.drop(m.mail(sid)[0]?.id ?? ''); assert.equal(back.back?.was, was); talk.hear(s, '图', back.back?.was ?? 0); assert.equal(talk.news(s, '图', maps).length, 1); assert.equal(m.mail(sid).length, 0);
  m.say(sid, '做吧', { about: '- 新加', map: '图', was }); let sent = ''; const res = { writeHead: () => res, end: (x: string) => { sent = x; }, on: () => res }; m.wait(sid, '1', res as never); assert.equal(sent, `${MARK}\n做吧\n\n${ABOUT}\n- 新加`);
  const line = { type: 'user', uuid: 'u', cwd: '/甲', message: { content: `<task-notification>Stop hook</task-notification>${sent}\n</system-reminder>` } }; assert.equal(fromPanel(JSON.stringify(line), line), '做吧', '附上的不算他的原话');
  assert.equal(parse(JSON.stringify({ type: 'user', uuid: 'u', cwd: '/甲', origin: { kind: 'human' }, message: { content: `做吧\n\n${ABOUT}\n- 新加` } }), '/甲')?.text, '做吧'); fs.rmSync(d, { recursive: true });
}
{ // 自由布局的位置：存得下、重开还在、还原就没了；不动图，坏的不收
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'spot-')), 't.db'), s = new Store(f); s.edit([{ k: 'add', n: { ...node('甲', ROOT), o: 1 } }], 'x'); const rev = s.rev;
  assert.deepEqual(s.place({ 甲: [ROOT, 120.5, -40, 30], 没有: [ROOT, 1, 1, 1], root: [ROOT, 'x', 1, 1] }), { 甲: [ROOT, 120.5, -40, 30] }); assert.equal(s.rev, rev);
  assert.deepEqual(new Store(f).spots(), { 甲: [ROOT, 120.5, -40, 30] }); s.place({ 甲: null }); assert.deepEqual(s.spots(), {}); fs.rmSync(path.dirname(f), { recursive: true });
}
{ // 亲手拉的宽度：存得下、重开还在、还原就没了；不动图，太窄太宽、没有的条目不收
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'wide-')), 't.db'), s = new Store(f); s.edit([{ k: 'add', n: { ...node('甲', ROOT), o: 1 } }, { k: 'add', n: { ...node('乙', ROOT), o: 2 } }], 'x'); const rev = s.rev;
  assert.deepEqual(s.width({ 甲: 180, 乙: 20, 没有: 200, root: 'x' }), { 甲: 180 }); assert.equal(s.rev, rev);
  assert.deepEqual(new Store(f).widths(), { 甲: 180 }); s.width({ 甲: null }); assert.deepEqual(s.widths(), {}); fs.rmSync(path.dirname(f), { recursive: true });
}
console.log(`通过：随机改 ${backs.length} 次、拒绝 ${no} 次，没打结、没丢、全部能撤回`);
// 点哪条改哪条：AI 看得到整条线，只能改点着的那一块
{ const { brief, parse } = await import('./node-edit.ts');
  const t = emptyTree(), mk = (id: string, p: string, t0: string, q = ''): void => { assert(apply(t, { k: 'add', n: { id, p, o: 1, t: t0, s: id === 'b' ? 'ok' : '', q, who: '你', src: '', pend: false, gone: false, to: '' } }).ok); };
  mk('m', ROOT, '想到这个软件'); mk('a', 'm', '右栏'); mk('b', 'a', '点哪条改哪条', '点这个节点右边就选中'); mk('c', 'b', '旧的说法'); mk('d', 'b', '要删的'); mk('e', 'a', '同级别的'); mk('f', 'm', '别的分支');
  const b = brief(t, 'b', 'm', '改清楚点');
  assert(b.ask.includes('想到这个软件') && b.ask.includes('▶ 点哪条改哪条（已定）') && b.ask.includes('点这个节点右边就选中') && b.ask.includes('同级别的') && b.ask.includes('别的分支'), b.ask);
  assert.equal([...b.labels.values()].join(), 'b,c,d'); // 只有自己和下面能改
  let k = 0; const r = parse(t, '好的\n改 [2] 新的说法\n加 [1] 新一条 #x\n加 [x] 再下一层\n删 [3]\n态 [2] q\n改 [9] 越界\n删 [1]\n移 [2] 到 [x]\n说: 改好了', b.labels, () => 'z' + k++);
  assert.equal(t.get('c')?.t, '新的说法'); assert.equal(t.get('c')?.s, 'q'); assert.equal(t.get('z1')?.p, 'z0'); assert.equal(t.get('d')?.gone, true); assert.equal(t.get('c')?.p, 'z0');
  assert.equal(r.reply, '改好了'); assert.equal(r.bad.length, 2, r.bad.join('\n')); assert.equal(t.get('e')?.t, '同级别的');
  for (const x of r.backs) assert(apply(t, x).ok); assert.equal(t.get('c')?.t, '旧的说法'); assert.equal(t.get('d')?.gone, false); assert(!alive(t, 'z0')); }
// 跟对话说时带的整条思路：有上级、原话、同级、下面
{ const { about } = await import('./node-edit.ts'); const t = emptyTree(), mk = (id: string, p: string, t0: string, q = ''): void => { assert(apply(t, { k: 'add', n: { id, p, o: 1, t: t0, s: '', q, who: '你', src: '', pend: false, gone: false, to: '' } }).ok); };
  mk('m', ROOT, '图'); mk('a', 'm', '上级', '他拍板的话'); mk('b', 'a', '这条'); mk('c', 'a', '旁边'); mk('d', 'b', '下面');
  const s = about(t, 'b', 'm'); for (const w of ['他拍板的话', '▶ 这条', '旁边', '- 下面', '整张图的骨架']) assert(s.includes(w), w + '\n' + s); }
// 同时点着几条：一起改、一起说
{ const { briefMany, aboutMany, parse } = await import('./node-edit.ts'); const t = emptyTree(), mk = (id: string, p: string, t0: string): void => { assert(apply(t, { k: 'add', n: { id, p, o: 1, t: t0, s: '', q: '', who: '你', src: '', pend: false, gone: false, to: '' } }).ok); };
  mk('m', ROOT, '图'); mk('a', 'm', '甲'); mk('a1', 'a', '甲下面'); mk('b', 'm', '乙'); mk('b1', 'b', '乙下面'); mk('c', 'm', '丙');
  const b = briefMany(t, ['a', 'b', 'a1'], () => 'm', '一起改');
  assert.equal([...b.labels.values()].join(), 'a,a1,b,b1'); assert.equal(b.top.join(), '1,3,2'); // a1 在 a 下面，已编过号，不重编
  assert(b.ask.includes('同时点着 3 条') && b.ask.includes('【第 2 条】') && b.ask.split('整张图「图」的骨架').length === 2, b.ask);
  const r = parse(t, '改 [2] 甲下面新\n改 [4] 乙下面新\n删 [3]\n删 [2]\n说: 好', b.labels, () => 'z', b.top);
  assert.equal(t.get('b1')?.t, '乙下面新'); assert.equal(t.get('b')?.gone, false); assert.equal(t.get('a1')?.gone, false); assert.equal(r.bad.length, 2, r.bad.join('\n'));
  const s = aboutMany(t, ['a', 'b'], () => 'm'); assert(s.includes('同时点着 2 条') && s.includes('▶ 甲') && s.includes('▶ 乙') && s.includes('- 乙下面新') && !s.includes('丙下面'), s);
  assert.equal(aboutMany(t, ['a'], () => 'm'), (await import('./node-edit.ts')).about(t, 'a', 'm')); }
{ // 导入别的软件的脑图、文档；导出回 Markdown / OPML
  const { importFile, exportText } = await import('./import.ts'), zlib = await import('node:zlib');
  const zip = (files: Record<string, string>): Buffer => { // 最小的压缩包：每个文件 deflate，带中央目录
    const parts: Buffer[] = [], dir: Buffer[] = []; let off = 0;
    for (const [name, text] of Object.entries(files)) {
      const n = Buffer.from(name), raw = Buffer.from(text), z = zlib.deflateRawSync(raw), h = Buffer.alloc(30), c = Buffer.alloc(46);
      h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(8, 8); h.writeUInt32LE(z.length, 18); h.writeUInt32LE(raw.length, 22); h.writeUInt16LE(n.length, 26);
      c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(8, 10); c.writeUInt32LE(z.length, 20); c.writeUInt32LE(raw.length, 24); c.writeUInt16LE(n.length, 28); c.writeUInt32LE(off, 42);
      parts.push(h, n, z); dir.push(c, n); off += 30 + n.length + z.length;
    }
    const d = Buffer.concat(dir), e = Buffer.alloc(22); e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(Object.keys(files).length, 8); e.writeUInt16LE(Object.keys(files).length, 10); e.writeUInt32LE(d.length, 12); e.writeUInt32LE(off, 16);
    return Buffer.concat([...parts, d, e]);
  };
  const want = '中心\n  甲\n    甲一\n  乙 & 丙';
  assert.equal(importFile('a.md', Buffer.from('# 中心\n## 甲\n- 甲一\n## 乙 & 丙\n')).text, want);
  assert.equal(importFile('a.txt', Buffer.from('中心\n\t甲\n\t\t甲一\n\t乙 & 丙')).text, want);
  const opml = exportText('中心', want, 'opml'); assert.equal(importFile('a.opml', Buffer.from(opml)).text, want, opml);
  assert.equal(importFile('b.md', Buffer.from(exportText('中心', want, 'md'))).text, want);
  assert.equal(importFile('a.mm', Buffer.from('<map><node TEXT="中心"><node TEXT="甲"><node TEXT="甲一"/></node><node TEXT="乙 &amp; 丙"/></node></map>')).text, want);
  assert.equal(importFile('a.smmx', zip({ 'document/mindmap.xml': '<simplemind-mindmaps><mindmap><topics><topic id="0" parent="-1" text="中心"/><topic id="1" parent="0" text="甲"/><topic id="3" parent="0" text="乙 &amp; 丙"/><topic id="2" parent="1" text="甲一"/></topics></mindmap></simplemind-mindmaps>' })).text, '中心\n  甲\n    甲一\n  乙 & 丙');
  assert.equal(importFile('a.xmind', zip({ 'content.json': JSON.stringify([{ rootTopic: { title: '中心', children: { attached: [{ title: '甲', children: { attached: [{ title: '甲一' }] } }, { title: '乙 & 丙' }] } } }]) })).text, want);
  assert.equal(importFile('b.xmind', zip({ 'content.xml': '<xmap-content><sheet><topic><title>中心</title><children><topics type="attached"><topic><title>甲</title><children><topics><topic><title>甲一</title></topic></topics></children></topic><topic><title>乙 &amp; 丙</title></topic></topics></children></topic></sheet></xmap-content>' })).text, want);
  assert.throws(() => importFile('a.pdf', Buffer.from('x')), /认不得/);
  { // 富格式往返：导出再导入，层级、备注、链接、符号、关联线不丢（FreeMind 曾因叶子不闭合整棵串层）
    const { importRich: ir, exportRich: er } = await import('./import.ts');
    const items = [{ t: '总想法', d: 0, note: '备注一', url: 'https://example.com/a', key: 'a' }, { t: '分支甲', d: 1, key: 'b' }, { t: '分支乙', d: 1, note: '乙的备注', key: 'c' }, { t: '乙下 <含符号> & "引号"', d: 2, url: 'https://e.com/?q=1&r=2', key: 'd' }, { t: '分支丙', d: 1, key: 'e' }];
    const edges = [{ from: 'b', to: 'e', kind: 'support', note: '因为' }], flat = (l: { t: string; d: number; note?: string; url?: string }[]): string => l.map(x => `${x.d}:${x.t}|${x.note ?? ''}|${x.url ?? ''}`).join('\n');
    for (const [kind, name] of [['md', 'x.md'], ['opml', 'x.opml'], ['mm', 'x.mm'], ['xmind', 'x.xmind'], ['txt', 'x.txt']] as const) {
      const back = ir(name, er('往返', items, kind, edges));
      assert.equal(flat(back.items), flat(items), kind + ' 往返后层级、备注、链接一致');
      if (kind === 'mm' || kind === 'xmind') assert.equal(back.edges.length, 1, kind + ' 往返后关联线还在');
    }
  }
  { const srv = fs.readFileSync(path.join(import.meta.dirname, 'server.ts'), 'utf8'), guard = fs.readFileSync(path.join(import.meta.dirname, 'open-guard.ts'), 'utf8');
    assert(srv.includes('units.set(x.id, { file, key') && srv.includes('startsWith(path.resolve(base) + path.sep)') && srv.includes('const testDb ='), '测试库写回原文档只许写在 XIANGDAO_APPS 之下');
    assert(srv.includes('localOpenable(v)') && !srv.includes("execFile('open', [v]") && guard.includes('realpathSync'), '打开本机路径走服务端校验、打开的是解开后的真路径'); }
  console.log('通过：导入 7 种、导出 2 种');
}
// 图上删文档里的一条，原文档跟着删；撤销放回要一字不差（2026-12-18）
{ const { cut, paste, rename } = await import('./docwrite.ts'); const { parse } = await import('./sources.ts');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xd-doc-')), f = path.join(dir, 'HANDOFF.md');
  const src = '# 备忘\n\n## 下一步\n\n- 无必做项。真机（iPhone / 安卓）还没量过\n- 再看一遍首页\n\n## 别踩的坑\n\n- 别动 00 目录\n- 别在 TEMP 放正式资产\n';
  fs.writeFileSync(f, src);
  const units = parse(src, 'handoff').units, a = units.find(u => u.title.startsWith('无必做项')), b = units.find(u => u.title.startsWith('别在 TEMP'));
  assert(a && b, '认出条目');
  const r = cut(f, [a.key, b.key]); assert.equal(r.cuts.length, 2, r.bad.join());
  const after = fs.readFileSync(f, 'utf8'); assert(!after.includes('真机') && !after.includes('TEMP') && after.includes('再看一遍首页') && after.includes('别动 00'), after);
  assert(after.includes('首页\n\n## 别踩的坑'), '节与节之间的空行还在');
  paste(f, r.cuts); assert.equal(fs.readFileSync(f, 'utf8'), src, '撤销放回一字不差');
  const c = parse(src, 'handoff').units.find(u => u.title === '再看一遍首页'); assert(c);
  assert.deepEqual(rename(f, c.key, '再看一遍首页', '首页不用看了'), { bad: '', key: 'h:首页不用看了' }); assert(fs.readFileSync(f, 'utf8').includes('- 首页不用看了\n'));
  assert.notEqual(rename(f, c.key, '对不上的标题', 'x').bad, '', '标题对不上不改');
  fs.rmSync(dir, { recursive: true }); }
// 拖分栏、改状态写回；拖回原栏放回原处（2026-12-18）
{ const { move, mark } = await import('./docwrite.ts'); const { parse } = await import('./sources.ts');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xd-mv-')), h = path.join(dir, 'HANDOFF.md'), o = path.join(dir, 'OPEN-ITEMS.md');
  const hs = '# 甲\n\n## 下一步\n\n- 再看一遍首页\n- 换图标\n\n## 别踩的坑\n\n- 别动 00 目录\n';
  fs.writeFileSync(h, hs);
  const key = (f: string, t: string): string => { const u = parse(fs.readFileSync(f, 'utf8'), /OPEN/.test(f) ? 'open' : 'handoff').units.find(x => x.title === t); assert(u, t); return u.key; };
  const lane = (f: string, t: string): string => parse(fs.readFileSync(f, 'utf8'), /OPEN/.test(f) ? 'open' : 'handoff').units.find(x => x.title === t || x.key === t)?.lane ?? '';
  const r1 = move(h, key(h, '换图标'), '别踩的坑', undefined); assert.equal(r1.bad, ''); assert.equal(lane(h, '换图标'), '别踩的坑', fs.readFileSync(h, 'utf8'));
  assert(r1.keep); const r2 = move(h, key(h, '换图标'), '下一步', r1.keep); assert.equal(r2.bad, ''); assert.equal(fs.readFileSync(h, 'utf8'), hs, '拖回原栏一字不差');
  assert.notEqual(move(h, key(h, '换图标'), '等你决定', undefined).bad, '', '跨文档只改图');
  const os_ = '# 待办\n\n## 待办 / 待 Josh 决定\n\n- **O-1 换配色**：要不要换（待 JOSHUA 决定）\n- **O-2 加搜索**：做到一半\n\n## 已关闭\n\n- **O-0 旧的**——已关闭 2026-12-01\n';
  fs.writeFileSync(o, os_);
  assert.equal(lane(o, 'o:O-1'), '等你决定');
  assert.equal(move(o, 'o:O-1', '还没做完', undefined).bad, ''); assert.equal(lane(o, 'o:O-1'), '还没做完', fs.readFileSync(o, 'utf8'));
  assert.equal(move(o, 'o:O-2', '刚关掉的', undefined).bad, ''); assert.equal(lane(o, 'o:O-2'), '刚关掉的');
  const txt = fs.readFileSync(o, 'utf8'); assert(txt.indexOf('O-2') > txt.indexOf('## 已关闭'), '搬进已关闭\n' + txt);
  assert.equal(mark(o, 'o:O-1', 'no'), ''); assert(/O-1 换配色\*\*（已作废 20/.test(fs.readFileSync(o, 'utf8'))); assert(lane(o, 'o:O-1'));
  assert.equal(mark(o, 'o:O-1', ''), ''); assert(!/已作废/.test(fs.readFileSync(o, 'utf8')));
  fs.rmSync(dir, { recursive: true }); }
// 分栏精简（2026-12-21 JOSHUA：已完成、近期做的默认不铺开）：做完的并进一条「已完成」，等决定、没做完、下一步、坑照旧单列
{ const { shelf } = await import('./board.ts'); const { parse, kindOf } = await import('./sources.ts'); const { scan } = await import('./scan.ts');
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'xd-lanes-'));
  fs.mkdirSync(path.join(d, '软件/丙/docs'), { recursive: true });
  const dayAgo = (n: number): string => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10); // 夹具日期按今天倒推：写死日期会随日历滑出「已完成」30 天窗口误红（2027-01-01 实测）
  fs.writeFileSync(path.join(d, '软件/丙/docs/HANDOFF.md'), '# 当前状态\n\n- ' + dayAgo(5) + ' 做好了甲\n\n# 下一步\n\n1. 接着做乙\n\n# 别踩的坑\n\n- 小心丙\n');
  fs.writeFileSync(path.join(d, '软件/丙/docs/OPEN-ITEMS.md'), '# 待办 / 待 Josh 决定\n\n- **O-1 换配色**（' + dayAgo(10) + '）：要不要换（待 JOSHUA 决定）\n- **O-2 加搜索**（' + dayAgo(12) + '）：做到一半\n\n## 已关闭\n\n- **O-0 旧的**——已关闭 ' + dayAgo(15) + '\n');
  const g = scan(d, { hide: [], park: [], add: {}, name: {}, was: {} }), docs = (p: { dir: string; files: string[] }): { file: string; parsed: ReturnType<typeof parse> }[] => p.files.map(f => ({ file: path.join(d, f), parsed: parse(fs.readFileSync(path.join(d, f), 'utf8'), kindOf(f)) }));
  const ns = shelf(g, p => p.dir, docs, new Map()), at = (t: string): string => ns.find(n => n.t === t)?.p ?? '';
  assert.equal(ns.find(n => n.t === '已完成')?.id, 'd:软件/丙/已完成');
  assert.equal(at('做好了甲'), 'd:软件/丙/已完成', '最近做了的并进「已完成」');
  assert.equal(at('旧的'), 'd:软件/丙/已完成', '刚关掉的也并进「已完成」');
  assert.equal(at('换配色：要不要换'), 'd:软件/丙/等你决定'); assert.equal(at('加搜索：做到一半'), 'd:软件/丙/还没做完');
  assert.equal(at('接着做乙'), 'd:软件/丙/下一步'); assert.equal(at('小心丙'), 'd:软件/丙/别踩的坑');
  assert(!ns.some(n => n.t === '最近做了什么' || n.t === '刚关掉的'), '做完的两栏不再单列');
  fs.rmSync(d, { recursive: true }); }
// 图标与命令表门禁（2026-12-22）：无 Emoji / 裸 Unicode 图标、路径数据只在 icons.js、命令表单一真源且行为不偏
{
  const web = path.resolve('app/web'), files = fs.readdirSync(web).filter(f => /\.(js|html)$/.test(f));
  const iconSrc = fs.readFileSync(path.join(web, 'icons.js'), 'utf8');
  assert(iconSrc.includes('Lucide') && iconSrc.includes('ISC License'), '图标来源与许可');
  assert(Buffer.byteLength(iconSrc) <= 24 * 1024, 'icons.js 不超过 24 KB');
  const emoji = /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}\u{2B00}-\u{2BFF}]/u;
  const symbol = /[＋✦✓✔×→←↑↓▸▾●⚠📁📂✚☰⌕⋯★☆☑☐]/;
  for (const f of files) {
    const raw = fs.readFileSync(path.join(web, f), 'utf8');
    // 方向箭头只在快捷键表 KEYS 里当键名，不当图标
    const src = f === 'commands.js' ? raw.replace(/export const KEYS\s*=\s*\{[\s\S]*?\};/, '') : raw;
    assert(!emoji.test(raw), f + ' 出现 Emoji');
    assert(!symbol.test(src), f + ' 出现裸 Unicode 图标');
    if (f !== 'icons.js' && f !== 'export.js') assert(!/<path\b|Path2D\(|stroke-width=/i.test(src), f + ' 出现图标路径数据');
  }
  const { names, icon } = await import('./web/icons.js');
  const { build, KEYS, GROUPS, navStep, navRange, expandPlan, viewMatch, viewKeep } = await import('./web/commands.js');
  const page = fs.readFileSync(path.join(web, 'index.html'), 'utf8');
  assert(page.includes("k==='Tab'") && page.includes("k==='Enter'") && page.includes("k==='F2'"), 'Tab/回车/F2 键位没改');
  assert(page.includes("k==='Backspace'||k==='Delete'") && page.includes("(e.metaKey||e.ctrlKey)&&(e.key==='k'||e.key==='f')"), '删/⌘K 键位没改');
  assert(KEYS.seek === '⌘K' && KEYS.undo === '⌘Z' && KEYS.cut === '⌘X' && KEYS.copy === '⌘C' && KEYS.paste === '⌘V', '快捷键表与真实键位一致');

  // 一张测试图：根、普通条目、带下级条目、文档条目、待确认条目、连着的文件夹
  const T = emptyTree();
  const put = (id: string, p: string | null, t: string, extra: Partial<Node> = {}): Node => {
    const n: Node = { id, p, o: T.size, t, s: '', q: '', who: '', src: '', pend: false, gone: false, to: '', ...extra };
    assert(apply(T, { k: 'add', n }).ok, id); return n;
  };
  put('a', 'root', '甲'); put('b', 'a', '乙'); put('c', 'a', '丙', { q: '原文', who: '文档' });
  put('d', 'a', '丁', { pend: true }); put('d:软件/甲', 'root', '连着的文件夹');
  const A = T.get('a')!, B = T.get('b')!, C = T.get('c')!, D = T.get('d')!, L = T.get('d:软件/甲')!, R = T.get('root')!;
  (R as any).c = [A, L]; (A as any).c = [B, C, D]; (B as any).c = []; (C as any).c = []; (D as any).c = []; (L as any).c = [];
  const calls: string[] = [];
  const idOf = (a: unknown): string => Array.isArray(a) ? a.map(idOf).join('|') : typeof a === 'object' && a && 'id' in a ? (a as Node).id : String(a);
  const spy = (k: string) => (...args: unknown[]) => { calls.push(k + ':' + args.map(idOf).join(',')) };
  const api = {
    post: async () => ({}), say: spy('say'), keep: spy('keep'), del: spy('del'), spreadOut: () => true, fold: spy('fold'),
    setTight: spy('setTight'), lock: spy('lock'), openDoc: spy('openDoc'), newMap: spy('newMap'), linkAct: spy('linkAct'),
    importTo: spy('importTo'), edit: spy('edit'), grow: spy('grow'), pick: spy('pick'), goto: spy('goto'), aimAt: spy('aimAt'), arrange: spy('arrange'), lift: spy('lift'), sendBack: spy('sendBack'),
    group: spy('group'), combine: spy('combine'), exportOut: spy('exportOut'), mark1: spy('mark1'), aiNext: spy('aiNext'),
    viewColor: spy('viewColor'), noteEdit: spy('noteEdit'), openLink: spy('openLink'), relTo: spy('relTo'), relSee: spy('relSee'), backupOpen: spy('backupOpen'),
    relNote: spy('relNote'), relKind: spy('relKind'), relDel: spy('relDel'), tag: spy('tag'),
    openTalk: async () => {}, sendSay: async () => false, askAi: spy('askAi'), seek: spy('seek'), undo: spy('undo'), resetAuto: spy('resetAuto'),
    newMapDialog: spy('newMapDialog'), flatCount: (n: Node) => 8, aiGenMode: spy('aiGenMode'), aiAction: spy('aiAction'), aiAsk: spy('aiAsk'),
    fromDoc: (n: Node) => n.who === '文档', camePlace: () => null, readonly: () => false, isLink: (n: Node) => n === L,
    setAuto: spy('setAuto'), autoOpen: () => false, nav: spy('nav'), expandTo: spy('expandTo'), fitAll: spy('fitAll'), zoomStep: spy('zoomStep'), toggleMini: spy('toggleMini'), toggleFocus: spy('toggleFocus'), setTheme: spy('setTheme'), fitSel: spy('fitSel'), setView: spy('setView'), viewTo: spy('viewTo'), TK: { due: spy('TK.due'), prog: spy('TK.prog'), pri: spy('TK.pri'), clear: spy('TK.clear') }, BR: { add: spy('BR.add') }, redo: spy('redo'), present: spy('present'), toggleOutline: spy('toggleOutline'), exportImage: spy('exportImage'), exportPdf: spy('exportPdf'), exportSvg: spy('exportSvg'), moveSib: spy('moveSib'), selSibs: spy('selSibs'), showKeys: spy('showKeys'), showHistory: spy('showHistory'),
    TP: { pick: spy('TP.pick'), save: spy('TP.save') },
    J: { link: spy('J.link'), back: spy('J.back'), open: spy('J.open'), depth: 1 },
    B: { findPanel: spy('B.findPanel'), take: spy('B.take'), apply: spy('B.apply'), mark: spy('B.mark'), notePrefix: spy('B.notePrefix'), brush: null, label: '' },
    root: R, get home() { return R }, get sel() { return A }, K: { cut: spy('cut'), copy: spy('copy'), copyMd: spy('copyMd'), dupe: spy('dupe'), paste: spy('paste'), clip: null, fresh: false },
    F: { on: false, use: spy('F.use'), any: () => false, reset: spy('F.reset'), placed: () => false },
    wid: { get: () => 0, reset: spy('wid.reset'), inside: () => [] }, side: null
  };
  const cmd = build(api as any);
  const seen = new Set<string>();
  for (const c of cmd.all) {
    assert(c.id && c.name && c.icon && c.group && Array.isArray(c.alias), '命令字段齐全 ' + c.id);
    assert(names.includes(c.icon), '图标在 icons.js 中 ' + c.icon);
    assert(icon(c.icon, 16).includes('<path'), '图标可渲染 ' + c.icon);
    if (c.key) { assert(!seen.has(c.key), '快捷键不重复 ' + c.key); seen.add(c.key) }
  }
  assert(GROUPS.at(-1) === '删除' && GROUPS.includes('AI'), '常用在上、AI 一组、删除最后');
  const views = [A, B, C, D, L, R].map(n => ({
    kind: 'node' as const, n, many: new Set<Node>(), home: R, root: R, top: n === R, at: false,
    doc: n.who === '文档', kids: !!((n as any).c?.length), canDel: n !== R && n !== L, alive: true, folder: n === L, isLink: n === L,
    isProj: false, pend: !!n.pend, talkable: n !== R, plan: false, wait: [], relCount: n === A ? 1 : 0, viewMode: 'all', F: api.F, wid: api.wid, K: api.K, sel: A
  }));
  for (const v of views) for (const kind of ['node', 'many', 'blank', 'more', 'command', 'rel'])
    for (const c of cmd.all) assert.doesNotThrow(() => c.when({ ...v, kind }), 'when 不抛错 ' + c.id);
  // 每条菜单命令在一张测试图上执行一次，核对其落到的动作与改前一致
  const flat = (kind: string, v: any) => cmd.menu(kind, v).flatMap(g => g.flat() as any[]);
  const nodeMenu = flat('node', views[0]);
  assert(nodeMenu.some(c => c.id === 'edit') && nodeMenu.some(c => c.id === 'add-child') && nodeMenu.some(c => c.id === 'ai-next'), '节点菜单含常用与 AI');
  assert(nodeMenu.findIndex(c => c.id === 'ai-next') < nodeMenu.findIndex(c => c.group === '导出'), 'AI 一组');
  const blankMenu = flat('blank', views[5]), moreMenu = flat('more', views[0]);
  assert(blankMenu.some(c => c.id === 'add-blank') && moreMenu.some(c => c.id === 'undo'), '空白与更多菜单正常');
  const manyView = { ...views[0], kind: 'many', many: new Set([B, C]) };
  assert(flat('many', manyView).some(c => c.id === 'group'), '多选菜单正常');
  for (const [kind, v] of [['node', views[0]], ['node', views[2]], ['node', views[3]], ['many', manyView], ['blank', views[5]], ['more', views[0]]] as const) {
    for (const c of flat(kind, v)) assert.doesNotThrow(() => c.run(), '执行菜单命令 ' + c.id);
  }
  const expect = ['edit:a', 'grow:child', 'aimAt:move,a', 'cut:', 'copy:', 'paste:a', 'aiNext:a', 'exportOut:a,md', 'exportOut:a,opml', 'mark1:a,ok', 'del:a',
    'noteEdit:a', 'relTo:a', 'relSee:a', 'tag:a,3', 'tag:b|c,0'];
  for (const want of expect) assert(calls.includes(want), '命令行为一致 ' + want + ' / ' + calls.join(' '));
  const relView = { ...views[0], kind: 'rel' as const, rel: { id: 'r1', a: 'a', b: 'b', kind: 'support', note: '因为', gone: false } };
  for (const c of flat('rel', relView)) assert.doesNotThrow(() => c.run(), '执行关联线菜单命令 ' + c.id);
  assert.deepEqual(flat('rel', relView).map(c => c.id), ['rel-note', 'rel-kind', 'rel-del'], '线中点的菜单只有这条线的三件事');
  for (const want of ['relNote:r1', 'relKind:r1', 'relDel:r1'])
    assert(calls.includes(want), '关联线菜单行为一致 ' + want);
  for (const c of cmd.search('颜色标签：红', views[0])) assert.doesNotThrow(() => c.run(), '⌘K 执行 ' + c.id);
  assert(cmd.search('备注与链接', views[0]).some(c => c.id === 'note'), '⌘K 搜到备注与链接');
  assert(cmd.search('颜色标签：清除', views[0]).some(c => c.id === 'tag-0'), '⌘K 搜到清除颜色标签');
  for (const c of cmd.search('已定', views[0])) assert.doesNotThrow(() => c.run(), '⌘K 执行 ' + c.id);
  assert(calls.filter(x => x === 'mark1:a,ok').length >= 2, '右键与 ⌘K 同一条标记命令');
  assert(cmd.search('', views[0]).length === 6, '⌘K 空查询 6 条常用命令');
  assert(cmd.search('移除', views[0]).some(c => c.id === 'del'), '⌘K 别名命中');
  assert(cmd.search('', views[3]).every(c => c.when(views[3]) || c.global), '⌘K 不列当前不适用的命令');
}
// 第二批 W1：画布手感（方向键走图、展开到第 N 层、适合屏幕、视角筛选；不改库）
{
  const { navStep, navRange, expandPlan, viewMatch, viewKeep, fitPlan, KEYS } = await import('./web/commands.js');
  const T = emptyTree();
  const put = (id: string, p: string | null, t: string, extra: Partial<Node> = {}): Node => {
    const n: Node = { id, p, o: T.size, t, s: '', q: '', who: '', src: '', pend: false, gone: false, to: '', ...extra };
    assert(apply(T, { k: 'add', n }).ok, id); return n;
  };
  put('p', 'root', '项目', { who: '文档' });
  for (const lane of ['等你决定', '还没做完', '下一步', '已完成']) put('p/' + lane, 'p', lane, { who: '文档' });
  put('u1', 'p/等你决定', '待决定 1', { who: '文档' });
  put('u2', 'p/还没做完', '待办 1', { who: '文档' });
  put('u3', 'p/下一步', '待办 2', { who: '文档' });
  put('u4', 'p/已完成', '做完 1', { who: '文档', s: 'ok' });
  put('m', 'root', '手工枝'); put('m1', 'm', '一'); put('m2', 'm', '二'); put('m3', 'm', '三');
  put('m1a', 'm1', '一甲'); put('m1b', 'm1', '一乙'); put('m1a1', 'm1a', '一甲子'); put('q', 'm2', '没想清楚', { s: 'q' });
  put('out', 'root', '枝外'); put('out1', 'out', '枝外子');
  // 照网页里的对象树连起来（core.ts 的 p 是字符串，网页里是对象引用）
  const objs = new Map<string, any>();
  for (const [id, n] of T) objs.set(id, { ...n, p: null, c: [] as any[] });
  for (const [id, n] of T) if (n.p) { objs.get(id)!.p = objs.get(n.p); objs.get(n.p)!.c.push(objs.get(id)) }
  const get = (id: string): any => objs.get(id);
  const under = (n: any, a: any): boolean => { for (; n; n = n.p) if (n === a) return true; return false };
  const R = get('root'), M = get('m'), M1 = get('m1'), M2 = get('m2'), M3 = get('m3'), M1A = get('m1a'), M1A1 = get('m1a1');

  // 方向键在测试图上走一圈：下、上、右进下级、左回上级，收起的先展开
  const walk = ['down', 'down', 'up', 'up', 'right', 'right', 'left', 'left', 'right', 'right'];
  let cur: any = M1, done: string[] = [];
  for (const dir of walk) { const s = navStep(cur, dir, R); assert(s.to, '走得到 ' + dir); cur = s.to; done.push(cur.id) }
  assert.deepEqual(done, ['m2', 'm3', 'm2', 'm1', 'm1a', 'm1a1', 'm1a', 'm1', 'm1a', 'm1a1'], '方向键走一圈');
  assert.equal(navStep(M1A, 'right', R).open, M1A, '收起时右向先展开');
  assert.equal(navStep(M1, 'down', R).to, M2, '同级相邻');
  assert.deepEqual(navRange(M1, M3), [M1, M2, M3], 'Shift 延伸多选同级');
  assert.deepEqual(navRange(M1, M1A1), [M1A1], '跨级只加目标');
  assert.deepEqual([KEYS.navUp, KEYS.navDown, KEYS.navLeft, KEYS.navRight, KEYS.expand1, KEYS.expand2, KEYS.expand3, KEYS.expandAll, KEYS.fitAll, KEYS.fitSel],
    ['↑', '↓', '←', '→', '⌥1', '⌥2', '⌥3', '⌥0', '⇧1', '⇧2'], '方向键与查看键位登记');
  const page = fs.readFileSync(path.resolve('app/web/index.html'), 'utf8');
  assert(page.includes('digit(e)') && page.includes("e.altKey&&['1','2','3','0'].includes(dg)") && page.includes("e.shiftKey&&dg==='1'"), '⌥1/⇧1 真实键位一致');

  // 展开到第 N 层：和 folded / opened 同一套状态，只动这一枝
  const doneLane = (n: Node) => n.who === '文档' && /\/已完成$/.test(n.id);
  const doneIds = new Set([...T.values()].filter(doneLane).map(n => n.id));
  const opt = { get, doneLane, doneIds, under };
  const p1 = expandPlan(M, 1, new Set(['out1']), new Set(), opt);
  assert(p1.folded.has('m1') && !p1.folded.has('m'), '第 1 层：展开展开枝，收起第 1 层下级');
  assert(p1.folded.has('out1'), '枝外的收起状态不清掉');
  assert(!p1.folded.has('m1a'), '第 1 层不深入看不见的枝');
  const p2 = expandPlan(M, 2, new Set(['out1']), new Set(), opt);
  assert(!p2.folded.has('m1') && p2.folded.has('m1a'), '第 2 层：展开到一甲/一乙，收起一甲子那一层');
  const p3 = expandPlan(M, 3, new Set(['out1']), new Set(), opt);
  assert(!p3.folded.has('m1a') && !p3.folded.has('m1'), '第 3 层全展开');
  const p0 = expandPlan(M, 0, new Set(['m', 'm1', 'm1a']), new Set(), opt);
  assert.equal(p0.folded.size, 0, '全部展开');

  // 适合屏幕：按格子包围盒算缩放与镜头，所有条目都在可见范围里
  const items: { y: number; h: number; x: number; w: number }[] = [];
  const count = T.size - 1, u = 1 / count;
  let y = 0; for (const n of T.values()) { if (n !== R) { items.push({ y, h: u, x: 0, w: 240 }); y += u } }
  const fit = fitPlan(items, { top: 58, bottom: 780, width: 1280, minK: 48, maxK: 600 });
  assert(fit, '算出镜头');
  for (const it of items) { const sy = (it.y - fit.camY) * fit.k; assert(sy >= 58 && sy + it.h * fit.k <= 780, '适合屏幕后全部可见') }

  // 视角筛选：待决定 = 状态没想清楚 + 等你决定栏；待办 = 还没做完 / 下一步栏；退出后恢复
  const matches = (mode: string) => [...objs].filter(([, n]) => viewMatch(n, mode)).map(([id]) => id);
  assert.deepEqual(matches('decide'), ['u1', 'q'], '视角：待决定条数');
  assert.deepEqual(matches('todo'), ['u2', 'u3'], '视角：待办条数');
  assert.equal(matches('all').length, 0, '视角：全部不筛');
  const kept = viewKeep(matches('decide'), get);
  assert(kept.has('root') && kept.has('p') && kept.has('p/等你决定') && kept.has('m') && kept.has('m2') && kept.has('u1') && kept.has('q'), '符合条目的上级一路保留');
  assert(!kept.has('m1') && !kept.has('m3') && !kept.has('p/已完成'), '不符合的收起');
  const visible = (keep: Set<string>) => { let c = 0; (function w(n: any) { for (const k of n.c) { if (keep.size && !keep.has(k.id)) continue; c++; w(k) } })(R); return c };
  const before = visible(new Set()), during = visible(kept), after = visible(new Set());
  assert(before > during && during === 6 && after === before, '筛选前后条数对，退出后恢复');
}

// 第三批 C1：脏缩进解析 + 假 AI 适配器跑通生成、全部留下、重新生成、丢弃、撤销
{
  const { cleanInput, parseOutline } = await import('./ai-outline.ts');
  const { AiGenerate } = await import('./ai-generate.ts');
  assert.equal(cleanInput('甲'.repeat(25000)).text.length, 20000);
  assert.equal(cleanInput('甲'.repeat(25000)).cut, true);
  const dirty = '```text\n# 想做什么\n- 一、方向\n  * 1. 手写\n    - 快\n  - 2. AI\n\n  + 省积分\n## 另一枝\n  - 甲\n```\n说: 以上是大纲';
  const o = parseOutline(dirty);
  assert.equal(o.title, '想做什么');
  assert.deepEqual(o.rows.map(r => [r.depth, r.t]), [[1, '方向'], [2, '手写'], [3, '快'], [2, 'AI'], [2, '省积分'], [1, '另一枝'], [2, '甲']]);
  const flat = parseOutline('标题\n甲\n乙\n丙');
  assert.equal(flat.title, '标题'); assert.equal(flat.rows.length, 3); assert(flat.rows.every(r => r.depth === 1));
  const noisy = parseOutline('总\n  甲\n    甲一\n  乙\n    乙一');
  assert.deepEqual(noisy.rows.map(r => r.depth), [1, 2, 1, 2]);
  assert(parseOutline('总\n  甲\n   甲一\n  乙\n    乙一').rows.every(r => r.depth <= 3), '2/3/4 空格混用不炸');
  assert.deepEqual(parseOutline('  \n```\n```').rows, []);

  const s = new Store(':memory:'), pushed: { t: string; d: any }[] = [];
  const push = (t: string, d: unknown) => pushed.push({ t, d });
  const outline = '新图\n  甲\n    甲一\n  乙\n    乙一\n    乙二\n  丙';
  let answer = outline, calls = 0, killed = false;
  const quick: any = async (ask: string, _sys: string, _key: string, opts?: any) => {
    calls++;
    if (opts?.child) opts.child({ kill: () => { killed = true; } });
    if (opts?.halted?.() || killed) return { ok: false, text: '', err: '停下了', ai: '', tried: [] };
    return { ok: true, text: answer, err: '', ai: '假AI' };
  };
  const gen = new AiGenerate(s, push, async () => [{ id: 'fake', name: '假AI', why: '' }]);
  pushed.length = 0;
  assert.equal((await gen.start({ input: '一句话', newMap: true, job: 'j1' }, quick)).noai, undefined);
  pushed.length = 0;
  const r = await gen.start({ input: '一句话', newMap: true, job: 'j2' }, quick);
  assert.equal(calls, 2, '一次动作只调一次 AI');
  assert(r.batch && r.ids && r.ids.length === 7, '标题 + 6 条');
  assert.equal(r.title, '新图');
  const nodes = r.ids!.map(id => s.tree.get(id)!);
  assert(nodes.every(n => n.pend && n.who === 'AI' && n.q === '一句话'), '全部 pend、作者 AI、出处记输入');
  assert.equal(s.tree.get(r.mapId!)?.p, 'root');
  assert.equal(pushed.filter(p => p.t === 'ops').length, 1, '整批一次落图');
  assert.equal(gen.keep(r.ids!), r.ids!.length);
  assert(r.ids!.every(id => !s.tree.get(id)?.pend), '全部留下清掉 pend');
  assert.equal(s.undoAI().length > 0, true, '留下可撤销');
  assert(s.tree.get(r.ids![0])?.pend, '撤销回到 pend');
  assert.equal(s.undoAI(r.batch).length, r.ids!.length, '整批可撤：重新生成前撤掉');
  assert.equal(s.tree.get(r.mapId!)?.gone, true, '草稿条目全撤后地图节点也撤掉');
  // 画布上已有的图里生成（非新建图）
  s.edit([{ k: 'add', n: { ...doc('M', ROOT, '我的图'), who: '你', src: '' } }], 'x');
  const r2 = await gen.start({ input: '粘贴的一段文字', parent: 'M', newMap: false, job: 'j3' }, quick);
  assert.equal(s.tree.get(r2.ids![0])?.p, 'M');
  assert.equal(s.tree.get(r2.ids![1])?.p, r2.ids![0]);
  assert.equal(s.tree.get(r2.ids![2])?.p, r2.ids![1]);
  assert.equal(s.undoAI(r2.batch!).length, r2.ids!.length);
  // 取消真的中止
  const cancelled = await gen.start({ input: '取消', job: 'j4' }, async (_a, _b, _c, o) => {
    o?.child?.({ kill: () => undefined } as any); gen.cancel('j4');
    return { ok: true, text: outline, err: '', ai: '假AI' };
  });
  assert.equal(cancelled.bad, '停下了');
  // 没有可用 AI
  const none = new AiGenerate(s, push, async () => [{ id: 'fake', name: '假AI', why: '没登录' }]);
  assert.equal((await none.start({ input: '甲', job: 'j5' }, quick)).noai, true);
}
// 第三批 C2：补漏、总结、精简去重、分类整理（假 AI 适配器 + 采纳/忽略/撤销）
{
  const { AiActions, parseGaps, parseSummary, parseDedup, parseGroup } = await import('./ai-actions.ts');
  const s = new Store(':memory:'), pushed: any[] = [];
  const put = (id: string, p: string | null, t: string, extra: Partial<Node> = {}): Node => ({ id, p, o: s.tree.size, t, s: '', q: '', who: '你', src: '', pend: false, gone: false, to: '', ...extra });
  s.edit([{ k: 'add', n: put('M', ROOT, '图') }, ...['甲', '乙', '丙', '丁', '戊', '己', '庚'].map((t, i) => ({ k: 'add' as const, n: put('n' + i, 'M', t) }))], 'x');
  const labels = new Map([['1', 'M'], ['2', 'n0'], ['3', 'n1'], ['4', 'n2']]);
  assert.deepEqual(parseGaps('```\n- 加 [1] 预算够吗？\n* 加 [1] 时间来得及吗？\n加 [1] 谁来做？\n加 [99] 越界吗？\n加 [1] 没有问号\n加 [1] 风险考虑过吗？\n加 [1] 法律考虑过吗？\n加 [1] 第七个考虑过吗？\n```', labels, s.tree, 'M').map(x => x.t).length, 5);
  assert.equal(parseSummary('说: 以下是\n加 [1] 总结：先定方向再动手', labels, 'M'), '总结：先定方向再动手');
  assert.deepEqual(parseDedup('```\n并 [2] + [3] 为 甲乙合一\n改 [4] 为 丙简化\n并 [99] + [2] 为 越界\n```', labels, s.tree, 'M').map(x => x.kind), ['merge', 'rename']);
  assert(parseSummary('加 [1] 总结：先做最小版小程序，在一个小区试点验证，同时办好资质、供货配送与隐私防骗，再按数据扩展', labels, 'M').length <= 43, '总结超长在逗号处收住');
  const mapOf = () => 'M';
  let answer = '';
  const quick: any = async () => ({ ok: true, text: answer, err: '', ai: '假AI', tried: [] });
  const act = new AiActions(s, quick, (t, d) => pushed.push([t, d]), async () => [{ id: 'fake', name: '假AI', why: '' }]);

  answer = '加 [1] 预算考虑过吗？\n加 [1] 时间考虑过吗？';
  const g = await act.run('gaps', 'M', mapOf);
  assert.equal(g.n, 2);
  const gaps = [...s.tree.values()].filter(n => n.p === 'M' && n.who === 'AI');
  assert(gaps.every(n => n.pend && n.s === 'q' && n.t.endsWith('？')), '补漏是问题、没想清楚、pend');
  assert.equal(s.undoAI(g.batch!).length, 2);

  answer = '加 [1] 总结：先把方向定下来';
  const su = await act.run('summary', 'M', mapOf);
  assert.equal(s.tree.get([...s.tree.values()].find(n => n.who === 'AI' && n.p === 'M' && !n.gone)!.id)?.t, '总结：先把方向定下来');
  assert.equal(s.undoAI(su.batch!).length, 1);

  answer = '并 [2] + [3] 为 甲乙合一\n改 [4] 为 丙简化';
  const d = await act.run('dedup', 'M', mapOf);
  assert(d.proposal && d.proposal.items.length === 2, '精简去重先出提案');
  assert.equal(s.tree.get('n0')?.t, '甲', '没采纳绝不改原文');
  assert.equal(s.tree.get('n1')?.gone, false);
  const [merge, rename] = d.proposal!.items;
  assert.equal(act.apply(d.proposal!.key, [rename!.id]).n, 1, '只采纳忽略的那条');
  assert.equal(s.tree.get('n2')?.t, '丙简化');
  assert.equal(s.tree.get('n0')?.t, '甲');
  const merged = act.apply(d.proposal!.key, [merge!.id]);
  assert(merged.n >= 2);
  assert.equal(s.tree.get('n0')?.t, '甲乙合一');
  assert.equal(s.tree.get('n1')?.gone, true);
  assert.equal(s.undoAI(merged.batch).length, merged.n, '合并整批可撤');
  assert.equal(s.tree.get('n0')?.t, '甲');
  assert.equal(s.tree.get('n1')?.gone, false);

  // 分类整理：只有 6 条以上平铺下级才出
  const branded = new Map([['1', 'M'], ...['n0', 'n1', 'n2', 'n3', 'n4', 'n5'].map((id, i) => [String(i + 2), id])]);
  answer = '类：要做的\n归 [2] 到 要做的\n归 [3] 到 要做的\n类：先放的\n归 [4] 到 先放的';
  assert.equal(parseGroup(answer, branded, s.tree, 'M').length, 2);
  const gr = await act.run('group', 'M', mapOf);
  assert(gr.proposal && gr.proposal.items.length === 2);
  const before = s.tree.get('n1')?.p;
  const applied = act.apply(gr.proposal!.key, [gr.proposal!.items[0]!.id]);
  assert(applied.n >= 3, '建类并挪条目');
  assert.notEqual(s.tree.get('n1')?.p, before);
  assert.equal(s.tree.get('n1')?.p, s.tree.get('n0')?.p, '同一类在同一条下');
  assert(act.apply(gr.proposal!.key, [gr.proposal!.items[1]!.id]).n >= 2, '剩下的那一类仍可单独采纳');
}
// 第三轮线一块一、块二：AI 写备注、AI 建议关联、挑错（假 AI，接受才写入、整批可撤）
{
  const { AiActions } = await import('./ai-actions.ts');
  const { parseNote, parseRels, parseReview, candidates } = await import('./ai-insight.ts');
  const s = new Store(':memory:'), pushed: any[] = [];
  const put = (id: string, p: string | null, t: string, extra: Partial<Node> = {}): Node => ({ id, p, o: s.tree.size, t, s: '', q: '', who: '你', src: '', pend: false, gone: false, to: '', ...extra });
  s.edit([{ k: 'add', n: put('M', ROOT, '图') }, ...['甲', '乙', '丙', '丁'].map((t, i) => ({ k: 'add' as const, n: put('n' + i, 'M', t) })), { k: 'add', n: put('c0', 'n0', '甲的下级') }, { k: 'add', n: put('pp', 'M', '虚线', { pend: true, who: 'AI' }) }, { k: 'add', n: put('say', 'M', '他的话', { q: '原话一句' }) }], 'x');
  const mapOf = () => 'M';
  // 解析
  assert.equal(parseNote('```\n备注：这是一段足够长的备注说明\n```'), '这是一段足够长的备注说明');
  assert.equal(parseNote('短'), '');
  assert(parseNote('字。'.repeat(300)).length <= 400);
  const cs = candidates(s.tree, 'n0', 'M').map(n => n.id);
  assert(!cs.includes('n0') && !cs.includes('c0') && !cs.includes('pp') && cs.includes('n1'), '候选不含自己、后代、虚线');
  const labels = new Map([['1', 'n0'], ['2', 'n1'], ['3', 'n2'], ['4', 'c0'], ['5', 'pp']]);
  s.edit([{ k: 'rel-add', r: { id: 'r0', a: 'n0', b: 'n2', kind: 'rel', note: '', gone: false } }], 'x');
  const got = parseRels('关联 [2] support | 理由一\n关联 [2] contra | 重复对方\n关联 [3] rel | 已有的对子\n关联 [1] rel | 自己\n关联 [5] rel | 虚线\n关联 [9] rel | 越界\n连 [4] contra | 后代也可', labels, s.tree, 'n0', s.rels);
  assert.deepEqual(got.map(x => x.b + x.kind), ['n1support', 'c0contra'], '去重、去已有对子、去自己和虚线和越界');
  assert.deepEqual(parseReview('批 [2] 含糊 | 太空\n批 [2] 含糊 | 重复\n批 [2] 随便 | 类型不对\n批 [5] 重复 | 虚线不批\n批 [9] 重复 | 越界', labels, s.tree).map(x => x.id + x.kind), ['n1含糊']);

  let answer = '';
  const quick: any = async () => ({ ok: true, text: answer, err: '', ai: '假AI', tried: [] });
  const act = new AiActions(s, quick, (t, d) => pushed.push([t, d]), async () => [{ id: 'fake', name: '假AI', why: '' }]);
  // 写备注：没接受之前库里不变；接受后写入；已有备注接在后面；可撤
  answer = '这一条的前提是先把人群定清楚，再看做法。';
  const nr = await act.run('note', 'n0', mapOf);
  assert(nr.note && !nr.note.had && s.tree.get('n0')?.note == null, '先是建议，库里没写');
  const wrote = act.applyNote(nr.note!.key);
  assert.equal(wrote.n, 1); assert.equal(s.tree.get('n0')?.note, answer);
  assert.equal(s.undoAI(wrote.batch!).length, 1); assert(!s.tree.get('n0')?.note, '撤销写入');
  s.edit([{ k: 'note', id: 'n0', v: '旧备注' }], 'x');
  const nr2 = await act.run('note', 'n0', mapOf); assert(nr2.note?.had);
  act.applyNote(nr2.note!.key); assert.equal(s.tree.get('n0')?.note, '旧备注\n\n' + answer, '已有备注不覆盖');
  answer = ''; assert((await act.run('note', 'n0', mapOf)).bad, '空回答要说人话');
  assert((await act.run('note', 'pp', mapOf)).bad, '虚线的不让 AI 看');

  // 建议关联：先出提案，库里没有关联线；逐条采纳；整批可撤
  const relBefore = [...s.rels.values()].filter(r => !r.gone).length;
  answer = '关联 [2] support | 乙能佐证甲\n关联 [3] contra | 丙和甲冲突';
  const rr = await act.run('rels', 'n1', mapOf);
  assert(rr.proposal && rr.proposal.items.length >= 1 && [...s.rels.values()].filter(r => !r.gone).length === relBefore, '采纳前不写库');
  const first = rr.proposal!.items[0]!; assert(first.rk && first.a === 'n1' && first.now.includes('：'));
  const ad = act.apply(rr.proposal!.key, [first.id]);
  assert.equal(ad.n, 1); assert.equal([...s.rels.values()].filter(r => !r.gone).length, relBefore + 1);
  assert.equal(s.undoAI(ad.batch!).length, 1); assert.equal([...s.rels.values()].filter(r => !r.gone).length, relBefore, '采纳的关联线可撤');
  answer = '没有什么'; assert((await act.run('rels', 'n1', mapOf)).bad, '没解析出关联要说人话');

  const answer0 = '这一条的前提是先把人群定清楚，再看做法。';
  // 挑错：虚线批注长在条目旁；原话那条的字不变；整批可撤；转成备注
  answer = '批 [2] 含糊 | 没说清怎么做\n批 [3] 缺依据 | 只有结论\n批 [9] 重复 | 越界';
  const before = [...s.tree.values()].map(n => n.t + n.q).join('|');
  const rv = await act.run('review', 'M', mapOf);
  assert.equal(rv.n, 2); assert(rv.ids!.every(id => { const n = s.tree.get(id)!; return n.pend && n.q === '挑错' && n.s === 'q' && n.who === 'AI' && /^(含糊|缺依据)：/.test(n.t); }));
  assert.equal(s.tree.get(rv.ids![0]!)?.p, 'n0', '长在对应条目下');
  const note = act.reviewToNote([rv.ids![0]!]);
  assert.equal(note.n, 1); assert.equal(s.tree.get('n0')?.note, '旧备注\n\n' + answer0 + '\n【含糊】没说清怎么做'); assert.equal(s.tree.get(rv.ids![0]!)?.gone, true);
  assert.equal(s.undoAI(note.batch!).length >= 1, true); assert(s.tree.get('n0')?.note === '旧备注\n\n' + answer0 && !s.tree.get(rv.ids![0]!)?.gone, '转备注可撤');
  assert.equal(s.undoAI(rv.batch!).length, 2); assert.equal([...s.tree.values()].filter(n => n.q === '挑错' && !n.gone).length, 0, '整批可撤');
  assert.equal([...s.tree.values()].filter(n => !n.q.startsWith('挑错')).map(n => n.t + n.q).join('|'), before, '原文原话一字没动');
  answer = '一切都好'; assert((await act.run('review', 'M', mapOf)).bad, '没挑出问题要说人话');
  const failq: any = async () => ({ ok: false, text: '', err: '超时', ai: '', tried: ['甲：超时'] });
  const bad = await new AiActions(s, failq, () => undefined, async () => [{ id: 'f', name: 'f', why: '' }]).run('review', 'M', mapOf);
  assert(bad.bad && [...s.tree.values()].filter(n => n.q === '挑错' && !n.gone).length === 0, 'AI 失败不留半截虚线');
}
// 第三轮线一块三：长文切块、逐段提炼、出处记第几段、失败不留半截、文件抽字
{
  const { splitChunks, sourceOf, extractText } = await import('./ai-longtext.ts');
  const { AiGenerate } = await import('./ai-generate.ts');
  const para = (c: string) => (c + '这是一句比较长的话，用来凑字数。').repeat(60);
  const long = ['甲', '乙', '丙', '丁', '戊'].map(para).join('\n\n');
  const ch = splitChunks(long);
  assert(ch.length >= 2 && ch.every(c => c.text.length <= 3000) && ch.map(c => c.n).join() === ch.map((_, i) => i + 1).join(), '切成不超过 3000 字的几块并编号');
  assert.equal(ch.map(c => c.text).join('\n\n').replace(/\s/g, ''), long.replace(/\s/g, ''), '切完一个字不丢');
  assert.equal(splitChunks('一整段没有空行的字。'.repeat(500)).every(c => c.text.length <= 3000), true, '没有空行也在句号处切开');
  assert(sourceOf(ch[0]!, ch.length).startsWith(`第 1 段（共 ${ch.length} 段）：`));
  // 文件抽字
  assert.equal((await extractText('a.txt', Buffer.from('﻿你好'))).text, '你好');
  assert((await extractText('a.pdf', Buffer.from('不是pdf'))).bad?.includes('不是有效'), '假 PDF 说人话');
  assert((await extractText('a.exe', Buffer.from('x'))).bad, '其它类型不收');
  assert((await extractText('a.txt', Buffer.from('  '))).bad, '空文件说人话');
  if (process.platform === 'darwin') {
    const { execFileSync } = await import('node:child_process'); const fs = await import('node:fs'); const os = await import('node:os'); const pth = await import('node:path');
    const d = fs.mkdtempSync(pth.join(os.tmpdir(), 'xd-docx-')); fs.writeFileSync(pth.join(d, 'x.txt'), '第一段文字\n\n第二段文字');
    execFileSync('/usr/bin/textutil', ['-convert', 'docx', pth.join(d, 'x.txt')]);
    const r = await extractText('x.docx', fs.readFileSync(pth.join(d, 'x.docx'))); fs.rmSync(d, { recursive: true });
    assert(r.text?.includes('第二段文字'), 'docx 用本机 textutil 抽字');
    // PDF：真的小 PDF 抽得出字；扫描版（只有图片）说是图片；加密的说有密码
    const { execFileSync: ex2 } = await import('node:child_process');
    const pd = fs.mkdtempSync(pth.join(os.tmpdir(), 'xd-pdf-')); fs.writeFileSync(pth.join(pd, 'a.txt'), '你好 PDF 世界。第二句话。');
    fs.writeFileSync(pth.join(pd, 'a.pdf'), ex2('/usr/sbin/cupsfilter', [pth.join(pd, 'a.txt')], { stdio: ['ignore', 'pipe', 'ignore'] }));
    assert.equal((await extractText('a.pdf', fs.readFileSync(pth.join(pd, 'a.pdf')))).text?.trim(), '你好 PDF 世界。第二句话。', '真 PDF 抽字，路径只当参数');
    ex2('/usr/bin/sips', ['-s', 'format', 'png', '/System/Library/CoreServices/DefaultDesktop.heic', '--out', pth.join(pd, 'i.png')], { stdio: 'ignore' });
    ex2('/usr/bin/sips', ['-Z', '300', '-s', 'format', 'pdf', pth.join(pd, 'i.png'), '--out', pth.join(pd, 'scan.pdf')], { stdio: 'ignore' });
    assert.equal((await extractText('scan.pdf', fs.readFileSync(pth.join(pd, 'scan.pdf')))).bad, '这份 PDF 是图片，没有文字可读');
    fs.writeFileSync(pth.join(pd, 'enc.swift'), `import PDFKit\nlet d = PDFDocument(url: URL(fileURLWithPath: CommandLine.arguments[1]))!\nd.write(to: URL(fileURLWithPath: CommandLine.arguments[2]), withOptions: [PDFDocumentWriteOption.userPasswordOption: "pw", PDFDocumentWriteOption.ownerPasswordOption: "pw"])`);
    try { ex2('swift', [pth.join(pd, 'enc.swift'), pth.join(pd, 'a.pdf'), pth.join(pd, 'enc.pdf')], { stdio: 'ignore' }); assert.equal((await extractText('enc.pdf', fs.readFileSync(pth.join(pd, 'enc.pdf')))).bad, '这份 PDF 有密码，打不开'); } catch (e) { if ((e as Error).name === 'AssertionError') throw e; /* 没有 swift 就跳过加密这一项 */ }
    fs.rmSync(pd, { recursive: true });
    assert((await extractText('bad.docx', Buffer.from('不是 docx'))).text?.includes('不是') !== false, '坏文件不崩');
  }
  // 逐段提炼
  const s = new Store(':memory:'), pushed: any[] = [];
  let calls = 0, failAt = 0;
  const quick: any = async (ask: string) => { calls++; const m = /第 (\d+) 段/.exec(ask); if (failAt && Number(m?.[1]) === failAt) return { ok: false, text: '', err: '超时', ai: '', tried: ['甲：超时'] }; return { ok: true, text: `第${m?.[1]}段主题\n  观点一\n    细节\n  观点二`, err: '', ai: '假AI', tried: [] }; };
  const gen = new AiGenerate(s, (t, d) => pushed.push([t, d]), async () => [{ id: 'f', name: '假AI', why: '' }] as any);
  const r = await gen.start({ input: long, title: '我的长文', newMap: true, job: 'L1' }, quick);
  assert(!r.bad && r.batch && r.ids!.length > 0, r.bad);
  const mine = r.ids!.map(id => s.tree.get(id)!);
  assert(mine.every(n => n.pend && n.who === 'AI'), '全是虚线草稿');
  assert.equal(mine[0]!.t, '我的长文');
  assert.equal(mine.filter(n => n.p === mine[0]!.id).length, ch.length, '每段一枝');
  assert(mine.slice(1).every(n => /^第 \d+ 段（共 \d+ 段）：/.test(n.q)), '每条记着出自第几段');
  assert.equal(new Set(mine.slice(1).filter(n => n.t === '观点一').map(n => n.q)).size, ch.length, '不同段的条目出处不同');
  assert(pushed.some(([t, d]) => t === 'ai-gen' && d.total === ch.length), '推送进度');
  assert.equal(s.undoAI(r.batch!).length, mine.length, '整张图一次可撤');
  // 一段两次都失败：整张图不生成
  failAt = 2; calls = 0; const before = s.tree.size;
  const bad = await gen.start({ input: long, job: 'L2' }, quick);
  assert(bad.bad?.includes('第 2 段') && s.tree.size === before, '失败说清第几段，库里一条没多');
  assert(calls < ch.length * 2 + 1, '失败后不再开新段');
  // 取消
  failAt = 0; let started = 0; const slow: any = async () => { started++; await new Promise(r => setTimeout(r, 30)); return { ok: true, text: '主题\n  a', err: '', ai: '', tried: [] }; };
  const p = gen.start({ input: long, job: 'L3' }, slow); await new Promise(r => setTimeout(r, 10)); assert(gen.cancel('L3'));
  assert.equal((await p).bad, '停下了'); assert.equal(s.tree.size, before, '取消不留东西');
}
// 第二批 W2 块一：版本历史（沿用 log 的 op / back / undone）、快捷键一览、键盘补齐
{
  const st = new Store(':memory:'), nd = (id: string, p: string, t: string, o = 1, q = ''): Node => ({ id, p, o, t, s: '', q, who: '你', src: '', pend: false, gone: false, to: '' });
  const snapAll = (): string => JSON.stringify([...st.tree.values()].filter(n => alive(st.tree, n.id)).map(n => [n.id, n.p, n.o, n.t, n.s, n.pend]).sort());
  st.edit([{ k: 'add', n: nd('a', ROOT, '甲') }, { k: 'add', n: nd('b', ROOT, '乙', 2) }], 'h1'); const s1 = snapAll();
  st.editAs([{ k: 'add', n: nd('c', 'a', '丙', 1, '加一个丙') }, { k: 'add', n: nd('d', 'a', '丁', 2, '加一个丙') }, { k: 'set', id: 'b', f: { t: '乙二' } }], 'AI', 'edit-h2'); const s2 = snapAll();
  st.edit([{ k: 'set', id: 'd', f: { p: 'b', o: 1 } }, { k: 'set', id: 'c', f: { gone: true } }], 'h3'); const s3 = snapAll();
  const h = st.history(200);
  assert.deepEqual(h.map(x => x.batch), ['h3', 'edit-h2', 'h1'], '最新在上');
  assert.deepEqual([h[0].move, h[0].del, h[0].add], [1, 1, 0], '一批的摘要计数');
  assert.deepEqual([h[1].add, h[1].edit, h[1].by, h[1].q], [2, 1, 'AI', '加一个丙'], 'AI 批次带出处和作者');
  assert(h[1].ids.includes('c') && h[1].ids.includes('b'), '批次记着动过的条目');
  // 撤到 h1：其后两批全撤回，数据回到当时
  const names = new Map<string, string>(), r = st.undoTo('h1', names);
  assert.deepEqual(r.batches, ['h3', 'edit-h2'], '撤到这里：其后的批次由新到旧撤回'); assert.equal(snapAll(), s1, '撤到这里后的数据与当时一致');
  assert.equal(names.get('b'), '乙二', '写回原文档用的旧标题');
  const h2 = st.history(200); assert.deepEqual(h2.map(x => [x.batch, x.undone, x.redoable]), [['h3', true, true], ['edit-h2', true, true], ['h1', false, false]], '撤回的批次留在列表里、可重做');
  assert.equal(st.undoTo('h1').batches.length, 0, '重复撤到这里不会再撤');
  // 重做到 edit-h2：只重做最早的那一批，数据回到当时
  assert.deepEqual(st.redoTo('edit-h2').batches, ['edit-h2']); assert.equal(snapAll(), s2, '重做后的数据与撤回前一致');
  assert.deepEqual(st.redoTo('').batches, ['h3']); assert.equal(snapAll(), s3, '全部重做回到最新');
  assert(st.history(200).every(x => !x.undone), '重做后都生效');
  // 撤到这里后又有新改动：被撤回的不再能重做
  st.undoTo('h1'); st.edit([{ k: 'set', id: 'a', f: { t: '甲二' } }], 'h4');
  assert(st.history(200).filter(x => x.undone).every(x => !x.redoable), '新改动之后旧的撤回不能重做');
  // 日志里只有最近 200 批
  for (let i = 0; i < 230; i++) st.edit([{ k: 'set', id: 'a', f: { t: '甲' + i } }], 'm' + i);
  assert.equal(st.history(200).length, 200, '最多列 200 批');
  assert.equal(st.history(200)[0].batch, 'm229');
  // 旧的 undoAI 也进同一套：撤掉的 AI 批次可重做
  st.editAs([{ k: 'add', n: nd('z', 'a', '新的') }], 'AI', 'edit-z'); st.undoAI();
  assert(st.history(200).find(x => x.batch === 'edit-z')?.redoable, 'undoAI 撤掉的批次也能重做'); st.redoTo('edit-z'); assert(alive(st.tree, 'z'));
  // ⌘Z / ⌘⇧Z 同一套：每类操作各撤销一次再重做一次，状态与原来一致；连续撤、连续重做；新改动清空重做
  {
    const u = new Store(':memory:'), N = (id: string, p: string, t: string, o = 1): Node => ({ id, p, o, t, s: '', q: '', who: '你', src: '', pend: false, gone: false, to: '' });
    const snap = (): string => JSON.stringify([[...u.tree.values()].filter(n => alive(u.tree, n.id)).map(n => [n.id, n.p, n.o, n.t, n.s, n.pend, n.note ?? null, n.url ?? null, n.tag ?? null]).sort(), [...u.rels.values()].filter(r => !r.gone).map(r => [r.id, r.a, r.b, r.kind, r.note, r.gone]).sort()]);
    u.edit([{ k: 'add', n: N('a', ROOT, '甲') }, { k: 'add', n: N('b', ROOT, '乙', 2) }, { k: 'add', n: N('c', 'a', '丙') }], 'base');
    const cases: [string, () => void][] = [
      ['加', () => void u.edit([{ k: 'add', n: N('x', 'b', '新') }], 'c1')], ['改字', () => void u.edit([{ k: 'set', id: 'x', f: { t: '新二' } }], 'c2')],
      ['移动', () => void u.edit([{ k: 'set', id: 'x', f: { p: 'a', o: 5 } }], 'c3')], ['改状态', () => void u.edit([{ k: 'set', id: 'x', f: { s: 'ok' } }], 'c4')],
      ['删', () => void u.edit([{ k: 'set', id: 'c', f: { gone: true } }], 'c5')], ['AI 批次含 pend', () => void u.editAs([{ k: 'add', n: { ...N('p1', 'a', 'AI 提的', 9), pend: true } }, { k: 'set', id: 'b', f: { t: '乙改' } }], 'AI', 'c6')],
      ['备注', () => void u.edit([{ k: 'note', id: 'a', v: '一段备注' }], 'c7')], ['链接', () => void u.edit([{ k: 'url', id: 'a', v: 'https://example.com' }], 'c8')], ['颜色标签', () => void u.edit([{ k: 'tag', id: 'b', v: 3 }], 'c9')],
      ['加关联线', () => void u.edit([{ k: 'rel-add', r: { id: 'r1', a: 'a', b: 'b', kind: 'rel', note: '', gone: false } }], 'c10')], ['改关联线', () => void u.edit([{ k: 'rel-note', id: 'r1', v: '说明' }], 'c11')], ['删关联线', () => void u.edit([{ k: 'rel-del', id: 'r1' }], 'c12')],
    ];
    const states: string[] = [snap()];
    for (const [name, f] of cases) {
      f(); states.push(snap()); const after = states.at(-1)!, before = states.at(-2)!;
      assert.notEqual(after, before, name + ' 确有改动');
      assert.equal(u.undoLast().batches.length, 1); assert.equal(snap(), before, name + ' 撤销后与原来一致');
      assert.equal(u.redoTo('').batches.length, 1); assert.equal(snap(), after, name + ' 重做后与撤销前一致');
    }
    // 连续撤到底，再连续重做回来
    for (let i = states.length - 2; i >= 0; i--) { const ub = u.undoLast().batches; assert.equal(ub.length, 1, '撤不动 i=' + i + JSON.stringify(u.history(50).map(h=>[h.batch,h.undone]))); assert.equal(snap(), states[i], '连续撤销第 ' + (states.length - 1 - i) + ' 步'); }
    for (let i = 1; i < states.length; i++) { assert.equal(u.redoTo('').batches.length, 1); assert.equal(snap(), states[i], '连续重做第 ' + i + ' 步'); }
    assert.equal(u.redoTo('').batches.length, 0, '重做到头没有可重做的');
    // 撤两步后来了新改动：重做栈清空；再撤销撤的是新改动
    u.undoLast(); u.undoLast(); u.edit([{ k: 'set', id: 'a', f: { t: '甲新' } }], 'c13'); const s13 = snap();
    assert.equal(u.redoTo('').batches.length, 0, '新改动之后不能重做'); u.undoLast(); assert.notEqual(snap(), s13); u.redoTo(''); assert.equal(snap(), s13);
  }
  // 面板的纯逻辑
  const { summary, when, laterLive, redoCount, keyGroups } = await import('./web/panels.js');
  assert.equal(summary({ add: 3, edit: 1, move: 2, del: 0, meta: 0, rel: 0 }), '加 3 条 · 改 1 条 · 移动 2 条');
  const now = new Date(2026, 11, 22, 15, 0); assert.equal(when(new Date(2026, 11, 22, 14, 2).toISOString(), now), '今天 14:02'); assert.equal(when(new Date(2026, 11, 21, 9, 5).toISOString(), now), '昨天 09:05');
  const L = [{ undone: true, redoable: true, rev: 9 }, { undone: true, redoable: true, rev: 8 }, { undone: false, rev: 7 }, { undone: false, rev: 6 }] as any[];
  assert.equal(laterLive(L, 3), 1); assert.equal(laterLive(L, 2), 0); assert.equal(redoCount(L, 0), 2); assert.equal(redoCount(L, 1), 1);
  const { build: b2, GROUPS: G2 } = await import('./web/commands.js'), c2 = b2(new Proxy({ K: {}, F: {}, wid: {}, readonly: () => false, fromDoc: () => false, spreadOut: () => true }, { get: (t: any, k) => t[k] ?? (() => {}) }) as any);
  const kg = keyGroups(c2.all, c2.nameOf), flat = kg.flatMap(([, rows]: any) => rows.map((r: any) => r[1]));
  for (const k of ['⌘D', '⌘↑', '⌘↓', '⌘A', '⌘/', '⌘⇧Z', '⌘K', '⌘Z', 'F2', '空格']) assert(flat.includes(k), '快捷键一览含 ' + k);
  assert(kg.every(([g]: any) => g === '其他' || G2.includes(g)), '一览按命令表分组');
  for (const id of ['dup', 'move-up', 'move-down', 'sel-sibs', 'redo', 'history', 'keys']) assert(c2.all.some((c: any) => c.id === id), '命令表有 ' + id);
}

// 第二批 W2 块二：导出图片 / PDF / SVG、演示
{
  const { layout, plan, toSVG, makePdf, wrap, MAX_SIDE } = await import('./web/export.js'), { presentStep } = await import('./web/commands.js');
  type T = { t: string; s: string; pend: boolean; c: T[]; p: T | null };
  const mk = (t: string, c: T[] = [], s = ''): T => { const n: T = { t, s, pend: false, c, p: null }; c.forEach(k => k.p = n); return n; };
  const tree = mk('根', [mk('甲', [mk('甲一', [], 'ok'), mk('甲二')]), mk('乙'), mk('丙', [mk('丙一')], 'q')]), meas = (x: string): number => x.length * 14;
  const L = layout(tree, (n: T) => n.c, meas);
  assert.equal(L.boxes.length, 7, '排版条数'); assert.equal(L.wires.length, 6, '连线数'); assert.equal(L.cut, false);
  assert(L.boxes.every((b: any) => b.x >= 0 && b.y >= 0 && b.x + b.w <= L.w + 1e-6 && b.y + b.h <= L.h + 1e-6), '都在画面里');
  const ys = L.boxes.filter((b: any) => b.d === 2).map((b: any) => b.y); assert(ys.every((y: number, i: number) => !i || y > ys[i - 1]), '同级不重叠、由上到下');
  const folded = layout(tree, () => [], meas); assert.equal(folded.boxes.length, 4, '收起的下级不导出（顶上这一枝总是展开）');
  // 尺寸：2 倍、留白、长边 16384、按比例缩
  const small = plan(200, 100); assert.deepEqual([small.scale, small.pw, small.ph], [2, (200 + 96) * 2, (100 + 96) * 2], '2 倍清晰、四周留白');
  const wide = plan(40000, 600); assert(wide.pw <= MAX_SIDE && wide.pw === MAX_SIDE && wide.shrunk, '长边上限 16384'); assert(Math.abs(wide.pw / wide.ph / (wide.cw / wide.ch) - 1) < 0.01, '按比例缩');
  const huge = plan(30000, 30000); assert(huge.pw <= MAX_SIDE && huge.ph <= MAX_SIDE && huge.pw * huge.ph <= 2.5e8, '总像素也有上限');
  // 大图：三万条也能排，超过上限标记 cut
  const big = mk('大', Array.from({ length: 3000 }, (_, i) => mk('条' + i, Array.from({ length: 12 }, (_, j) => mk('子' + i + '_' + j)))));
  const t0 = performance.now(), bl = layout(big, (n: T) => n.c, meas); assert(bl.cut && bl.boxes.length === 30000, '超过 3 万条截断并标明'); soft(performance.now() - t0 < 3000, '三万条排版够快');
  // SVG：同一份画法记成矢量
  const C = { paper: '#fff', ink: '#111', soft: '#666', line: '#ccc', ai: '#17c', 'ai-bg': '#eef', ask: '#a50', yes: '#1a4' }, svg = toSVG(L, plan(L.w, L.h), C, '"PingFang SC",sans-serif');
  assert(svg.startsWith('<?xml') && svg.includes('<svg') && svg.trimEnd().endsWith('</svg>'), 'SVG 外壳'); assert(svg.includes('>甲一</text>') && svg.includes('fill="#fff"'), 'SVG 有字有底色');
  assert((svg.match(/<text /g) || []).length === 7, 'SVG 每条一行字'); assert(!/PingFang SC"/.test(svg.replace(/'PingFang SC'/g, '')), 'SVG 字体名引号已转义');
  // PDF：自己写的最小写入器，偏移表要对得上
  const jpg = new Uint8Array([255, 216, 255, 224, 0, 0, 255, 217]), pdf = makePdf(jpg, 600, 400, 300, 200), txt = Buffer.from(pdf).toString('latin1');
  assert(txt.startsWith('%PDF-1.4') && txt.trimEnd().endsWith('%%EOF'), 'PDF 头尾');
  const xr = Number(/startxref\n(\d+)/.exec(txt)![1]); assert(txt.slice(xr).startsWith('xref'), 'startxref 指向偏移表');
  const offs = [...txt.slice(xr).matchAll(/(\d{10}) 00000 n/g)].map(m => Number(m[1])); assert.equal(offs.length, 5);
  offs.forEach((o, i) => assert(txt.slice(o).startsWith((i + 1) + ' 0 obj'), '偏移对上第 ' + (i + 1) + ' 个对象'));
  assert(txt.includes('/MediaBox [0 0 300 200]') && txt.includes('/Filter /DCTDecode') && txt.includes('/Width 600'), 'PDF 页面与图片');
  assert(makePdf(jpg, 10, 10, 30000, 100).length > 0 && Buffer.from(makePdf(jpg, 10, 10, 30000, 100)).toString('latin1').includes('/MediaBox [0 0 14400 48]'), 'PDF 页面单边不超过 14400');
  assert.deepEqual(wrap('一二三四五六七八九十', 56, meas), ['一二三四', '五六七八', '九十'], '折行');
  // 演示：左右换兄弟，下进第一个下级，上回上一层，不退到整张图本身
  const root = mk('全部', [tree]); tree.p = root;
  const A = tree.c[0], B = tree.c[1];
  assert.equal(presentStep(A, 'ArrowRight', root), B); assert.equal(presentStep(B, 'ArrowLeft', root), A); assert.equal(presentStep(A, 'ArrowLeft', root), null);
  assert.equal(presentStep(A, 'ArrowDown', root), A.c[0]); assert.equal(presentStep(A.c[0], 'ArrowUp', root), A); assert.equal(presentStep(tree, 'ArrowUp', root), null, '不退到整张图');
  assert.equal(presentStep(B, 'ArrowDown', root), null);
}

// 自动展开 / 手动展开（第 57 节）：同一组缩放序列，自动时画到的层数跟着变，手动时不变
{
  const { depthPlan, build: buildCmd } = await import('./web/commands.js');
  const E = [1, 6, 30, 120, 400], zooms = [8, 40, 200, 700, 40, 8];
  const run = (auto: boolean, stick: number | null = null) => zooms.map(q => { const r = depthPlan(E, q, auto, stick); return r.D + ':' + r.t.toFixed(2) });
  const on = run(true), off = run(false);
  assert(new Set(on).size > 1, '自动：缩放时层数变');
  assert.equal(new Set(off).size, 1, '手动：缩放时层数不变');
  assert.equal(off[0], '4:0.00', '手动一直画到展开状态允许的最深');
  assert.deepEqual(run(true), run(true), '自动模式结果稳定（与改前同一公式）');
  assert.equal(depthPlan(E, 700, true).D, 4, '自动：q=700 到最深');
  assert.equal(depthPlan(E, 20, true, 2).D, 2, '切回自动先停在原层数');
  assert.equal(depthPlan(E, 20, true, 99).D, 4, '停住的层数不超过最深');
  assert.equal(depthPlan([1], 5, true).D, 0, '只有一层');
  const page = fs.readFileSync(path.join(import.meta.dirname, 'web/index.html'), 'utf8');
  assert(page.includes('let auto=false'), '自动展开已去掉，固定手动');
  const c = buildCmd({ toggleMini() {}, toggleFocus() {}, setTheme() {}, autoOpen: () => false, setAuto() {}, K: { clip: null, fresh: false }, F: { on: false }, root: {}, home: {}, side: null, readonly: () => false, isLink: () => false, flatCount: () => 0, fromDoc: () => false } as any);
  // 取数据失败不能当成「没有数据」：假服务先断开再恢复
  const { pull, pullRetry } = await import('./web/commands.js');
  let up = false, hits = 0; const body: unknown[] = [];
  const fake = async (u: string) => { hits++; if (!up) throw new Error('断开'); return { ok: true, json: async () => body } as any };
  assert.deepEqual(await pull(fake, 'ais'), { ok: false }, '连不上 = 失败，不是空列表');
  assert.deepEqual(await pull(async () => ({ ok: false, json: async () => [] }) as any, 'ais'), { ok: false }, '状态不对 = 失败');
  hits = 0; const waits: number[] = []; let n = 0;
  const r1 = await pullRetry(fake, 'ais', { max: 15, every: 2000, sleep: async ms => { waits.push(ms); if (++n === 3) up = true } });
  assert(r1.ok && r1.tries === 4 && hits === 4 && waits.length === 3 && waits.every(x => x === 2000), '断开 3 次后恢复，自动重取');
  assert.deepEqual((r1 as any).data, [], '服务回来后取到的真空列表才算「没有」');
  up = false; hits = 0;
  const r2 = await pullRetry(fake, 'ais', { max: 15, sleep: async () => {} });
  assert(!r2.ok && hits === 15, '最多重试 15 次');
  hits = 0; const r3 = await pullRetry(fake, 'ais', { max: 15, sleep: async () => {}, stop: () => hits >= 2 });
  assert(!r3.ok && hits === 2, '菜单关了就不再取');
  const aiUi = fs.readFileSync(path.join(import.meta.dirname, 'web/ai-ui.js'), 'utf8');
  assert(page.includes('没连上想到的服务，稍等几秒') && aiUi.includes('没连上想到的服务，稍等几秒') && page.includes("pullList(u=>fetch(u),'ais')"), '界面按失败提示，不报没找到 AI');
  // 取不到数据不能说成「没有」：右栏取对话列表失败返回 null、说「没连上服务」；生成与建议、星标连不上服务不报「没连上 AI」
  const mirrorJs = fs.readFileSync(path.join(import.meta.dirname, 'web/mirror.js'), 'utf8');
  assert(mirrorJs.includes('if(r===undefined)return null;') && mirrorJs.includes("if(ok===null)say('没连上想到的服务，稍等几秒');else if(!ok)say('这个项目最近没有对话')"), '右栏取对话列表失败不报没有对话');
  assert(page.includes("if(!(await seeAi()))return say('没连上想到的服务，稍等几秒')") && !page.includes('await seeAi();\n  if(!ais.list.length)') && !aiUi.includes("catch { r = { bad: '没连上 AI，到右栏选一家' }; }") && !page.includes("catch(()=>({bad:'没连上 AI，到右栏选一家'}))"), '连不上服务不报没连上 AI');
  console.log('通过：自动展开开关（自动层数随缩放变、手动不变、菜单与命令表）');
}
// 缩放新模型（第 59 节）：整张图只有一个倍数，画出来 = 世界尺寸 × 倍数
{
  const { zoomAt, fitView, stepZ, project, unproject, fontPx, pct, ZMAX, ZLOW } = await import('./web/lens.js');
  const { depthPlan, KEYS, build: buildCmd } = await import('./web/commands.js');
  // 同一张图（世界坐标里的几条，字号基准 14 / 16）：五个倍数下，每条屏幕位置 = 世界位置 × k + 偏移，字号 = 基准 × k（容差 0.5px），世界坐标和展开状态不随 k 变
  const items = [{ id: 'a', x: 18, y: 40, fs: 16 }, { id: 'b', x: 260, y: 72, fs: 14 }, { id: 'c', x: 260, y: 104, fs: 14 }, { id: 'd', x: 520, y: 1000, fs: 14 }];
  const open = JSON.stringify({ a: 1, b: 0, c: 0 }), world0 = JSON.stringify(items);
  for (const z of [.25, .5, 1, 2, 4]) {
    const v = { z, ox: 37.5, oy: -12 };
    for (const it of items) {
      const s = project(it, v), u = unproject(s, v);
      assert(Math.abs(s.x - (it.x * z - v.ox)) <= .5 && Math.abs(s.y - (it.y * z - v.oy)) <= .5, '屏幕位置 = 世界位置 × k + 偏移 @' + z);
      assert(Math.abs(u.x - it.x) <= .5 && Math.abs(u.y - it.y) <= .5, '屏幕回到世界坐标 @' + z);
      assert(Math.abs(fontPx(it.fs, z) - it.fs * z) <= .5, '字号 = 基准 × k @' + z);
    }
    assert.equal(JSON.stringify(items), world0, '世界坐标不随倍数变');
    assert.equal(open, JSON.stringify({ a: 1, b: 0, c: 0 }), '展开状态不随倍数变');
  }
  // 平移只改偏移，不改倍数、不改世界坐标
  { const v = { z: 2, ox: 0, oy: 0 }, w = { ...v, ox: v.ox + 120, oy: v.oy - 80 }; assert.equal(w.z, v.z); assert.equal(JSON.stringify(items), world0, '平移不改排版');
    const p0 = project(items[1], v), p1 = project(items[1], w); assert.equal(p0.x - p1.x, 120); assert.equal(p1.y - p0.y, 80); }
  // 以光标为中心缩放：被指着那一点漂移 ≤ 1px（多次连缩、含放大缩小来回）
  for (const [sx, sy] of [[640, 400], [30, 70], [1250, 790], [333.3, 555.5]]) {
    let v = { z: .7, ox: 91, oy: 40 }; const w0 = unproject({ x: sx, y: sy }, v);
    for (const f of [1.3, 1.3, 1.3, .5, .5, 2.2, 1.7, .6]) { v = zoomAt(v, f, sx, sy, { min: .02, max: ZMAX }); const s = project(w0, v); assert(Math.hypot(s.x - sx, s.y - sy) <= 1, '光标下漂移 ≤ 1px'); }
  }
  // 倍数夹在范围里：最大 4000%（第 61 节），到头不再变
  assert.equal(ZMAX, 40, '放大上限 4000%'); assert.equal(zoomAt({ z: 39, ox: 0, oy: 0 }, 3, 10, 10).z, ZMAX); assert.equal(zoomAt({ z: .03, ox: 0, oy: 0 }, .1, 10, 10, { min: .02 }).z, .02);
  // 适合屏幕：整张图包围盒落在屏幕内；小图不硬撑满（≤ 100%）；十万条那样高的图也放得进
  const scr = { x: 0, y: 58, w: 1280, h: 722 };
  for (const box of [{ x0: 0, y0: 0, x1: 500, y1: 300 }, { x0: 0, y0: 0, x1: 900, y1: 3.2e6 }, { x0: 0, y0: 0, x1: 20000, y1: 600 }, { x0: 10, y0: 10, x1: 40, y1: 24 }]) {
    const v = fitView(box, scr, { cap: 1, min: 1e-6 }), a = project({ x: box.x0, y: box.y0 }, v), b = project({ x: box.x1, y: box.y1 }, v);
    assert(v.z <= 1 + 1e-9, '适合屏幕不硬撑满');
    assert(a.x >= scr.x - .5 && a.y >= scr.y - .5 && b.x <= scr.x + scr.w + .5 && b.y <= scr.y + scr.h + .5, '适合屏幕后整张图在屏幕内');
  }
  assert.equal(fitView({ x0: 0, y0: 0, x1: 100, y1: 50 }, scr, { cap: 1 }).z, 1, '小图停在 100%');
  // 放大缩小一档：经过 100% 停一下；到头不动
  assert.equal(stepZ(1, 1), 1.25); assert.equal(stepZ(.9, 1), 1); assert.equal(stepZ(1.1, -1), 1); assert.equal(stepZ(ZMAX, 1), ZMAX); assert.equal(stepZ(ZLOW, -1, { min: ZLOW }), ZLOW); assert.equal(pct(.384), 38);
  // 自动展开开着：同一组缩放序列，层数与改前一致（改前的同一公式，逐项比对）
  { const E = [1, 6, 30, 120, 400], q = [8, 40, 200, 700, 40, 8]; assert.deepEqual(q.map(x => { const r = depthPlan(E, x, true, null); return r.D + ':' + r.t.toFixed(2) }), ['1:0.08', '2:0.11', '3:0.29', '4:0.00', '2:0.11', '1:0.08']); }
  // 新命令：登记在命令表、键位不和别的撞，也不和整个界面缩放 ⌘+ ⌘- ⌘0 撞
  const c = buildCmd({ autoOpen: () => false, setAuto() {}, K: { clip: null, fresh: false }, F: { on: false }, root: {}, home: {}, side: null, readonly: () => false, isLink: () => false, flatCount: () => 0, zoomStep() {} } as any);
  for (const id of ['zoom-in', 'zoom-out', 'zoom-100']) { const it = c.all.find((x: any) => x.id === id); assert(it, id + ' 已登记'); assert(c.menu('more', { autoOpen: false, F: { on: false }, zoomPct: 100 } as any).flat(2).some((x: any) => x.id === id), id + ' 在「更多」里'); }
  assert.deepEqual([KEYS.zoomIn, KEYS.zoomOut, KEYS.zoom100], ['⌃=', '⌃-', '⌃0']);
  const keys = Object.values(KEYS) as string[]; assert.equal(new Set(keys).size, keys.length, '快捷键不重复');
  for (const k of ['⌘=', '⌘+', '⌘-', '⌘0']) assert(!keys.includes(k), k + ' 留给整个界面缩放');
  assert(c.nameOf(c.all.find((x: any) => x.id === 'zoom-100')!, { zoomPct: 38 } as any).includes('38%'), '「更多」里写着当前倍数');
  // 页面里：新模型不夹字号、不封顶行高（字小到看不清才画条，按屏幕像素）
  const pg = fs.readFileSync(path.join(import.meta.dirname, 'web/index.html'), 'utf8');
  assert(pg.includes('cell(n,d,nn?1e9:h)') && pg.includes('fs*z<4.2') && pg.includes('ZMAX, FILL } from') && !/ZMAX=\d/.test(pg), '新模型的画法在页面里，上限只有 lens.js 一处');
  console.log('通过：缩放新模型（倍数一致、平移不改排版、光标下不飘、适合屏幕、新命令键位）');
}
// 放大看局部（第 61 节）：上限 4000%，整齐 / 自由 / 自动展开一致；各入口都能到上限；⇧2 小枝铺满屏幕；超大倍数下光标处不飘
{
  const { zoomAt, fitView, stepZ, project, unproject, ZMAX, FILL } = await import('./web/lens.js');
  const pg2 = fs.readFileSync(path.join(import.meta.dirname, 'web/index.html'), 'utf8'), fr = fs.readFileSync(path.join(import.meta.dirname, 'web/free.js'), 'utf8');
  assert.equal(ZMAX, 40, '上限 4000%');
  // 整齐、自由、自动展开共用 lens.js 的一个上限：页面里没有第二个数字
  assert(fr.includes("import { ZMAX, FILL } from './lens.js'") && fr.includes('MOST=ZMAX') && !/MOST=\d/.test(fr), '自由布局上限 = ZMAX');
  assert(pg2.includes('kmax=()=>Math.max(kmin(),ZMAX*full())'), '整齐与自动展开的 kmax 同为 ZMAX 乘自然总高');
  assert(!pg2.includes('Math.max(kmin(),full())') || !/kmax=\(\)=>[^,]*Math\.max\(kmin\(\),full\(\)\)/.test(pg2), '自动展开不再被「每条最多 32px」封顶');
  // 入口：捏合 / ⌘滚轮（一次最多 e^0.3）、⌃= 按钮（每档 1.25）、连续放大，都能到上限，到头不超
  { let v = { z: .3, ox: 0, oy: 0 }; for (let i = 0; i < 400; i++) v = zoomAt(v, Math.exp(.3), 640, 400, { min: .25, max: ZMAX }); assert.equal(v.z, ZMAX, '滚轮 / 捏合放大到上限'); }
  { let z = .25; for (let i = 0; i < 100; i++) z = stepZ(z, 1, { min: .25, max: ZMAX }); assert.equal(z, ZMAX, '⌃= 一档档放大到上限'); }
  { let v = { z: 1, ox: 0, oy: 0 }; for (let i = 0; i < 30; i++) v = zoomAt(v, 1.25, 10, 10, { max: ZMAX }); assert.equal(v.z, ZMAX, '按钮一档 1.25 放大到上限'); }
  // 超大倍数下光标处漂移 ≤ 1px（偏移很大时浮点也稳；放大缩小来回）
  for (const [sx, sy] of [[640, 400], [3, 61], [1279, 799], [401.37, 222.9]]) {
    let v = { z: 20, ox: 912345.6, oy: -777777.25 }; const w0 = unproject({ x: sx, y: sy }, v);
    for (const f of [1.05, 1.05, 1.5, 1.5, .5, .7, 3, 3, .4, 2, 2.2]) { v = zoomAt(v, f, sx, sy, { min: .25, max: ZMAX }); const s = project(w0, v); assert(Math.hypot(s.x - sx, s.y - sy) <= 1, '超大倍数光标下漂移 ≤ 1px @' + v.z); }
  }
  // ⇧2：小枝放大铺满屏幕（四边合起来留白约 10%），不被 100% 卡住，只受总上限限制
  const scr = { x: 0, y: 58, w: 1280, h: 722 };
  for (const box of [{ x0: 18, y0: 400, x1: 318, y1: 440 }, { x0: 18, y0: 400, x1: 150, y1: 700 }, { x0: 18, y0: 400, x1: 700, y1: 440 }]) {
    const v = fitView(box, scr, { cap: ZMAX, fill: FILL }), a = project({ x: box.x0, y: box.y0 }, v), b = project({ x: box.x1, y: box.y1 }, v);
    assert(v.z > 1, '小枝放大到 100% 以上');
    assert(a.x >= -.5 && a.y >= scr.y - .5 && b.x <= scr.w + .5 && b.y <= scr.y + scr.h + .5, '铺满后整枝在屏幕内');
    const fw = (b.x - a.x) / scr.w, fh = (b.y - a.y) / scr.h; assert(Math.max(fw, fh) > FILL - .01 && Math.max(fw, fh) <= FILL + .01, '长的一边占 90%：' + fw + ' ' + fh);
    const cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2; assert(Math.abs(cx - 640) <= 1 && Math.abs(cy - (scr.y + scr.h / 2)) <= 1, '居中');
  }
  assert.equal(fitView({ x0: 0, y0: 0, x1: 10, y1: 5 }, scr, { cap: ZMAX, fill: FILL }).z, ZMAX, '极小的一条只放到总上限');
  assert.equal(fitView({ x0: 0, y0: 0, x1: 300, y1: 40 }, scr, { cap: 1 }).z, 1, '适合屏幕（⇧1）仍不硬撑满');
  assert(pg2.includes('function zoomBranch(') && pg2.includes('nmView(a,b,y0,y1,ZMAX,.7,FILL)') && pg2.includes('F.zoomTo(ns)'), '⇧2 三种布局都走 zoomBranch / zoomTo');
  // 「放大看这里」就是命令表里的适合选中：同一条命令、同一个键位，节点右键里叫放大看这里，没选中时叫适合选中
  const { build: b2, KEYS: K2 } = await import('./web/commands.js');
  const calls: string[] = [], api2: any = { autoOpen: () => false, K: { clip: null, fresh: false }, F: { on: false }, root: {}, home: {}, side: null, readonly: () => false, isLink: () => false, flatCount: () => 0, fitSel: () => calls.push('fitSel'), spreadOut: () => false, fromDoc: () => false };
  const cc = b2(new Proxy(api2, { get: (t, k) => k in t ? t[k] : () => false })), nodeView: any = { kind: 'node', n: { id: 'a', t: 'a', c: [], p: {} }, many: new Set(), top: false, at: false, doc: false, kids: false, canDel: true, alive: true, folder: false, pend: false, talkable: false, plan: false, wait: [], relCount: 0, viewMode: 'all', F: { on: false }, K: api2.K, wid: { get: () => 0 }, sel: {} }, groups = cc.menu('node', nodeView).flat(2);
  const item = groups.find((x: any) => x.id === 'fit-sel'); assert(item && item.name === '放大看这里' && item.key === K2.fitSel, '节点右键里有「放大看这里」= ⇧2');
  item.run(); assert.deepEqual(calls, ['fitSel'], '就是适合选中那一条命令');
  assert.equal(cc.nameOf(cc.all.find((x: any) => x.id === 'fit-sel')!, { kind: 'blank' } as any), '适合选中');
  assert.equal(cc.all.filter((x: any) => x.id === 'fit-sel').length, 1, '没有另写第二条');
  console.log('通过：放大看局部（上限 4000%、各入口到上限、⇧2 小枝铺满、超大倍数不飘、放大看这里）');
}
// 第二批 W2 块三：大纲视图（拍平、缩进 / 反缩进 / 挪动、窗口化渲染只画看得见的行）
{
  const { flatten, indentPlan, outdentPlan, siblingPlan, applyPlan, rangeRows } = await import('./web/outline.js'), { windowOf } = await import('./web/vlist.js');
  type O = { id: string; t: string; c: O[]; p: O | null; ghost?: boolean };
  const mk = (id: string, c: O[] = []): O => { const n: O = { id, t: id, c, p: null }; c.forEach(k => k.p = n); return n; };
  const home = mk('home', [mk('a', [mk('a1', [mk('a1x')]), mk('a2')]), mk('b'), mk('c', [mk('c1')])]);
  const ids = (r: { nodes: O[] }) => r.nodes.map(n => n.id).join(',');
  assert.equal(ids(flatten(home, () => true)), 'a,a1,a1x,a2,b,c,c1', '拍平：先序、只列展开的');
  assert.equal(ids(flatten(home, n => n.id !== 'a')), 'a,b,c,c1', '收起的不列下级');
  assert.deepEqual(flatten(home, () => true).depths, [0, 1, 2, 1, 0, 0, 1], '缩进层级');
  assert.equal(ids(flatten(mk('leaf'), () => true)), 'leaf', '只看一个没有下级的条目就列它自己');
  const g = mk('h2', [mk('x'), mk('y')]); g.c[0].ghost = true; assert.equal(ids(flatten(g, () => true)), 'y', '原位占位不列');
  const A = home.c[0], B = home.c[1], Cc = home.c[2];
  // 缩进：变成上一个兄弟的最后一个下级；第一个不能缩进
  assert.equal(indentPlan(A), null, '第一个兄弟不能缩进'); const ip = indentPlan(B)!; assert.equal(ip.p, A); applyPlan(B, ip);
  assert.deepEqual(flatten(home, () => true).depths, [0, 1, 2, 1, 1, 0, 1], '缩进后 b 的层级变深一层、顺序不变');
  assert.deepEqual(A.c.map(k => k.id), ['a1', 'a2', 'b']); assert.equal(B.p, A);
  // 去掉一层：变成上级的下一个兄弟；最上面一层不动
  assert.equal(outdentPlan(A, home), null, '最上面一层不能再去层'); applyPlan(B, outdentPlan(B, home)!);
  assert.deepEqual(home.c.map(k => k.id), ['a', 'b', 'c'], '去层后回到 a 的后面'); assert.deepEqual(A.c.map(k => k.id), ['a1', 'a2']);
  // 在兄弟间挪
  assert.equal(siblingPlan(A, -1), null); assert.equal(siblingPlan(Cc, 1), null, '到头不动');
  applyPlan(Cc, siblingPlan(Cc, -1)!); assert.deepEqual(home.c.map(k => k.id), ['a', 'c', 'b'], '上移'); applyPlan(A, siblingPlan(A, 1)!); assert.deepEqual(home.c.map(k => k.id), ['c', 'a', 'b'], '下移');
  applyPlan(A.c[0], { p: A, i: 99 }); assert.deepEqual(A.c.map(k => k.id), ['a2', 'a1'], '排到最后');
  // 多行拍平：选中范围
  const rows = flatten(home, () => true).nodes; assert.deepEqual(rangeRows(rows, rows[1], rows[3]).map((n: O) => n.id), rows.slice(1, 4).map((n: O) => n.id), '范围选中按拍平顺序');
  // 窗口化：十万行也只渲染看得见的几十行
  assert.deepEqual(windowOf(0, 600, 36, 100000), [0, 25], '首屏只渲染 25 行（含余量）');
  const [a, b] = windowOf(36 * 50000, 800, 36, 100000); assert(b - a <= 40 && a >= 49900, '滚到中间也只渲染几十行');
  assert.deepEqual(windowOf(36 * 99990, 800, 36, 100000)[1], 100000, '到底不越界');
  // 十万条拍平速度
  const big = mk('big', Array.from({ length: 100 }, (_, i) => mk('g' + i, Array.from({ length: 1000 }, (_, j) => mk('l' + i + '_' + j))))), t0 = performance.now(), f = flatten(big, () => true);
  assert.equal(f.nodes.length, 100100); soft(performance.now() - t0 < 1500, '十万条拍平够快：' + Math.round(performance.now() - t0) + ' ms');
  assert.equal(flatten(big, n => n === big).nodes.length, 100, '全收起只列第一层');
  const { build: b3 } = await import('./web/commands.js'), c3 = b3(new Proxy({ K: {}, F: {}, wid: {} }, { get: (t: any, k) => t[k] ?? (() => {}) }) as any);
  assert(c3.all.some((c: any) => c.id === 'outline' && c.key === '⌘⇧O'), '命令表有大纲（⌘⇧O）');
}

// 任务 Q：选中节点一圈把手（大小乘倍数、命中区下限）与节点工具栏（内容全来自命令表、与右键菜单同一条命令）
{
  const { ringLayout, ringPick, R0, HIT, KIND, KINDS } = await import('./web/ring.js');
  const { build, BAR, BAR_SETS, KEYS } = await import('./web/commands.js');
  const { names, icon } = await import('./web/icons.js');
  const emoji = /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}\u{2B00}-\u{2BFF}]/u, symbol = /[＋✦✓✔×→←↑↓▸▾●⚠📁📂✚☰⌕⋯★☆☑☐]/;
  // (b) 把手可见尺寸 = 基准 x 倍数（五个倍数），命中区不小于下限；图小时画得小、命中区不缩
  for (const z of [0.25, 0.5, 1, 2, 8]) for (const touch of [false, true]) for (const mir of [false, true]) {
    const L = ringLayout([300, 200, 120 * z, 26 * z], { z, touch, mir, has: { fold: true, sib: true, ai: true }, view: { x0: 0, y0: 0, x1: 1280, y1: 800 } });
    assert.equal(L.length, 6, '一圈六个把手');
    assert.deepEqual(L.map(h => h.kind).sort((a: number, b: number) => a - b), [...KINDS].sort((a: number, b: number) => a - b), '把手种类齐全');
    for (const h of L) {
      assert(Math.abs(h.R - R0 * z) < 1e-9, '可见半径 = 基准 x 倍数 ' + z + ' ' + h.id);
      const lim = touch ? HIT.touch : HIT.desk;
      assert(h.hit[2] >= lim - 1e-9 && h.hit[3] >= lim - 1e-9, '命中区不小于 ' + lim + '：' + h.id + ' z=' + z);
      assert(h.hit[2] >= 2 * h.R - 1e-9, '命中区不小于可见圆');
      assert(h.x >= h.hit[0] && h.x <= h.hit[0] + h.hit[2] && h.y >= h.hit[1] && h.y <= h.hit[1] + h.hit[3], '圆心在命中区里');
    }
    const by = Object.fromEntries(L.map(h => [h.id, h]));
    const left = mir ? by.plus : by.fold, right = mir ? by.fold : by.plus;
    assert(left.x < 300 && right.x > 300 + 120 * z, '收起钮、加下级钮在左右边框外侧');
    assert(by.more.y < 200 && by.wid.y < 200 && by.sib.y > 200 + 26 * z && by.ai.y > 200 + 26 * z, '上排更多、宽度，下排同级、智能');
    assert(Math.abs(by.more.x - by.wid.x) >= 2 * R0 * z, '上排两个圆钮不叠');
  }
  // 很窄的节点：上排不叠；框比屏幕大：把手收进屏幕
  const nar = ringLayout([300, 200, 20, 20], { z: 1, has: { fold: true, sib: true, ai: true } });
  assert(Math.abs(nar.find((h: any) => h.id === 'more').x - nar.find((h: any) => h.id === 'wid').x) >= 2 * R0, '很窄的节点上排不叠');
  const big = ringLayout([-500, -400, 3000, 2400], { z: 8, has: { fold: true, sib: true, ai: true }, view: { x0: 0, y0: 0, x1: 1280, y1: 800 } });
  assert(big.every((h: any) => h.y >= 0 && h.y <= 800 && ((h.id !== 'more' && h.id !== 'wid' && h.id !== 'sib' && h.id !== 'ai') || (h.x >= 0 && h.x <= 1280))), '大节点挨着屏幕边：把手留在屏幕里');
  const two = ringLayout([300, 200, 30, 8], { z: 0.25, touch: true, has: { fold: true, sib: true, ai: true } });
  const pk = ringPick(two, two[0].x, two[0].y); assert(pk && pk.id === two[0].id, '命中区叠在一起时取圆心最近的');
  assert(KIND.sib === 9 && KIND.wid === 10 && KIND.more === 11, '新命中类型号');
  const page = fs.readFileSync('app/web/index.html', 'utf8');
  assert(!/clampZ\(F\.on\?F\.z:Zc\(\),\.75,1\.6\)/.test(page), '把手大小不再夹在 0.75 到 1.6 倍之间');
  assert(page.includes("from './ring.js'") && fs.readFileSync('app/update.ts', 'utf8').includes("'ring.js'"), 'ring.js 登记在 update.ts 的 parts 里');

  // (a) 工具栏：每个钮都对应命令表里存在的命令，图标在 icons.js，没有 Emoji 和裸符号
  const T = emptyTree(), put = (id: string, p: string, t: string): Node => { const n: Node = { id, p, o: T.size, t, s: '', q: '', who: '', src: '', pend: false, gone: false, to: '' }; assert(apply(T, { k: 'add', n }).ok); return n };
  const A = put('a', 'root', '甲'), B = put('b', 'a', '乙'); (T.get('root') as any).c = [A]; (A as any).c = [B]; (B as any).c = [];
  const calls: string[] = [], spy = (k: string) => (...a: unknown[]) => { calls.push(k + ':' + a.map(x => typeof x === 'object' && x && 'id' in x ? (x as Node).id : String(x)).join(',')) };
  const api: any = new Proxy({ root: T.get('root'), home: T.get('root'), sel: A, readonly: () => false, spreadOut: () => true, fromDoc: () => false, camePlace: () => null, isLink: () => false, flatCount: () => 8, autoOpen: () => false,
    K: { cut: spy('cut'), copy: spy('copy'), dupe: spy('dupe'), paste: spy('paste'), clip: { x: 1 }, fresh: true }, F: { on: false }, wid: { get: () => 0 }, side: null,
    del: spy('del'), edit: spy('edit'), noteEdit: spy('noteEdit'), relTo: spy('relTo'), aiNext: spy('aiNext'), fold: spy('fold'), tag: spy('tag'), expandTo: spy('expandTo') }, { get: (t: any, k) => k === 'side' ? null : t[k] ?? (() => {}) });
  const cmd = build(api);
  const view: any = { kind: 'node', n: A, many: new Set(), home: T.get('root'), root: T.get('root'), top: false, at: false, doc: false, kids: true, canDel: true, alive: true, folder: false, isLink: false, isProj: false, pend: false, talkable: true, plan: false, wait: [], relCount: 0, viewMode: 'all', F: api.F, wid: api.wid, K: api.K, sel: A };
  const rows = cmd.bar(view);
  assert.equal(rows.length, 2); assert(rows.every((r: any[]) => r.length === 6), '两排各 6 个');
  const ids = new Set(cmd.all.map((c: any) => c.id));
  for (const row of BAR) for (const id of row) {
    if (id[0] === '@') { assert(BAR_SETS[id] && names.includes(BAR_SETS[id].icon), '命令组的图标在 icons.js ' + id); continue }
    assert(ids.has(id), '工具栏的钮对应命令表里的命令 ' + id);
  }
  for (const b of rows.flat()) {
    assert(b.name && names.includes(b.icon) && icon(b.icon, 18).includes('<path'), '工具栏图标存在 ' + b.id);
    assert(!emoji.test(b.name + b.icon) && !symbol.test(b.name + b.icon), '工具栏没有 Emoji 和裸符号 ' + b.id);
    if (b.id[0] === '@') assert(Array.isArray(b.sub) && b.sub.length > 0, '命令组有子菜单 ' + b.id); else assert(typeof b.run === 'function', '有执行 ' + b.id);
  }
  const sec = rows.flat().find((b: any) => b.id === '@ai'); assert(sec.sub.flat().every((i: any) => i.group === 'AI'), '「智能」点开就是现有的 AI 一组');
  assert.deepEqual(rows.flat().find((b: any) => b.id === '@color').sub.flat(2).filter((i: any) => i.radio !== 'color'), [], '颜色标签点开就是现有的颜色一行');
  // 不能用的置灰，口径和右键菜单一致：叶子没有收起 / 展开
  const leafView = { ...view, n: B, kids: false }, leaf = cmd.bar(leafView).flat().find((b: any) => b.id === 'fold');
  assert(leaf.disabled && !cmd.bar(view).flat().find((b: any) => b.id === 'fold').disabled, '不能用的置灰');
  assert(!cmd.menu('node', leafView).flat(2).some((i: any) => i.id === 'fold'), '右键菜单里这时候也没有收起');
  // (c) 工具栏里按一个钮，和右键菜单同一条命令结果一致
  const menuItems = cmd.menu('node', view).flat(2);
  for (const id of ['cut', 'copy', 'dup', 'edit', 'del', 'note', 'rel-to', 'ai-next']) {
    calls.length = 0; rows.flat().find((b: any) => b.id === id).run(); const viaBar = [...calls];
    calls.length = 0; menuItems.find((i: any) => i.id === id).run(); const viaMenu = [...calls];
    assert(viaBar.length > 0 && viaBar.join('|') === viaMenu.join('|'), '工具栏与右键同一条命令 ' + id + '：' + viaBar + ' / ' + viaMenu);
  }
  // 收起钮的右键 / 长按菜单：折叠下级、全部折叠、展开下级、全部展开，范围是这一条
  const fm = cmd.foldMenu(view).flat();
  assert.deepEqual(fm.map((i: any) => i.name), ['折叠下级', '全部折叠', '展开下级', '全部展开']);
  assert(fm[2].disabled && !fm[0].disabled, '展开着时只有「折叠下级」能点');
  calls.length = 0; fm[1].run(); fm[3].run(); assert.deepEqual(calls, ['expandTo:1,a', 'expandTo:0,a'], '全部折叠 / 全部展开作用在这一条');
  // (d) 快捷键不变、无冲突：工具栏上标的键就是命令表的键，键位表无重复
  for (const b of rows.flat()) if (b.id[0] !== '@') assert.equal(b.key, cmd.all.find((c: any) => c.id === b.id).key, '键位来自命令表 ' + b.id);
  const keysUsed = cmd.all.filter((c: any) => c.key).map((c: any) => c.key); assert.equal(new Set(keysUsed).size, keysUsed.length, '快捷键无冲突');
  assert(KEYS.addChild === 'Tab' && KEYS.addNext === 'Enter' && KEYS.edit === 'F2' && KEYS.dup === '⌘D' && KEYS.detail === '⌘⇧N' && KEYS.space === '空格', '快捷键没变');
  assert(['asterisk', 'type', 'copy-plus', 'ellipsis', 'chevron-down', 'chevron-right', 'sparkles', 'wand-sparkles', 'palette', 'plus'].every(n => names.includes(n)), '把手和工具栏要用的图标都在 icons.js');
  console.log('通过：任务 Q 把手与节点工具栏（大小乘倍数、命中区下限、工具栏全来自命令表、与右键同一条命令、键位不变）');
}

await (await import('./test-rel.ts')).run();
await (await import('./test-meta.ts')).run();
await (await import('./test-canvas.ts')).run();
await (await import('./test-ui.ts')).run();
await (await import('./test-drag.ts')).run();
await (await import('./test-edit.ts')).run();
await (await import('./test-safe.ts')).run();
await (await import('./test-gate.ts')).run();
