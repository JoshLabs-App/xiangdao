// 按他的摆法排计划：读出他怎么摆（不花 AI）；他点头的写回项目文档的「下一步」。
import fs from 'node:fs';
import { alive, heir, kids, under, type Node, type Op, type State, type Tree } from './core.ts';
import type { Store } from './store.ts';
import { fileWhy, save } from './docwrite.ts';
export const PLAN = '接下来怎么做', LATER = '先不做', DONE = '做完了';
const HEAD = '<!-- 想到：计划开始。这一段由「想到」按图写，要改就改图，别改这里 -->', TAIL = '<!-- 想到：计划结束 -->', NAME: Record<State, string> = { '': '不标', ok: '已定', q: '没想清楚', why: '依据', no: '放弃' };
const q = (n: Node | undefined): string => `「${(n?.t ?? '').replace(/\s+/g, ' ').slice(0, 200)}」`;

export const planOf = (tree: Tree, map: string): Node | undefined => (kids(tree).get(map) ?? []).find(n => n.t === PLAN);
/** 他自己在图上打的字：不是 AI 记的，也不是从对话里摘的 */
export const byHand = (n: Node): boolean => n.who === '你' && !n.src && !n.pend && !n.gone;
/** 从 since 之后，他在这张图上实际改成了什么样（来回折腾又放回去的不算） */
export function moves(store: Store, top: string, since: number, only: (id: string) => boolean = () => true): string[] {
  const tree = store.tree, old: Tree = new Map(tree), rows = store.db.prepare('select by,batch,op,back from log where rev>? order by rev desc').all(since) as { by: string; batch: string; op: string; back: string }[], mine = new Set<string>();
  for (const r of rows) {
    const op = JSON.parse(r.op) as Op, back = JSON.parse(r.back) as Op, id = op.k === 'add' ? op.n.id : op.id, n = old.get(id);
    if (back.k === 'set' && n) old.set(id, { ...n, ...back.f });
    if (r.by === '你' && !r.batch.startsWith('undo-')) { mine.delete(id); mine.add(id); }
  }
  const now = kids(tree), was = kids(old), inNow = (id: string | null): boolean => id !== null && alive(tree, id) && under(tree, id, top), inOld = (id: string | null): boolean => id !== null && alive(old, id) && under(old, id, top);
  // 排第几：只和前后都在的那些比，别人新加一条不算他挪过
  const rank = (m: Map<string, Node[]>, n: Node, both: (id: string) => boolean): number => (m.get(n.p ?? '') ?? []).filter(k => both(k.id)).findIndex(k => k.id === n.id) + 1;
  // 他列的清单原样带上，这就是他要的东西
  let room = 60; const list = (id: string, d: number): string => (now.get(id) ?? []).map(n => room-- > 0 ? `\n${'  '.repeat(d)}- ${n.t}${n.s ? `（${NAME[n.s]}）` : ''}${d < 4 ? list(n.id, d + 1) : ''}` : '').join('');
  const out: string[] = [], plan = planOf(tree, top)?.id ?? '';
  for (const id of [...mine].reverse()) {
    const a = old.get(id), b = tree.get(id);
    if (!a || !b || id === top || !only(id) || (plan && alive(tree, id) && under(tree, id, plan))) continue; // 计划那一枝本身直接生效，不算要重排
    const A = inOld(id), B = inNow(id), to = tree.get(b.p ?? ''), from = old.get(a.p ?? ''), n = (now.get(id) ?? []).length;
    if (!A && B) { if (inOld(b.p) || !mine.has(b.p ?? '')) out.push(`${alive(old, id) ? '从别的图移来' : '新加'}${q(b)}，放在${q(to)}下面${n ? `，里面有：${list(id, 1)}` : ''}`); continue; }
    if (A && !B) {
      if (!b.gone) { if (alive(tree, id) && inNow(a.p)) out.push(`把${q(a)}移出了这张图`); continue; }
      if (b.to) out.push(heir(tree, a.p ?? '') === heir(tree, id) ? `去掉${q(a)}这一层，里面的留下` : `把${q(a)}并进${q(tree.get(heir(tree, id)))}`);
      else if (inNow(a.p)) out.push(`${a.pend ? '不要' : '删掉'}${q(a)}`);
      continue;
    }
    if (!A || !B) continue;
    if (a.t !== b.t) out.push(`${q(a)}改成${q(b)}`);
    if (a.pend && !b.pend) out.push(`留下${q(b)}`);
    if (a.s !== b.s) out.push(`${q(b)}标成「${NAME[b.s]}」`);
    if (a.p !== b.p) { if (heir(tree, a.p ?? '') !== b.p) out.push(`${q(b)}从${q(from)}移到${q(to)}，排第 ${(now.get(b.p ?? '') ?? []).findIndex(k => k.id === id) + 1}`); }
    else if (a.o !== b.o) {
      const both = (k: string): boolean => inOld(k) && inNow(k) && old.get(k)?.p === tree.get(k)?.p, i = rank(was, a, both), j = rank(now, b, both);
      if (i !== j) out.push(`${q(b)}在${q(to)}里从第 ${i} ${j < i ? '提前' : '退后'}到第 ${j}`);
    }
  }
  return out;
}
/** 他点过头的计划，按图上的先后写成几行 */
export function lines(tree: Tree, map: string): string[] {
  const k = kids(tree), p = planOf(tree, map), list = p ? (k.get(p.id) ?? []).filter(n => !n.pend) : [], sub = (n: Node): Node[] => (k.get(n.id) ?? []).filter(c => !c.pend);
  const out = list.filter(n => n.t !== LATER && n.t !== DONE).flatMap((n, i) => [`${i + 1}. ${n.t}${n.who === 'AI' && n.q ? `（${n.q.replace(/\s+/g, ' ').slice(0, 80)}）` : ''}`, ...sub(n).map(c => `   - ${c.t}`)]);
  const later = list.filter(n => n.t === LATER).flatMap(sub);
  return [...out, ...(later.length ? [`- 先别动：${later.map(n => n.t).join('；')}`] : [])];
}
export function block(plan: readonly string[], news: readonly string[]): string {
  return [HEAD, '**JOSHUA 在图上点过头的次序，照着做：**', ...(plan.length ? plan : ['（还没有点过头的计划）']), ...(news.length ? ['', '**他刚在图上亲手摆的。新加的分类和清单就是他要做的事，照着理解、照着做；看不懂的先问：**', ...news.slice(0, 12).map(x => '- ' + x), ...(news.length > 12 ? [`- 还有 ${news.length - 12} 处`] : [])] : []), TAIL].join('\n');
}
/** 只换自己那一段，别的一个字不动。返回空=写好了或不用写 */
export function writeBack(file: string, text: string, empty: boolean): { wrote: boolean; bad: string } {
  let s: string; try { s = fs.readFileSync(file, 'utf8'); } catch { return { wrote: false, bad: '找不到项目的交接文档' }; }
  const a = s.indexOf(HEAD), b = s.indexOf(TAIL);
  let next: string;
  if (a >= 0 && b > a && s.indexOf(HEAD, a + 1) < 0 && s.indexOf(TAIL, b + 1) < 0) next = s.slice(0, a) + text + s.slice(b + TAIL.length);
  else if (a >= 0 || b >= 0) return { wrote: false, bad: '交接文档里「想到」那一段的标记被改坏了，没敢写' };
  else {
    if (empty) return { wrote: false, bad: '' };
    const h = /^#{1,4} .*下一步.*$/m.exec(s); if (!h) return { wrote: false, bad: '交接文档里没有「下一步」这一节' };
    const at = h.index + h[0].length; next = s.slice(0, at) + '\n' + text + '\n' + s.slice(at);
  }
  if (next === s) return { wrote: false, bad: '' };
  try { save(file, next); } catch (e) { return { wrote: false, bad: '交接文档没写成：' + fileWhy(e) }; }
  return { wrote: true, bad: '' };
}
