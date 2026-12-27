// 假壳：照 mac/main.swift 的规则在测试里重演「开服务、75 换新版、15 秒内连挂两次改用上一版好的、画出来 20 秒存成上一版好的」。
// 规则一个字不改，只把时间按比例缩短；真壳的演练另见第 79 节。
import fs from 'node:fs'; import path from 'node:path'; import { spawn, type ChildProcess } from 'node:child_process';
const wait = (ms: number): Promise<void> => new Promise(r => setTimeout(r, ms));
export class Sim {
  server?: ChildProcess; onGood = false; fails = 0; started = 0; quitting = false; log: string[] = []; out = ''; shown = false; keepNo = 0;
  readonly code: string; readonly good: string; readonly port: number; readonly env: Record<string, string>; readonly scale: number;
  constructor(code: string, good: string, port: number, env: Record<string, string>, scale = 0.1) { this.code = code; this.good = good; this.port = port; this.env = env; this.scale = scale; }
  note(s: string): void { this.log.push(s); }
  start(): void {
    if (this.quitting || this.server) return;
    const dir = this.onGood ? this.good : this.code, e = { ...process.env, ...this.env, PORT: String(this.port), XIANGDAO_SHELL: '1', XIANGDAO_CODE: this.code }; delete e.XIANGDAO_GATE_RUN;
    const p = spawn(process.execPath, ['server.ts'], { cwd: dir, env: e, stdio: ['ignore', 'pipe', 'pipe'] }); this.server = p; this.started = Date.now(); this.shown = false;
    const add = (d: Buffer): void => { this.out = (this.out + d.toString()).slice(-30000); }; p.stdout?.on('data', add); p.stderr?.on('data', add);
    p.on('exit', c => { if (this.server === p) this.ended(c ?? 1); });
    this.note('开服务：' + (this.onGood ? '上一版好的' : '最新')); void this.watch(p);
  }
  /** 等服务起来；起来后模拟「网页画出来」：真网页会等 /health 的 gate.settled，不等就不报；20 秒后存成上一版好的 */
  async watch(p: ChildProcess): Promise<void> {
    for (let i = 0; i < 160 && this.server === p; i++) {
      await wait(150); const h = await fetch(`http://127.0.0.1:${this.port}/health`).then(r => r.json() as Promise<{ app: string; gate?: { settled?: boolean } }>, () => null);
      if (h?.app === 'xiangdao' && h.gate?.settled !== false) { this.shown = true; this.fails = 0; this.soonKeep(p); return; }
    }
    if (this.server === p && !this.shown) { this.note('网页没画出来（6 秒狗）'); if (!this.onGood && fs.existsSync(path.join(this.good, 'server.ts'))) { this.onGood = true; p.kill('SIGTERM'); } }
  }
  soonKeep(p: ChildProcess): void {
    const no = ++this.keepNo, since = Date.now();
    if (!this.onGood) setTimeout(() => { if (no === this.keepNo && this.server === p && !this.onGood && !this.touched(since)) this.keep(); }, 20000 * this.scale);
  }
  touched(since: number): boolean { return [...fs.readdirSync(this.code).filter(f => /\.(ts|json)$/.test(f)), 'web/index.html'].some(f => fs.statSync(path.join(this.code, f)).mtimeMs > since); }
  keep(): void {
    const tmp = this.good + '.new'; fs.rmSync(tmp, { recursive: true, force: true }); fs.mkdirSync(tmp, { recursive: true });
    for (const f of fs.readdirSync(this.code)) if (/\.(ts|json)$/.test(f)) fs.copyFileSync(path.join(this.code, f), path.join(tmp, f)); fs.cpSync(path.join(this.code, 'web'), path.join(tmp, 'web'), { recursive: true });
    fs.rmSync(this.good, { recursive: true, force: true }); fs.renameSync(tmp, this.good); this.note('存好这一版');
  }
  ended(status: number): void {
    this.server = undefined; if (this.quitting) return;
    if (status === 75) { this.note('换新版'); this.onGood = false; this.fails = 0; return this.start(); }
    this.note('服务停了，代码 ' + status);
    if (Date.now() - this.started < 15000) this.fails++; else this.fails = 0;
    if (!this.onGood && this.fails >= 2 && fs.existsSync(path.join(this.good, 'server.ts'))) { this.note('新版起不来，退回上一版好的'); this.onGood = true; this.fails = 0; }
    setTimeout(() => this.start(), (0.5 + this.fails * 3) * 1000 * this.scale * 3);
  }
  async stop(): Promise<void> { this.quitting = true; const p = this.server; if (p) { p.kill('SIGTERM'); await wait(300); if (p.exitCode === null) p.kill('SIGKILL'); } }
  async health(): Promise<any> { try { return await (await fetch(`http://127.0.0.1:${this.port}/health`)).json(); } catch { return null; } }
}
export async function run(): Promise<void> { /* 只是演练用的工具文件 */ }
