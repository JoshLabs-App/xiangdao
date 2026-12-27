// 第三轮线一块三：长文切块、本机文件抽字（2026-12-23）
// 切块只看段落与句子，不调 AI；抽字只用本机现成工具（macOS 自带的 textutil），不联网。
import { execFile } from 'node:child_process'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { randomUUID } from 'node:crypto';

export const CHUNK = 3000, LONG_LIMIT = 60000;
export type Chunk = { n: number; text: string };
/** 先按空行分段，再把相邻小段并到不超过 size 字；单段太长就在句号处切开。每块带第几段 */
export function splitChunks(text: string, size = CHUNK): Chunk[] {
  const paras = text.replace(/\r\n?/g, '\n').split(/\n\s*\n/).map(p => p.trim()).filter(Boolean), pieces: string[] = [];
  for (const p of paras) {
    if (p.length <= size) { pieces.push(p); continue; }
    let rest = p;
    while (rest.length > size) {
      const head = rest.slice(0, size), at = Math.max(head.lastIndexOf('。'), head.lastIndexOf('！'), head.lastIndexOf('？'), head.lastIndexOf('. '), head.lastIndexOf('\n'));
      const cut = at > size * 0.5 ? at + 1 : size;
      pieces.push(rest.slice(0, cut).trim()); rest = rest.slice(cut).trim();
    }
    if (rest) pieces.push(rest);
  }
  const out: string[] = [];
  for (const p of pieces) { const last = out.at(-1); if (last !== undefined && last.length + p.length + 2 <= size) out[out.length - 1] = last + '\n\n' + p; else out.push(p); }
  return out.map((t, i) => ({ n: i + 1, text: t }));
}
/** 出处：第几段 + 这段开头几个字，图上每条的 q 都记它 */
export const sourceOf = (c: Chunk, total: number): string => `第 ${c.n} 段（共 ${total} 段）：` + c.text.replace(/\s+/g, ' ').slice(0, 30);

export const FILE_KINDS: Record<string, 'text' | 'convert' | 'pdf'> = { txt: 'text', md: 'text', markdown: 'text', docx: 'convert', doc: 'convert', rtf: 'convert', odt: 'convert', pdf: 'pdf' };
// PDF 抽字：macOS 自带 PDFKit，用 osascript 的 JXA 读；文件路径只当参数传（argv[0]），不拼进脚本
const PDF_JXA = `function run(argv){ObjC.import('PDFKit');const d=$.PDFDocument.alloc.initWithURL($.NSURL.fileURLWithPath(argv[0]));if(!d||d.isNil())return 'ERR:open';if(d.isEncrypted&&d.isLocked)return 'ERR:locked';const s=d.string;return s&&!s.isNil()?ObjC.unwrap(s):'';}`;
export const MAX_FILE = 12e6;
const run = (bin: string, args: string[]): Promise<{ ok: boolean; out: string }> => new Promise(ok => execFile(bin, args, { timeout: 30000, maxBuffer: 64e6 }, (e, out) => ok({ ok: !e, out: String(out ?? '') })));
/** 文件 → 文字。txt/md 直接解码；docx 等用本机 textutil（macOS 自带）；PDF 用 macOS 自带 PDFKit（osascript） */
export async function extractText(name: string, data: Buffer, textutil = '/usr/bin/textutil'): Promise<{ text?: string; bad?: string }> {
  const ext = path.extname(name).slice(1).toLowerCase();
  const kind = FILE_KINDS[ext]; if (!kind) return { bad: '只支持 txt、md、docx、pdf 文件' };
  if (data.length > MAX_FILE) return { bad: '文件太大了（上限 12 MB）' };
  if (kind === 'text') { const t = data.toString('utf8').replace(/^\uFEFF/, ''); return t.trim() ? { text: t } : { bad: '文件里没有字' }; }
  if (kind === 'pdf') {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xd-extract-')), file = path.join(dir, randomUUID() + '.pdf');
    try {
      fs.writeFileSync(file, data);
      if (data.subarray(0, 5).toString() !== '%PDF-') return { bad: '这个文件不是有效的 PDF' };
      if (!fs.existsSync('/usr/bin/osascript')) return { bad: '这台电脑读不了 PDF，请先拷出文字粘贴进来' };
      const r = await run('/usr/bin/osascript', ['-l', 'JavaScript', '-e', PDF_JXA, file]);
      const t = r.out.replace(/\n$/, '');
      if (!r.ok) return { bad: '这个 PDF 读不出来（可能已损坏，或读取超时）' };
      if (t === 'ERR:locked') return { bad: '这份 PDF 有密码，打不开' };
      if (t.startsWith('ERR:')) return { bad: '这个 PDF 打不开（可能已损坏）' };
      return t.replace(/\s/g, '') ? { text: t } : { bad: '这份 PDF 是图片，没有文字可读' };
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  }
  if (!fs.existsSync(textutil)) return { bad: '这台电脑没有 textutil，没法读 ' + ext + ' 文件，请先另存为 txt' };
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xd-extract-')), file = path.join(dir, randomUUID() + '.' + ext);
  try {
    fs.writeFileSync(file, data);
    const r = await run(textutil, ['-convert', 'txt', '-stdout', file]);
    return r.ok && r.out.trim() ? { text: r.out } : { bad: '这个文件读不出文字（可能是加密的或已损坏）' };
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}
