// 缩进大纲解析：AI 交回的脏文本 → 一棵干净的树（2026-12-22，第三批 C）
export type Row = { depth: number; t: string };
export type Outline = { title: string; rows: Row[] };
export const LIMIT = 20000;

/** 输入上限约 2 万字，超了截断并告诉界面 */
export function cleanInput(s: string, limit = LIMIT): { text: string; cut: boolean } {
  const text = String(s ?? '').replace(/\r\n?/g, '\n').trim();
  return text.length > limit ? { text: text.slice(0, limit), cut: true } : { text, cut: false };
}
const NOISE = /^(说[:：]|以下是|好的[，,。]|这是|大纲[:：]|说明[:：]|\/\/)/;
const PREFIX = /^(?:#{1,6}\s+|>\s*|[-*•·+]\s+|(?:\d+[.、)]|[（(]\d+[)）]|第?[一二三四五六七八九十]+[、.])\s*)+/;
export type Line = { ind: number; t: string };
/** 保留缩进，容忍项目符号、编号、代码围栏、Markdown 标题与空行 */
export function rawLines(text: string): Line[] {
  const out: Line[] = [];
  for (const raw of String(text ?? '').replace(/\r\n?/g, '\n').split('\n')) {
    const ind = /^[ \t]*/.exec(raw)?.[0].replace(/\t/g, '  ').length ?? 0;
    let s = raw.trim();
    if (!s || /^```/.test(s) || NOISE.test(s)) continue;
    for (let k = 0; k < 3; k++) { const next = s.replace(PREFIX, '').trim(); if (next === s) break; s = next; }
    s = s.replace(/\*\*(.+?)\*\*/g, '$1').replace(/`([^`]+)`/g, '$1').trim();
    if (s) out.push({ ind, t: s });
  }
  return out;
}
export function cleanLines(text: string): string[] { return rawLines(text).map(l => l.t); }
/** 把缩进变成层级：先认出现过的缩进档位，再映射成 1..3 层；无缩进时首行当标题、其余当顶层 */
export function parseOutline(text: string, maxNodes = 120): Outline {
  const raw = rawLines(text);
  if (!raw.length) return { title: '', rows: [] };
  // 首行是标题；其余按「相对最小缩进」定层，容忍标题与顶层同缩进、2/3/4 空格混用
  const title = raw[0]!.t, rest = raw.slice(1);
  const indents = [...new Set(rest.map(x => x.ind))].sort((a, b) => a - b);
  const levelOf = new Map<number, number>(); let lv = 0, prevInd = indents[0] ?? 0;
  for (const ind of indents) { if (ind - prevInd >= 2) lv++; levelOf.set(ind, lv); prevInd = ind; }
  const rows: Row[] = [];
  let top = 0, perTop = 0, prevDepth = 0;
  for (const { ind, t } of rest) {
    if (rows.length >= maxNodes) break;
    let d = Math.min(3, 1 + (levelOf.get(ind) ?? 0));
    if (d === 1) { top++; perTop = 0; if (top > 12) break; }
    else if (d === 2) { if (perTop >= 8) continue; perTop++; }
    else if (d === 3 && prevDepth < 2) d = 2; // 不许跳层
    prevDepth = d;
    rows.push({ depth: d, t: t.slice(0, 120) });
  }
  return { title: title || (rows.shift()?.t ?? ''), rows };
}
