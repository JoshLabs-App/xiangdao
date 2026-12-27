// 第三轮线一：AI 写备注、AI 建议关联、挑错（2026-12-23）
// 只做解析与挑候选；调 AI、存提案、写库在 ai-actions.ts。全是纯函数，测试直接喂文字。
import { alive, kids, under, type Node, type Rel, type RelKind, type Tree } from './core.ts';
import { cleanLines } from './ai-outline.ts';

export const REVIEW_KINDS = ['矛盾', '缺依据', '含糊', '重复'] as const;
export type ReviewKind = typeof REVIEW_KINDS[number];
export const REL_NAME: Record<RelKind, string> = { support: '支持', contra: '矛盾', rel: '相关' };
const one = (s: string, max: number): string => s.replace(/\[\d+\]/g, '').replace(/[「」『』]/g, '').replace(/\s+/g, ' ').replace(/^["'`]+|["'`]+$/g, '').trim().slice(0, max);

/** 备注正文：去围栏、去「备注：」「加 [1]」前缀、合并多余空行；超长在句号处收住 */
export function parseNote(text: string): string {
  const lines = text.replace(/```[a-z]*/gi, '').split('\n').map(l => l.trim().replace(/^(?:加|备)\s*\[[^\]]+\]\s*/, '').replace(/^(?:备注|建议备注|正文)[:：]\s*/, ''));
  const t = lines.filter(Boolean).join('\n').replace(/^[「『"]+|[」』"]+$/g, '').trim();
  if (t.length < 6) return '';
  if (t.length <= 400) return t;
  const cut = t.slice(0, 400), at = Math.max(cut.lastIndexOf('。'), cut.lastIndexOf('！'), cut.lastIndexOf('？'), cut.lastIndexOf('\n'));
  return at >= 80 ? cut.slice(0, at + 1) : cut;
}
/** 挑错：批 [编号] 含糊 | 理由；每个（条目，类型）只留一条，最多 8 条 */
export function parseReview(text: string, labels: Map<string, string>, tree: Tree): { id: string; kind: ReviewKind; reason: string }[] {
  const out: { id: string; kind: ReviewKind; reason: string }[] = [], seen = new Set<string>();
  for (const l of cleanLines(text)) {
    const m = /^批\s*\[([^\]]+)\]\s*(矛盾|缺依据|含糊|重复)\s*[|｜:：]?\s*(.*)$/.exec(l);
    if (!m) continue;
    const id = labels.get((m[1] ?? '').trim()) ?? '', kind = m[2] as ReviewKind, reason = one(m[3] ?? '', 60), k = id + kind;
    const n = tree.get(id);
    if (!id || !n || n.gone || n.pend || !reason || seen.has(k) || out.length >= 8) continue;
    seen.add(k); out.push({ id, kind, reason });
  }
  return out;
}
/** 建议关联：关联 [编号] support|contra|rel | 理由；[1] 是选中那条，已有关联的对子、重复的对方都跳过 */
export function parseRels(text: string, labels: Map<string, string>, tree: Tree, from: string, rels?: Map<string, Rel>): { b: string; kind: RelKind; note: string }[] {
  const have = new Set<string>(); for (const r of rels?.values() ?? []) if (!r.gone) { have.add(r.a + '|' + r.b); have.add(r.b + '|' + r.a); }
  const out: { b: string; kind: RelKind; note: string }[] = [], seen = new Set<string>();
  for (const l of cleanLines(text)) {
    const m = /^(?:关联|连)\s*\[([^\]]+)\]\s*(support|contra|rel)\s*[|｜:：]?\s*(.*)$/i.exec(l);
    if (!m) continue;
    const b = labels.get((m[1] ?? '').trim()) ?? '', n = tree.get(b), note = one(m[3] ?? '', 60);
    if (!b || b === from || !n || !alive(tree, b) || n.pend || have.has(from + '|' + b) || seen.has(b) || out.length >= 8) continue;
    seen.add(b); out.push({ b, kind: (m[2] ?? 'rel').toLowerCase() as RelKind, note });
  }
  return out;
}
const grams = (s: string): Set<string> => { const g = new Set<string>(); const t = s.replace(/\s+/g, ''); for (let i = 0; i < t.length - 1; i++) g.add(t.slice(i, i + 2)); return g; };
/** 整张图里能关联的候选：同一张图、没删、不是虚线、不是它的祖先或后代；多了按字面接近度留 150 条 */
export function candidates(tree: Tree, id: string, map: string, cap = 150): Node[] {
  const me = tree.get(id), all: Node[] = [];
  if (!me) return all;
  const walk = (p: string): void => { for (const n of kids(tree).get(p) ?? []) { all.push(n); walk(n.id); } };
  walk(map && tree.has(map) ? map : id);
  if (map && tree.has(map) && !all.some(n => n.id === map) && map !== id) all.unshift(tree.get(map)!);
  const pool = all.filter(n => n.id !== id && !n.pend && !under(tree, n.id, id) && !under(tree, id, n.id) && n.t.trim());
  if (pool.length <= cap) return pool;
  const mine = grams(me.t + ' ' + (me.note ?? ''));
  const score = (n: Node): number => { let c = 0; for (const g of grams(n.t + ' ' + (n.note ?? ''))) if (mine.has(g)) c++; return c; };
  return pool.map((n, i) => ({ n, s: score(n), i })).sort((a, b) => b.s - a.s || a.i - b.i).slice(0, cap).sort((a, b) => a.i - b.i).map(x => x.n);
}
