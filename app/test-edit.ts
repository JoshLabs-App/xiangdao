// 第三轮线二（编辑效率）门禁：纯逻辑部分。界面部分在浏览器里实测。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { Store } from './store.ts'; import { soft } from './soft.ts';
import { alive, ROOT, type Node, type Op } from './core.ts';
import { scan, planOne, countIn, replaceIn } from './web/find.js';
import { dropPlan, applyPlan, flatten } from './web/outline.js';
import { jumpUrl, parseJump, urlKind, jumpState } from './web/detail.js';
import { BUILTIN, branchText } from './web/templates.js';
import { Templates } from './templates.ts';
import os from 'node:os';
import { exportRich, importRich } from './import.ts';
import { parseOutline, toOutline } from './web/textree.js';

type T = { t: string; s: string; c: T[] };
const flat = (ns: T[], d = 0): string[] => ns.flatMap(n => ['  '.repeat(d) + n.t + (n.s ? ':' + n.s : ''), ...flat(n.c, d + 1)]);

export async function run(): Promise<void> {
  // 块一：粘贴文字解析
  assert.deepEqual(flat(parseOutline('甲\n\t乙\n\t\t丙\n丁')), ['甲', '  乙', '    丙', '丁'], 'Tab 缩进');
  assert.deepEqual(flat(parseOutline('- a\n  - b\n    * c\n- d')), ['a', '  b', '    c', 'd'], '- * 列表');
  assert.deepEqual(flat(parseOutline('1. 甲\n   1) 乙\n2、丙')), ['甲', '  乙', '丙'], '序号');
  assert.deepEqual(flat(parseOutline('# 大\n## 中\n- 小\n## 中二\n- [x] 好\n- [ ] 待')), ['大', '  中', '    小', '  中二', '    好:ok', '    待'], '标题与复选框');
  assert.deepEqual(flat(parseOutline('```\nx\n```\n\n---\n甲')), ['甲'], '代码块与分隔线跳过');
  assert.deepEqual(flat(parseOutline('')), []); assert.deepEqual(flat(parseOutline(null as unknown as string)), []);
  assert.deepEqual(flat(parseOutline('甲\n      乙\n  丙')), ['甲', '  乙', '  丙'], '缩进深浅不一也按相对关系');
  assert.equal(toOutline(parseOutline('a\n  b'), true), '- a\n  - b');
  // 十万行一次解析
  const big = Array.from({ length: 100000 }, (_, i) => '  '.repeat(i % 5) + '- 行' + i).join('\n'), t0 = performance.now();
  const r = parseOutline(big); assert(r.length > 0); const ms = performance.now() - t0; soft(ms < 3000, '十万行解析 ' + ms);
  // 查找索引：一批里改了备注或字，查得到；撤回后查不到；只改颜色标签不碰索引也不变慢
  const st = new Store(':memory:'), mk = (id: string, t: string): Node => ({ id, p: ROOT, o: 1, t, s: '', q: '', who: '你', src: '', pend: false, gone: false, to: '' });
  const ids = Array.from({ length: 30 }, (_, i) => 'n' + i);
  assert.deepEqual(st.edit(ids.map((id, i) => ({ k: 'add', n: mk(id, '条目' + i) }) as Op), 'a').bad, []);
  assert(st.find('条目7').length > 0);
  assert.deepEqual(st.edit(ids.map(id => ({ k: 'note', id, v: '紫罗兰花' }) as Op), 'b').bad, []);
  assert(st.find('紫罗兰').length >= 30, '批量备注进了索引');
  assert.deepEqual(st.edit(ids.map(id => ({ k: 'tag', id, v: 2 }) as Op), 'c').bad, []); assert(st.find('紫罗兰').length >= 30);
  st.undoBatch('b'); assert.equal(st.find('紫罗兰').length, 0, '撤回后查不到');
  assert.deepEqual(st.edit(ids.slice(0, 5).map(id => ({ k: 'set', id, f: { t: '新字' + id } }) as Op), 'd').bad, []);
  assert(st.find('新字').length >= 5 && alive(st.tree, 'n0'));
  // 块三：查找替换与筛选
  type N = { t: string; c: N[]; s: string; tag: number; note: string; p?: N };
  const nn = (t: string, c: N[] = [], x: Partial<N> = {}): N => { const n: N = { t, c, s: '', tag: 0, note: '', ...x }; c.forEach(k => { k.p = n; }); return n; };
  const a = nn('苹果 Apple', [], { s: 'ok', tag: 1 }), b2 = nn('香蕉', [nn('apple派', [], { note: '有苹果' }), nn('橙子', [], { s: 'q', tag: 2 })]), top = nn('全部', [a, b2]);
  assert.deepEqual(scan(top, { q: 'apple' }).map(h => h.n.t), ['苹果 Apple', 'apple派'], '不分大小写，按画面先后');
  assert.deepEqual(scan(top, { q: '苹果', inNote: true }).map(h => [h.t, h.b]), [[1, 0], [0, 1]], '备注里也找');
  assert.deepEqual(scan(top, { q: '苹果' }).length, 1, '不勾备注就不找备注');
  assert.deepEqual(scan(top, { state: 'ok' }).map(h => h.n.t), ['苹果 Apple'], '按状态');
  assert.deepEqual(scan(top, { state: 'none' }).map(h => h.n.t), ['香蕉', 'apple派'], '没标状态的');
  assert.deepEqual(scan(top, { tag: '2' }).map(h => h.n.t), ['橙子'], '按颜色');
  assert.deepEqual(scan(top, { tag: 'none' }).length, 2, '没颜色');
  assert.deepEqual(scan(top, { note: 'has' }).map(h => h.n.t), ['apple派'], '有备注');
  assert.deepEqual(scan(top, { q: 'apple', note: 'none' }).map(h => h.n.t), ['苹果 Apple'], '查找字加筛选一起');
  assert.deepEqual(scan(top, { q: 'a' }, { scope: [b2] }).map(h => h.n.t), ['apple派'], '只在选中的枝里');
  assert.deepEqual(scan(top, {}).length, 0, '什么都没填就是没有');
  assert.equal(countIn('aAa', 'a'), 3); assert.equal(replaceIn('Apple apple', 'apple', '$&梨'), '$&梨 $&梨', '替换字原样写入，不当正则');
  assert.equal(planOne({ n: a, t: 1, b: 0 } as never, { q: 'apple' }, '梨')?.t, '苹果 梨'); assert.equal(planOne({ n: a, t: 1, b: 0 } as never, { q: '苹果 Apple' }, ' '), null, '标题不许替换成空');
  const bigT = nn('根'); bigT.c = Array.from({ length: 100000 }, (_, i) => nn('条目' + i + ' 文字', [], { note: i % 10 ? '' : '备注' })); bigT.c.forEach(k => { k.p = bigT; });
  const t1 = performance.now(), r1 = scan(bigT, { q: '条目1', inNote: true }), m1 = performance.now() - t1; assert.equal(r1.length, 11111, '十万条查找条数'); soft(m1 < 1500, '十万条查找 ' + m1);
  console.log('通过：线二 块三 查找替换与筛选（十万条查找 ' + Math.round(m1) + ' ms）');
  // 块四：大纲拖动落点
  type O = { t: string; c: O[]; p?: O };
  const on = (t: string, c: O[] = []): O => { const n: O = { t, c }; c.forEach(k => { k.p = n; }); return n; };
  const x1 = on('x1'), x = on('x', [x1]), y = on('y'), z = on('z'), home = on('home', [x, y, z]);
  const under = (n: O, a: O): boolean => { for (let q: O | undefined = n.p; q; q = q.p) if (q === a) return true; return false; };
  const fl = flatten(home as never, () => true), rows = fl.nodes as unknown as O[], ctx = { open: () => true, home, under };
  assert.deepEqual(rows.map(r => r.t), ['x', 'x1', 'y', 'z']);
  const pl = (idx: number, frac: number, ns: O[]) => dropPlan(rows as never, idx, frac, ns as never, ctx as never);
  assert.equal(pl(2, .5, [z])?.p, y, '中间 = 放进它里面'); assert.equal(pl(2, .5, [z])?.i, null);
  assert.deepEqual([pl(2, .1, [z])?.p, pl(2, .1, [z])?.i], [home, 1], '上 1/4 = 放它前面');
  assert.deepEqual([pl(2, .9, [x])?.p?.t, pl(2, .9, [x])?.i], ['home', 2], '下 1/4 = 放它后面');
  assert.deepEqual([pl(0, .9, [z])?.p?.t, pl(0, .9, [z])?.i, pl(0, .9, [z])?.kind], ['x', 0, 'first'], '展开着的有下级：成它的第一个下级');
  assert.equal(pl(0, .5, [x]), null, '不能放进自己'); assert.equal(pl(1, .5, [x]), null, '不能放进自己下面');
  assert.equal(pl(3, .9, [z]), null, '放回原地不算'); assert.equal(pl(2, .9, [z]), null, '放回原地不算（已经在它后面）');
  assert.equal(pl(99, .5, [x])?.p, home, '拖到最底下 = 排到最后一个后面');
  const mv = pl(3, .9, [x]); assert(mv && mv.p === home); applyPlan(x as never, mv as never); assert.deepEqual(home.c.map(k => k.t), ['y', 'z', 'x']);
  // 块五：图间跳转地址
  const ju = jumpUrl('d:a/b c', 'n1');
  assert.deepEqual(parseJump(ju), { map: 'd:a/b c', node: 'n1' }, '编号里的斜杠、空格转义后能还原'); assert.deepEqual(parseJump(jumpUrl('m', 'm')), { map: 'm', node: '' }, '整张图的链接不带条');
  assert.equal(urlKind(ju), 'jump'); assert.equal(urlKind('xiangdao://map/'), ''); assert.equal(urlKind('xiangdao://x/y'), ''); assert.equal(urlKind('xiangdao://map/a/b/c'), '', '多一层不认');
  assert.equal(urlKind('https://a.com'), 'web'); assert.equal(urlKind('/Users/x'), 'local'); assert.equal(urlKind('javascript:alert(1)'), '');
  const nodes = new Map([['m', { id: 'm' }], ['n1', { id: 'n1' }]]), gone = new Set(['n2']);
  const stt = (u: string) => jumpState(u, (id: string) => nodes.get(id) as never, (n: { id: string }) => !gone.has(n.id));
  assert.equal(stt(jumpUrl('m', 'n1')).ok, true); assert.equal(stt(jumpUrl('m', 'zz')).ok, false, '条不在了'); assert.equal(stt(jumpUrl('zz', 'n1')).ok, true, '图换了名字但那条还在，照样跳');
  assert.equal(stt(jumpUrl('m', '')).ok, true); assert.equal(stt('https://a.com').ok, false);
  // 服务端不把内部地址交给系统打开
  assert(/kind === 'jump'\) return json/.test(fs.readFileSync(path.resolve('app/server.ts'), 'utf8')), '/open-url 拦下内部跳转地址');
  // 块六：模板
  assert.equal(BUILTIN.length, 6); assert.deepEqual(BUILTIN.map(b => b[0]), ['决策矩阵', '方案对比', '会议记录', '读书笔记', '项目启动', '周复盘']);
  for (const [name, , text] of BUILTIN) { const tr = parseOutline(text); assert.equal(tr.length, 1, name + ' 只有一个根'); assert.equal(tr[0].t, name); assert(tr[0].c.length >= 4, name + ' 有分支'); assert(flat(tr).length >= 15 && flat(tr).length < 80, name + ' 条数合适'); }
  const tdir = fs.mkdtempSync(path.join(os.tmpdir(), 'xd-tpl-')), tp = new Templates(path.join(tdir, 'templates'));
  assert.deepEqual(tp.list(), [], '没存过就是空'); assert.equal(tp.save('我的', '甲\n  乙'), ''); assert.equal(tp.save('我的', '甲\n  乙\n  丙'), '', '同名覆盖');
  assert.equal(tp.list().length, 1); assert.equal(tp.list()[0].text, '甲\n  乙\n  丙');
  assert.notEqual(tp.save('', 'x'), ''); assert.notEqual(tp.save('x'.repeat(41), 'x'), ''); assert.notEqual(tp.save('空', '  \n'), ''); assert.notEqual(tp.save('大', 'x'.repeat(200_001)), '');
  assert.equal(tp.save('../逃逸', 'x'), '', '名字不当路径用'); assert(fs.readdirSync(path.join(tdir, 'templates')).every(f => /^[0-9a-f]{20}\.json$/.test(f)), '文件名只用摘要');
  assert.equal(tp.del('我的'), ''); assert.notEqual(tp.del('我的'), ''); assert.equal(tp.list().length, 1);
  assert.equal(branchText({ t: '根', c: [{ t: '枝\n两行', c: [] }] } as never), '根\n  枝 两行', '存模板时标题里的换行并成空格'); fs.rmSync(tdir, { recursive: true });
  // 块七：备注里的换行，各种格式导出再导入要原样
  const note = '第一行\n第二行  有空格\n\n隔一行<标签>&符号';
  const want = note;
  for (const [kind, ext] of [['opml', 'opml'], ['mm', 'mm'], ['xmind', 'xmind']] as const) {
    const got = importRich('图.' + ext, exportRich('图', [{ t: '根', d: 0, key: 'r' }, { t: '甲', d: 1, key: 'a', note }], kind)).items.find(x => x.t === '甲');
    assert.equal(got?.note, want, kind + ' 备注换行不能并成空格');
  }
  const rich = importRich('x.mm', Buffer.from('<map><node TEXT="根"><node TEXT="甲"><richcontent TYPE="NOTE"><html><body><p>一行</p>\n<p>二行<br/>三行</p></body></html></richcontent></node></node></map>')).items.find(x => x.t === '甲');
  assert.equal(rich?.note, '一行\n二行\n三行', 'FreeMind 富文本备注：段落和 <br> 是换行，源码里的换行不算');
  console.log('通过：线二 块一 粘贴文字解析（十万行 ' + Math.round(ms) + ' ms）');
}
