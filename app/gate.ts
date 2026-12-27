// 上线闸门（第 79 节）：新代码在真库上生效之前，先在快照里跑整套测试、并把真库备份到工作区之外；两样都过才换版。
// 这里只放不依赖服务状态的部分：记录文件、快照、跑测试、锁、启动时的体检与还原。接线在 update.ts 的 follow() 和 server.ts。
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { backupOnce } from './backup.ts'; import { sumOf } from './update.ts';
export type State = 'ok' | 'fail' | 'unfinished' | 'error';
export type Rec = { sum: string; state: State; why: string; test: string; at: number; tries: number; backup: string; warn: string[]; gh?: string };
/** 动了这些文件才需要重跑「假壳演练」（几分钟）；别的改动只跑平时那套 */
export const GATE_FILES = ['update.ts', 'gate.ts', 'boot.ts', 'backup.ts', 'version.ts', 'test-sim.ts', 'test-gate.ts'];
export type Upgrade = { state: 'pending' | 'confirmed' | 'handled'; to: string; from: string; backup: string; rev: number; nodes: number; logs: number; at: number; outcome?: string; kind?: 'restored' | 'kept' | 'wrote' | 'chosen'; wrote?: number; aside?: string; seen?: boolean };
export const MAX_TRIES = 6, ROUND = 40 * 60e3;
export const LOCK = (): string => process.env.XIANGDAO_LOCK ?? '/tmp/xiangdao-heavy.lock', RETRY = (): number => Number(process.env.XIANGDAO_GATE_RETRY_MS) || 5 * 60e3; // 测试里可以改短
const w = (ms: number): Promise<void> => new Promise(r => setTimeout(r, ms));
/** 先写临时文件再改名：写一半断电不会留下坏文件 */
export function writeAtomic(file: string, data: unknown): void { fs.mkdirSync(path.dirname(file), { recursive: true }); const t = file + '.new'; fs.writeFileSync(t, JSON.stringify(data)); fs.renameSync(t, file); }
/** 读不出来、解析不了都当「没有记录」，并说明原因 */
export function readJson<T>(file: string, dflt: T): { v: T; bad: string } {
  let text: string; try { text = fs.readFileSync(file, 'utf8'); } catch { return { v: dflt, bad: '' }; }
  try { return { v: JSON.parse(text) as T, bad: '' }; } catch (e) { return { v: dflt, bad: `${path.basename(file)} 坏了，按没有记录处理（${(e as Error).message.slice(0, 60)}）` }; }
}
export const supportDir = (port: string | number): string => process.env.XIANGDAO_SUPPORT_DIR ?? path.join(os.homedir(), 'Library', 'Application Support', String(port) === '4917' ? '想到' : '想到-' + port);
/** 紧急旁路：环境变量，或 Application Support 里放一个叫「旁路闸门」的空文件（JOSHUA 没法给图形程序设环境变量）。返回开的原因，空 = 没开 */
export const bypass = (support: string, env: NodeJS.ProcessEnv = process.env): string => env.XIANGDAO_NO_GATE === '1' ? '环境变量 XIANGDAO_NO_GATE=1' : fs.existsSync(env.XIANGDAO_GATE_BYPASS_FILE ?? path.join(support, '旁路闸门')) ? '旁路开关文件' : '';
export class GateLog {
  readonly file: string; bad = ''; private recs: Rec[];
  constructor(dir: string) { this.file = path.join(dir, 'gate.json'); const r = readJson<Rec[]>(this.file, []); this.recs = Array.isArray(r.v) ? r.v : []; this.bad = r.bad; }
  get(sum: string): Rec | undefined { return this.recs.findLast(r => r.sum === sum); }
  lastOk(): Rec | undefined { return this.recs.findLast(r => r.state === 'ok'); }
  put(r: Rec): void { this.recs = [...this.recs.filter(x => x.sum !== r.sum), r].slice(-30); writeAtomic(this.file, this.recs); }
  /** 没换上的版本（新的在前）：/health 与界面用 */
  blocked(n = 5): Rec[] { return this.recs.filter(r => r.state !== 'ok').slice(-n).reverse(); }
}
// ---------- 重活的锁（和工人们同一把：mkdir 成功才算拿到，里面写 pid 文件） ----------
const alive = (pid: number): boolean => { try { process.kill(pid, 0); return true; } catch { return false; } };
export async function lock(waitMs = 60e3): Promise<boolean> {
  for (const t0 = Date.now(); ;) {
    const L = LOCK();
    try { fs.mkdirSync(L); fs.writeFileSync(path.join(L, 'pid-gate'), String(process.pid)); return true; } catch { /* 有人拿着 */ }
    try {
      const age = Date.now() - fs.statSync(L).mtimeMs, pids = fs.readdirSync(L).filter(f => f.startsWith('pid')).map(f => Number(fs.readFileSync(path.join(L, f), 'utf8').trim()));
      if (age > 30 * 60e3 || (pids.length && pids.every(p => !p || !alive(p)))) fs.rmSync(L, { recursive: true, force: true });
    } catch { /* 刚好被别人放掉 */ }
    if (Date.now() - t0 > waitMs) return false; await w(Math.min(5000, waitMs / 4 + 50));
  }
}
export const unlock = (): void => { try { if (fs.existsSync(path.join(LOCK(), 'pid-gate'))) fs.rmSync(LOCK(), { recursive: true, force: true }); } catch { /* 算了 */ } };
export const pressure = (): number => { const r = spawnSync('sysctl', ['-n', 'kern.memorystatus_vm_pressure_level'], { encoding: 'utf8' }); return Number(r.stdout.trim()) || 1; };
export const load1 = (): number => os.loadavg()[0] ?? 0;
// ---------- 快照：只带代码，不带 app/data（真库和私人数据不许进临时目录） ----------
export function snapshot(code: string): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'xd-gate-')); fs.chmodSync(root, 0o700); const app = path.join(root, 'app'); fs.mkdirSync(app, { mode: 0o700 });
  const copy = (from: string, to: string): void => { fs.mkdirSync(to, { recursive: true }); for (const e of fs.readdirSync(from, { withFileTypes: true })) { if (e.isDirectory()) { if (e.name !== 'web') continue; copy(path.join(from, e.name), path.join(to, e.name)); } else fs.copyFileSync(path.join(from, e.name), path.join(to, e.name)); } };
  for (const e of fs.readdirSync(code, { withFileTypes: true })) { if (e.isFile() && /\.(ts|json)$/.test(e.name)) fs.copyFileSync(path.join(code, e.name), path.join(app, e.name)); else if (e.isDirectory() && e.name === 'web') copy(path.join(code, 'web'), path.join(app, 'web')); }
  return root;
}
/** 整套 = test.ts 入口 + 所有没被 test.ts 引用的 test-*.ts（新加的测试文件自动算进去；没有 run 入口的直接判不过，不悄悄跳过） */
export const RUNNER = `import fs from 'node:fs'; import path from 'node:path';
const dir = import.meta.dirname, main = fs.readFileSync(path.join(dir, 'test.ts'), 'utf8');
await import('./test.ts');
for (const f of fs.readdirSync(dir).filter(f => /^test-.+\\.ts$/.test(f) && f !== 'test-all.ts').sort()) {
  if (main.includes("'./" + f + "'")) continue;
  const m = await import('./' + f); if (typeof m.run !== 'function') throw new Error('测试文件 ' + f + ' 没有 run 入口，没法算进整套');
  await m.run(); console.log('通过（自动加入的测试文件）：' + f);
}
console.log('整套测试全部通过');
`;
export type Suite = { code: number | null; out: string; timedOut: boolean; err: string };
export function runSuite(root: string, env: NodeJS.ProcessEnv, timeoutMs = ROUND): Promise<Suite> {
  fs.writeFileSync(path.join(root, 'app', 'test-all.ts'), RUNNER);
  return new Promise(ok => {
    let out = '', timedOut = false, settled = false; const p = spawn('nice', ['-n', '10', process.execPath, 'app/test-all.ts'], { cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'] });
    const add = (d: Buffer): void => { out = (out + d.toString()).slice(-40000); };
    p.stdout.on('data', add); p.stderr.on('data', add);
    const t = setTimeout(() => { timedOut = true; p.kill('SIGKILL'); }, timeoutMs), done = (code: number | null, err = ''): void => { if (settled) return; settled = true; clearTimeout(t); ok({ code, out, timedOut, err }); };
    p.on('error', e => done(null, String(e))); p.on('close', c => done(c));
  });
}
/** 从测试输出里找「第一条没过的」：最后一行「通过：…」之后的报错 */
export function failedTest(out: string): { test: string; why: string } {
  const lines = out.split('\n'), last = lines.findLastIndex(l => /^通过/.test(l)), err = lines.slice(last + 1).find(l => /Error|error|失败|没起来|断言/.test(l)) ?? lines.at(-2) ?? '';
  return { test: last >= 0 ? '「' + (lines[last] ?? '').slice(0, 60) + '」之后的那一项' : '第一项', why: err.trim().slice(0, 200) };
}
const env4 = (tmp: string, extra: Record<string, string>): NodeJS.ProcessEnv => {
  const e: NodeJS.ProcessEnv = {}; for (const [k, v] of Object.entries(process.env)) if (!k.startsWith('XIANGDAO_') && k !== 'PORT' && !k.startsWith('CLAUDE') && !k.startsWith('ANTHROPIC')) e[k] = v;
  return { ...e, XIANGDAO_GATE_RUN: '1', XIANGDAO_DB: path.join(tmp, 'gate.db'), XIANGDAO_APPS: path.join(tmp, 'apps'), XIANGDAO_PROJECT: path.join(tmp, 'apps'), XIANGDAO_BACKUP_DIR: path.join(tmp, 'bk'), XIANGDAO_DOWNLOADS: path.join(tmp, 'dl'), XIANGDAO_LOCK: path.join(tmp, 'lock'), XIANGDAO_SUPPORT_DIR: path.join(tmp, 'support'), ...extra };
};
export type GateCtx = { code: string; sum: string; dbFile: string; db: DatabaseSync; backupDir: string; gitDir: string; same: () => boolean; log: GateLog; say: (s: string) => void };
/** 闸门主流程：返回这一版的记录（ok = 可以换）。出错一律不放行 */
export async function gate(c: GateCtx): Promise<Rec> {
  const old = c.log.get(c.sum), rec: Rec = { sum: c.sum, state: 'unfinished', why: '', test: '', at: Date.now(), tries: (old?.state === 'unfinished' ? old.tries : 0) + 1, backup: '', warn: [] };
  const done = (s: State, why: string): Rec => { rec.state = s; rec.why = why; rec.at = Date.now(); try { c.log.put(rec); } catch (e) { c.say('闸门记录写不进去：' + (e as Error).message); } return rec; };
  let tmp = '', locked = false;
  try {
    if (!process.env.XIANGDAO_GATE_NO_PRESSURE && pressure() !== 1) return done('unfinished', '内存压力高，先不跑测试');
    if (!(locked = await lock(Number(process.env.XIANGDAO_GATE_LOCK_WAIT_MS) || 60e3))) return done('unfinished', '拿不到重活的锁（别处正在跑测试）');
    tmp = snapshot(c.code); if (!c.same()) return done('unfinished', '测试开始前代码又变了，重来');
    const b = await backupOnce(c.db, c.dbFile, { dir: c.backupDir, prefix: '上线前', keep: 10 }); // 库自上一份校验过的备份后没改动，就直接用那一份
    if (!b.ok || !b.file) return done('unfinished', '真库备份没成功：' + b.why); rec.backup = b.file;
    for (const d of ['apps', 'dl', 'bk']) fs.mkdirSync(path.join(tmp, d), { mode: 0o700 });
    rec.gh = sumOf(GATE_FILES.filter(f => fs.existsSync(path.join(c.code, f))).map(f => [f, fs.readFileSync(path.join(c.code, f))])); const drill = c.log.lastOk()?.gh === rec.gh ? '0' : '1'; // 闸门自己没动过，就不重演假壳
    const env = env4(tmp, { XIANGDAO_TEST_REAL_DB: b.file, XIANGDAO_DRILL: drill, ...(c.gitDir ? { GIT_DIR: c.gitDir } : {}) });
    let r = await runSuite(tmp, env); if (r.code !== 0 && !r.timedOut && !r.err && load1() > 54) r = await runSuite(tmp, env); // 机器忙时误报：原样重跑一次
    rec.warn = r.out.split('\n').filter(l => l.startsWith('警告（计时类')).slice(0, 10);
    if (r.timedOut) return done('unfinished', '整轮测试超时没跑完');
    if (r.err) return done('error', '起不了测试：' + r.err.slice(0, 120));
    if (r.code !== 0) { const f = failedTest(r.out); rec.test = f.test; return done('fail', '测试没过：' + f.test + '：' + f.why); }
    if (!c.same()) return done('unfinished', '测试跑完时代码又变了，重来');
    return done('ok', '');
  } catch (e) { return done('error', '闸门自己出错，不换版：' + String((e as Error).message ?? e).slice(0, 160)); }
  finally { if (locked) unlock(); if (tmp) fs.rmSync(tmp, { recursive: true, force: true }); }
}
// ---------- 启动体检与还原 ----------
export type Insp = { exists: boolean; open: boolean; integrity: boolean; rev: number | null; nodes: number; logs: number };
export function inspect(file: string): Insp {
  const o: Insp = { exists: fs.existsSync(file), open: false, integrity: false, rev: null, nodes: 0, logs: 0 }; if (!o.exists) return o;
  let d: DatabaseSync | undefined;
  try {
    d = new DatabaseSync(file, { readOnly: true }); o.open = true;
    try { o.integrity = (d.prepare('pragma integrity_check').all() as { integrity_check: string }[]).every(x => x.integrity_check === 'ok'); } catch { o.integrity = false; }
    try { const r = d.prepare('select max(rev) m, count(*) c from log').get() as { m: number | null; c: number }; o.rev = Number(r.m ?? 0); o.logs = Number(r.c); o.nodes = Number((d.prepare('select count(*) c from node_base').get() as { c: number }).c); } catch { try { o.nodes = Number((d.prepare('select count(*) c from node').get() as { c: number }).c); o.rev = Number((d.prepare('select max(rev) m from log').get() as { m: number | null }).m ?? 0); } catch { o.rev = null; } }
  } catch { /* 打不开 */ } finally { try { d?.close(); } catch { /* 算了 */ } }
  return o;
}
/** 把现库另存（不删），再把备份放回去 */
export function restoreFrom(backup: string, dbFile: string): string {
  const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 12), aside = `${dbFile}.坏-${stamp}`;
  for (const ext of ['', '-journal', '-wal', '-shm']) if (fs.existsSync(dbFile + ext)) fs.renameSync(dbFile + ext, aside + ext);
  const t = dbFile + '.restoring'; fs.copyFileSync(backup, t); fs.chmodSync(t, 0o600); fs.renameSync(t, dbFile); return aside;
}
/** 被退回的旧版启动时：看新版有没有来得及写东西，能证明没丢才自动还原。返回要告诉人的话与动作 */
export function afterRollback(up: Upgrade, dbFile: string): { act: 'none' | 'restored' | 'kept' | 'choose'; note: string; aside?: string; wrote?: number } {
  const i = inspect(dbFile);
  if (i.rev === null) return { act: 'choose', note: '库打不开或读不出改动记录的最大编号，没法证明新版没写过东西，不自动还原' };
  const broken = !i.integrity || i.nodes < up.nodes || i.logs < up.logs;
  if (i.rev === up.rev && broken && fs.existsSync(up.backup)) return { act: 'restored', note: '新版一启动就坏、一条改动都没写进去，库也坏了：已用上线前备份还原，坏库另存', aside: restoreFrom(up.backup, dbFile), wrote: 0 };
  return { act: 'kept', note: i.rev > up.rev ? `新版没跑起来，已退回旧版代码；这段时间库里新写了 ${i.rev - up.rev} 条改动，所以没有自动还原` : '新版没跑起来，已退回旧版代码；库没有动', wrote: Math.max(0, i.rev - up.rev) };
}
