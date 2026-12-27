// 每个项目最近聊过的对话：哪家装了就列哪家的，标题取本机记录里现成的。只读文件末尾一小段，不用 AI。
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
export type Thread = { id: string; title: string; cwd: string; said: string; at: number; ai: string };
export const DAYS = 14;
const TAIL = 131072, unq = (s: string): string => { try { return JSON.parse(`"${s}"`) as string; } catch { return s; } };
const grab = (text: string, k: string, at = -1): string => unq([...text.matchAll(new RegExp(`"${k}":"((?:[^"\\\\]|\\\\.)*)"`, 'g'))].at(at)?.[1] ?? '');
/** Claude：标题是它自己起好的（customTitle / aiTitle） */
export function tail(text: string): { title: string; cwd: string; said: string } {
  return { title: (grab(text, 'customTitle') || grab(text, 'aiTitle')).trim(), cwd: grab(text, 'cwd'), said: grab(text, 'lastPrompt').replace(/\s+/g, ' ').trim().slice(0, 200) };
}
/** WorkBuddy：只有 ai-title 一条记录写标题；没有就用第一条他说的话顶上 */
const users = (text: string): string[] => [...text.matchAll(/"role":"user","content":\[\{"type":"input_text","text":"((?:[^"\\]|\\.)*)"/g)].map(m => unq(m[1]!).replace(/\s+/g, ' ').trim()).filter(t => t && !t.startsWith('（JOSHUA'));
const wbTail = (text: string): { title: string; cwd: string; said: string } => {
  const u = users(text);
  return { title: grab(text, 'aiTitle').trim() || (u[0] ?? '').slice(0, 60), cwd: grab(text, 'cwd'), said: (u.at(-1) ?? '').slice(0, 200) };
};
/** Codex：payload.* 结构，标题取第一条不是环境说明的话 */
const cxTail = (text: string): { title: string; cwd: string; said: string; id: string } => {
  const u = users(text).filter(t => !t.startsWith('<'));
  return { title: (u[0] ?? '').slice(0, 60), cwd: grab(text, 'cwd'), said: (u.at(-1) ?? '').slice(0, 200), id: grab(text, 'session_id', 0) };
};
const slugOf = (base: string): string => { try { base = fs.realpathSync(base); } catch { /* 本来就是真的 */ } return base.split('/').filter(Boolean).join('-'); }; // WorkBuddy：只有 / 换成 -，别的字符原样留着；软链先折算成真路径（它按真路径归档）
const piece = (p: string, n: number): string => { const b = Buffer.alloc(n), h = fs.openSync(p, 'r'); try { fs.readSync(h, b, 0, n, fs.fstatSync(h).size - n); return b.toString('utf8'); } finally { fs.closeSync(h); } };
export class Threads {
  private readonly dir: Record<'claude' | 'codebuddy' | 'codex', string>; private readonly known = new Map<string, { m: number; t: Thread }>();
  constructor(claude = path.join(os.homedir(), '.claude/projects'), wb = path.join(os.homedir(), '.codebuddy/projects'), codex = path.join(os.homedir(), '.codex/sessions')) { this.dir = { claude, codebuddy: wb, codex }; }
  /** 没变过的文件不重读 */
  recent(base: string): Thread[] {
    const from = Date.now() - DAYS * 864e5, live = new Set<string>();
    const put = (ai: string, id: string, p: string, t: { title: string; cwd: string; said: string }, at: number): void => {
      live.add(p);
      if (this.known.get(p)?.m === at) return;
      const old = this.known.get(p)?.t;
      this.known.set(p, { m: at, t: { id, ai, title: t.title || (old?.title ?? ''), cwd: t.cwd || (old?.cwd ?? ''), said: t.said || (old?.said ?? ''), at } });
    };
    const files = (dir: string, ok: (d: string) => boolean): string[] => {
      let dirs: string[]; try { dirs = fs.readdirSync(dir); } catch { return []; }
      return dirs.filter(ok).flatMap(d => { let fs_: string[]; try { fs_ = fs.readdirSync(path.join(dir, d)); } catch { return []; } return fs_.filter(f => f.endsWith('.jsonl')).map(f => path.join(dir, d, f)); });
    };
    // Claude：文件夹名是路径换了符号，前缀对上就归这个项目
    const tag = base.replace(/[^a-zA-Z0-9]/g, '-');
    for (const p of files(this.dir.claude, d => d.startsWith(tag) && !d.startsWith(tag + '-TEMP-'))) try {
      const s = fs.statSync(p); if (s.mtimeMs < from) continue;
      const f = path.basename(p), t = tail(piece(p, Math.min(s.size, TAIL)));
      put('Claude', f.slice(0, -6), p, t, s.mtimeMs);
    } catch { /* 正好被删了 */ }
    // WorkBuddy：只有 / 换成 -，所以精确对上、或以它开头再接一层子文件夹
    const slug = slugOf(base);
    for (const p of files(this.dir.codebuddy, d => d === slug || d.startsWith(slug + '-'))) try {
      const s = fs.statSync(p); if (s.mtimeMs < from) continue;
      const f = path.basename(p), t = wbTail(piece(p, Math.min(s.size, TAIL)));
      put('WorkBuddy', 'codebuddy:' + f.slice(0, -6), p, t, s.mtimeMs);
    } catch { /* 正好被删了 */ }
    // Codex：按 年/月/日 分层，谁的 cwd 在这个项目里就归谁
    try { for (const y of fs.readdirSync(this.dir.codex)) for (const m of fs.readdirSync(path.join(this.dir.codex, y))) for (const p of files(path.join(this.dir.codex, y, m), () => true)) try {
      const s = fs.statSync(p); if (s.mtimeMs < from) continue;
      const t = cxTail(piece(p, Math.min(s.size, TAIL))); if (!t.id || !(t.cwd === base || t.cwd.startsWith(base + '/'))) continue;
      put('Codex', 'codex:' + t.id, p, t, s.mtimeMs);
    } catch { /* 正好被删了 */ } } catch { /* 没装 codex */ }
    for (const p of this.known.keys()) if (!live.has(p)) this.known.delete(p);
    return [...this.known.values()].map(k => k.t).filter(t => t.title && t.cwd).sort((a, b) => b.at - a.at);
  }
}
