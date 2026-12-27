// 读 Claude Code 存在本机的对话记录。只读、只取这个项目的、不花积分。
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import type { Store } from './store.ts';
export type Block = { type?: string; text?: string };
type Rec = { type?: string; uuid?: string; sessionId?: string; timestamp?: string; cwd?: string; isSidechain?: boolean; isMeta?: boolean; origin?: { kind?: string };
  message?: { content?: string | Block[] }; attachment?: { type?: string; prompt?: string | Block[]; origin?: { kind?: string }; source_uuid?: string } };
export const plain = (c: string | Block[] | undefined): string =>
  (typeof c === 'string' ? c : (c ?? []).filter(b => b.type === 'text').map(b => b.text ?? '').join('\n'))
    .replace(/<(system-reminder|task-notification|command-[a-z]+|local-command[^>]*|ide_[a-z_]+)[^>]*>[\s\S]*?<\/\1>/g, '').trim();

/** 他在「想到」右栏说的话，经钩子进线程时带的记号。认得出来，才算他说的 */
export const MARK = '（JOSHUA 在「想到」右栏说的，等同他在这里打字，直接回应）';
/** 「想到」随话附上的位置和改动，从这里往后都不是他打的字 */
export const ABOUT = '（下面是「想到」附上的，不是他打的字）';
export const bare = (t: string): string => (t.split(ABOUT)[0] ?? '').trim();
export function fromPanel(line: string, d: { type?: string; message?: { content?: unknown }; attachment?: { prompt?: unknown } }): string {
  if (!line.includes(MARK)) return '';
  const c = d.type === 'user' ? d.message?.content : d.type === 'attachment' ? d.attachment?.prompt : '', t = typeof c === 'string' ? c : Array.isArray(c) ? (c as Block[]).map(b => b.text ?? '').join('\n') : '';
  if (d.type === 'user' && t.trimStart().startsWith(MARK)) return bare(t.trimStart().slice(MARK.length)); // 软件后台接着跑时送进去的（resume.ts）
  if (!t.trimStart().startsWith('<task-notification>') || !t.includes('Stop hook')) return ''; // 只认钩子送来的；别处提到这句记号不算
  return bare((t.split(MARK)[1] ?? '').replace(/<\/system-reminder>[\s\S]*$/, ''));
}

// 文件夹改过名：旧对话还写着旧路径，顺着旧名的链接认到现在的位置
const seen = new Map<string, string>();
const real = (p: string): string => { let r = seen.get(p); if (r === undefined) { try { r = fs.realpathSync(p); } catch { r = p; } seen.set(p, r); } return r; };
export function parse(line: string, root: string): { id: string; sid: string; who: string; at: string; text: string } | null {
  let d: Rec;
  try { d = JSON.parse(line) as Rec; } catch { return null; }
  const said = fromPanel(line, d);
  if (d.isSidechain || (d.isMeta && !said) || !d.uuid || !d.cwd) return null;
  const at = [d.cwd, real(d.cwd)]; if (!at.some(c => c === root || c.startsWith(root + '/'))) return null;
  const a = d.attachment, queued = d.type === 'attachment' && a?.type === 'queued_command' && a.origin?.kind === 'human';
  const who = said || queued || (d.type === 'user' && d.origin?.kind === 'human') ? '你' : d.type === 'assistant' ? 'AI' : '';
  const raw = said || !who ? said : plain(queued ? a?.prompt : d.message?.content), text = who === '你' ? bare(raw) : raw;
  return text ? { id: d.uuid, sid: d.sessionId ?? '', who, at: d.timestamp ?? '', text } : null;
}
export function watch(store: Store, root: string, changed: () => void): void {
  const dir = path.join(os.homedir(), '.claude/projects', root.replace(/[^a-zA-Z0-9]/g, '-'));
  const read = (name: string): number => {
    const file = path.join(dir, name);
    let size: number;
    try { size = fs.statSync(file).size; } catch { return 0; }
    const from = store.pos(file);
    if (size <= from) return 0;
    const fd = fs.openSync(file, 'r'), buf = Buffer.alloc(size - from);
    try { fs.readSync(fd, buf, 0, buf.length, from); } finally { fs.closeSync(fd); }
    const end = buf.lastIndexOf(10) + 1; // 最后半行留到下次
    if (!end) return 0;
    const got = buf.subarray(0, end).toString('utf8').split('\n').map(l => l && parse(l, root)).filter(x => !!x);
    return store.addTurns(got, file, from + end);
  };
  const all = (): void => { if (!fs.existsSync(dir)) return; let n = 0; for (const f of fs.readdirSync(dir)) if (f.endsWith('.jsonl')) n += read(f); if (n) changed(); };
  all();
  let timer: NodeJS.Timeout | undefined;
  if (fs.existsSync(dir)) fs.watch(dir, () => { clearTimeout(timer); timer = setTimeout(all, 400); });
}
