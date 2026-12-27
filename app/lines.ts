// AI 交来的几行字 → 改动。由程序把关，不合格的退回并说原因。
import { isProject } from './board.ts';
import { apply, alive, heir, kids, under, ROOT, type Node, type Op, type State, type Tree } from './core.ts';
import { byHand, DONE, LATER, PLAN, planOf } from './plan.ts';
export type Turn = { id: string; who: '你' | 'AI'; text: string };
export type Outcome = { ops: Op[]; backs: Op[]; skips: { turn: string; why: string }[]; done: number; bad: string[]; planned: string };

export const squash = (s: string): string => s.replace(/[\s*`#>「」“”"'，,。.！!？?：:；;（）()]/g, '').toLowerCase();
const STATE: Record<string, State> = { 已定: 'ok', 没想清楚: 'q', 依据: 'why', 放弃: 'no', ok: 'ok', q: 'q', why: 'why', no: 'no', '': '' };
const MAX = 28;

/** 原话从最近的往前找；先找他说的，再找 AI 说的 */
export function findTurn(turns: readonly Turn[], quote: string): Turn | undefined {
  const k = squash(quote);
  if (!k) return undefined;
  for (const who of ['你', 'AI'] as const)
    for (let i = turns.length - 1; i >= 0; i--) {
      const t = turns[i];
      if (t && t.who === who && squash(t.text).includes(k)) return t;
    }
  return undefined;
}
/** 图可能被收进别的分类，也可能并进了别的图；都照样找得到 */
export function findMap(tree: Tree, name: string, loose = false): Node | undefined {
  const k = kids(tree), key = squash(name), hit = (n: Node): boolean => loose ? squash(n.t).includes(key) : squash(n.t) === key;
  if (!key) return undefined;
  for (let row = k.get(ROOT) ?? [], d = 0; row.length && d < 4; d++, row = row.flatMap(n => k.get(n.id) ?? [])) { const n = row.find(n => hit(n) && (d === 0 || isProject(n.id) || n.who !== '文档' && k.has(n.id))); if (n) return n; }
  return moved(tree, name, ROOT);
}
/** 名字对得上、已经并掉的分类 → 它并去的地方 */
function moved(tree: Tree, name: string, top: string): Node | undefined {
  const key = squash(name);
  for (const n of tree.values()) if (n.gone && n.to && squash(n.t) === key) { const h = heir(tree, n.id); if (h !== ROOT && alive(tree, h) && under(tree, h, top)) return tree.get(h); }
  return undefined;
}
export function take(tree: Tree, text: string, turns: readonly Turn[], newId: () => string, canPlan: (map: string) => boolean = () => false): Outcome {
  const out: Outcome = { ops: [], backs: [], skips: [], done: 0, bad: [], planned: '' };
  const plan: { line: string; t: string; why: string; later: boolean }[] = [];
  let map: Node | undefined;
  const run = (op: Op, line: string): boolean => {
    const r = apply(tree, op);
    if (!r.ok) { out.bad.push(`${line} —— ${r.why}`); return false; }
    out.ops.push(op); out.backs.unshift(r.back); out.done++;
    return true;
  };
  const inMap = (): Node[] => {
    const k = kids(tree), all: Node[] = [];
    const skip = map && planOf(tree, map.id)?.id; // 计划那一枝另有规矩，不和想法混着找
    const walk = (id: string): void => { for (const n of k.get(id) ?? []) if (n.id !== skip) { all.push(n); walk(n.id); } };
    if (map) { all.push(map); walk(map.id); }
    return all;
  };
  const find = (name: string): Node | string => {
    const all = inMap(), k = squash(name), same = all.filter(n => squash(n.t) === k);
    if (same[0]) return same[0];
    const like = k ? all.filter(n => squash(n.t).includes(k)) : [];
    if (like.length === 1 && like[0]) return like[0];
    const old = !like.length && map ? moved(tree, name, map.id) : undefined;
    if (old) return old;
    return like.length ? `「${name}」对上了 ${like.length} 条：${like.slice(0, 3).map(n => n.t).join(' / ')}` : `找不到「${name}」`;
  };
  const last = (p: string): number => Math.max(0, ...(kids(tree).get(p) ?? []).map(n => n.o)) + 1;

  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (!line) continue;
    const head = /^图[:：]\s*(.+)$/.exec(line);
    if (head?.[1]) {
      const t = head[1].trim();
      map = findMap(tree, t);
      if (!map) {
        const n: Node = { id: newId(), p: ROOT, o: last(ROOT), t, s: '', q: '', who: 'AI', src: '', pend: false, gone: false, to: '' };
        if (run({ k: 'add', n }, line)) { map = n; out.done--; }
      }
      continue;
    }
    const look = /^!\s*摆法\s*\|\s*(.+)$/.exec(line);
    if (look) { if (map && canPlan(map.id)) { out.planned = map.id; out.done++; } else out.bad.push(`${line} —— 这张图没开计划`); continue; }
    if (line.startsWith('!')) {
      const [q = '', why = '不用进图'] = line.slice(1).split('|').map(x => x.trim());
      const t = findTurn(turns, q);
      if (t?.who === '你') out.skips.push({ turn: t.id, why }); else out.bad.push(`${line} —— 没找到他说过这句`);
      continue;
    }
    if (!map) { out.bad.push(`${line} —— 先写「图: 名字」`); continue; }
    if (line.startsWith('=') || /^完成[:：]/.test(line)) {
      if (!canPlan(map.id)) { out.bad.push(`${line} —— 这张图没开计划`); continue; }
      const [t0 = '', ...r0] = line.replace(/^(=|完成[:：])/, '').split('|').map(x => x.trim()), why = r0.join('|'), later = t0.startsWith(LATER + ' > '), t = later ? t0.slice(LATER.length + 3).trim() : t0;
      if (!t || t.length > MAX) { out.bad.push(`${line} —— 标题要 1 到 ${MAX} 字`); continue; }
      if (line.startsWith('=')) { if (why) plan.push({ line, t, why, later }); else out.bad.push(`${line} —— 要写为什么排在这里`); continue; }
      const p = planOf(tree, map.id), it = p && (kids(tree).get(p.id) ?? []).find(n => squash(n.t) === squash(t)), his = inMap().find(n => byHand(n) && squash(n.t) === squash(t));
      if (his && why && run({ k: 'set', id: his.id, f: { s: 'ok', q: '检查过：' + why } }, line)) { if (!it || it.pend) continue; out.done--; }
      if (!p || !it) { out.bad.push(`${line} —— 计划里没有这一条`); continue; }
      if (it.pend) { out.bad.push(`${line} —— 他还没点头，不能算做完`); continue; }
      if (!why) { out.bad.push(`${line} —— 要写怎么检查过的`); continue; }
      let d = (kids(tree).get(p.id) ?? []).find(n => n.t === DONE);
      if (!d) { d = { id: newId(), p: p.id, o: last(p.id) + 1e6, t: DONE, s: '', q: '', who: 'AI', src: '', pend: false, gone: false, to: '' }; if (!run({ k: 'add', n: d }, line)) continue; out.done--; }
      run({ k: 'set', id: it.id, f: { p: d.id, o: last(d.id), s: 'ok', q: '检查过：' + why } }, line);
      continue;
    }
    const [body = '', st = '', ...rest] = line.slice(1).split('|').map(x => x.trim()), quote = rest.join('|');
    const s = STATE[st];
    if (s === undefined) { out.bad.push(`${line} —— 状态只能是 ok / q / why / no 或空`); continue; }
    const turn = quote ? findTurn(turns, quote) : undefined;
    if (quote && !turn) { out.bad.push(`${line} —— 原话在对话里对不上`); continue; }
    const src = { q: quote, who: turn?.who ?? 'AI', src: turn?.id ?? '' };
    if (line.startsWith('+')) {
      const i = body.indexOf(' > '), up = i < 0 ? map : find(body.slice(0, i)), t = (i < 0 ? body : body.slice(i + 3)).trim();
      if (typeof up === 'string') { out.bad.push(`${line} —— ${up}`); continue; }
      if (t.length > MAX) { out.bad.push(`${line} —— ${t.length} 字，最多 ${MAX}`); continue; }
      const dup = inMap().find(n => squash(n.t) === squash(t));
      if (dup) { out.bad.push(`${line} —— 图里已经有了`); continue; }
      // 他说过的直接进图；AI 自己的主意先画虚线，等他留下。依据是事实，不用等。
      run({ k: 'add', n: { id: newId(), p: up.id, o: last(up.id), t, s, ...src, pend: src.who !== '你' && s !== 'why' && !!t, gone: false, to: '' } }, line);
    } else if (line.startsWith('~')) {
      const [old = '', t = ''] = body.split(' => ').map(x => x.trim()), n = find(old);
      if (typeof n === 'string') { out.bad.push(`${line} —— ${n}`); continue; }
      if (turn?.who !== '你') { out.bad.push(`${line} —— 改已有的，要引他说过的话`); continue; }
      if (t.length > MAX) { out.bad.push(`${line} —— ${t.length} 字，最多 ${MAX}`); continue; }
      run({ k: 'set', id: n.id, f: { ...(t ? { t } : {}), ...(line.includes('|') ? { s } : {}), pend: false } }, line);
      out.skips.push({ turn: turn.id, why: '用来改了「' + n.t + '」' });
    } else out.bad.push(`${line} —— 开头要是 图: / + / ~ / ! / = / 完成:`);
  }
  if (plan.length && map) propose(map);
  return out;
  // 整份计划一次交齐：没点头的旧建议换掉，点过头的不动
  function propose(m: Node): void {
    if (plan.length > 9) { out.bad.push(`计划 —— 一次最多 9 条，现在 ${plan.length} 条，合并或先不提`); return; }
    const k0 = kids(tree).get(m.id) ?? [];
    let p = planOf(tree, m.id);
    if (!p) { p = { id: newId(), p: m.id, o: (k0[0]?.o ?? 1) - 1, t: PLAN, s: '', q: '', who: 'AI', src: '', pend: false, gone: false, to: '' }; if (!run({ k: 'add', n: p }, '计划')) return; out.done--; }
    const top = p, mine = (id: string): Node[] => kids(tree).get(id) ?? [];
    let late = mine(top.id).find(n => n.t === LATER);
    for (const n of [...mine(top.id), ...(late ? mine(late.id) : [])]) if (n.pend && n.who === 'AI' && run({ k: 'set', id: n.id, f: { gone: true } }, '换掉旧建议')) out.done--;
    const own = new Set(inMap().filter(byHand).map(n => squash(n.t))); // 他亲手写的，排进来就算数；AI 添的才等他点头
    const kept = new Set([...mine(top.id), ...(late ? mine(late.id) : [])].map(n => squash(n.t)));
    for (const x of plan) {
      if (kept.has(squash(x.t))) { out.bad.push(`${x.line} —— 他已经点过头，不用再提`); continue; }
      kept.add(squash(x.t));
      if (x.later && !late) { const l: Node = { id: newId(), p: top.id, o: last(top.id) + 1e5, t: LATER, s: '', q: '', who: 'AI', src: '', pend: false, gone: false, to: '' }; if (!run({ k: 'add', n: l }, x.line)) continue; out.done--; late = l; }
      const up = x.later && late ? late.id : top.id, o = Math.max(0, ...mine(up).filter(n => n.t !== LATER && n.t !== DONE).map(n => n.o)) + 1;
      run({ k: 'add', n: { id: newId(), p: up, o, t: x.t, s: '', q: x.why, who: 'AI', src: '', pend: !own.has(squash(x.t)), gone: false, to: '' } }, x.line);
    }
    out.planned = m.id;
  }
}
/** 给 AI 看的紧凑文字，只给一枝、限深度 */
export function outline(tree: Tree, top: string, depth = 2): string {
  const k = kids(tree), mark: Record<State, string> = { '': '', ok: '[已定]', q: '[没想清楚]', why: '[依据]', no: '[放弃]' };
  const walk = (id: string, d: number): string[] => (k.get(id) ?? []).flatMap(n => {
    const c = k.get(n.id)?.length ?? 0;
    return [`${'  '.repeat(d)}- ${n.t}${mark[n.s]}${n.pend ? '[等他留下]' : ''}${d + 1 >= depth && c ? ` (下面 ${c} 条)` : ''}`, ...(d + 1 < depth ? walk(n.id, d + 1) : [])];
  });
  return alive(tree, top) ? [tree.get(top)?.t ?? '', ...walk(top, 0)].join('\n') : '不在了';
}
