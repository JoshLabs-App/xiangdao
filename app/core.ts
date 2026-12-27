// 核心规则：只管节点和改动，不碰界面、存储、网络。
export type State = '' | 'ok' | 'q' | 'why' | 'no';
export type Node = { id: string; p: string | null; o: number; t: string; s: State; q: string; who: string; src: string; pend: boolean; gone: boolean; to: string; note?: string; url?: string; tag?: number; due?: string; prog?: number; pri?: number };
export type Patch = Partial<Pick<Node, 'p' | 'o' | 't' | 's' | 'q' | 'pend' | 'gone' | 'to'>>;
export type RelKind = 'support' | 'contra' | 'rel';
export type Rel = { id: string; a: string; b: string; kind: RelKind; note: string; gone: boolean };
/** 概要：把同一父下相邻的几条括起来，旁边一句结论。a、b 是被括起的第一条和最后一条（含），范围由位置算出（见 braceMembers） */
export type Brace = { id: string; parent: string; a: string; b: string; text: string; gone: boolean };
export type Op =
  | { k: 'add'; n: Node }
  | { k: 'set'; id: string; f: Patch }
  | { k: 'note'; id: string; v: string | null }
  | { k: 'url'; id: string; v: string | null }
  | { k: 'tag'; id: string; v: number | null }
  | { k: 'rel-add'; r: Rel }
  | { k: 'rel-note'; id: string; v: string }
  | { k: 'rel-del'; id: string }
  | { k: 'due'; id: string; v: string | null }
  | { k: 'prog'; id: string; v: number | null }
  | { k: 'pri'; id: string; v: number | null }
  | { k: 'brace-add'; br: Brace }
  | { k: 'brace-text'; id: string; v: string }
  | { k: 'brace-del'; id: string };
export type Result = { ok: true; back: Op } | { ok: false; why: string };
export type Tree = Map<string, Node>;
/** 进度只有五档；优先级 1 最高到 5；截止日期是真实存在的 YYYY-MM-DD */
export const PROGS: readonly number[] = [0, 25, 50, 75, 100];
export const validDue = (v: string): boolean => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v); if (!m) return false; const d = new Date(Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!)); return d.getUTCFullYear() === +m[1]! && d.getUTCMonth() === +m[2]! - 1 && d.getUTCDate() === +m[3]!; };
export const REL_KINDS: readonly string[] = ['support', 'contra', 'rel'];
/** 同一对节点、同一类型只留一条；不分起点终点 */
export const relKey = (a: string, b: string, kind: string): string => [a < b ? a : b, a < b ? b : a].join('\u0000') + '\u0000' + kind;

export const ROOT = 'root';
const STATES: readonly string[] = ['', 'ok', 'q', 'why', 'no'];
export const emptyTree = (): Tree =>
  new Map([[ROOT, { id: ROOT, p: null, o: 0, t: '全部', s: '', q: '', who: '', src: '', pend: false, gone: false, to: '' }]]);

/** a 是不是在 top 这一枝里（含自己） */
export function under(tree: Tree, a: string, top: string): boolean {
  for (let n = tree.get(a); n; n = n.p === null ? undefined : tree.get(n.p)) if (n.id === top) return true;
  return false;
}
/** 自己和所有上级都没被删 */
export function alive(tree: Tree, id: string): boolean {
  for (let n = tree.get(id); n; n = n.p === null ? undefined : tree.get(n.p)) {
    if (n.gone) return false;
    if (n.id === ROOT) return true;
  }
  return false;
}
/** 分类被并掉或拆掉后，本来要放进它的东西改放哪里；只是被删、被藏的，返回它自己 */
export function heir(tree: Tree, id: string): string {
  let n = tree.get(id);
  for (let i = 0; n?.gone && n.to && i < 1000; i++) n = tree.get(n.to);
  return n?.id ?? id;
}
function check(n: Node): string {
  if (!n.t.trim()) return '没有字';
  if (n.t.length > 2000) return '太长';
  if (!STATES.includes(n.s)) return '状态不认识';
  if (!Number.isFinite(n.o)) return '顺序不对';
  return '';
}
/** 唯一入口。不合规则的整条不生效；成功时给出能完全还原的反向改动。 */
export function apply(tree: Tree, op: Op, rels?: Map<string, Rel>, braces?: Map<string, Brace>): Result {
  if (op.k === 'add') {
    const n = op.n;
    if (tree.has(n.id)) return { ok: false, why: '编号重复' };
    if (n.p === null || !alive(tree, n.p)) return { ok: false, why: '上级已经不在了' };
    const bad = check(n);
    if (bad) return { ok: false, why: bad };
    tree.set(n.id, { ...n, gone: false, to: '', ...(n.note ? { note: n.note } : {}), ...(n.url ? { url: n.url } : {}), ...(n.tag ? { tag: n.tag } : {}), ...(n.due ? { due: n.due } : {}), ...(n.prog !== undefined && n.prog !== null ? { prog: n.prog } : {}), ...(n.pri ? { pri: n.pri } : {}) });
    return { ok: true, back: { k: 'set', id: n.id, f: { gone: true } } };
  }
  if (op.k === 'due' || op.k === 'prog' || op.k === 'pri') {
    const n = tree.get(op.id);
    if (!n || n.id === ROOT) return { ok: false, why: '这一条不在了' };
    const field = op.k, old = n[field] ?? null, v = op.v ?? null;
    if (v !== null) {
      if (field === 'due' && (typeof v !== 'string' || !validDue(v))) return { ok: false, why: '日期要写成 年-月-日' };
      if (field === 'prog' && (typeof v !== 'number' || !PROGS.includes(v))) return { ok: false, why: '进度只有 0、25、50、75、100' };
      if (field === 'pri' && (typeof v !== 'number' || !Number.isInteger(v) || v < 1 || v > 5)) return { ok: false, why: '优先级是 1 到 5' };
    }
    const { [field]: _, ...rest } = n; // 没设的不留字段（十万条的图少传）
    tree.set(op.id, v === null ? rest as Node : { ...rest, [field]: v } as Node);
    return { ok: true, back: { k: field, id: op.id, v: old } as Op };
  }
  if (op.k === 'brace-add' || op.k === 'brace-text' || op.k === 'brace-del') {
    if (!braces) return { ok: false, why: '没有概要表' };
    if (op.k === 'brace-add') {
      const r = op.br, pa = tree.get(r.parent), a = tree.get(r.a), b = tree.get(r.b);
      if (!r.id || !pa || !alive(tree, r.parent)) return { ok: false, why: '概要的上级不在了' };
      if (!a || !b || a.p !== r.parent || b.p !== r.parent) return { ok: false, why: '概要只能括同一父下的条目' };
      if (a.gone || b.gone) return { ok: false, why: '被括的条目不在了' };
      if (a.o > b.o || (a.o === b.o && a.id > b.id)) return { ok: false, why: '概要的第一条要排在最后一条前面' };
      if (typeof r.text !== 'string' || r.text.length > 500) return { ok: false, why: '概要的话太长' };
      for (const x of braces.values()) if (x.id !== r.id && !x.gone && x.parent === r.parent && x.a === r.a && x.b === r.b) return { ok: false, why: '这几条已经有概要了' };
      braces.set(r.id, { ...r, text: r.text, gone: false });
      return { ok: true, back: { k: 'brace-del', id: r.id } };
    }
    const r = braces.get(op.id);
    if (!r || r.gone) return { ok: false, why: '这个概要不在了' };
    if (op.k === 'brace-text') {
      if (typeof op.v !== 'string' || op.v.length > 500) return { ok: false, why: '概要的话太长' };
      braces.set(op.id, { ...r, text: op.v });
      return { ok: true, back: { k: 'brace-text', id: op.id, v: r.text } };
    }
    braces.set(op.id, { ...r, gone: true });
    return { ok: true, back: { k: 'brace-add', br: { ...r, gone: false } } };
  }
  if (op.k === 'note' || op.k === 'url' || op.k === 'tag') {
    const n = tree.get(op.id);
    if (!n || n.id === ROOT) return { ok: false, why: '这一条不在了' };
    const field = op.k, old = n[field] ?? (field === 'tag' ? 0 : ''), next = op.v === null ? (field === 'tag' ? 0 : '') : op.v;
    if (field === 'tag') {
      if (typeof next !== 'number' || !Number.isInteger(next) || next < 0 || next > 6) return { ok: false, why: '颜色标签只能是 0 到 6' };
    } else if (typeof next !== 'string' || next.length > (field === 'note' ? 20000 : 2000)) return { ok: false, why: field === 'note' ? '备注太长' : '链接太长' };
    const { [field]: _, ...rest } = n; // 空值不留字段，和读库时一致（/all 不带空的备注、链接、标签）
    tree.set(op.id, next === '' || next === 0 ? rest as Node : { ...rest, [field]: next } as Node);
    return { ok: true, back: { k: field, id: op.id, v: old } };
  }
  if (op.k === 'rel-add' || op.k === 'rel-note' || op.k === 'rel-del') {
    if (!rels) return { ok: false, why: '没有关联表' };
    if (op.k === 'rel-add') {
      const r = op.r;
      if (!r.id || !r.a || !r.b || r.a === r.b) return { ok: false, why: '关联线两端要不同' };
      if (!tree.has(r.a) || !tree.has(r.b)) return { ok: false, why: '关联线的条目不在了' };
      if (!REL_KINDS.includes(r.kind)) return { ok: false, why: '关联类型不认识' };
      const key = relKey(r.a, r.b, r.kind);
      for (const x of rels.values()) if (x.id !== r.id && !x.gone && relKey(x.a, x.b, x.kind) === key) return { ok: false, why: '这条关联线已经有了' };
      rels.set(r.id, { ...r, note: String(r.note ?? '').slice(0, 1000), gone: false });
      return { ok: true, back: { k: 'rel-del', id: r.id } };
    }
    const r = rels.get(op.id);
    if (!r || r.gone) return { ok: false, why: '这条关联线不在了' };
    if (op.k === 'rel-note') {
      if (typeof op.v !== 'string' || op.v.length > 1000) return { ok: false, why: '说明太长' };
      rels.set(op.id, { ...r, note: op.v });
      return { ok: true, back: { k: 'rel-note', id: op.id, v: r.note } };
    }
    rels.set(op.id, { ...r, gone: true });
    return { ok: true, back: { k: 'rel-add', r: { ...r, gone: false } } };
  }
  const n = tree.get(op.id);
  if (!n || n.id === ROOT) return { ok: false, why: '这一条不在了' };
  const want: Patch = op.f.gone === false && n.to ? { ...op.f, to: '' } : op.f, next: Node = { ...n, ...want };
  if (next.p === null) return { ok: false, why: '要有上级' };
  if (op.f.p !== undefined) {
    if (!alive(tree, next.p)) return { ok: false, why: '要移去的地方已经不在了' };
    if (under(tree, next.p, n.id)) return { ok: false, why: '不能移到自己下面' };
  }
  if (want.to && (!next.gone || !alive(tree, want.to) || under(tree, want.to, n.id))) return { ok: false, why: '要并去的地方已经不在了' };
  const bad = check(next);
  if (bad) return { ok: false, why: bad };
  const f = Object.fromEntries(Object.keys(want).map(k => [k, n[k as keyof Patch]])) as Patch;
  tree.set(n.id, next);
  return { ok: true, back: { k: 'set', id: n.id, f } };
}
export function kids(tree: Tree): Map<string, Node[]> {
  const m = new Map<string, Node[]>();
  for (const n of tree.values()) if (n.p !== null && !n.gone) {
    const a = m.get(n.p);
    if (a) a.push(n); else m.set(n.p, [n]);
  }
  for (const a of m.values()) a.sort((x, y) => x.o - y.o || (x.id < y.id ? -1 : 1));
  return m;
}
const before = (x: Node, y: Node): boolean => x.o < y.o || (x.o === y.o && x.id <= y.id);
/** 概要现在括着哪几条（按顺序）；空 = 隐藏。规则：上级不在、第一条或最后一条被移去别处、顺序倒过来、括着的全被删了，就隐藏（不删，撤销回来就回来）；
 * a 到 b 之间新插入的兄弟自然并入；a、b 自己被删了，范围仍按它们原来的位置算，只留还在的。 */
export function braceMembers(tree: Tree, br: Brace, kidsOf?: Map<string, Node[]>): Node[] {
  if (br.gone || !alive(tree, br.parent)) return [];
  const a = tree.get(br.a), b = tree.get(br.b);
  if (!a || !b || a.p !== br.parent || b.p !== br.parent || !before(a, b)) return [];
  const list = (kidsOf ?? kids(tree)).get(br.parent) ?? [];
  return list.filter(c => before(a, c) && before(c, b));
}
