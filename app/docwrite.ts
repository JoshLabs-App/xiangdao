// 图上删、改文档来的条目，原文档跟着改（2026-12-18 JOSHUA「这里改，文档就改，才是同一份文档」）。
// 每次都重读重认，不信旧行号；删掉的原文记下来，撤销时原样放回。
// 备注、链接、颜色标签、关联线只存在「想到」的库里，一律不写回原文档（2026-12-22 JOSHUA）。
import fs from 'node:fs';
import { kindOf, parse, type Lane, type Unit } from './sources.ts';
import type { State } from './core.ts';
export type Cut = { key: string; at: number; text: string };
const HEAD = '<!-- 想到：计划开始', TAIL = '<!-- 想到：计划结束';
const blank = (l: string | undefined): boolean => l === undefined || !l.trim();

/** 写文件抛的错说成人话（写回原文档、清理临时文件用） */
export const fileWhy = (e: unknown): string => {
  const c = (e as { code?: string })?.code;
  return c === 'EACCES' || c === 'EPERM' ? '文档或它所在的文件夹不能写（没有权限）' : c === 'EROFS' ? '文档所在的位置是只读的' : c === 'ENOSPC' ? '磁盘满了' : c === 'ENOENT' ? '文档不见了' : c === 'EBUSY' ? '文档正被别的程序占着' : '写不进去：' + String((e as Error)?.message ?? e).slice(0, 80);
};
/** 先写临时文件再改名；写失败不留临时文件、原文档不动 */
export function save(file: string, s: string): void { const tmp = file + '.想到临时'; try { fs.writeFileSync(tmp, s); fs.renameSync(tmp, file); } catch (e) { try { fs.rmSync(tmp, { force: true }); } catch { /* 清不掉就算了 */ } throw e; } }

/** 从文档里删掉这几条。返回删掉的原文（撤销用）和没删成的原因 */
export function cut(file: string, keys: readonly string[]): { cuts: Cut[]; bad: string[] } {
  let s: string; try { s = fs.readFileSync(file, 'utf8'); } catch { return { cuts: [], bad: ['文档打不开'] }; }
  const lines = s.split('\n'), units = parse(s, kindOf(file)).units, bad: string[] = [];
  const a = lines.findIndex(l => l.startsWith(HEAD)), b = lines.findIndex(l => l.startsWith(TAIL));
  let pick = keys.flatMap(k => { const u = units.find(x => x.key === k); if (!u) bad.push('文档里已经没有这一条'); else if (a >= 0 && b > a && u.from > a && u.from < b) bad.push('「想到」写的计划段，改图就会变'); else return [u]; return []; });
  pick = pick.filter(u => !pick.some(o => o !== u && o.from <= u.from && o.to >= u.to && (o.from < u.from || o.to > u.to))); // 套在别条里面的，随外面那条一起走
  const cuts: Cut[] = [];
  for (const u of [...pick].sort((x, y) => y.from - x.from)) {
    let to = u.to; // 前面已经空一行时，连它后面的空行一起删；否则留着隔开下一节
    if (u.from === 0 || blank(lines[u.from - 1])) { /* 照原样删到下一条 */ } else while (to > u.from + 1 && blank(lines[to - 1])) to--;
    cuts.push({ key: u.key, at: u.from, text: lines.splice(u.from, to - u.from).join('\n') });
  }
  if (cuts.length) save(file, lines.join('\n'));
  return { cuts, bad };
}

/** 撤销：按原来的行号从前往后放回 */
export function paste(file: string, list: readonly Cut[]): boolean {
  let s: string; try { s = fs.readFileSync(file, 'utf8'); } catch { return false; }
  const lines = s.split('\n');
  for (const c of [...list].sort((x, y) => x.at - y.at)) lines.splice(Math.min(c.at, lines.length), 0, ...c.text.split('\n'));
  save(file, lines.join('\n')); return true;
}

/** 改名：标题原样出现在这一条第一行才改，认不准就不动。返回新标题对应的编号，好让图上仍认作同一条 */
export function rename(file: string, key: string, was: string, now: string): { bad: string; key: string } {
  let s: string; try { s = fs.readFileSync(file, 'utf8'); } catch { return { bad: '文档打不开', key }; }
  const lines = s.split('\n'), u = parse(s, kindOf(file)).units.find(x => x.key === key), l = u && lines[u.from];
  if (!u || l === undefined) return { bad: '文档里已经没有这一条', key };
  const i = l.indexOf(was); if (!was || i < 0 || l.indexOf(was, i + 1) >= 0) return { bad: '原文第一行里找不到一模一样的标题，只改了图', key };
  lines[u.from] = l.slice(0, i) + now + l.slice(i + was.length); const next = lines.join('\n'); save(file, next);
  return { bad: '', key: parse(next, kindOf(file)).units.find(x => x.from === u.from)?.key ?? key };
}

// ---- 拖分栏、改状态（2026-12-18 JOSHUA「照这个做」）。标记都带日期或括号，标题照旧认得出，编号不变 ----
const day = (): string => new Date().toLocaleDateString('sv');
const CLOSE = /\s*——已关闭 20\d\d-\d\d-\d\d/, WAITS = /（待 JOSHUA 决定）/, BUSY = /\s*【进行中】/, OK = /（已定 20\d\d-\d\d-\d\d）/, DEADM = /（已作废 20\d\d-\d\d-\d\d）/;
/** 标记放在加粗标题后面；没有加粗就放行尾 */
const tag = (l: string, t: string): string => { const m = /^(\s*(?:[-*]\s+|\d+\.\s+|#+\s+)?\*\*[^*]+\*\*)/.exec(l); return m?.[1] ? m[1] + t + l.slice(m[1].length) : l + t; };
type Doc = { lines: string[]; units: Unit[] };
function open(file: string): Doc | string { try { const s = fs.readFileSync(file, 'utf8'); return { lines: s.split('\n'), units: parse(s, kindOf(file)).units }; } catch { return '文档打不开'; } }
/** 这一条占的行：和删除同一个规矩，前面不空行就把尾巴的空行留下 */
function span(lines: readonly string[], u: Unit): [number, number] {
  let to = u.to; if (!(u.from === 0 || blank(lines[u.from - 1]))) while (to > u.from + 1 && blank(lines[to - 1])) to--; return [u.from, to];
}
/** 找某一节的标题行 */
const section = (lines: readonly string[], re: RegExp): number => lines.findIndex(l => /^#{1,4}\s/.test(l) && re.test(l));
/** 一节的末尾（下一个同级或更高的标题前，去掉空行） */
function tail(lines: readonly string[], h: number): number {
  const lv = /^#+/.exec(lines[h] ?? '')?.[0].length ?? 9; let i = h + 1;
  while (i < lines.length && !(/^#+\s/.test(lines[i] ?? '') && (/^#+/.exec(lines[i] ?? '')?.[0].length ?? 9) <= lv)) i++;
  while (i > h + 1 && blank(lines[i - 1])) i--; return i;
}
/** 把这一条整段搬到 at（按搬走之后的行号算），前后各留好空行 */
function relocate(d: Doc, u: Unit, at: (lines: string[]) => number): void {
  const [a, b] = span(d.lines, u), body = d.lines.splice(a, b - a); while (body.length > 1 && blank(body.at(-1))) body.pop();
  if (a > 0 && blank(d.lines[a - 1]) && blank(d.lines[a])) d.lines.splice(a, 1); // 搬走后别留两行空
  const i = Math.min(at(d.lines), d.lines.length), list = /^\s*(?:[-*]|\d+\.)\s/.test(body[0] ?? '');
  const pre = i > 0 && !blank(d.lines[i - 1]) && (!list || /^#/.test(d.lines[i - 1] ?? '')) ? [''] : [], post = i < d.lines.length && !blank(d.lines[i]) && (!list || /^#/.test(d.lines[i] ?? '')) ? [''] : [];
  d.lines.splice(i, 0, ...pre, ...body, ...post);
}
/** 状态：已定、放弃写进原文，清空就去掉自己加的标记；没想清楚、依据只改图 */
export function mark(file: string, key: string, s: State): string {
  const d = open(file); if (typeof d === 'string') return d;
  const u = d.units.find(x => x.key === key), l = u && d.lines[u.from]; if (!u || l === undefined) return '文档里已经没有这一条';
  let n = l.replace(OK, '').replace(DEADM, '');
  if (s === 'ok' && !/已定/.test(n)) n = tag(n, `（已定 ${day()}）`);
  else if (s === 'no' && !/已作废/.test(n)) n = tag(n, `（已作废 ${day()}）`);
  else if (s !== '' && s !== 'ok' && s !== 'no') return '';
  if (n === l) return '';
  d.lines[u.from] = n; save(file, d.lines.join('\n')); return '';
}
const LANES: Record<string, Lane[]> = { handoff: ['下一步', '别踩的坑', '刚关掉的'], open: ['等你决定', '还没做完', '刚关掉的'], decision: [] };
const HEADS: Partial<Record<Lane, RegExp>> = { 下一步: /下一步/, 别踩的坑: /别踩的坑|坑|注意/, 刚关掉的: /已关闭/ };
export type Back = { at: number; lane: string } | undefined;
/** 拖到别的分栏。back 是上次搬走前的位置：拖回原栏就搬回原处。返回要记下的新「原处」 */
export function move(file: string, key: string, to: Lane, back: Back): { bad: string; keep?: { at: number; lane: string } } {
  const d = open(file); if (typeof d === 'string') return { bad: d };
  const u = d.units.find(x => x.key === key), l = u && d.lines[u.from]; if (!u || l === undefined) return { bad: '文档里已经没有这一条' };
  if (u.lane === to) return { bad: '' };
  if (!LANES[u.kind]?.includes(to)) return { bad: `「${to}」来自另一份文档，只改了图` };
  const from = u.lane; let n = l, keep: { at: number; lane: string } | undefined;
  if (to === '刚关掉的') { n = n.replace(WAITS, '').replace(BUSY, ''); if (!/已关闭/.test(n)) n += `——已关闭 ${day()}`; }
  else { n = n.replace(CLOSE, ''); if (to === '等你决定') { n = n.replace(BUSY, ''); if (!WAITS.test(n)) n = tag(n, '（待 JOSHUA 决定）'); } if (to === '还没做完') { n = n.replace(WAITS, ''); if (u.kind === 'open' && from === '等你决定' && !BUSY.test(n)) n += ' 【进行中】'; } }
  const inline = /^(\s*(?:[-*]\s+)?\*{0,2})(下一步|别踩的坑)(\*{0,2}[：:])/.exec(n);
  if (inline && (to === '下一步' || to === '别踩的坑')) n = n.replace(inline[0], inline[1] + to + inline[3]); // 「- **下一步**：…」这种一行的，换个字就行
  d.lines[u.from] = n;
  const re = HEADS[to], h0 = re ? section(d.lines, re) : -1, under = h0 >= 0 && h0 < u.from && tail(d.lines, h0) >= u.from;
  if (back && back.lane === to) relocate(d, u, () => back.at); // 拖回原来那栏：放回原处
  else if (!inline && re && h0 >= 0 && !under) { keep = back ?? { at: u.from, lane: from }; relocate(d, u, ls => { const h = section(ls, re); return to === '刚关掉的' ? h + 1 + (blank(ls[h + 1]) ? 1 : 0) : tail(ls, h); }); }
  else if (!inline && to !== '刚关掉的' && (to === '下一步' || to === '别踩的坑') && h0 < 0) return { bad: `文档里没有「${to}」这一节，只改了图` };
  save(file, d.lines.join('\n')); return { bad: '', keep };
}
