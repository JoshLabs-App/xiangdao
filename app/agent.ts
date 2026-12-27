// 在「想到」里跟 AI 说话改稿：用他本机装好、登录好的 AI，只放开指定文件。各家怎么启动在 ai.ts。
import { execFile, type ChildProcess } from 'node:child_process';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { randomUUID } from 'node:crypto';
import { saveWhy, type Store } from './store.ts'; import { Ais, type Answer, type Seen } from './ai.ts';
import { findMap, outline } from './lines.ts'; import { lines as planned, moves } from './plan.ts'; import { alive, kids, under, ROOT, type Node } from './core.ts';

export type Desk = { map: string; name: string; cwd: string; read: string; edit: Record<string, string>; check: string[]; model: string; about: string; plan?: string; only?: string[]; top?: string };
export type Change = { file: string; was: string; now: string };
export type Msg = { id: string; node: string; who: '你' | 'AI'; at: string; text: string; run: string; changes: Change[]; check: string; state: '' | 'done' | 'undone' | 'failed'; ai: string };
type Row = Record<string, string | null>;

/** 按句比对，只列变了的句子 */
export function compare(a: string, b: string): { was: string; now: string }[] {
  const cut = (s: string): string[] => (s.replaceAll('\\n', '\\n\n').match(/[^。？！\n]*(?:[。？！]+[」』》”）*]*|\n|$)/g) ?? []).filter(x => x.trim()), A = cut(a), B = cut(b);
  let s = 0; while (s < A.length && s < B.length && A[s] === B[s]) s++;
  let ea = A.length, eb = B.length; while (ea > s && eb > s && A[ea - 1] === B[eb - 1]) { ea--; eb--; }
  const X = A.slice(s, ea), Y = B.slice(s, eb), out: { was: string; now: string }[] = [];
  if (X.length * Y.length > 4e6) return [{ was: X.join(''), now: Y.join('') }];
  const w = Y.length + 1, L = new Uint16Array((X.length + 1) * w);
  for (let i = X.length - 1; i >= 0; i--) for (let j = Y.length - 1; j >= 0; j--) L[i * w + j] = X[i] === Y[j] ? (L[(i + 1) * w + j + 1] ?? 0) + 1 : Math.max(L[(i + 1) * w + j] ?? 0, L[i * w + j + 1] ?? 0);
  let i = 0, j = 0, cur: { was: string; now: string } | null = null;
  while (i < X.length || j < Y.length) {
    if (i < X.length && j < Y.length && X[i] === Y[j]) { if (cur) out.push(cur); cur = null; i++; j++; continue; }
    cur ??= { was: '', now: '' };
    if (j >= Y.length || (i < X.length && (L[(i + 1) * w + j] ?? 0) >= (L[i * w + j + 1] ?? 0))) cur.was += X[i++]; else cur.now += Y[j++];
  }
  if (cur) out.push(cur);
  const tidy = (t: string): string => t.replace(/^\s*[NV]\("|"(?:,\s*"[^"]*")?\)\s*$/gm, '').replace(/\\n/g, '\n').trim();
  return out.map(x => ({ was: tidy(x.was), now: tidy(x.now) })).filter(x => x.was !== x.now);
}

export class Agents {
  private readonly desks: Desk[]; /** 主目录里的每个项目，扫目录时更新 */ projects: Desk[] = []; private readonly store: Store; private readonly base: string; private readonly port: number; private readonly push: (type: string, data: unknown) => void;
  private readonly dir: string; private child: ChildProcess | null = null; private halted = false; private readonly ais: Ais; busy = '';
  constructor(desks: Desk[], store: Store, base: string, port: number, dataDir: string, push: (type: string, data: unknown) => void, ais = new Ais()) {
    this.ais = ais; this.desks = desks; this.store = store; this.base = base; this.port = port; this.push = push; this.dir = path.join(dataDir, 'runs');
    store.db.exec(`create table if not exists chat(id text primary key,node text,who text,at text,text text,run text,changes text,checked text,state text);
      create table if not exists talk(node text primary key,sid text,seen text);
      create table if not exists answered(id text primary key,ai text);
      create table if not exists setting(k text primary key,v text);`);
    // 上次没做完就被关掉的，标成没完成
    store.db.exec("update chat set state='failed',text=case when text='' then '软件中途关了，这次没做完。' else text end where who='AI' and state=''");
  }
  /** 他指定的那家；空 = 自动。pick 是改稿用的，side 是右栏对话用的 */
  get pick(): string { return String((this.store.db.prepare("select v from setting where k='ai'").get() as Row | undefined)?.v ?? ''); }
  set pick(id: string) { this.store.db.prepare("insert or replace into setting values('ai',?)").run(id); }
  get side(): string { return String((this.store.db.prepare("select v from setting where k='sideAi'").get() as Row | undefined)?.v ?? ''); }
  set side(id: string) { this.store.db.prepare("insert or replace into setting values('sideAi',?)").run(id); }
  async choices(): Promise<{ pick: string; now: string; side: string; sideNow: string; list: Seen[] }> {
    const list = await this.ais.look(), pick = list.some(a => a.id === this.pick) ? this.pick : '', side = list.some(a => a.id === this.side) ? this.side : '';
    return { pick, now: pick || (list.find(a => !a.why)?.id ?? ''), side, sideNow: side || (list.find(a => !a.why)?.id ?? ''), list };
  }
  private topOf(d: Desk): Node | undefined { if (!d.top) return findMap(this.store.tree, d.map); return alive(this.store.tree, d.top) ? this.store.tree.get(d.top) : undefined; }
  maps(): string[] { return [...this.desks, ...this.projects].flatMap(d => this.topOf(d)?.id ?? []); }
  /** 开了计划的图：图 → 交接文档；空 = 只留在图上。whole=他的摆法也写进文档，只有专门接上的图才这样 */
  plans(): { top: Node; file: string; whole: boolean }[] { return [...this.desks, ...this.projects].flatMap(d => { const top = d.plan === undefined ? undefined : this.topOf(d); return top ? [{ top, file: d.plan ? path.resolve(this.base, d.plan) : '', whole: !d.top }] : []; }); }
  private desk(node: string): { d: Desk; top: Node } | null {
    for (const d of [...this.desks, ...this.projects]) { const top = this.topOf(d); if (top && under(this.store.tree, node, top.id)) return { d, top }; }
    return null;
  }
  /** 这张图自己的文件夹 */
  home(map: string): string { const d = [...this.desks, ...this.projects].find(x => this.topOf(x)?.id === map); return d ? path.resolve(this.base, d.cwd) : ''; }
  history(node: string): Msg[] {
    const saved = (this.store.db.prepare('select chat.*,answered.ai from chat left join answered on answered.id=chat.id where node=? order by at,who desc').all(node) as Row[]).map(r => ({ id: String(r.id), node: String(r.node), who: r.who as Msg['who'], at: String(r.at), text: String(r.text), run: String(r.run), changes: JSON.parse(r.changes || '[]') as Change[], check: String(r.checked ?? ''), state: r.state as Msg['state'], ai: r.ai ?? '' }));
    const ids = new Set(saved.map(m => m.id)); return [...saved, ...[...this.pending.values()].filter(m => m.node === node && !ids.has(m.id))];
  }
  /** 一条消息的两张表在一个事务里写：要么都进要么都不进 */
  private put(m: Msg): void {
    const db = this.store.db; db.exec('begin immediate');
    try {
      db.prepare('insert or replace into chat values(?,?,?,?,?,?,?,?,?)').run(m.id, m.node, m.who, m.at, m.text, m.run, JSON.stringify(m.changes), m.check, m.state);
      if (m.ai) db.prepare('insert or replace into answered values(?,?)').run(m.id, m.ai);
      db.exec('commit');
    } catch (e) { try { db.exec('rollback'); } catch { /* 已经回滚了 */ } throw e; }
    this.push('chat', { node: m.node, msg: m });
  }
  /** 没写进库的聊天记录：留在内存里让界面照样看得到，隔一阵补写；写不进去会明说，不静悄悄丢 */
  private readonly pending = new Map<string, Msg>(); private again: NodeJS.Timeout | undefined; private tries = 0;
  /** 写一条聊天记录；失败返回 false 并报出来。设置、AI 对话中途都用它，不让一次写库失败把整轮对话弄丢 */
  record(m: Msg): boolean {
    try { this.put(m); this.pending.delete(m.id); return true; }
    catch (e) {
      this.pending.set(m.id, m); const why = saveWhy(e) || (e instanceof Error ? e.message : '写不进去');
      this.push('chat', { node: m.node, msg: m }); this.push('docs', { said: [`聊天记录没存上：${why}。这条先留在这个窗口里，库好了会自动补存`] });
      clearTimeout(this.again); if (this.tries < 6) this.again = setTimeout(() => { this.tries++; this.retry(); }, 20000); return false;
    }
  }
  /** 补写之前没存上的 */
  retry(): void {
    for (const m of [...this.pending.values()]) { try { this.put(m); this.pending.delete(m.id); } catch { /* 下次再试 */ } }
    if (this.pending.size) { if (this.tries < 6) this.again = setTimeout(() => { this.tries++; this.retry(); }, 20000); } else this.tries = 0;
  }
  /** 这一条在图上的位置和下面的内容，够 AI 明白在谈哪一条 */
  place(id: string): string {
    const t = this.store.tree, k = kids(t), up: string[] = [], mark = { '': '', ok: '（已定）', q: '（没想清楚）', why: '（依据）', no: '（放弃）' };
    for (let n = t.get(id); n && n.id !== ROOT; n = n.p === null ? undefined : t.get(n.p)) up.unshift(n.t + mark[n.s]);
    const walk = (p: string, d: number): string[] => d > 2 ? [] : (k.get(p) ?? []).flatMap(n => ['  '.repeat(d) + '- ' + n.t + mark[n.s], ...walk(n.id, d + 1)]), q = t.get(id)?.q;
    return [`我选中的是：${up.join(' › ')}`, ...(q ? [`它的原话：${q.slice(0, 400)}`] : []), ...(k.get(id)?.length ? ['它下面有：', ...walk(id, 0).slice(0, 60)] : [])].join('\n');
  }
  send(node: string, text: string): string {
    const at = this.desk(node);
    if (!at) return '这一枝还没接上 AI';
    if (this.busy) return this.busy === node ? '上一句还没做完' : '另一条正在改，做完再说';
    const now = new Date().toISOString(), you: Msg = { id: randomUUID(), node, who: '你', at: now, text, run: '', changes: [], check: '', state: 'done', ai: '' };
    try { this.put(you); this.store.addTurns([{ id: you.id, sid: 'map', who: '你', at: now, text }], 'map:' + node, 0); }
    catch (e) { try { this.store.db.prepare('delete from chat where id=?').run(you.id); } catch { /* 库本来就写不进去 */ } return '没保存上：' + (saveWhy(e) || '写不进去') + '。你说的这句没发出去，请再试一次'; }
    this.busy = node; this.halted = false; this.push('busy', node);
    void this.work(at.d, at.top, node, text, you.id).catch((e: unknown) => console.error(e)).finally(() => { this.busy = ''; this.child = null; this.push('busy', ''); });
    return '';
  }
  stop(): void { this.halted = true; this.child?.kill('SIGTERM'); }
  /** 一问一答，不碰任何文件：点哪条改哪条、AI 生成和建议都用。一家不行换下一家；可取消 */
  async quick(ask: string, system: string, key: string, opts?: { child?: (p: ChildProcess) => void; halted?: () => boolean }): Promise<{ ok: boolean; text: string; err: string; ai: string; noai?: boolean; tried?: string[] }> {
    const list = await this.ais.look(), chosen = list.find(a => a.id === this.pick), queue = chosen ? [chosen] : list.filter(a => !a.why), tried: string[] = [];
    const tmp = fs.realpathSync(os.tmpdir());
    for (const a of queue) {
      if (opts?.halted?.()) break;
      const r = await this.ais.run(a.id, { cwd: tmp, read: tmp, edit: [], base: this.base, system, ask, sid: '', key, mcp: `http://127.0.0.1:${this.port}/mcp`, model: a.id === 'claude' ? 'sonnet' : '', live: () => undefined, doing: () => undefined, child: p => opts?.child?.(p) });
      if (opts?.halted?.()) return { ok: false, text: '', err: '停下了', ai: '', tried };
      if (r.ok) return { ok: true, text: r.text, err: '', ai: a.name };
      tried.push(a.name + (r.why || '没答上'));
    }
    return { ok: false, text: '', err: opts?.halted?.() ? '停下了' : queue.length ? `没改成（${tried.join('、')}）` : '这台电脑上没有能用的 AI', ai: '', noai: !queue.length, tried };
  }
  private files(d: Desk): Map<string, string> { return new Map(Object.keys(d.edit).map(f => [f, fs.readFileSync(path.resolve(this.base, d.cwd, f), 'utf8')])); }
  private async work(d: Desk, top: Node, node: string, text: string, turn: string): Promise<void> {
    const ai: Msg = { id: randomUUID(), node, who: 'AI', at: new Date(Date.now() + 1).toISOString(), text: '', run: randomUUID(), changes: [], check: '', state: '', ai: '' };
    this.record(ai);
    const was = this.files(d), keep = path.join(this.dir, ai.run);
    fs.mkdirSync(keep, { recursive: true }); for (const [f, s] of was) fs.writeFileSync(path.join(keep, f + '.was'), s);
    const place = this.place(node), old = this.store.db.prepare('select sid,seen from talk where node=?').get(node) as Row | undefined;
    if (d.plan !== undefined) text = `整张图现在是这样：\n${outline(this.store.tree, top.id, 4)}\n\n他最近的摆法：\n${moves(this.store, top.id, this.store.seen(top.id)).map(x => '- ' + x).join('\n') || '（没有新的）'}\n\n他已经点过头的计划：\n${planned(this.store.tree, top.id).join('\n') || '（还没有）'}\n\n他现在说：${text}`;
    const back = old?.seen === '' ? '（你上次的改动我已经撤回，稿子回到改之前；图上记的没撤。）\n' : '', [, had = 'claude', mine = ''] = /^(?:(codex|opencode|codebuddy):)?(.*)$/.exec(old?.sid ?? '') ?? [];
    const touched = (): boolean => [...this.files(d)].some(([f, s]) => s !== was.get(f));
    // 自动：一家没额度、没登录、连不上，就换下一家接着做；他指定了就只用那家
    const list = await this.ais.look(), chosen = list.find(a => a.id === this.pick), able = list.filter(a => !d.only || d.only.includes(a.id)), queue = chosen ? [chosen] : able.filter(a => !a.why), tried: string[] = able.filter(a => a.why).map(a => a.name + a.why);
    let r: Answer = { ok: false, text: '', sid: '', err: list.length ? `现在没有能用的 AI（${tried.join('、')}）` : '这台电脑上没找到 AI。装好并登录 WorkBuddy、Claude、Codex 或 OpenCode 中的一个，会自动接上' }, by = '';
    for (const a of queue) {
      by = a.id; ai.ai = a.name; const same = had === a.id && !!mine, ask = same && old?.seen === place ? text : `${place}\n\n${back}${same ? '' : this.before(node, turn)}JOSHUA 说：${text}`;
      const x = await this.start(a.id, d, top.t, ai, ask, same ? mine : ''); r = x;
      if (!x.ok && same && /(conversation|session|thread|rollout).{0,60}(not found|no )|no (conversation|session|thread|rollout)/i.test(x.err)) { r = await this.start(a.id, d, top.t, ai, `${place}\n\n${back}${this.before(node, turn)}JOSHUA 说：${text}`, ''); if (r.ok) break; }
      if (x.ok || this.halted || !x.why || touched()) break;
      tried.push(a.name + x.why); r.err = chosen ? `${a.name}${x.why}。可以改成「自动」，由别家接着做` : `现在没有能用的 AI（${tried.join('、')}）`;
      if (!chosen && a !== queue.at(-1)) this.push('doing', { node, what: `${a.name}${x.why}，换一家接着做` });
    }
    if (r.sid) try { this.store.db.prepare('insert or replace into talk values(?,?,?)').run(node, (by === 'claude' ? '' : by + ':') + r.sid, place); } catch (e) { this.push('docs', { said: ['这次对话的接续记录没存上：' + (saveWhy(e) || '写不进去') + '。下一句可能接不上这次的上下文'] }); }
    if (touched()) {
      ai.check = await this.rebuild(d);
      if (ai.check && r.ok && r.sid && !this.halted) { // 检查没过，让它自己改一次
        this.push('doing', { node, what: '检查没过，正在改' });
        const first = r.text;
        r = await this.start(by, d, top.t, ai, `软件重建时报了问题，请改好，不要动别的：\n${ai.check}`, r.sid); ai.check = await this.rebuild(d); if (first) r.text = `${first.trim()}\n\n${r.text.trim()}`;
      }
    }
    const now = this.files(d);
    for (const [f, s] of now) if (s !== was.get(f)) { fs.writeFileSync(path.join(keep, f + '.now'), s); for (const c of compare(was.get(f) ?? '', s)) ai.changes.push({ file: d.edit[f] ?? f, ...c }); }
    ai.text = r.text.trim() || (r.ok ? '做完了。' : this.halted ? '停下了。' : '没做成：' + (r.err || '停掉了')); ai.state = r.ok ? 'done' : 'failed';
    this.record(ai);
    // 纯改字的话没有新结论，不算「没收进图」
    if (![...this.store.tree.values()].some(n => n.src === turn)) this.store.skip([{ turn, why: d.plan !== undefined ? '排计划时说的' : '改稿时说的' }]);
  }
  /** 跑他定好的重建和检查。返回空 = 没问题 */
  private rebuild(d: Desk): Promise<string> {
    const [cmd = 'true', ...args] = d.check;
    return new Promise(ok => execFile(cmd, args, { cwd: path.resolve(this.base, d.cwd), timeout: 60000, env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' } }, (e, out, err) => {
      const bad = /问题：([\s\S]*)/.exec(out)?.[1]?.trim() ?? ''; ok(e ? (err || e.message).trim().slice(-800) : bad === '无' ? '' : bad.slice(0, 800));
    }));
  }
  /** 换了一家 AI：把前面聊过的带给它 */
  private before(node: string, turn: string): string {
    const l = this.history(node).filter(m => m.id !== turn && m.state !== 'failed' && m.text).slice(-6); return l.length ? `我们前面聊过：\n${l.map(m => `${m.who}：${m.text.replace(/\s+/g, ' ').slice(0, 300)}`).join('\n')}\n\n` : '';
  }
  private start(id: string, d: Desk, map: string, ai: Msg, ask: string, sid: string): Promise<Answer & { why: string }> {
    const system = d.plan !== undefined ? `你在「想到」软件里帮 JOSHUA 排「${d.name}」的开发计划。他在图上怎么摆，就是他的思路：排在前面=先做；合并两类=当一件事一起做；新加一类并列出清单=这就是他要做的功能，一条不漏；拆出新分类=分开做、分开验收；放进「过去」「以后」「先不做」或藏起来=现在别动；标「放弃」=不再提。
- 先看懂他新加的清单是要做成什么，回答的第一句就说「你想做的是……」。
- 移动和排序只说明「怎么摆」，不说明「为什么」。他说的话比摆法优先；拿不准又影响次序的，在回答里问一句，不要猜。
- 他要你排计划时，调用 record 一次：第一行「图: ${map}」，后面每行「= 要做的事 | 为什么排这里」，按先后，最多 9 条；他亲手写的那条用他的原标题，直接算数，不要改写；你自己添的会画成虚线等他点头；清单太长就写那一类的名字；现在别动的写「= 先不做 > 那件事 | 为什么」。理由先说依据他哪个摆法或哪句话；没有依据、是你自己的判断，就写「我的判断：」。标题最多 28 字、大白话、单看就懂。
- 已经点过头的、已经做好的不再提。图上标已定的多数已做好，不确定就用 Grep 查项目文档（${d.about || 'HANDOFF.md 和 ARCHITECTURE.md'}），只读需要的部分；文档可能很大，不要整份读。
- 他只是在问，就只回答，不排。你不能改文件，也不能替他点头。他要你动手改东西时，就说这里现在只能问和排计划，问他要不要排进计划。
- 回答用中文、大白话、一到三句，不逐条重复计划。record 返回里的「没收进图」不归你管。` : `你在「想到」软件里跟 JOSHUA 一起改「${d.name}」的文稿。他选中图上的一条，说怎么改，你就改。
- 能改的只有：${Object.entries(d.edit).map(([f, t]) => `${f}（${t}）`).join('、')}。${d.about}
- 先用 Grep 找到相关那几句，只读需要的部分。他只是在问，就只回答，不动手。
- 不编事实、人名、数字、出处；他要的东西没有出处，就照实说。有两种理解又会差很多时，先问一句。
- 配音、画面、成片、发布都不归你做，也不用提。
- 回答用中文、大白话、一到三句：改了哪里、为什么。叫文件的中文名，不报文件名和行号。不贴整段原文，界面会列出前后对照。
- 只有当他这句话定下了新的结论（主线、取舍、要不要讲某件事），才调用 record 一次；改几个字、换个说法都不记，图名固定写「${map}」。
- record 返回里提醒「没收进图」的话不归你管，也不用提。`;
    return this.ais.run(id, { cwd: path.resolve(this.base, d.cwd), read: path.resolve(this.base, d.read), edit: Object.keys(d.edit), base: this.base, system, ask, sid, key: ai.node, mcp: `http://127.0.0.1:${this.port}/mcp`, model: d.model,
      live: text => this.push('live', { node: ai.node, id: ai.id, text }), child: p => { this.child = p; },
      doing: (tool, file) => { const f = d.edit[file] ?? file.replace(/\.\w+$/, ''); this.push('doing', { node: ai.node, what: tool === 'Edit' ? '正在改 ' + (f || '稿子') : tool.toLowerCase() === 'read' && f ? '在看 ' + f : tool.includes('record') ? '记进图里' : '在找相关的句子' }); } });
  }
  /** 撤回这一次改的字。之后又被改过的文件不动，免得盖掉别人的 */
  async undo(id: string): Promise<string> {
    const m = (this.store.db.prepare('select node from chat where id=?').get(id) as Row | undefined), msg = m && this.history(String(m.node)).find(x => x.id === id), at = msg && this.desk(msg.node);
    if (!msg || !at || msg.state === 'undone') return '找不到这一次';
    if (this.busy) return '正在改，做完再撤';
    const keep = path.join(this.dir, msg.run), cwd = path.resolve(this.base, at.d.cwd), list = Object.keys(at.d.edit).filter(f => fs.existsSync(path.join(keep, f + '.now')));
    const moved = list.filter(f => fs.readFileSync(path.join(cwd, f), 'utf8') !== fs.readFileSync(path.join(keep, f + '.now'), 'utf8'));
    if (moved.length) return `${moved.map(f => at.d.edit[f]).join('、')}后来又改过，先撤后面那次`;
    for (const f of list) fs.writeFileSync(path.join(cwd, f), fs.readFileSync(path.join(keep, f + '.was')));
    msg.check = await this.rebuild(at.d); msg.state = 'undone'; this.put(msg);
    // 让 AI 下次知道稿子已经退回
    this.store.db.prepare("update talk set seen='' where node=?").run(msg.node);
    return '';
  }
}
