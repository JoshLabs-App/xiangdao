// 线程没在听（桌面版把它闲置的进程收掉了）：软件自己在后台把同一个线程接着跑一轮，结果照常写进那条对话。
// 只在确认没有进程守着这条线程时才跑，免得两边同时写乱（ARCHITECTURE 第 29、43 节）。
import { spawn } from 'node:child_process'; import fs from 'node:fs'; import path from 'node:path';
import { env, find } from './ai.ts';

const MODES = ['acceptEdits', 'auto', 'bypassPermissions', 'manual', 'dontAsk', 'plan'];
const slice = (file: string, from: 'head' | 'tail', n: number): string => {
  const h = fs.openSync(file, 'r'); try { const size = fs.fstatSync(h).size, len = Math.min(n, size), b = Buffer.alloc(len); fs.readSync(h, b, 0, len, from === 'head' ? 0 : size - len); return b.toString('utf8'); } finally { fs.closeSync(h); }
};
const strs = (t: string, key: string): string[] => [...t.matchAll(new RegExp(`"${key}":("(?:[^"\\\\]|\\\\.)*")`, 'g'))].map(m => { try { return JSON.parse(m[1]!) as string; } catch { return ''; } }).filter(Boolean);
/** 线程是在哪个文件夹开的：--resume 要在那个文件夹里才找得到它（记录所在目录名就是那个文件夹换了符号）。
 * 两家的符号规则不一样：Claude 把所有非字母数字都换成 -；WorkBuddy 只换 /（还先折算成真路径） */
export function home(file: string): string {
  const want = path.basename(path.dirname(file));
  const cws = [...new Set([...strs(slice(file, 'head', 262144), 'cwd'), ...strs(slice(file, 'tail', 262144), 'cwd')])].filter(c => fs.existsSync(c));
  return cws.find(c => c.split('/').filter(Boolean).join('-') === want) ?? cws.find(c => c.replace(/[^a-zA-Z0-9]/g, '-') === want) ?? '';
}
/** 照这个线程原来的权限模式跑；看不出来就只准改文件，不自动放行别的 */
export const mode = (file: string): string => strs(slice(file, 'tail', 1_000_000), 'permissionMode').filter(m => MODES.includes(m)).at(-1) ?? 'acceptEdits';

/** 跑一轮。done(why)：why 空 = 正常做完 */
export function resume(file: string, sid: string, text: string, done: (why: string) => void): void {
  const cwd = home(file); if (!cwd) return done('找不到这个线程原来的文件夹');
  go(cwd, ['--resume', sid, '-p', '--permission-mode', mode(file)], text, done);
}
/** 新开一个对话：在项目文件夹里，用定好的线程号和名字，跑第一轮 */
export function fresh(cwd: string, sid: string, name: string, how: string, text: string, done: (why: string) => void): void {
  if (!fs.existsSync(cwd)) return done('找不到这个项目的文件夹');
  go(cwd, ['--session-id', sid, '--name', name, '-p', '--permission-mode', MODES.includes(how) ? how : 'acceptEdits'], text, done);
}
function go(cwd: string, args: string[], text: string, done: (why: string) => void): void {
  const bin = process.env.XIANGDAO_CLAUDE || find('claude'); if (!bin) return done('这台电脑上没找到 claude');
  let err = '', end = false; const fin = (why: string): void => { if (!end) { end = true; clearTimeout(t); done(why); } };
  const p = spawn(bin, [...args, '--output-format', 'json'], { cwd, env: env(), stdio: ['pipe', 'ignore', 'pipe'] });
  const t = setTimeout(() => { p.kill('SIGTERM'); fin('做了 30 分钟还没完，停掉了'); }, 30 * 60000);
  p.stdin.on('error', () => undefined).end(text);
  p.stderr.setEncoding('utf8').on('data', (c: string) => { err = (err + c).slice(-400); });
  p.on('error', e => fin(e.message)); p.on('close', code => fin(code ? err.trim() || `退出码 ${code}` : ''));
}
/** 放进 Claude 桌面版的侧栏并打开。claude --desktop 要终端才肯跑，用 script 给它一个 */
export function desk(sid: string, cwd: string, done: (why: string) => void = () => undefined): void {
  const bin = process.env.XIANGDAO_CLAUDE || find('claude'); if (!bin) return done('这台电脑上没找到 claude');
  const p = spawn('/usr/bin/script', ['-q', '/dev/null', bin, '--desktop', '--resume', sid], { cwd: fs.existsSync(cwd) ? cwd : process.env.HOME, env: env(), stdio: ['ignore', 'pipe', 'pipe'] });
  let out = ''; p.stdout.setEncoding('utf8').on('data', (c: string) => { out = (out + c).slice(-300); }); p.stderr.on('data', () => undefined);
  const t = setTimeout(() => p.kill('SIGTERM'), 20000);
  p.on('error', e => { clearTimeout(t); done(e.message); }); p.on('close', () => { clearTimeout(t); done(/Opening session/.test(out) ? '' : out.replace(/[\x00-\x1f]/g, ' ').trim() || '没打开'); });
}
