// 右键「AI 一组」：补漏、总结、精简去重、分类整理（2026-12-22，第三批 C2）
// 产出分两种：长在图上的虚线建议（pend，一次可撤），或先给人看的提案卡片（采纳才生效）。
import { randomUUID } from 'node:crypto';
import { apply, kids, under, type Node, type Op, type RelKind, type Tree } from './core.ts';
import type { Store } from './store.ts';
import { cleanLines } from './ai-outline.ts';
import { actionAsk, ACTION_SYSTEM, INSIGHT_SYSTEM, relsAsk, type Action } from './ai-prompts.ts';
import { candidates, parseNote, parseRels, parseReview, REL_NAME } from './ai-insight.ts';
import { where } from './node-edit.ts';
import type { ChildProcess } from 'node:child_process';
import { brief, type Brief } from './node-edit.ts';
import type { Quick } from './ai-generate.ts';
export type QuickOpts = { child?: (p: ChildProcess) => void; halted?: () => boolean };

export type ProposalItem = { id: string; kind: 'merge' | 'rename' | 'group' | 'rel'; a?: string; b?: string; rk?: RelKind; was: string; now: string; from?: string[]; to?: string; text?: string; className?: string; ids?: string[] };
export type Proposal = { key: string; act: 'dedup' | 'group' | 'rels'; node: string; title: string; items: ProposalItem[]; at: number; ai?: string };
export type ActionResult = { note?: { key: string; node: string; text: string; had: boolean }; ids?: string[]; bad?: string; noai?: boolean; ai?: string; n?: number; batch?: string; proposal?: { key: string; title: string; items: ProposalItem[] }; tried?: string[]; brace?: { node: string; text: string } };

const unquote = (s: string): string => s.trim().replace(/^[「『"'`]+|[」』"'`]+$/g, '').trim();
const sentence = (s: string, max = 120): string => unquote(s).replace(/\s+/g, ' ').slice(0, max);
/** 超长时在最近一个逗号处收住，不把话截半 */
const shorten = (s: string, max: number): string => { const t = sentence(s, 400); if (t.length <= max) return t; const cut = t.slice(0, max), at = Math.max(cut.lastIndexOf('，'), cut.lastIndexOf('；'), cut.lastIndexOf('、'), cut.lastIndexOf(',')); return at >= 12 ? cut.slice(0, at) : cut; };
const ref = (s: string, labels: Map<string, string>): string => labels.get(String(s).trim()) ?? '';

/** 补漏：最多 5 个问题，只写「……考虑过吗？」，状态标没想清楚 */
export function parseGaps(text: string, labels: Map<string, string>, tree: Tree, top: string): { parent: string; t: string }[] {
  const out: { parent: string; t: string }[] = [], seen = new Set<string>();
  for (const l of cleanLines(text)) {
    const m = /^(?:加|问)\s*\[([^\]]+)\]\s*(.+)$/.exec(l) ?? /^\[([^\]]+)\]\s*(.+)$/.exec(l);
    const p = m ? ref(m[1] ?? '', labels) : top, t = sentence(m ? m[2] ?? '' : l.replace(/^问[:：]\s*/, ''), 80);
    if (!p || !t || !/[？?]$/.test(t) || seen.has(t) || out.length >= 5) continue;
    seen.add(t); out.push({ parent: p, t });
  }
  return out;
}
/** 总结：一句不超过 40 字，长成「总结：……」 */
export function parseSummary(text: string, labels: Map<string, string>, top: string): string {
  for (const l of cleanLines(text)) {
    const m = /^(?:加\s*\[([^\]]+)\]\s*)?总结[:：]?\s*(.+)$/.exec(l);
    if (!m) continue;
    if (m[1] && !ref(m[1], labels)) continue;
    const t = shorten(m[2] ?? '', 40);
    if (t) return '总结：' + t.replace(/^总结[:：]\s*/, '');
  }
  return '';
}
/** 精简去重：并 [a] + [b] 为 C / 改 [a] 为 D */
export function parseDedup(text: string, labels: Map<string, string>, tree: Tree, top: string): ProposalItem[] {
  const out: ProposalItem[] = [], used = new Set<string>();
  for (const l of cleanLines(text)) {
    const m = /^(?:并|合并)\s*\[([^\]]+)\]\s*(?:\+\s*\[([^\]]+)\]|\[([^\]]+)\])\s*(?:为|成|=>|→)\s*(.+)$/.exec(l);
    if (m) {
      const a = ref(m[1] ?? '', labels), b = ref(m[2] ?? m[3] ?? '', labels), t = sentence(m[4] ?? '', 80);
      if (!a || !b || a === b || a === top || b === top || !t || used.has(a) || used.has(b)) continue;
      used.add(a); used.add(b);
      out.push({ id: 'p' + out.length, kind: 'merge', was: `${tree.get(a)?.t ?? ''} + ${tree.get(b)?.t ?? ''}`, now: t, from: [a, b], to: a, text: t });
      continue;
    }
    const r = /^改\s*\[([^\]]+)\]\s*(?:为|成|=>|→)\s*(.+)$/.exec(l);
    if (r) {
      const a = ref(r[1] ?? '', labels), t = sentence(r[2] ?? '', 80);
      if (!a || a === top || !t || used.has(a) || t === tree.get(a)?.t) continue;
      used.add(a); out.push({ id: 'p' + out.length, kind: 'rename', was: tree.get(a)?.t ?? '', now: t, to: a, text: t });
    }
  }
  return out.slice(0, 20);
}
/** 分类整理：类：类名 / 归 [编号] 到 类名；只认顶层那几条平铺下级 */
export function parseGroup(text: string, labels: Map<string, string>, tree: Tree, top: string): ProposalItem[] {
  const names: string[] = [], assign = new Map<string, string[]>();
  for (const l of cleanLines(text)) {
    const c = /^类(?:名|别)?[:：]\s*(.+)$/.exec(l);
    if (c) { const name = sentence(c[1] ?? '', 12); if (name && !names.includes(name)) names.push(name); continue; }
    const g = /^归\s*\[([^\]]+)\]\s*(?:到|进|归入|->|→)\s*(.+)$/.exec(l);
    if (!g) continue;
    const id = ref(g[1] ?? '', labels), name = sentence(g[2] ?? '', 12);
    if (!id || !name || id === top || tree.get(id)?.p !== top) continue;
    if (!names.includes(name)) names.push(name);
    assign.set(name, [...assign.get(name) ?? [], id]);
  }
  return names.filter(n => (assign.get(n) ?? []).length).slice(0, 6).map((name, i) => {
    const ids = [...new Set(assign.get(name) ?? [])];
    return { id: 'p' + i, kind: 'group' as const, was: ids.map(id => tree.get(id)?.t ?? '').join('、'), now: '归成一类「' + name + '」', className: name, ids };
  });
}

export class AiActions {
  private readonly proposals = new Map<string, Proposal>();
  private readonly notes = new Map<string, { node: string; text: string; at: number; ai?: string }>();
  private readonly store: Store; private readonly quick: Quick; private readonly push: (t: string, d: unknown) => void; private readonly listAis: () => Promise<Seen[]>;
  constructor(store: Store, quick: Quick, push: (t: string, d: unknown) => void, listAis: () => Promise<Seen[]>) { this.store = store; this.quick = quick; this.push = push; this.listAis = listAis; }
  private briefOf(node: string, mapOf: (id: string) => string, act: Action): Brief {
    return brief(this.store.tree, node, mapOf(node), actionAsk(act));
  }
  private save(ops: Op[], backs: Op[], ai = ''): string {
    const batch = 'act-' + randomUUID();
    this.store.save(ops, backs, 'AI', batch, ai);
    if (ops.length) this.push('ops', { rev: this.store.rev, by: 'AI', ops });
    return batch;
  }
  async run(act: Action, node: string, mapOf: (id: string) => string, opts?: QuickOpts): Promise<ActionResult> {
    const asBrace = (act as string) === 'brace'; if (asBrace) act = 'summary'; // 「作为概要」：同一次总结，只是结果不先写成虚线节点，而是交给界面确认后加成概要
    const tree = this.store.tree, me = tree.get(node);
    if (!me || node === 'root') return { bad: '这一条不在了' };
    if (asBrace && !(kids(tree).get(node) ?? []).length) return { bad: '这一条没有下级可以括起来' };
    if (me.pend && ['note', 'rels', 'review', 'review-all'].includes(act)) return { bad: '这是还没留下的虚线建议，先留下再让 AI 看' };
    if (act === 'note' || act === 'rels' || act === 'review' || act === 'review-all') return this.insight(act, node, mapOf, opts);
    if (act === 'group' && (kids(tree).get(node) ?? []).length < 6) return { bad: '至少 6 条平铺下级才好分类整理' };
    const able = (await this.listAis()).filter(a => !a.why);
    if (!able.length) return { noai: true, bad: '没连上 AI，到右栏选一家' };
    const b = this.briefOf(node, mapOf, act);
    const r = await this.quick(b.ask, ACTION_SYSTEM, 'ai-act-' + act, opts);
    if (!r.ok) return { bad: r.noai ? '没连上 AI，到右栏选一家' : `没做成（${r.tried?.join('、') || r.err || '没答上'}）`, noai: r.noai, tried: r.tried };
    const labels = new Map([...b.labels].filter(([, id]) => act === 'gaps' || act === 'summary' || !tree.get(id)?.pend)), top = b.top[0] ?? '1', ops: Op[] = [], backs: Op[] = [];
    const run = (op: Op): void => { const got = apply(tree, op); if (got.ok) { ops.push(op); backs.unshift(got.back); } };
    const order = (p: string): number => Math.max(0, ...(kids(tree).get(p) ?? []).map(n => n.o)) + 1;
    if (act === 'gaps' || act === 'summary') {
      const list = act === 'gaps' ? parseGaps(r.text, labels, tree, node) : (() => { const t = parseSummary(r.text, labels, node); return t ? [{ parent: node, t }] : []; })();
      if (!list.length) return { bad: act === 'gaps' ? 'AI 没交回问题，再试一次' : 'AI 没交回总结，再试一次', ai: r.ai };
      if (asBrace) return { ai: r.ai, brace: { node, text: String(list[0]?.t ?? '').slice(0, 200) } };
      for (const x of list) {
        const p = x.parent && tree.has(x.parent) ? x.parent : node;
        const n: Node = { id: 'a' + randomUUID().slice(0, 12), p, o: order(p), t: x.t, s: act === 'gaps' ? 'q' : '', q: act === 'gaps' ? '补漏' : '总结这一枝', who: 'AI', src: '', pend: true, gone: false, to: '' };
        run({ k: 'add', n });
      }
      const batch = this.save(ops, backs, r.ai);
      return { ai: r.ai, n: ops.length, batch };
    }
    const items = act === 'dedup' ? parseDedup(r.text, labels, tree, top) : parseGroup(r.text, labels, tree, node);
    if (!items.length) return { bad: act === 'dedup' ? 'AI 没找到能精简的条目' : 'AI 没交回能用的分类', ai: r.ai };
    const key = 'prop-' + randomUUID();
    this.proposals.set(key, { key, act, node, title: me.t, items, at: Date.now(), ai: r.ai });
    return { ai: r.ai, proposal: { key, title: me.t, items } };
  }

  /** 写备注、建议关联、挑错：都只出建议，接受才写入 */
  private async insight(act: 'note' | 'rels' | 'review' | 'review-all', node: string, mapOf: (id: string) => string, opts?: QuickOpts): Promise<ActionResult> {
    const tree = this.store.tree, me = tree.get(node)!;
    const able = (await this.listAis()).filter(a => !a.why);
    if (!able.length) return { noai: true, bad: '没连上 AI，到右栏选一家' };
    const fail = (r: Awaited<ReturnType<Quick>>): ActionResult => ({ bad: r.noai ? '没连上 AI，到右栏选一家' : `没做成（${r.tried?.join('、') || r.err || '没答上'}）`, noai: r.noai, tried: r.tried });
    if (act === 'note') {
      const b = brief(tree, node, mapOf(node), actionAsk('note'), this.store.rels);
      const r = await this.quick(b.ask, INSIGHT_SYSTEM, 'ai-act-note', opts);
      if (!r.ok) return fail(r);
      const text = parseNote(r.text);
      if (!text) return { bad: 'AI 没交回能用的备注，再试一次', ai: r.ai };
      const key = 'note-' + randomUUID(); this.notes.set(key, { node, text, at: Date.now(), ai: r.ai });
      return { ai: r.ai, note: { key, node, text, had: !!me.note } };
    }
    if (act === 'rels') {
      const cands = candidates(tree, node, mapOf(node)); if (!cands.length) return { bad: '图里没有别的条目可以关联' };
      const labels = new Map<string, string>([['1', node]]); const lines = cands.map((n, i) => { labels.set(String(i + 2), n.id); return `[${i + 2}] ${n.t.slice(0, 60)}${n.note ? '（备注：' + n.note.replace(/\s+/g, ' ').slice(0, 40) + '）' : ''}`; });
      const r = await this.quick(relsAsk(me.t + (me.note ? '（备注：' + me.note.replace(/\s+/g, ' ').slice(0, 120) + '）' : ''), where(tree, node, '').join('\n'), lines.join('\n')), INSIGHT_SYSTEM, 'ai-act-rels', opts);
      if (!r.ok) return fail(r);
      const got = parseRels(r.text, labels, tree, node, this.store.rels);
      if (!got.length) return { bad: 'AI 没找到值得关联的条目', ai: r.ai };
      const items: ProposalItem[] = got.map((x, i) => ({ id: 'p' + i, kind: 'rel' as const, a: node, b: x.b, rk: x.kind, was: '', now: `${REL_NAME[x.kind]}「${tree.get(x.b)?.t ?? ''}」` + (x.note ? '：' + x.note : ''), text: x.note }));
      const key = 'prop-' + randomUUID();
      this.proposals.set(key, { key, act: 'rels', node, title: me.t, items, at: Date.now(), ai: r.ai });
      return { ai: r.ai, proposal: { key, title: me.t, items } };
    }
    const target = act === 'review-all' ? mapOf(node) || node : node;
    const b = brief(tree, target, '', actionAsk('review'), this.store.rels);
    const labels = new Map([...b.labels].filter(([, id]) => { const n = tree.get(id); return n && !n.pend && n.q !== '挑错'; }));
    const r = await this.quick(b.ask, INSIGHT_SYSTEM, 'ai-act-review', opts);
    if (!r.ok) return fail(r);
    const list = parseReview(r.text, labels, tree);
    if (!list.length) return { bad: 'AI 没挑出问题', ai: r.ai, n: 0 };
    const ops: Op[] = [], backs: Op[] = [], ids: string[] = [];
    for (const x of list) {
      const n: Node = { id: 'a' + randomUUID().slice(0, 12), p: x.id, o: Math.max(0, ...(kids(tree).get(x.id) ?? []).map(k => k.o)) + 1, t: `${x.kind}：${x.reason}`, s: 'q', q: '挑错', who: 'AI', src: '', pend: true, gone: false, to: '' };
      const got = apply(tree, { k: 'add', n }); if (got.ok) { ops.push({ k: 'add', n }); backs.unshift(got.back); ids.push(n.id); }
    }
    const batch = this.save(ops, backs, r.ai);
    return { ai: r.ai, n: ops.length, batch, ids };
  }
  /** 同一批 op 按老界面认得的分两路推 */
  private pushDone(ops: readonly Op[]): void {
    const old = ops.filter(o => o.k === 'add' || o.k === 'set'), fresh = ops.filter(o => o.k !== 'add' && o.k !== 'set');
    if (old.length) this.push('ops', { rev: this.store.rev, by: 'AI', ops: old });
    if (fresh.length) this.push('detail', { rev: this.store.rev, by: 'AI', ops: fresh });
  }
  /** 接受备注建议：已有备注就接在后面，绝不覆盖 */
  applyNote(key: string, text?: string): { n?: number; batch?: string; bad?: string } {
    const p = this.notes.get(key), n = p && this.store.tree.get(p.node);
    if (!p || !n || n.gone) return { bad: '这条备注建议已经不在了，重新让 AI 写一次' };
    const body = (text ?? p.text).trim().slice(0, 4000); if (!body) return { bad: '备注是空的' };
    const batch = 'act-' + randomUUID(), r = this.store.editAs([{ k: 'note', id: p.node, v: n.note ? n.note + '\n\n' + body : body }], 'AI', batch, p.ai);
    if (!r.done.length) return { bad: r.bad[0] ?? '没写进去' };
    this.pushDone(r.done); this.notes.delete(key); return { n: 1, batch };
  }
  /** 挑错批注转成备注：接在被批注那条的备注后面，批注本身收掉；整批可撤销 */
  reviewToNote(ids: readonly string[]): { n?: number; batch?: string; bad?: string } {
    const tree = this.store.tree, ops: Op[] = [], by = new Map<string, string[]>(), drop: string[] = [];
    for (const id of ids) { const a = tree.get(id); if (!a || a.gone || a.q !== '挑错' || !a.p) continue; by.set(a.p, [...by.get(a.p) ?? [], '【' + a.t.replace('：', '】')]); drop.push(id); }
    for (const [pid, lines] of by) { const o = tree.get(pid)?.note; ops.push({ k: 'note', id: pid, v: (o ? o + '\n' : '') + lines.join('\n') }); }
    for (const id of drop) ops.push({ k: 'set', id, f: { gone: true } });
    if (!drop.length) return { bad: '这些批注已经处理过了' };
    const batch = 'act-' + randomUUID(), r = this.store.editAs(ops, 'AI', batch);
    this.pushDone(r.done); return { n: drop.length, batch };
  }
  /** 采纳提案里的若干条：一次生效、可撤销；绝不静默删原文 */
  apply(key: string, adopt: readonly string[]): { n?: number; batch?: string; bad?: string } {
    const p = this.proposals.get(key);
    if (!p) return { bad: '这份建议已经不在了，重新生成一次' };
    if (Date.now() - p.at > 30 * 60000) { this.proposals.delete(key); return { bad: '这份建议放太久了，重新生成一次' }; }
    const want = new Set(adopt), tree = this.store.tree, ops: Op[] = [], backs: Op[] = [];
    const run = (op: Op): void => { const got = apply(tree, op); if (got.ok) { ops.push(op); backs.unshift(got.back); } };
    const order = (pid: string): number => Math.max(0, ...(kids(tree).get(pid) ?? []).map(n => n.o)) + 1;
    const rops: Op[] = [];
    for (const item of p.items) {
      if (!want.has(item.id)) continue;
      if (item.kind === 'rel' && item.a && item.b && item.rk) { rops.push({ k: 'rel-add', r: { id: 'r' + randomUUID().slice(0, 12), a: item.a, b: item.b, kind: item.rk, note: item.text ?? '', gone: false } }); continue; }
      if (item.kind === 'rename' && item.to) run({ k: 'set', id: item.to, f: { t: item.text ?? item.now } });
      else if (item.kind === 'merge' && item.to && item.from) {
        const [a, b] = item.from; if (!a || !b || !tree.has(a) || !tree.has(b)) continue; if (under(tree, a, b) || under(tree, b, a)) continue; // 一条在另一条下面，合并会打结，不采纳
        run({ k: 'set', id: a, f: { t: item.text ?? item.now, pend: false } });
        for (const c of [...(kids(tree).get(b) ?? [])]) run({ k: 'set', id: c.id, f: { p: a, o: order(a) } });
        run({ k: 'set', id: b, f: { gone: true, to: a } });
      } else if (item.kind === 'group' && item.className && item.ids?.length) {
        const cls: Node = { id: 'a' + randomUUID().slice(0, 12), p: p.node, o: order(p.node), t: item.className, s: '', q: '分类整理', who: 'AI', src: '', pend: false, gone: false, to: '' };
        run({ k: 'add', n: cls });
        for (const id of item.ids) if (tree.has(id)) run({ k: 'set', id, f: { p: cls.id, o: order(cls.id) } });
      }
    }
    if (rops.length) { const batch = 'act-' + randomUUID(), r = this.store.editAs(rops, 'AI', batch, p.ai); this.pushDone(r.done); p.items = p.items.filter(i => !adopt.includes(i.id)); if (!p.items.length) this.proposals.delete(key); return { n: r.done.length, batch }; }
    const batch = this.save(ops, backs, p.ai);
    p.items = p.items.filter(i => !adopt.includes(i.id));
    if (!p.items.length) this.proposals.delete(key);
    return { n: ops.length, batch };
  }
}
