// 右栏：正在各家 AI（Claude、WorkBuddy…）里聊的线程，这里同步看、直接接着说。
// 看 = 读本机的对话记录，不花积分。说 = Claude 的线程每轮做完会留一个 wake.sh 在等话，话交给它；
// 别家没有钩子，就由软件自己在后台接着跑一轮（ ARCHITECTURE 第 34 节）。
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import type http from 'node:http'; import { randomUUID } from 'node:crypto'; import { execFileSync, spawn } from 'node:child_process';
import type { DatabaseSync } from 'node:sqlite';
import { ABOUT, bare, fromPanel, MARK, plain, type Block } from './watch.ts'; import { desk, fresh, home, mode, resume } from './resume.ts';
import { bounced, env, find as findBin, hostOf, HOSTS, reason, type Ais, type Host } from './ai.ts';

export type Item = { id: string; who: '你' | 'AI' | '做' | '问'; at: string; text: string; pick?: string[]; done?: boolean };
/** ready=等着听话 busy=正在做 away=没在等（窗口没开，或还没接上） */
export type State = 'ready' | 'busy' | 'away';
export type Wait = { id: string; text: string; at: number; sent: number; about: string };
/** 随话一起送的：说的是哪条、图上改了什么。map/was：收回时，改动退回「还没交」 */
export type With = { about: string; map: string; was: number };
type Use = Block & { id?: string; name?: string; tool_use_id?: string; input?: { description?: string; file_path?: string; pattern?: string; query?: string; questions?: { question?: string; options?: { label?: string }[] }[] } };
type Rec = { type?: string; uuid?: string; timestamp?: string; isSidechain?: boolean; isMeta?: boolean; isCompactSummary?: boolean; origin?: { kind?: string };
  message?: { content?: string | Use[]; stop_reason?: string | null }; attachment?: { type?: string; prompt?: string | Block[]; origin?: { kind?: string } } };

const step = (b: Use): string => {
  const i = b.input ?? {}, f = path.basename(i.file_path ?? ''), n = b.name ?? '';
  return n === 'Read' ? '看 ' + f : n === 'Edit' || n === 'Write' || n === 'NotebookEdit' ? '改 ' + f : i.description || (i.pattern || i.query ? '找 ' + (i.pattern || i.query) : n === 'Bash' ? '跑命令' : '用 ' + n.replace(/^mcp__(.+)__.+$/, '$1').replaceAll('_', ' '));
};
/** 一行记录 → 几条看得懂的。over：这一行之后轮到谁（true=AI 说完了，false=AI 在做，undefined=不影响） */
export function show(line: string): { items: Item[]; answered: string[]; over?: boolean } {
  const out: { items: Item[]; answered: string[]; over?: boolean } = { items: [], answered: [] };
  let d: Rec; try { d = JSON.parse(line) as Rec; } catch { return out; }
  if (d.isSidechain || !d.uuid) return out;
  const at = d.timestamp ?? '', id = d.uuid, c = d.message?.content, list = Array.isArray(c) ? c : [];
  const said = fromPanel(line, d);
  if (said) { out.items.push({ id, who: '你', at, text: said }); out.over = false; return out; }
  if (d.type === 'attachment') {
    if (d.attachment?.type === 'queued_command' && d.attachment.origin?.kind === 'human') { const t = bare(plain(d.attachment.prompt)); if (t) out.items.push({ id, who: '你', at, text: t }); out.over = false; }
    return out;
  }
  if (d.type === 'user') {
    for (const b of list) if (b.type === 'tool_result' && b.tool_use_id) out.answered.push(b.tool_use_id);
    if (d.isCompactSummary) { out.items.push({ id, who: '做', at, text: '前面的对话压缩过' }); return out; }
    if (d.isMeta) return out;
    const t = d.origin?.kind === 'human' ? bare(plain(c)) : ''; if (t) out.items.push({ id, who: '你', at, text: t });
    out.over = /^\[Request interrupted/.test(typeof c === 'string' ? c : list[0]?.text ?? '');
    return out;
  }
  if (d.type !== 'assistant') return out;
  list.forEach((b, i) => {
    if (b.type === 'text' && b.text?.trim()) out.items.push({ id: id + i, who: 'AI', at, text: b.text.trim() });
    if (b.type !== 'tool_use') return;
    if (b.name === 'AskUserQuestion') for (const [j, q] of (b.input?.questions ?? []).entries()) out.items.push({ id: (b.id ?? id) + '#' + j, who: '问', at, text: q.question ?? '', pick: (q.options ?? []).map(o => o.label ?? '') });
    else out.items.push({ id: b.id ?? id + i, who: '做', at, text: step(b) });
  });
  out.over = d.message?.stop_reason === 'end_turn' || d.message?.stop_reason === 'stop_sequence';
  return out;
}
type Eye = { file: string; host: Host; pos: number; items: Item[]; over: boolean; m: number; more: boolean; state: State };
type Ear = { res: http.ServerResponse; t: NodeJS.Timeout };
const FIRST = 1_500_000, KEEP = 4;
/** 本机还有没有带这个线程号在跑的这家 AI（软件重开后自己记的就没了，要看进程） */
const running = (sid: string, cmd: string): boolean => { try { return execFileSync('/bin/ps', ['-axo', 'command'], { encoding: 'utf8', timeout: 3000 }).split('\n').some(l => l.includes(sid) && new RegExp('(^|/)' + cmd + '\\b').test(l) && /(--resume |--session-id |--session |exec resume )/.test(l) && !l.includes('--desktop')); } catch { return false; } };
const MODES = ['acceptEdits', 'auto', 'bypassPermissions', 'manual', 'dontAsk', 'plan'];

export class Mirror {
  private readonly db: DatabaseSync; private readonly push: (t: string, d: unknown) => void; private readonly dir: string;
  private readonly eyes = new Map<string, Eye>(); private readonly ears = new Map<string, Ear>(); private readonly gone = new Map<string, number>();
  private readonly runs = new Set<string>(); private readonly soon = new Map<string, NodeJS.Timeout>(); private readonly run: typeof resume;
  private readonly files = new Map<string, string>(); private readonly dep: { ais?: Ais; side?: () => string };
  constructor(db: DatabaseSync, push: (t: string, d: unknown) => void, dir = path.join(os.homedir(), '.claude/projects'), run = resume, dep: { ais?: Ais; side?: () => string } = {}) {
    this.db = db; this.push = push; this.dir = dir; this.run = run; this.dep = dep; // dir 是 Claude 记录的根目录（测试时可指到别处）；别家用各自 home 下的目录
    db.exec('create table if not exists mail(id text primary key,sid text,text text,at int,sent int)');
    db.exec('create table if not exists mail_with(id text primary key,about text,map text,was int)'); // 单独一张表：旧版照样能开这个库
    setInterval(() => { for (const sid of this.eyes.keys()) this.look(sid); }, 350).unref();
    // 软件重开前排着没送的话：重开后接着送（不然要等他再说一句才会动）
    for (const r of db.prepare('select distinct sid from mail where sent=0').all() as { sid: string }[]) this.later(r.sid);
  }
  /** 这条线程原来的权限模式，新开对话照着用 */
  modeOf(sid: string): string { const f = this.find(sid); return f ? mode(f) : ''; }
  private find(sid: string): string {
    const { host, sid: bare } = hostOf(sid);
    if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(bare)) return '';
    const got = this.files.get(sid); if (got && fs.existsSync(got)) return got;
    const root = host.id === 'claude' ? this.dir : host.dir; if (!root) return '';
    try {
      if (host.deep) { // 按日期分层的（codex：年/月/日）
        const stack = [root];
        for (let d = stack.pop(); d !== undefined; d = stack.pop()) for (const e of fs.readdirSync(d, { withFileTypes: true })) {
          const p = path.join(d, e.name);
          if (e.isDirectory()) { if (e.name.length <= 4) stack.push(p); continue; }
          if (e.name.endsWith('.jsonl') && e.name.includes(bare)) { this.files.set(sid, p); return p; }
        }
        return '';
      }
      for (const d of fs.readdirSync(root)) { const f = path.join(root, d, bare + '.jsonl'); if (fs.existsSync(f)) { this.files.set(sid, f); return f; } }
    } catch { /* 没有记录 */ }
    return '';
  }
  mail(sid: string): Wait[] { return this.db.prepare("select mail.id,text,at,sent,coalesce(about,'') about from mail left join mail_with on mail_with.id=mail.id where sid=? order by at").all(sid) as unknown as Wait[]; }
  /** 打开一个线程：先给末尾一段，more 时往前多读 */
  open(sid: string, more: boolean): { items: Item[]; state: State; more: boolean; mail: Wait[] } | null {
    const file = this.eyes.get(sid)?.file ?? this.find(sid); if (!file) return this.runs.has(sid) ? { items: [], state: 'busy', more: false, mail: [] } : null; // 刚新开、记录还没写出来
    let size: number; try { size = fs.statSync(file).size; } catch { this.eyes.delete(sid); return null; }
    const old = this.eyes.get(sid);
    if (!old || more) {
      const want = more && old ? FIRST * 8 : FIRST, from = Math.max(0, size - want);
      const e: Eye = { file, host: hostOf(sid).host, pos: from, items: [], over: true, m: 0, more: from > 0 && !more, state: 'away' };
      this.eyes.delete(sid); this.eyes.set(sid, e); this.read(sid, e, from > 0);
      for (const k of this.eyes.keys()) if (this.eyes.size > KEEP) this.eyes.delete(k);
    } else { this.eyes.delete(sid); this.eyes.set(sid, old); this.look(sid); }
    const e = this.eyes.get(sid)!; e.state = this.state(sid, e);
    return { items: e.items, state: e.state, more: e.more, mail: this.mail(sid) };
  }
  private state(sid: string, e: Eye): State { return this.ears.has(sid) ? 'ready' : this.runs.has(sid) ? 'busy' : !e.over && Date.now() - e.m < 15 * 60000 ? 'busy' : 'away'; }
  /** 从上次读到的地方接着读，最后半行留到下次 */
  private read(sid: string, e: Eye, half = false): Item[] {
    const s = fs.statSync(e.file); e.m = s.mtimeMs; if (s.size < e.pos) e.pos = 0; if (s.size === e.pos) return [];
    const buf = Buffer.alloc(s.size - e.pos), h = fs.openSync(e.file, 'r'); try { fs.readSync(h, buf, 0, buf.length, e.pos); } finally { fs.closeSync(h); }
    const end = buf.lastIndexOf(10) + 1, lines = buf.subarray(0, end).toString('utf8').split('\n'); e.pos += end; if (half) lines.shift();
    const fresh = new Map<string, Item>(), have = new Map(e.items.map(x => [x.id, x]));
    for (const l of lines) if (l) {
      const r = e.host.parse ? e.host.parse(l) : show(l); if (r.over !== undefined) e.over = r.over; // 没给 parse 的家（Claude 之外读不懂的）就是空的，不崩
      for (const x of r.items) { if (!have.has(x.id)) e.items.push(x); have.set(x.id, x); fresh.set(x.id, x); }
      for (const a of ('answered' in r ? r.answered : []) as string[]) for (let i = 0, q; (q = have.get(`${a}#${i}`)); i++) { q.done = true; fresh.set(q.id, q); }
      const got = r.items.find(x => x.who === '你'); // 话真的进了线程，才从「等着送」里拿掉
      if (got) for (const w of this.mail(sid)) if (w.sent && w.text === got.text) { this.cut(w.id); break; }
    }
    return [...fresh.values()];
  }
  private look(sid: string): void {
    const e = this.eyes.get(sid); if (!e) return;
    let add: Item[] = []; try { if (fs.statSync(e.file).size !== e.pos) add = this.read(sid, e); } catch { this.eyes.delete(sid); return; }
    const st = this.state(sid, e); if (!add.length && st === e.state) return;
    e.state = st; this.push('thread', { sid, items: add, state: st, mail: this.mail(sid) });
  }
  private tell(sid: string): void { const e = this.eyes.get(sid); if (!e) return; e.state = this.state(sid, e); this.push('thread', { sid, items: [], state: e.state, mail: this.mail(sid) }); }
  /** 他在右栏说了一句。线程正等着就马上送到；正在做就排着，做完送到 */
  say(sid: string, text: string, w?: With): string {
    if (!this.find(sid)) return '找不到这个线程';
    const id = randomUUID(); this.db.prepare('insert into mail values(?,?,?,?,0)').run(id, sid, text, Date.now());
    if (w) this.db.prepare('insert into mail_with values(?,?,?,?)').run(id, w.about, w.map, w.was);
    this.give(sid); this.tell(sid); return '';
  }
  /** 还没送出去的可以收回 */
  drop(id: string): { bad: string; back?: With } {
    const r = this.db.prepare('select sid,sent from mail where id=?').get(id) as { sid: string; sent: number } | undefined;
    if (!r) return { bad: '已经送到了' }; if (r.sent && Date.now() - r.sent < 30000) return { bad: '正在送，收不回了' };
    const back = this.db.prepare('select about,map,was from mail_with where id=?').get(id) as With | undefined;
    this.cut(id); this.tell(r.sid); return { bad: '', ...(back?.map ? { back } : {}) };
  }
  private cut(id: string): void { this.db.prepare('delete from mail where id=?').run(id); this.db.prepare('delete from mail_with where id=?').run(id); }
  private give(sid: string): void {
    const ear = this.ears.get(sid), w = this.mail(sid).find(x => !x.sent); if (!w) return; if (!ear) { this.later(sid); return; } // 一次送一句，剩下的等它这句做完
    this.ears.delete(sid); clearTimeout(ear.t);
    this.db.prepare('update mail set sent=? where id=?').run(Date.now(), w.id);
    ear.res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' }).end(`${MARK}\n${w.text}${w.about ? `\n\n${ABOUT}\n${w.about}` : ''}`);
    setTimeout(() => this.tell(sid), 31000).unref(); // 到时还没进线程，界面改说「可能没送到」
  }
  /** 没有进程在等话：再等几秒（wake.sh 两次等话之间有空隙），仍没人守着、记录也停了，就由软件自己接着跑一轮 */
  private later(sid: string): void {
    if (this.runs.has(sid) || this.soon.has(sid)) return;
    this.soon.set(sid, setTimeout(() => {
      this.soon.delete(sid); const w = this.mail(sid).find(x => !x.sent), file = this.find(sid); if (!w || !file || this.ears.has(sid) || this.runs.has(sid)) return;
      let e = this.eyes.get(sid); if (!e) { this.open(sid, false); e = this.eyes.get(sid); } if (!e) return;
      this.look(sid); const { host } = hostOf(sid);
      const quiet = Date.now() - e.m > 20000 && !running(sid, host.cmd); // 软件重开过时，上一个后台进程可能还在跑
      if (this.state(sid, e) !== 'away' || !quiet) { this.later(sid); return; } // 它正在做：做完 wake.sh 会来拿；万一它半路没了，15 分钟后算没在听
      this.turn(sid, file, host, w);
    }, Number(process.env.XIANGDAO_RESUME_WAIT ?? 6000)));
  }
  /** 后台接着跑一轮：话写进线程，结果照常出现在右栏。跑不成就看该不该换一家 */
  private turn(sid: string, file: string, host: Host, w: Wait): void {
    const text = `${MARK}\n${w.text}${w.about ? `\n\n${ABOUT}\n${w.about}` : ''}`;
    this.runs.add(sid); this.db.prepare('update mail set sent=? where id=?').run(Date.now(), w.id); this.tell(sid);
    const fin = (why: string): void => {
      this.runs.delete(sid); if (!why) why = this.flop(sid);
      if (why) {
        const r = reason(why);
        if (r) this.dep.ais?.mark(host.id, r);
        if (r && this.dep.side?.() === '') return void this.swap(sid, file, host, r, w); // 右栏是「自动」：换能用的那家接着做
        console.error('[右栏] 后台接着跑没成：', sid, why);
        this.push('thread-bad', { sid, bad: `没接着跑成：${host.name}${r ? r + '。' : ''}${why.slice(0, 100)}`.trim() });
      }
      this.look(sid); this.tell(sid); if (!why) this.give(sid); // 还有排着的，接着送下一句
    };
    if (host.id === 'claude') return this.run(file, sid, text, fin);
    const bin = findBin(host.cmd), bare = hostOf(sid).sid;
    if (!bin || !host.resume) return fin(`${host.name} 没装`);
    const cwd = home(file); if (!cwd) return fin('找不到这个线程原来的文件夹');
    const args = host.arg ? [...host.resume(bare, mode(file)), w.text.slice(0, 8000)] : host.resume(bare, mode(file));
    const p = spawn(bin, args, { cwd, env: env(), stdio: ['pipe', 'ignore', 'pipe'] });
    const t = setTimeout(() => p.kill('SIGTERM'), 30 * 60000);
    let err = '';
    p.stdin.on('error', () => undefined).end(host.arg ? '' : text);
    p.stderr.setEncoding('utf8').on('data', (c: string) => { err = (err + c).slice(-400); });
    p.on('error', e => { clearTimeout(t); fin(e.message); });
    p.on('close', code => { clearTimeout(t); fin(code ? err.trim() || `退出码 ${code}` : ''); });
  }
  /** 选中的那家不行，右栏又是「自动」：按顺序换下一家能新开对话的，把前面聊的最近几句带上（JOSHUA 2026-12-21） */
  private async swap(sid: string, file: string, from: Host, why: string, w: Wait, tried: string[] = [from.id]): Promise<void> {
    const list = await this.dep.ais?.look() ?? [];
    const to = list.find(a => !a.why && !tried.includes(a.id) && HOSTS.find(h => h.id === a.id)?.fresh);
    this.look(sid); this.tell(sid);
    if (!to) return this.push('thread-bad', { sid, bad: `${from.name}${why}，也没找到能接手的别家（试过：${tried.map(id => HOSTS.find(h => h.id === id)?.name ?? id).join('、')}）` });
    const seen = (this.eyes.get(sid)?.items ?? []).filter(x => x.who === '你' || x.who === 'AI').slice(-6).map(x => `${x.who}：${x.text.replace(/\s+/g, ' ').slice(0, 200)}`).join('\n');
    const text = `${MARK}\n（这段对话原来在 ${from.name}：${from.name}${why}，换 ${to.name} 接着做。前面聊的最近几句，照着接：\n${seen}）\n\n${w.text}${w.about ? `\n\n${ABOUT}\n${w.about}` : ''}`;
    const day = new Date().toLocaleDateString('zh-CN', { month: '2-digit', day: '2-digit' });
    const nid = this.start(home(file), `接手 ${day}`, 'acceptEdits', text, () => undefined, to.id, (bad: string) => { // 接手的这家也不行：接着换下一家，试过的不再试
      const r = reason(bad); if (r) this.dep.ais?.mark(to.id, r);
      if (r && this.dep.side?.() === '') void this.swap(nid, file, HOSTS.find(h => h.id === to.id)!, r, w, [...tried, to.id]);
    });
    this.push('thread-switch', { sid, to: nid, note: `${from.name}${why}，换 ${to.name} 接着做` });
  }
  /** 跑完了但最后一句是「429 额度用完」这种：算没跑成，返回原因 */
  private flop(key: string): string {
    if (!this.find(key)) return '';
    const items = this.open(key, false)?.items ?? [], last = items.at(-1);
    return last?.who === 'AI' ? bounced(last.text) : '';
  }
  /** 新开一个对话：软件在项目文件夹里开，第一句就是 text。记录一出现就推给右栏。ai=用哪家（不指就是 Claude） */
  start(cwd: string, name: string, how: string, text: string, done: () => void, ai = 'claude', fail?: (why: string) => void): string {
    const host = HOSTS.find(h => h.id === ai) ?? HOSTS[1]!;
    if (!host.fresh) { done(); return ''; } // 这家还不能在这里新开（server 会提前拦，这里兜底）
    const sid = randomUUID(), key = host.id === 'claude' ? sid : host.id + ':' + sid;
    this.runs.add(key);
    const t0 = Date.now(), seen = setInterval(() => { if (this.find(key)) { clearInterval(seen); const r = this.open(key, false); if (r) this.push('thread', { sid: key, items: r.items, state: r.state, mail: r.mail }); done(); } else if (Date.now() - t0 > 120000) clearInterval(seen); }, 500);
    const go = (why: string): void => {
      this.runs.delete(key); clearInterval(seen); const flop = why ? '' : this.flop(key); if (fail && (why || flop)) fail(why || flop); if (why) { console.error('[右栏] 新开对话没成：', why); this.push('thread-bad', { sid: key, bad: '新开对话没成：' + why.slice(0, 120) }); }
      if (this.find(key)) { const r = this.open(key, false); if (r) this.push('thread', { sid: key, items: r.items, state: r.state, mail: r.mail }); if (host.id === 'claude') desk(sid, cwd, w => { if (w) console.error('[右栏] 没放进 Claude 桌面版：', w); }); } done(); // 第一轮做完再放进桌面版，免得两边同时写
    };
    if (host.id === 'claude') { fresh(cwd, sid, name, how, text, go); return key; }
    const bin = findBin(host.cmd); if (!bin) { go(`${host.name} 没装`); return key; }
    const p = spawn(bin, host.fresh(sid, name, MODES.includes(how) ? how : 'acceptEdits'), { cwd: fs.existsSync(cwd) ? cwd : process.env.HOME, env: env(), stdio: ['pipe', 'ignore', 'pipe'] });
    const t = setTimeout(() => p.kill('SIGTERM'), 30 * 60000);
    let err = '';
    p.stdin.on('error', () => undefined).end(text);
    p.stderr.setEncoding('utf8').on('data', (c: string) => { err = (err + c).slice(-400); });
    p.on('error', e => { clearTimeout(t); go(e.message); });
    p.on('close', code => { clearTimeout(t); go(code ? err.trim() || `退出码 ${code}` : ''); });
    return key;
  }
  /** wake.sh 来等话。同一个线程只留最新的一个：他在 Claude 里又说了一轮，旧的就该走 */
  wait(sid: string, who: string, res: http.ServerResponse): void {
    const key = sid + who; if (this.gone.has(key)) { res.writeHead(410).end(); return; }
    const old = this.ears.get(sid) as (Ear & { who?: string }) | undefined;
    if (old) { clearTimeout(old.t); if (old.who !== undefined && old.who !== who) { this.gone.set(sid + old.who, 1); if (this.gone.size > 500) this.gone.delete(this.gone.keys().next().value!); } old.res.writeHead(old.who === who ? 204 : 410).end(); }
    const ear = { res, who, t: setTimeout(() => { if (this.ears.get(sid) === ear) res.writeHead(204).end(); }, 50000) };
    this.ears.set(sid, ear);
    res.on('close', () => { if (this.ears.get(sid) !== ear) return; clearTimeout(ear.t); setTimeout(() => { if (this.ears.get(sid) === ear) { this.ears.delete(sid); this.tell(sid); } }, 1500).unref(); });
    this.give(sid); this.tell(sid);
  }
}
