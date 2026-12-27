// 每天一份库副本，放在工作区之外（~/Backups/xiangdao）。由服务自己做：用 SQLite 备份接口写到临时名，校验通过才改成正式名，凑满 keep 份才删最旧的。
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { backup, DatabaseSync } from 'node:sqlite';
const DAY = 24 * 3600e3, HOUR = 3600e3, GB = 1e9;
const TABLES = ['node_base', 'log', 'rel', 'brace', 'turn']; // 只增不减的表：备份里的条数必须落在备份前后两次读数之间
export const defaultDir = (): string => path.join(os.homedir(), 'Backups', 'xiangdao');
export type Result = { ok: boolean; skipped?: boolean; why: string; file?: string };
export type BackupState = { at: number; ok: boolean; why: string; file: string; count: number; next: number; dir: string; on: boolean };
const pad = (n: number): string => String(n).padStart(2, '0');
const stamp = (d: Date): string => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}`;
const nameRe = (prefix: string): RegExp => new RegExp('^' + prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '-\\d{8}-\\d{4}(-\\d+)?\\.db$');
/** 备份文件夹里这一类的备份，旧的在前（按文件时间；备份文件的时间被设成「开始备份那一刻」） */
export const listBackups = (dir: string, prefix = 'xiangdao'): { name: string; file: string; at: number }[] => {
  let names: string[]; try { names = fs.readdirSync(dir); } catch { return []; }
  return names.filter(n => nameRe(prefix).test(n)).map(n => ({ name: n, file: path.join(dir, n), at: fs.statSync(path.join(dir, n)).mtimeMs })).sort((a, b) => a.at - b.at || (a.name < b.name ? -1 : 1));
};
/** 会同步上网的地方不许放：桌面、文稿、iCloud */
export const synced = (dir: string): string => {
  const h = os.homedir(), d = path.resolve(dir);
  for (const s of ['Desktop', 'Documents', path.join('Library', 'Mobile Documents'), path.join('Library', 'CloudStorage')]) { const p = path.join(h, s); if (d === p || d.startsWith(p + path.sep)) return s; }
  return '';
};
const count = (db: DatabaseSync, t: string): number => { try { return Number((db.prepare(`select count(*) c from ${t}`).get() as { c: number }).c); } catch { return -1; } };
/** 备一份。keep=最多留几份；force=不管库有没有改动都备；free 给测试用（假装剩多少空间） */
export async function backupOnce(db: DatabaseSync, file: string, o: { dir: string; prefix?: string; keep?: number; force?: boolean; minFree?: number; free?: () => number; now?: () => number }): Promise<Result> {
  const prefix = o.prefix ?? 'xiangdao', keep = o.keep ?? 30, now = o.now ?? Date.now, dir = o.dir;
  const bad = synced(dir); if (bad) return { ok: false, why: `备份文件夹在「${bad}」里，会同步上网，不备份` };
  let tmp = '';
  try {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 }); fs.chmodSync(dir, 0o700);
    const free = o.free ? o.free() : (() => { const s = fs.statfsSync(dir); return Number(s.bavail) * Number(s.bsize); })();
    if (free < (o.minFree ?? GB)) return { ok: false, why: `磁盘剩余不足 1 GB（还剩 ${Math.floor(free / 1e6)} MB），没备份` };
    const list = listBackups(dir, prefix), last = list.at(-1), start = now();
    // 加 5 毫秒：开始时刻取整到毫秒，刚写完库的修改时间可能比它「晚」不到 1 毫秒
    if (!o.force && last && fs.statSync(file).mtimeMs <= last.at + 5) return { ok: true, skipped: true, why: '库自上次备份后没有改动，跳过', file: last.file };
    const before = TABLES.map(t => count(db, t));
    tmp = path.join(dir, `.tmp-${process.pid}-${start}.db`); fs.rmSync(tmp, { force: true });
    await backup(db, tmp); fs.chmodSync(tmp, 0o600);
    const after = TABLES.map(t => count(db, t)), chk = new DatabaseSync(tmp, { readOnly: true });
    try {
      const r = (chk.prepare('pragma integrity_check').all() as { integrity_check: string }[]).map(x => x.integrity_check).join(';'); if (r !== 'ok') throw new Error('备份体检没过：' + r.slice(0, 120));
      TABLES.forEach((t, i) => { const n = count(chk, t); if (before[i] !== -1 && (n < before[i]! || n > after[i]!)) throw new Error(`备份里 ${t} 条数对不上（${n}，应在 ${before[i]} 到 ${after[i]}）`); });
    } finally { chk.close(); }
    let name = `${prefix}-${stamp(new Date(start))}.db`, dest = path.join(dir, name);
    for (let i = 2; fs.existsSync(dest); i++) { name = `${prefix}-${stamp(new Date(start))}-${i}.db`; dest = path.join(dir, name); }
    fs.renameSync(tmp, dest); tmp = ''; fs.utimesSync(dest, start / 1000, start / 1000);
    const all = listBackups(dir, prefix); for (const old of all.slice(0, Math.max(0, all.length - keep))) if (old.file !== dest) fs.rmSync(old.file, { force: true }); // 新的校验通过、改名成功之后才删最旧的
    return { ok: true, why: '', file: dest };
  } catch (e) { return { ok: false, why: String((e as Error).message ?? e).slice(0, 200) }; }
  finally { if (tmp) fs.rmSync(tmp, { force: true }); }
}
/** 服务自己的备份计划：启动后看一眼，最近一份超过 24 小时就备，之后每 24 小时一次；失败一小时后再试 */
export class Backups {
  state: BackupState; private timer?: NodeJS.Timeout; private busy = false;
  private db: DatabaseSync; private file: string; readonly dir: string; private on: boolean; private tell: (s: BackupState) => void; private opt: { first?: number; prefix?: string; keep?: number; free?: () => number };
  constructor(db: DatabaseSync, file: string, dir: string, on: boolean, tell: (s: BackupState) => void = () => {}, opt: { first?: number; prefix?: string; keep?: number; free?: () => number } = {}) {
    this.db = db; this.file = file; this.dir = dir; this.on = on; this.tell = tell; this.opt = opt;
    const last = listBackups(dir, opt.prefix).at(-1);
    this.state = { at: last?.at ?? 0, ok: true, why: on ? '' : '这个库不是真库，不自动备份', file: last?.file ?? '', count: listBackups(dir, opt.prefix).length, next: 0, dir, on };
  }
  start(): void { if (this.on) this.plan(this.opt.first ?? 15e3); }
  stop(): void { clearTimeout(this.timer); }
  private plan(ms: number): void { clearTimeout(this.timer); this.state.next = Date.now() + ms; this.timer = setTimeout(() => void this.tick(), ms); this.timer.unref(); }
  /** 现在到点没有：最近一份不到 24 小时就等到满 24 小时 */
  private due(): number { const last = listBackups(this.dir, this.opt.prefix).at(-1); return last ? Math.max(0, last.at + DAY - Date.now()) : 0; }
  async tick(force = false): Promise<Result> {
    if (this.busy) return { ok: false, why: '正在备份' };
    const wait = force ? 0 : this.due(); if (wait > 0) { this.plan(wait + 1000); return { ok: true, skipped: true, why: '还没到时间' }; }
    this.busy = true; let r: Result;
    try { r = await backupOnce(this.db, this.file, { dir: this.dir, prefix: this.opt.prefix, keep: this.opt.keep, force, free: this.opt.free }); } finally { this.busy = false; }
    const was = this.state.ok; this.state.ok = r.ok; this.state.why = r.ok ? '' : r.why;
    if (r.ok && !r.skipped && r.file) this.state.at = listBackups(this.dir, this.opt.prefix).at(-1)?.at ?? Date.now();
    if (r.file) this.state.file = r.file; this.state.count = listBackups(this.dir, this.opt.prefix).length;
    if (!r.ok) console.log('备份失败：' + r.why);
    this.plan(r.ok ? DAY : HOUR); if (r.ok !== was) this.tell(this.state);
    return r;
  }
}
/** 这份库要不要自动备份：只备真库（默认那一份，且由壳开的）；测试库只有同时给了备份文件夹才备 */
export const backupPlan = (dbFile: string, realFiles: string[], env: NodeJS.ProcessEnv): { dir: string; on: boolean } => {
  const real = realFiles.some(f => path.resolve(f) === path.resolve(dbFile)), custom = env.XIANGDAO_BACKUP_DIR;
  return { dir: path.resolve(custom || defaultDir()), on: !!custom || (real && env.XIANGDAO_SHELL === '1') };
};
