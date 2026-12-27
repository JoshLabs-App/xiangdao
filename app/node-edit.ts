// 点哪条改哪条：把这条在整张图里的位置讲给 AI 听，AI 交回几行改法，变成能撤回的改动。不碰文件，只改图。
import { apply, alive, heir, kids, relKey, ROOT, under, type Node, type Op, type Rel, type RelKind, type State, type Tree } from './core.ts';
import { outline } from './lines.ts';

const MARK: Record<State, string> = { '': '', ok: '（已定）', q: '（没想清楚）', why: '（依据）', no: '（放弃）' };
const STATE: Record<string, State> = { ok: 'ok', q: 'q', why: 'why', no: 'no', '空': '' };
const LONG = 200, MOST = 120, TAGS = ['', '红', '橙', '黄', '绿', '蓝', '紫'];
export type Brief = { ask: string; labels: Map<string, string>; top: string[]; relLabels: Map<string, string> };
/** 把这一块里看得见的关联线编号，方便 AI 改说明或删 */
function relBrief(tree: Tree, rels: Map<string, Rel> | undefined, labels: Map<string, string>, scope: (id: string) => boolean): { relLabels: Map<string, string>; lines: string[] } {
  const relLabels = new Map<string, string>(), lines: string[] = [], seen = new Set<string>(); if (!rels) return { relLabels, lines };
  let n = 0;
  for (const r of rels.values()) {
    if (r.gone) continue;
    const a = heir(tree, r.a), b = heir(tree, r.b);
    if (a === b || !alive(tree, a) || !alive(tree, b) || (!scope(a) && !scope(b))) continue;
    const key = relKey(a, b, r.kind); if (seen.has(key)) continue; seen.add(key);
    const label = 'r' + (++n); relLabels.set(label, r.id);
    lines.push(`[${label}] [${labels.get(a) ?? '?'}]—[${labels.get(b) ?? '?'}] ${r.kind}${r.note ? '：' + r.note : ''}`);
  }
  return { relLabels, lines };
}

/** 这条挂着的原话、备注、链接、颜色标签：AI 读得到，但不靠它改这些字段 */
const say = (n: Node): string => {
  const out: string[] = [];
  if (n.q && n.who === '你') out.push(`——他的原话「${n.q.replace(/\s+/g, ' ').slice(0, 160)}」`);
  if (n.note) out.push(`备注「${n.note.replace(/\s+/g, ' ').slice(0, LONG)}」`);
  if (n.url) out.push(`链接：${String(n.url).slice(0, 200)}`);
  if (n.tag) out.push(`颜色标签 ${TAGS[n.tag] ?? n.tag}`);
  return out.length ? ' ' + out.join('；') : '';
};
/** 这条在整张图里的位置：从最上面到它的整条线（每步的状态和原话）、同一层、整张图的骨架。改这条和跟对话说共用 */
export function where(tree: Tree, id: string, map: string): string[] {
  const k = kids(tree), up: Node[] = [];
  for (let n = tree.get(id); n && n.id !== ROOT; n = n.p === null ? undefined : tree.get(n.p)) up.unshift(n);
  const me = up.at(-1); if (!me) return [];
  const line = up.map((n, i) => `${'  '.repeat(i)}${i === up.length - 1 ? '▶ ' : ''}${n.t}${MARK[n.s]}${n.pend ? '（等他留下）' : ''}${say(n)}`);
  const sibs = (me.p === null ? [] : k.get(me.p) ?? []).filter(n => n.id !== me.id).map(n => `- ${n.t}${MARK[n.s]}${k.get(n.id)?.length ? `（下面 ${k.get(n.id)?.length} 条）` : ''}`);
  const whole = map && map !== me.id && alive(tree, map) ? ['', '整张图的骨架（帮你看懂这条在全局里的位置）：', outline(tree, map, 2)] : [];
  return ['从最上面到这条的整条思路（▶ 是他点着的）：', ...line, ...(sibs.length ? ['', '同一层的其它条：', ...sibs.slice(0, 30)] : []), ...whole];
}
/** 跟对话说时带上的：位置 + 下面的内容（不编号） */
export function about(tree: Tree, id: string, map: string): string {
  const k = kids(tree), out: string[] = [];
  const walk = (p: string, d: number): void => { for (const n of k.get(p) ?? []) { if (out.length >= 60) return; out.push(`${'  '.repeat(d)}- ${n.t}${MARK[n.s]}${n.pend ? '（等他留下）' : ''}${say(n)}`); if (d < 2) walk(n.id, d + 1); } };
  walk(id, 0);
  return ['他在「想到」图上点着一条，这句话说的就是它。图是他思考的逻辑结构：上下级=从大到细，同级=并列的几件事，原话是他拍板时说的。', ...where(tree, id, map), ...(out.length ? ['', '它下面有：', ...out] : [])].join('\n');
}
/** 他同时点着几条：每条一段（位置 + 下面），整张图的骨架每张只给一次 */
export function aboutMany(tree: Tree, ids: string[], mapOf: (id: string) => string): string {
  if (ids.length === 1) return about(tree, ids[0]!, mapOf(ids[0]!));
  const k = kids(tree), parts = ids.map((id, i) => {
    const out: string[] = []; const walk = (p: string, d: number): void => { for (const n of k.get(p) ?? []) { if (out.length >= 30) return; out.push(`${'  '.repeat(d)}- ${n.t}${MARK[n.s]}${say(n)}`); if (d < 1) walk(n.id, d + 1); } }; walk(id, 0);
    return [``, `【第 ${i + 1} 条】`, ...where(tree, id, ''), ...(out.length ? ['它下面有：', ...out] : [])].join('\n');
  });
  return [`他在「想到」图上同时点着 ${ids.length} 条，这句话说的是这几条一起。图是他思考的逻辑结构：上下级=从大到细，同级=并列的几件事，原话是他拍板时说的。`, ...parts, ...skeletons(tree, ids, mapOf)].join('\n');
}
const skeletons = (tree: Tree, ids: string[], mapOf: (id: string) => string): string[] =>
  [...new Set(ids.map(mapOf))].filter(m => m && alive(tree, m) && !ids.includes(m)).flatMap(m => ['', `整张图「${tree.get(m)?.t ?? ''}」的骨架：`, outline(tree, m, 2)]);
/** 讲清这条：位置之外，再列这条和下面全部（编号的才能改） */
export function brief(tree: Tree, id: string, map: string, said: string, rels?: Map<string, Rel>): Brief {
  const k = kids(tree), labels = new Map<string, string>(), me = tree.get(id);
  if (!me || id === ROOT) return { ask: '', labels, top: [], relLabels: new Map() };
  let no = 0; const tag = (n: Node): string => { const l = String(++no); labels.set(l, n.id); return `[${l}]`; };
  const body: string[] = [`${tag(me)} ${me.t}${MARK[me.s]}${say(me)}`];
  const walk = (p: string, d: number): void => { for (const n of k.get(p) ?? []) { if (no >= MOST) { body.push(`${'  '.repeat(d)}…还有没列出的`); return; } body.push(`${'  '.repeat(d)}${tag(n)} ${n.t}${MARK[n.s]}${n.pend ? '（等他留下）' : ''}${say(n)}`); walk(n.id, d + 1); } };
  walk(me.id, 1);
  const rr = relBrief(tree, rels, labels, x => x === id || under(tree, x, id));
  return { labels, top: ['1'], relLabels: rr.relLabels, ask: ['他在「想到」图上点着一条，要你改这一块。', '', ...where(tree, id, map), '', '能改的范围（带编号的才能改，别的只帮你理解）：', ...body, ...(rr.lines.length ? ['', '关联线：', ...rr.lines] : []), '', `他说：${said}`].join('\n') };
}
/** 同时点着几条，一起改：编号接着编，每条一段 */
export function briefMany(tree: Tree, ids: string[], mapOf: (id: string) => string, said: string, rels?: Map<string, Rel>): Brief {
  if (ids.length === 1) return brief(tree, ids[0]!, mapOf(ids[0]!), said, rels);
  const k = kids(tree), labels = new Map<string, string>(), top: string[] = [], parts: string[] = []; let no = 0;
  const has = new Map<string, string>(), tag = (n: Node): string => { const l = String(++no); labels.set(l, n.id); has.set(n.id, l); return `[${l}]`; };
  ids.forEach((id, i) => {
    const me = tree.get(id); if (!me || id === ROOT) return; if (has.has(id)) { top.push(has.get(id)!); return; } // 点着的一条在另一条下面：已经编过号了
    top.push(String(no + 1)); const body: string[] = [`${tag(me)} ${me.t}${MARK[me.s]}${say(me)}`], most = no + Math.floor(MOST / ids.length);
    const walk = (p: string, d: number): void => { for (const n of k.get(p) ?? []) { if (has.has(n.id)) continue; if (no >= most) { body.push(`${'  '.repeat(d)}…还有没列出的`); return; } body.push(`${'  '.repeat(d)}${tag(n)} ${n.t}${MARK[n.s]}${n.pend ? '（等他留下）' : ''}${say(n)}`); walk(n.id, d + 1); } };
    walk(id, 1); parts.push('', `【第 ${i + 1} 条】`, ...where(tree, id, ''), '能改的（带编号的才能改）：', ...body);
  });
  const rr = relBrief(tree, rels, labels, x => ids.some(i => x === i || under(tree, x, i)));
  return { labels, top, relLabels: rr.relLabels, ask: [`他在「想到」图上同时点着 ${ids.length} 条，要你把这几块一起改。照他说的，该统一的统一，该分别改的分别改。`, ...parts, ...(rr.lines.length ? ['', '关联线：', ...rr.lines] : []), ...skeletons(tree, ids, mapOf), '', `他说：${said}`].join('\n') };
}

export const RULES = `你在「想到」里帮 JOSHUA 改他图上的一块。图是他思考的逻辑结构：上下级=从大到细、同级=并列的几件事、状态=已定/没想清楚/依据/放弃，原话是他拍板时说的。
先看懂整条线在想什么，再只改他点着的那一块，照他说的改，别动没让改的。
只交下面这几种行，一行一个动作，别的字都不要：
改 [编号] 新的字
加 [编号] 新的一条            ← 加在这一条下面，排在最后；想接着往下加，行尾写 #a 这样的新名字，后面用 [a] 当上级
删 [编号]
移 [编号] 到 [编号]           ← 挪到另一条下面
态 [编号] ok|q|why|no|空
备 [编号] 备注文字（「空」表示清掉）
链 [编号] 网址或本机路径（「空」表示清掉）
签 [编号] 1~6 或空（颜色标签，只存整数不指定颜色）
连 [编号] [编号] support|contra|rel |一句说明
连注 [r编号] 新的说明
删连 [r编号]
说: 一句大白话告诉他改了什么（必须有，只能一句）
规矩：每条单看就懂、大白话、不编事实和数字；他的原话不改；他只是问，就只写「说:」回答，不改。`;

export type Result = { ops: Op[]; backs: Op[]; reply: string; bad: string[]; sum: string };
/** 把 AI 交回的几行变成改动。只认编号范围里的，超出去的退回 */
export function parse(tree: Tree, text: string, labels: Map<string, string>, newId: () => string, top = ['1'], pend = false, rels?: Map<string, Rel>, relLabels?: Map<string, string>): Result {
  const picked = new Set(top.map(t => labels.get(t)));
  const out: Result = { ops: [], backs: [], reply: '', bad: [], sum: '' }, made = new Map<string, string>(), count = { 改: 0, 加: 0, 删: 0, 移: 0, 态: 0, 备注: 0, 链接: 0, 签: 0, 连: 0 };
  const ref = (s: string): string => labels.get(s) ?? made.get(s) ?? '';
  const scope = new Set([...labels.values()]);
  const run = (op: Op, l: string): boolean => { const r = apply(tree, op, rels); if (!r.ok) { out.bad.push(`${l} —— ${r.why}`); return false; } out.ops.push(op); out.backs.unshift(r.back); return true; };
  const last = (p: string): number => Math.max(0, ...(kids(tree).get(p) ?? []).map(n => n.o)) + 1;
  for (const raw of text.split('\n')) {
    const l = raw.trim().replace(/^[-*•]\s*/, '').replace(/^`|`$/g, ''); if (!l) continue;
    const s = /^说[:：]\s*(.+)$/.exec(l); if (s) { out.reply = (s[1] ?? '').trim(); continue; }
    const conn = /^(连注|删连)\s*\[([^\]]+)\]\s*(.*)$/.exec(l);
    if (conn) {
      const [, verb = '', key = '', rest = ''] = conn, rid = relLabels?.get(key.trim()) ?? '';
      if (!rid) { out.bad.push(`${l} —— 关联线编号不在能改的范围里`); continue; }
      if (verb === '连注') { if (run({ k: 'rel-note', id: rid, v: rest.trim() }, l)) count.连++; }
      else if (run({ k: 'rel-del', id: rid }, l)) count.连++;
      continue;
    }
    const m = /^(改|加|删|移|态|备|链|签)\s*\[([^\]]+)\]\s*(.*)$/.exec(l); if (!m) continue;
    const [, verb = '', key = '', rest0 = ''] = m, id = ref(key.trim()); let rest = rest0.trim();
    if (!id || !alive(tree, id)) { out.bad.push(`${l} —— 编号不在能改的范围里`); continue; }
    if (verb === '改') { if (!rest || rest.length > LONG) { out.bad.push(`${l} —— 字是空的或太长`); continue; } if (rest !== tree.get(id)?.t && run({ k: 'set', id, f: { t: rest, pend: false } }, l)) count.改++; }
    else if (verb === '加') {
      const name = /\s#(\w+)$/.exec(rest)?.[1]; if (name) rest = rest.slice(0, rest.length - name.length - 1).trim();
      if (!rest || rest.length > LONG) { out.bad.push(`${l} —— 字是空的或太长`); continue; }
      const n: Node = { id: newId(), p: id, o: last(id), t: rest, s: '', q: '', who: 'AI', src: '', pend, gone: false, to: '' };
      if (run({ k: 'add', n }, l)) { count.加++; scope.add(n.id); if (name) made.set(name, n.id); }
    } else if (verb === '删') { if (picked.has(id)) { out.bad.push(`${l} —— 他点着的那条不能删，要删请他自己删`); continue; } if (run({ k: 'set', id, f: { gone: true } }, l)) count.删++; }
    else if (verb === '移') {
      const to = ref(/^到\s*\[([^\]]+)\]$/.exec(rest)?.[1]?.trim() ?? '');
      if (!to || !scope.has(to)) { out.bad.push(`${l} —— 只能挪到范围里的一条下面`); continue; }
      if (picked.has(id)) { out.bad.push(`${l} —— 他点着的那条不挪`); continue; }
      if (run({ k: 'set', id, f: { p: to, o: last(to) } }, l)) count.移++;
    } else if (verb === '备' || verb === '链') {
      const v = rest === '空' ? null : rest;
      if (run({ k: verb === '备' ? 'note' : 'url', id, v }, l)) count[verb === '备' ? '备注' : '链接']++;
    } else if (verb === '签') {
      const v = rest === '空' ? null : Number(rest);
      if (run({ k: 'tag', id, v }, l)) count.签++;
    } else if (verb === '连') {
      const m2 = /^\[([^\]]+)\]\s*\[([^\]]+)\]\s*(support|contra|rel)(?:\s*\|\s*(.*))?$/.exec(rest);
      const a = m2?.[1] ? ref(m2[1].trim()) : '', b = m2?.[2] ? ref(m2[2].trim()) : '', kind = m2?.[3] as RelKind | undefined;
      if (!a || !b || !kind) { out.bad.push(`${l} —— 连的写法是：连 [编号] [编号] support|contra|rel |说明`); continue; }
      if (run({ k: 'rel-add', r: { id: newId(), a, b, kind, note: (m2?.[4] ?? '').trim(), gone: false } }, l)) count.连++;
    } else { const st = STATE[rest]; if (st === undefined) { out.bad.push(`${l} —— 状态只能是 ok/q/why/no/空`); continue; } if (run({ k: 'set', id, f: { s: st } }, l)) count.态++; }
  }
  out.sum = Object.entries(count).filter(([, n]) => n).map(([v, n]) => `${v === '态' ? '改状态' : v} ${n}`).join('、');
  return out;
}
