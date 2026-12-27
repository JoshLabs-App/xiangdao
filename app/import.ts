// 导入：别的软件的脑图、文档 → 带缩进的纯文字（每行一条，两个空格一级）。网页再按缩进贴成一枝。只读，不存原文件。
// 认得：Markdown / 纯文字、OPML、FreeMind（.mm）、SimpleMind（.smmx）、XMind（.xmind 新旧两种）。
import zlib from 'node:zlib';
const ENT: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const unent = (s: string): string => s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e: string) => e[0] === '#' ? String.fromCodePoint(e[1]?.toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : ENT[e.toLowerCase()] ?? m);
const one = (s: string): string => s.replace(/\\N|\r?\n/g, ' ').replace(/\s+/g, ' ').trim();
type Item = { t: string; d: number };
const out = (list: Item[]): string => list.filter(x => x.t).map(x => '  '.repeat(x.d) + x.t).join('\n');

/** 压缩包里的文件：只认用到的几个，不解别的 */
export function unzip(buf: Buffer): Map<string, Buffer> {
  const files = new Map<string, Buffer>(); let end = buf.length - 22;
  while (end >= 0 && buf.readUInt32LE(end) !== 0x06054b50) end--;
  if (end < 0) throw new Error('不是压缩包');
  let at = buf.readUInt32LE(end + 16); const n = buf.readUInt16LE(end + 10);
  for (let i = 0; i < n; i++) {
    const how = buf.readUInt16LE(at + 10), size = buf.readUInt32LE(at + 20), nl = buf.readUInt16LE(at + 28), xl = buf.readUInt16LE(at + 30), cl = buf.readUInt16LE(at + 32), off = buf.readUInt32LE(at + 42);
    const name = buf.subarray(at + 46, at + 46 + nl).toString('utf8'), start = off + 30 + buf.readUInt16LE(off + 26) + buf.readUInt16LE(off + 28), raw = buf.subarray(start, start + size);
    if (/\.(xml|json)$/i.test(name)) files.set(name, how === 8 ? zlib.inflateRawSync(raw, { maxOutputLength: 200e6 }) : Buffer.from(raw));
    at += 46 + nl + xl + cl;
  }
  return files;
}
/** XML 里一层套一层的节点：tag 是节点名，attr 是放字的属性 */
function nested(xml: string, tag: string, attr: string): Item[] {
  const list: Item[] = []; let d = 0;
  for (const m of xml.matchAll(new RegExp(`<(/?)${tag}\\b([^>]*?)(/?)>`, 'gi'))) {
    if (m[1]) { d--; continue; }
    const t = new RegExp(`\\b${attr}\\s*=\\s*"([^"]*)"`, 'i').exec(m[2] ?? '')?.[1] ?? new RegExp(`\\b${attr}\\s*=\\s*'([^']*)'`, 'i').exec(m[2] ?? '')?.[1] ?? '';
    list.push({ t: one(unent(t)), d }); if (!m[3]) d++;
  }
  return list;
}
export function markdown(text: string): Item[] {
  const list: Item[] = []; let h = 0, code = false;
  for (const raw of text.replace(/\r/g, '').split('\n')) {
    if (/^\s*```/.test(raw)) { code = !code; continue; }
    if (code || !raw.trim() || /^\s*(---+|\*\*\*+)\s*$/.test(raw)) continue;
    const head = /^(#{1,6})\s+(.*)$/.exec(raw);
    if (head) { h = head[1]?.length ?? 1; list.push({ t: one(head[2] ?? '').replace(/#+$/, '').trim(), d: h - 1 }); continue; }
    const ind = Math.floor((raw.match(/^[ \t]*/)?.[0].replace(/\t/g, '  ').length ?? 0) / 2);
    list.push({ t: one(raw.trim().replace(/^([-*+•·]|\d+[.、)])\s+(\[[ xX]\]\s+)?/, '')), d: h + ind });
  }
  return list;
}
function smmx(files: Map<string, Buffer>): Item[] {
  const xml = [...files].find(([k]) => /mindmap\.xml$/i.test(k))?.[1]?.toString('utf8') ?? ''; if (!xml) throw new Error('SimpleMind 文件里没找到图');
  const tops = [...xml.matchAll(/<topic\b([^>]*?)\/?>/gi)].map(m => { const a = m[1] ?? '', g = (k: string): string => new RegExp(`\\b${k}="([^"]*)"`).exec(a)?.[1] ?? ''; return { id: g('id'), p: g('parent'), t: one(unent(g('text'))) }; });
  const kids = new Map<string, typeof tops>(); for (const x of tops) kids.set(x.p, [...kids.get(x.p) ?? [], x]);
  const ids = new Set(tops.map(x => x.id)), list: Item[] = [], seen = new Set<string>();
  const walk = (x: (typeof tops)[number], d: number): void => { if (seen.has(x.id)) return; seen.add(x.id); list.push({ t: x.t, d }); for (const k of kids.get(x.id) ?? []) walk(k, d + 1); };
  for (const x of tops) if (!ids.has(x.p)) walk(x, 0);
  return list;
}
type XTopic = { title?: string; children?: { attached?: XTopic[]; detached?: XTopic[] } };
function xmind(files: Map<string, Buffer>): Item[] {
  const json = files.get('content.json');
  if (json) {
    const list: Item[] = [], walk = (x: XTopic, d: number): void => { list.push({ t: one(x.title ?? ''), d }); for (const k of [...x.children?.attached ?? [], ...x.children?.detached ?? []]) walk(k, d + 1); };
    const sheets = JSON.parse(json.toString('utf8')) as { title?: string; rootTopic?: XTopic }[];
    for (const s of sheets) if (s.rootTopic) walk(s.rootTopic, 0);
    return list;
  }
  const xml = files.get('content.xml')?.toString('utf8'); if (!xml) throw new Error('XMind 文件里没找到图');
  const list: Item[] = []; let d = -1;
  for (const m of xml.matchAll(/<(\/?)(topic|title)\b[^>]*?(\/?)>([^<]*)/gi)) {
    const close = !!m[1], tag = (m[2] ?? '').toLowerCase();
    if (tag === 'topic') { if (close) d--; else if (!m[3]) d++; }
    else if (!close && d >= 0) list.push({ t: one(unent(m[4] ?? '')), d });
  }
  return list;
}
/** 文件名 + 内容 → { title, text }。认不得就抛错，网页报给他 */
export function importFile(name: string, buf: Buffer): { title: string; text: string } {
  const ext = name.toLowerCase().split('.').pop() ?? '', title = name.replace(/\.[^.]+$/, '');
  let list: Item[];
  if (ext === 'opml') list = nested(buf.toString('utf8'), 'outline', 'text');
  else if (ext === 'mm') list = nested(buf.toString('utf8'), 'node', 'TEXT');
  else if (ext === 'smmx') list = smmx(unzip(buf));
  else if (ext === 'xmind') list = xmind(unzip(buf));
  else if (['md', 'markdown', 'txt', 'text', ''].includes(ext)) list = markdown(buf.toString('utf8'));
  else throw new Error(`认不得 .${ext} 文件，能导入 Markdown、纯文字、OPML、FreeMind、SimpleMind、XMind`);
  if (!list.some(x => x.t)) throw new Error('文件里没读到内容');
  const min = Math.min(...list.map(x => x.d)); return { title, text: out(list.map(x => ({ ...x, d: x.d - min }))) };
}
// ---- 备注、链接、关联线的读写（2026-12-22）----
export type Sum = { n: number; text: string };
/** 任务标记（截止、进度、优先级）与概要：概要挂在被括起的最后一条上，n 是括了几条（同一父下相邻的兄弟） */
export type RichItem = { t: string; d: number; note?: string; url?: string; key?: string; due?: string; prog?: number; pri?: number; sum?: Sum };
const DUE_RE = /^\d{4}-\d{2}-\d{2}$/, PROGS = [0, 25, 50, 75, 100];
const okDue = (v: unknown): string | undefined => typeof v === 'string' && DUE_RE.test(v.trim()) ? v.trim() : undefined;
const okProg = (v: unknown): number | undefined => { const n = Number(String(v ?? '').replace('%', '')); return String(v ?? '').trim() !== '' && PROGS.includes(n) ? n : undefined; };
const okPri = (v: unknown): number | undefined => { const n = Number(v); return Number.isInteger(n) && n >= 1 && n <= 5 ? n : undefined; };
/** Markdown 的行尾记号：[截止:2026-12-31] [进度:50%] [优先:2] */
const marksText = (x: RichItem): string => (x.due ? ` [截止:${x.due}]` : '') + (x.prog !== undefined ? ` [进度:${x.prog}%]` : '') + (x.pri ? ` [优先:${x.pri}]` : '');
const takeMarks = (t: string): { t: string; due?: string; prog?: number; pri?: number } => {
  const o: { t: string; due?: string; prog?: number; pri?: number } = { t };
  o.t = t.replace(/\s*\[(截止|进度|优先)[:：]\s*([^\]]*)\]/g, (m, k: string, v: string) => {
    const due = k === '截止' ? okDue(v) : undefined, prog = k === '进度' ? okProg(v) : undefined, pri = k === '优先' ? okPri(v) : undefined;
    if (due) o.due = due; else if (prog !== undefined) o.prog = prog; else if (pri) o.pri = pri; else return m;
    return '';
  }).trim();
  return o;
};
export type RichEdge = { from: string; to: string; kind?: string; note?: string };
export type Rich = { title: string; text: string; items: RichItem[]; edges: RichEdge[] };
const XPROG = new Map<string, number>([['task-start', 0], ['task-quarter', 25], ['task-half', 50], ['task-3quar', 75], ['task-done', 100]]), XMARK = [...XPROG].map(([k, v]) => [v, k] as const);
const attrs = (s: string): Record<string, string> => { const o: Record<string, string> = {}; for (const m of s.matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) o[m[1]!.toLowerCase()] = unent(m[2] ?? m[3] ?? ''); return o; };
/** 备注：换行要留着（并成一行就回不到原来的样子）。html = 富文本备注：源码里的换行不算数，<br>、</p> 才是换行 */
const plainNote = (s: string, html = false, raw = false): string => {
  let t = String(s ?? '');
  if (raw) return t.replace(/\r\n?/g, '\n').split('\n').map(l => l.trimEnd()).join('\n').replace(/\n{3,}/g, '\n\n').trim(); // XMind 的备注本来就是纯文字，里面的 < & 不是标签
  if (html) t = t.replace(/\s+/g, ' ').replace(/<br\s*\/?>|<\/(p|div|li|h[1-6])>/gi, '\n');
  return unent(t.replace(/<[^>]*>/g, '')).replace(/\r\n?/g, '\n').split('\n').map(l => (html ? l.replace(/[ \t\u00a0]+/g, ' ') : l).trim()).join('\n').replace(/\n{3,}/g, '\n\n').trim();
};
const plain = (s: string): string => unent(s.replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
/** 带备注、链接、关联线的导入：认不得的字段就跳过，标题照旧给老界面用 */
export function importRich(name: string, buf: Buffer): Rich {
  const ext = name.toLowerCase().split('.').pop() ?? '', title = name.replace(/\.[^.]+$/, '');
  let items: RichItem[] = [], edges: RichEdge[] = [], raw = buf.toString('utf8');
  if (ext === 'opml') {
    let d = -1; const path: string[] = [];
    for (const m of raw.matchAll(/<(\/?)(outline)\b([^>]*?)(\/?)>/gi)) {
      if (m[1]) { d--; path.pop(); continue; }
      const a = attrs(m[3] ?? ''), t = one(unent(a.text ?? ''));
      const sum = a._brace && Number.isInteger(Number(a._brace)) && Number(a._brace) >= 1 ? { n: Number(a._brace), text: a._bracetext ?? '' } : undefined;
      items.push({ t, d: d + 1, note: a._note || undefined, url: a._url || a.link || undefined, key: [...path, t].join('/'), due: okDue(a._due), prog: okProg(a._prog), pri: okPri(a._pri), ...(sum ? { sum } : {}) });
      path.push(t); if (!m[4]) d++;
    }
  } else if (ext === 'mm') {
    let d = -1; const stack: string[] = [];
    for (const m of raw.matchAll(/<(\/?)(node|NOTE|richcontent|arrowlink)\b([^>]*?)(\/?)>/gi)) {
      const tag = (m[2] ?? '').toLowerCase(), close = !!m[1], a = attrs(m[3] ?? '');
      if (tag === 'node') {
        if (close) { d--; stack.pop(); continue; }
        const body = raw.slice(m.index! + m[0]!.length), tail = /<\/?node\b/i.exec(body), inner = tail ? body.slice(0, tail.index) : ''; // 只看这一条自己的内容：到下一个 <node 或 </node> 为止，别把下级的备注、关联线算到上级头上
        const plainHit = /<NOTE\b[^>]*>([\s\S]*?)<\/NOTE>/i.exec(inner)?.[1], richHit = /<richcontent\b[^>]*TYPE="NOTE"[^>]*>([\s\S]*?)<\/richcontent>/i.exec(inner)?.[1], note = plainNote(plainHit ?? richHit ?? '', plainHit === undefined);
        const id = a.id || '', t = one(unent(a.text ?? ''));
        const attr = (nm: string): string => new RegExp(`<attribute\\b[^>]*NAME="${nm}"[^>]*VALUE="([^"]*)"`, 'i').exec(inner)?.[1] ?? '', br = /^(\d+)\|([\s\S]*)$/.exec(unent(attr('概要')));
        items.push({ t, d: d + 1, note: note || undefined, url: a.link || undefined, key: id || [...stack, t].join('/'), due: okDue(unent(attr('截止'))), prog: okProg(unent(attr('进度'))), pri: okPri(/<icon\b[^>]*BUILTIN="full-(\d)"/i.exec(inner)?.[1]), ...(br && Number(br[1]) >= 1 ? { sum: { n: Number(br[1]), text: br[2] ?? '' } } : {}) });
        stack.push(id || t); if (!m[4]) d++;
        for (const al of inner.matchAll(/<arrowlink\b([^>]*?)\/?>/gi)) { const x = attrs(al[1] ?? ''); if (x.destination) edges.push({ from: id || t, to: x.destination, note: x.label || undefined }); }
      } else if (!close && tag === 'arrowlink' && a.destination && stack.length) {
        edges.push({ from: stack.at(-1) ?? '', to: a.destination, note: a.label || undefined });
      }
    }
  } else if (ext === 'xmind') {
    const files = unzip(buf), json = files.get('content.json');
    if (json) {
      type XT = XTopic & { id?: string; notes?: unknown; href?: string; labels?: string[]; markers?: { markerId?: string }[]; summaries?: { range?: string; topicId?: string }[]; children?: { attached?: XT[]; detached?: XT[]; summary?: { id?: string; title?: string }[] } };
      const sheets = JSON.parse(json.toString('utf8')) as { title?: string; rootTopic?: XT; relationships?: { sourceId?: string; targetId?: string; title?: string }[] }[];
      for (const s of sheets) {
        const walk = (x: XT | undefined, d: number): void => {
          if (!x) return; const note = typeof x.notes === 'string' ? x.notes : (x.notes as { plain?: { content?: string } })?.plain?.content ?? '';
          const mk = (x.markers ?? []).map(m => m.markerId ?? '');
          items.push({ t: one(x.title ?? ''), d, note: plainNote(note, false, true) || undefined, url: x.href || undefined, key: x.id,
            due: okDue((x.labels ?? []).map(l => /^截止\s*(\S+)$/.exec(l)?.[1]).find(Boolean)), prog: XPROG.get(mk.find(m => XPROG.has(m)) ?? ''), pri: okPri(/^priority-(\d)$/.exec(mk.find(m => /^priority-\d$/.test(m)) ?? '')?.[1]) });
          const att = (x.children?.attached ?? []) as XT[], first: number[] = []; // 每个下级在 items 里的位置，概要要找到括着的最后一条
          for (const k of [...att, ...(x.children?.detached ?? []) as XT[]]) { first.push(items.length); walk(k, d + 1); }
          for (const sm of x.summaries ?? []) {
            const m = /^\((\d+),(\d+)\)$/.exec(sm.range ?? ''), t = (x.children?.summary ?? []).find(y => y.id === sm.topicId)?.title ?? '', last = m ? first[Number(m[2])] : undefined;
            if (m && last !== undefined && items[last] && Number(m[2]) >= Number(m[1])) items[last]!.sum = { n: Number(m[2]) - Number(m[1]) + 1, text: one(t) };
          }
        };
        if (s.rootTopic) walk(s.rootTopic, 0);
        for (const r of s.relationships ?? []) if (r.sourceId && r.targetId) edges.push({ from: r.sourceId, to: r.targetId, note: r.title || undefined });
      }
    } else {
      const xml = files.get('content.xml')?.toString('utf8') ?? ''; if (!xml) throw new Error('XMind 文件里没找到图');
      let d = -1; const keys: string[] = [];
      for (const m of xml.matchAll(/<(\/?)(topic|title|notes|relationship)\b([^>]*?)(\/?)>([^<]*)/gi)) {
        const tag = (m[2] ?? '').toLowerCase(), close = !!m[1], a = attrs(m[3] ?? ''), body = one(unent(m[5] ?? ''));
        if (tag === 'topic') { if (close) { d--; keys.pop(); continue; } keys.push(a.id || body); if (!m[4]) d++; if (a.id) items.push({ t: '', d, key: a.id }); }
        else if (tag === 'title' && !close && d >= 0) { const last = items.at(-1); if (last && last.d === d && !last.t) last.t = body; else items.push({ t: body, d, key: keys.at(-1) }); }
        else if (tag === 'notes' && !close && d >= 0 && items.at(-1)?.d === d) items.at(-1)!.note = plain(body) || undefined;
        else if (tag === 'relationship' && !close && a.source && a.target) edges.push({ from: a.source, to: a.target, note: a.title || undefined });
      }
      items = items.filter(x => x.t);
    }
  } else {
    const lines = raw.split('\n'), kept: string[] = [], notes = new Map<number, string[]>(), urls = new Map<number, string>();
    let at = -1;
    for (const l of lines) {
      const q = /^\s*>\s?(.*)$/.exec(l);
      if (q && at >= 0) { const txt = q[1]!.trim(); if (/^链接：\S/.test(txt)) urls.set(at, txt.slice(3)); else notes.set(at, [...notes.get(at) ?? [], txt]); }
      else if (l.trim()) { kept.push(l); at = kept.length - 1; }
    }
    const sums = new Map<number, Sum>();
    for (const [i, ls] of notes) { const rest = ls.filter(l => { const m = /^概要×(\d+)[:：]\s*([\s\S]*)$/.exec(l); if (m) sums.set(i, { n: Number(m[1]), text: m[2] ?? '' }); return !m; }); if (rest.length) notes.set(i, rest); else notes.delete(i); }
    items = markdown(kept.join('\n')).map((x, i) => { const k = takeMarks(x.t), sum = sums.get(i); return { ...x, t: k.t, note: notes.get(i)?.join('\n') || undefined, url: urls.get(i), due: k.due, prog: k.prog, pri: k.pri, ...(sum ? { sum } : {}) }; });
  }
  const uniq = new Set<string>(); edges = edges.filter(e => { const k = [e.from, e.to, e.kind ?? '', e.note ?? ''].join('\u0000'); if (uniq.has(k)) return false; uniq.add(k); return true; });
  const min = Math.min(0, ...items.map(x => x.d)); items = items.map(x => ({ ...x, d: x.d - min }));
  const text = out(items.map(x => ({ t: x.t, d: x.d })));
  return { title, text, items, edges };
}
const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const CRC = (() => { const t = new Uint32Array(256); for (let i = 0; i < 256; i++) { let c = i; for (let j = 0; j < 8; j++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[i] = c >>> 0; } return t; })();
const crc32 = (b: Buffer): number => { let c = 0xffffffff; for (const x of b) c = CRC[(c ^ x) & 255]! ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
/** 最小 zip（只写一个 content.json，XMind 能读） */
function zip(files: [string, string][]): Buffer {
  const parts: Buffer[] = [], central: Buffer[] = []; let off = 0;
  for (const [name, body] of files) {
    const nb = Buffer.from(name), raw = Buffer.from(body, 'utf8'), def = zlib.deflateRawSync(raw), crc = crc32(raw);
    const h = Buffer.alloc(30); h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(8, 8); h.writeUInt32LE(crc, 14); h.writeUInt32LE(def.length, 18); h.writeUInt32LE(raw.length, 22); h.writeUInt16LE(nb.length, 26);
    parts.push(h, nb, def);
    const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(8, 10); c.writeUInt32LE(crc, 16); c.writeUInt32LE(def.length, 20); c.writeUInt32LE(raw.length, 24); c.writeUInt16LE(nb.length, 28); c.writeUInt32LE(off, 42);
    central.push(c, nb); off += h.length + nb.length + def.length;
  }
  const cd = Buffer.concat(central), end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(off, 16);
  return Buffer.concat([...parts, cd, end]);
}
/** 富格式导出：Markdown 缩进引用、OPML _note、FreeMind NOTE/arrowlink、XMind notes/relationship */
export function exportRich(title: string, items: readonly RichItem[], kind: string, edges: readonly RichEdge[] = []): Buffer {
  const k = kind.toLowerCase(), keyOf = new Map<string, string>(), idOf = (i: number): string => 'n' + (i + 1);
  items.forEach((x, i) => { if (x.key) keyOf.set(x.key, idOf(i)); });
  const lineOf = (x: RichItem): string[] => {
    const out: string[] = [];
    for (const l of String(x.note ?? '').split('\n')) if (l.trim()) out.push('  '.repeat(x.d + 1) + '> ' + l.trim());
    if (x.url) out.push('  '.repeat(x.d + 1) + '> 链接：' + x.url);
    if (x.sum) out.push('  '.repeat(x.d + 1) + `> 概要×${x.sum.n}：` + x.sum.text.replace(/\s+/g, ' '));
    return out;
  };
  if (k === 'md' || k === 'markdown' || k === 'txt') {
    const rows: string[] = [];
    items.forEach((x, i) => { const t = x.t + marksText(x); rows.push(x.d === 0 ? `# ${t}\n` : x.d === 1 ? `\n## ${t}\n` : `${'  '.repeat(x.d - 2)}- ${t}`); rows.push(...lineOf(x)); });
    return Buffer.from(rows.join('\n') + '\n', 'utf8');
  }
  if (k === 'opml') {
    const out: string[] = [], open: number[] = [], pad = (d: number): string => '  '.repeat(d + 2);
    const shut = (to: number): void => { while (open.length && (open.at(-1) ?? -1) >= to) out.push(pad(open.pop() ?? 0) + '</outline>'); };
    items.forEach((r, i) => {
      shut(r.d); const next = items[i + 1], has = !!next && next.d > r.d;
      out.push(pad(r.d) + `<outline text="${esc(r.t)}"${r.note ? ` _note="${esc(r.note)}"` : ''}${r.url ? ` _url="${esc(r.url)}"` : ''}${r.due ? ` _due="${r.due}"` : ''}${r.prog !== undefined ? ` _prog="${r.prog}"` : ''}${r.pri ? ` _pri="${r.pri}"` : ''}${r.sum ? ` _brace="${r.sum.n}" _bracetext="${esc(r.sum.text)}"` : ''}${has ? '>' : '/>'}`);
      if (has) open.push(r.d);
    });
    shut(0);
    return Buffer.from(`<?xml version="1.0" encoding="UTF-8"?>\n<opml version="2.0">\n  <head><title>${esc(title)}</title></head>\n  <body>\n${out.join('\n')}\n  </body>\n</opml>\n`, 'utf8');
  }
  if (k === 'mm' || k === 'freemind') {
    const out: string[] = [], open: number[] = [], pad = (d: number): string => '  '.repeat(d + 1);
    const shut = (to: number): void => { while (open.length && (open.at(-1) ?? -1) >= to) out.push(pad(open.pop() ?? 0) + '</node>'); };
    items.forEach((r, i) => {
      shut(r.d); const next = items[i + 1], has = !!next && next.d > r.d;
      out.push(pad(r.d) + `<node TEXT="${esc(r.t)}" ID="${idOf(i)}"${r.url ? ` LINK="${esc(r.url)}"` : ''}>${r.note ? `<NOTE>${esc(r.note)}</NOTE>` : ''}${r.pri ? `<icon BUILTIN="full-${r.pri}"/>` : ''}${r.due ? `<attribute NAME="截止" VALUE="${r.due}"/>` : ''}${r.prog !== undefined ? `<attribute NAME="进度" VALUE="${r.prog}"/>` : ''}${r.sum ? `<attribute NAME="概要" VALUE="${esc(r.sum.n + '|' + r.sum.text)}"/>` : ''}`);
      for (const e of edges.filter(e => e.from === r.key || e.from === idOf(i))) {
        const dest = keyOf.get(e.to) ?? e.to;
        out.push(pad(r.d) + `  <arrowlink DESTINATION="${esc(dest)}"${e.note ? ` LABEL="${esc(e.note)}"` : ''}/>`);
      }
      void has; open.push(r.d); // 每个 <node> 都开着标签，叶子也要在下一条时收尾（原先只给有下级的收尾，叶子永远不闭合，往返后层级全乱）
    });
    shut(0);
    return Buffer.from(`<map version="1.0.1">\n${out.join('\n')}\n</map>\n`, 'utf8');
  }
  if (k === 'xmind') {
    type XO = { id: string; title: string; notes?: string; href?: string; labels?: string[]; markers?: { markerId: string }[]; summaries?: { id: string; range: string; topicId: string }[]; children?: { attached?: unknown[]; summary?: { id: string; title: string }[] } };
    const byId = new Map<string, XO>(), roots: XO[] = [];
    items.forEach((r, i) => {
      const id = idOf(i), o: XO = { id, title: r.t }; if (r.note) o.notes = r.note; if (r.url) o.href = r.url;
      if (r.due) o.labels = [`截止 ${r.due}`];
      const mk: { markerId: string }[] = []; if (r.pri) mk.push({ markerId: `priority-${r.pri}` }); if (r.prog !== undefined) mk.push({ markerId: XMARK.find(([v]) => v === r.prog)![1] }); if (mk.length) o.markers = mk;
      byId.set(id, o); byId.set(r.key ?? '', o);
    });
    for (let i = 0; i < items.length; i++) {
      const r = items[i]!, o = byId.get(idOf(i))!;
      let p = i - 1; while (p >= 0 && items[p]!.d >= r.d) p--;
      if (p >= 0 && items[p]!.d === r.d - 1) {
        const par = byId.get(idOf(p))!; par.children ??= { attached: [] }; const at = par.children.attached as unknown[]; at.push(o);
        if (r.sum && r.sum.n >= 1 && r.sum.n <= at.length) { // 概要：括着这一条往前 n 个兄弟，一句话放在 children.summary
          const sid = 'sum' + (i + 1); (par.summaries ??= []).push({ id: 'sr' + (i + 1), range: `(${at.length - r.sum.n},${at.length - 1})`, topicId: sid }); (par.children.summary ??= []).push({ id: sid, title: r.sum.text });
        }
      } else roots.push(o);
    }
    const relationships = edges.map(e => ({ sourceId: keyOf.get(e.from) ?? e.from, targetId: keyOf.get(e.to) ?? e.to, title: e.note ?? '' }));
    return zip([['content.json', JSON.stringify([{ title, rootTopic: roots[0] ?? { id: 'n1', title }, relationships }])]]);
  }
  return Buffer.from(`<?xml version="1.0" encoding="UTF-8"?>\n<opml version="2.0">\n  <head><title>${esc(title)}</title></head>\n  <body>\n${items.map(r => `    <outline text="${esc(r.t)}"${r.note ? ` _note="${esc(r.note)}"` : ''}${r.url ? ` _url="${esc(r.url)}"` : ''}/>`).join('\n')}\n  </body>\n</opml>\n`, 'utf8');
}
/** 导出：缩进文字 → Markdown（前两级当标题）或 OPML */
export function exportText(title: string, text: string, kind: 'md' | 'opml'): string {
  const rows = text.split('\n').filter(l => l.trim()).map(l => ({ d: Math.floor((l.match(/^ */)?.[0].length ?? 0) / 2), t: l.trim() }));
  if (kind === 'md') return rows.map(r => r.d === 0 ? `# ${r.t}\n` : r.d === 1 ? `\n## ${r.t}\n` : `${'  '.repeat(r.d - 2)}- ${r.t}`).join('\n') + '\n';
  const out: string[] = [], open: number[] = [], pad = (d: number): string => '  '.repeat(d + 2);
  const shut = (to: number): void => { while (open.length && (open.at(-1) ?? -1) >= to) out.push(pad(open.pop() ?? 0) + '</outline>'); };
  rows.forEach((r, i) => { shut(r.d); const next = rows[i + 1], has = !!next && next.d > r.d; out.push(pad(r.d) + `<outline text="${esc(r.t)}"${has ? '>' : '/>'}`); if (has) open.push(r.d); });
  shut(0);
  return `<?xml version="1.0" encoding="UTF-8"?>\n<opml version="2.0">\n  <head><title>${esc(title)}</title></head>\n  <body>\n${out.join('\n')}\n  </body>\n</opml>\n`;
}
