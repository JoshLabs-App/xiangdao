// 读项目文档：只读、不改、不用 AI。项目怎么写都行，这里去适应；认不出的要报数，不猜。
import type { State } from './core.ts';
export type Kind = 'handoff' | 'open' | 'decision';
export type Lane = '等你决定' | '还没做完' | '下一步' | '最近做了什么' | '别踩的坑' | '刚关掉的';
export type Unit = { key: string; id: string; title: string; date: string; body: string; lane: Lane; s: State; refs: string[]; kind: Kind; from: number; to: number };
export type Parsed = { units: Unit[]; closed: number; missed: string[] };

const DATE = /20\d\d-\d\d-\d\d/, ID = /(?<![\w-])([OD]-?\d+(?:-[A-Z0-9]+)?)(?!\w)/;
const CLOSED = /(?:^|——|—|–|\*\*|【|[（(]|✅|[：:]|\s)\s*(?:20\d\d-\d\d-\d\d\s*)?(?:已关闭|已解决|已完成|全部完成|全部已关闭|关闭（|关闭\(|关闭$|✅)|[（(，,]\s*已(?:于)?\s*(?:20\d\d-\d\d-\d\d\s*)?(?:关闭|完成)/;
const WHO = '(?:JOSHUA|Josh|DD|你|站长)\\s*(?:本人)?\\s*';
const WAIT = new RegExp(`待\\s*(?:${WHO}|他\\s*)(?:决定|定|操作|确认|选|看|认可|提供|拍板)|(?<!不)需要\\s*${WHO}(?:决定|定|操作|确认|选)|(?<!不)需要决定|[（(]待决定`);
// 写着「不用你定」「需要决定：无」的，去掉再判断
const settled = (s: string): string => s.replace(new RegExp(`不(?:需要|用)\\s*(?:${WHO})?(?:决定|定|操作)`, 'g'), '').replace(new RegExp(`(?:需要|待)\\s*(?:${WHO})?(?:决定|定)[*\\s]*[：:]\\s*(?:无|没有|不用)`, 'g'), '');
const DEAD = /已作废|已被.{0,20}取代|作废 \+|【作废/;
const plain = (s: string): string => s.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[*`~]/g, '').replace(/^#+\s*/, '').trim();

/** 标题：去掉编号、日期、括号里的出处。太长就在句读处收住并加省略号，原文随时能点开 */
export function title(head: string): string {
  head = head.replace(/^(\s*(?:[-*]\s+)?)\*{0,2}(?:别踩的坑|下一步)\*{0,2}[：:]\s*\*{0,2}/, '$1');
  const bold = /^\s*(?:[-*]\s+|\d+\.\s+|#+\s*)?(?:20\d\d-\d\d-\d\d[^*]{0,8})?\*\*(.+?)\*\*/.exec(head)?.[1];
  let t = plain(bold && plain(bold).replace(DATE, '').replace(ID, '').replace(/[\s（）()：:·，,]/g, '').length > 3 ? bold : head).replace(/^[-*]\s+|^\d+\.\s+/, '');
  t = t.replace(/【(?:已关闭|进行中)[^】]*】/g, '').replace(/(?:——|—|–)\s*(?:20\d\d-\d\d-\d\d\s*)?(?:已关闭|已解决|已完成|关闭).*$/, '');
  for (let i = 0; i < 4; i++) t = t.replace(/[（(][^（()）]*(?:20\d\d-\d\d|[OD]-?\d+|JOSHUA|Josh|PR )[^（()）]*[）)]/g, '');
  t = t.replace(/[（(][^（()）]*(?:20\d\d-\d\d|[OD]-?\d+)[^）)]*$/, '').replace(/20\d\d-\d\d-\d\d(?:\s+\d\d:\d\d)?/g, '').replace(/^[\s·｜|：:，,、-]+/, '').replace(new RegExp('^' + ID.source), '');
  t = t.replace(/^[\s·｜|：:，,、。-]+|[\s·｜|：:，,、。-]+$/g, '').replace(/\s+/g, ' ');
  if (/^（[^（）]*）$/.test(t)) t = t.slice(1, -1);
  if (t.length <= 44) return t;
  const cut = t.slice(0, 44), at = Math.max(...['。', '；', '，', '：', '、'].map(c => cut.lastIndexOf(c)));
  return (at >= 12 ? cut.slice(0, at) : cut) + '…';
}
export const kindOf = (file: string): Kind => /DECISION/i.test(file) ? 'decision' : /OPEN/i.test(file) ? 'open' : 'handoff';

type Head = { level: number; text: string; line: number };
export function parse(text: string, kind: Kind): Parsed {
  const lines = text.split('\n'), starts: Head[] = [], missed: string[] = [];
  let code = false;
  const top = lines.some(l => /^#\s+(?:下一步|别踩的坑)/.test(l)); // 有的文档拿一级标题分栏
  // 一条从哪里开始：标题；最左边的列表项；最左边的整段加粗开头
  lines.forEach((l, i) => {
    if (/^\s*```/.test(l)) code = !code;
    if (code) return;
    const h = (top ? /^(#{1,4})\s+(.+)/ : /^(#{2,4})\s+(.+)/).exec(l);
    if (h?.[1]) starts.push({ level: h[1].length, text: l, line: i });
    else if (/^(?:[-*]|\d+\.)\s+\S/.test(l) || /^\*\*[^*]+\*\*/.test(l)) starts.push({ level: /^[-*]\s+\*{0,2}[OD]-\d/.test(l) && kind === 'open' ? 8 : 9, text: l, line: i });
  });
  const units: Unit[] = [], used = new Map<string, number>();
  let closed = 0;
  const path: Head[] = [];
  const end = (i: number, level: number): number => {
    let j = i + 1; while (j < starts.length && (starts[j]?.level ?? 0) > level && !(level < 8 && starts[j]?.level === 8)) j++;
    return starts[j]?.line ?? lines.length;
  };
  const body = (i: number, level: number): string => lines.slice(starts[i]?.line, end(i, level)).join('\n').trim();
  const own = (h: Head): boolean => ID.test(h.text) || (kind !== 'open' && DATE.test(h.text) && title(h.text).length > 3 && !/^(当前状态|状态|已关闭|待你决定)/.test(title(h.text)));
  let inside = 0; // 正在某一条里面（它的标题级别）
  starts.forEach((h, i) => {
    while (path.length && (path.at(-1)?.level ?? 0) >= h.level) path.pop();
    if (inside && (h.level <= inside || h.level === 8)) inside = 0;
    const up = path.map(p => plain(p.text)).join(' / '), section = plain(path.at(-1)?.text ?? ''), head = plain(h.text);
    if (h.level < 8) path.push(h);
    const pit = /坑|注意|坚决不/.test(section) || /^(?:[-*]\s+)?别踩的坑|^坑/.test(head), next = /下一步/.test(section) || /^(?:[-*]\s+)?下一步/.test(head);
    let is = false;
    if (kind === 'handoff') is = !inside || pit || next ? (h.level === 9 ? pit || next || own(h) || /当前状态|现在/.test(up) : own(h)) : false;
    else if (inside) is = false;
    else if (kind === 'decision') is = h.level < 9 && own(h);
    else {
      // 待办：有编号的是一条；没编号的标题，下面没有别的条目才算一条；待办栏里加粗开头的也算
      const hasUnits = h.level < 8 && (() => { for (let j = i + 1; j < starts.length && (starts[j]?.level ?? 0) > h.level; j++) { const t = starts[j]; if (t && (t.level < 9 || ID.test(t.text.slice(0, 60)))) return true; } return false; })();
      const box = /^(?:[一二三四五六七八九十]+、)?.{0,14}(待办|待决|待你决定|已关闭|剩余事项)/.test(head) && !ID.test(head);
      is = h.level >= 8 ? ID.test(h.text.slice(0, 60)) || /^[-*]\s+\*\*/.test(h.text) : !hasUnits && !box || /O-?\d/.test(h.text.slice(0, 60));
      if (!is && h.level === 9) missed.push(head.slice(0, 60));
    }
    if (!is) return;
    if (!pit && !next) inside = h.level;
    const all = body(i, h.level), t = title(h.text), id = ID.exec(kind === 'handoff' ? '' : h.text)?.[1] ?? '';
    if (t.length < 2) { missed.push(head.slice(0, 60)); return; }
    const first = all.split('\n').slice(0, 3).join('\n');
    const done = /已关闭/.test(up) || CLOSED.test(plainBold(h.text)) || /^~~/.test(h.text.replace(/^[-*#\s*]+/, '')) || /\*\*(?:20\d\d-\d\d-\d\d\s*)?已关闭/.test(first);
    const today = new Date().toLocaleDateString('sv'), dates = (all.match(new RegExp(DATE.source, 'g')) ?? []).filter(d => d <= today), date = (kind === 'open' && done ? [...dates].sort().at(-1) : DATE.exec(h.text)?.[0] ?? DATE.exec(up)?.[0] ?? dates[0]) ?? '';
    const base = id || t.slice(0, 40), n = (used.get(base) ?? 0) + 1; used.set(base, n);
    const lane: Lane = pit ? '别踩的坑' : next ? '下一步' : kind !== 'open' ? '最近做了什么' : done ? '刚关掉的' : !/JOSHUA\s*定：|已定（JOSHUA|JOSHUA 已定|【进行中/.test(h.text) && !/请本仓库会话|不用你管/.test(all) && (WAIT.test(settled(all)) || (/待你决定|待决/.test(up) && !/代理/.test(h.text) && settled(all) === all && !/已定（JOSHUA/.test(all))) ? '等你决定' : '还没做完';
    if (lane === '刚关掉的') closed++;
    units.push({ key: kind[0] + ':' + base + (n > 1 ? '#' + n : ''), id, title: t, date, body: all.slice(0, 6000), lane, kind, from: h.line, to: end(i, h.level),
      s: lane === '等你决定' ? 'q' : DEAD.test(h.text) ? 'no' : lane === '最近做了什么' || lane === '刚关掉的' ? 'ok' : pit ? 'why' : '', refs: [...new Set(all.slice(0, 400).match(/D-\d+/g) ?? [])] });
  });
  return { units, closed, missed };
}
const plainBold = (s: string): string => s.replace(/「[^」]*」/g, '').replace(/`[^`]*`/g, '');

