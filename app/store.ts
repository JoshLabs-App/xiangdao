// 存储：SQLite 一个文件。每次改动记一条，节点表是当前结果。
import fs from 'node:fs'; import path from 'node:path'; import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { alive, apply, braceMembers, emptyTree, heir, kids, ROOT, type Brace, type Node, type Op, type Patch, type Rel, type RelKind, type Tree } from './core.ts';
import type { Turn } from './lines.ts';
type Row = Record<string, string | number | null>;
/** 自由布局里摆在哪：[上级, 离上级多远 x, y, 原来那一格多高] */
export type Spot = [string, number, number, number];
export type HistBatch = { batch: string; rev: number; at: string; by: string; undone: boolean; redoable: boolean; add: number; edit: number; move: number; del: number; meta: number; rel: number; ai: string; q: string; ids: string[]; total: number; big: boolean; d: Record<string, number> };
const TASK_FIELDS = ['due', 'prog', 'pri'];
const HIST_ROWS = 400; // 历史里每一批最多读这么多条记录来数种类
const SYS = /^(undo|redo|undone)-/; // 撤销、重做自己写的记录，不当作一批列出来
export type Pending = { id: string; text: string; at: string };
const NOD = /^(照我在图上改的做|可以的?|好的?|继续|是的?|对的?|行|嗯|ok|yes|同意)[\s。，,！!]*$/i;
/** 库版本 1：备注 / 链接 / 颜色标签 / 关联线（2026-12-22）；版本 2：任务标记（截止、进度、优先级）/ 概要 / 存档点 / 历史记哪家 AI（2026-12-23） */
const SCHEMA_VERSION = 2;
export type Snap = { id: string; ts: string; name: string; log: number };
export type BraceView = { id: string; parent: string; a: string; b: string; text: string; ids: string[] };
/** 软件里 AI 的显示名 / 外部 AI 的客户端名 → 固定短名（claude、codex、workbuddy、opencode…），认不出就留小写原名，没有就空 */
export const aiId = (name: unknown): string => {
  const s = String(name ?? '').toLowerCase().replace(/[\s_-]+/g, '');
  if (!s) return '';
  for (const k of ['claude', 'codex', 'workbuddy', 'opencode']) if (s.includes(k)) return k;
  if (s.includes('codebuddy')) return 'workbuddy';
  return s.replace(/[^a-z0-9\u4e00-\u9fa5]/g, '').slice(0, 24);
};
/** 写库抛的错说成人话：库被占着、只读、磁盘满… 不是库的错（别的异常）返回空串 */
export const saveWhy = (e: unknown): string => {
  const x = e as { code?: string; errcode?: number; message?: string }; if (x?.code !== 'ERR_SQLITE_ERROR') return '';
  const c = (x.errcode ?? 0) & 0xff;
  return c === 5 || c === 6 ? '数据库正被别的程序占着' : c === 8 ? '数据库文件是只读的' : c === 13 ? '磁盘满了' : c === 10 ? '磁盘读写出错' : c === 11 || c === 26 ? '数据库文件坏了' : c === 14 ? '打不开数据库文件' : '数据库写不进去：' + String(x.message ?? '').slice(0, 80);
};
/** 中文按两字一组切词，单字也留着，方便一个字也能搜 */
const bigrams = (s: string): string => {
  const clean = s.replace(/[^\p{L}\p{N}]+/gu, ' ').trim(); if (!clean) return '';
  const out: string[] = [];
  for (const part of clean.split(' ')) for (let i = 0; i < part.length; i++) { out.push(part[i] ?? ''); if (i + 1 < part.length) out.push(part.slice(i, i + 2)); }
  return [...new Set(out)].join(' ');
};
const backupFile = (file: string, what = '加备注关联标签前'): string => {
  const d = new Date(), p = (n: number): string => String(n).padStart(2, '0');
  const base = `${what}-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`;
  let f = path.join(path.dirname(file), base + '.db');
  for (let i = 2; fs.existsSync(f); i++) f = path.join(path.dirname(file), `${base}-${i}.db`);
  return f;
};

export class Store {
  readonly db: DatabaseSync;
  tree: Tree = emptyTree();
  rels: Map<string, Rel> = new Map();
  braces: Map<string, Brace> = new Map();
  rev = 0;
  constructor(file: string, busyMs = Number(process.env.XIANGDAO_BUSY_MS) || 5000) {
    this.db = new DatabaseSync(file);
    this.db.exec(`pragma busy_timeout = ${Math.max(0, Math.floor(busyMs))}`); // 别的程序占着写锁时最多等这么久，等不到就报错，不一直卡着（不改日志模式）
    this.db.exec(`create table if not exists node(id text primary key,p text,o real,t text,s text,q text,who text,src text,pend int,gone int);
      create table if not exists log(rev integer primary key,at text,by text,batch text,op text,back text,undone int default 0);
      create table if not exists turn(id text primary key,sid text,who text,at text,text text);
      create table if not exists skip(turn text primary key,why text);
      create table if not exists tail(file text primary key,pos int);
      create table if not exists doc(id text primary key,f text);
      create table if not exists dir(key text primary key,path text,ino text);
      create table if not exists link(id text primary key,path text,o real);
      create table if not exists flag(k text primary key);
      create table if not exists seen(map text primary key,rev int);
      create table if not exists heir(id text primary key,into_id text);
      create table if not exists spot(id text primary key,p text,x real,y real,h real);
      create table if not exists wide(id text primary key,w real);
      create table if not exists cut(id text primary key,file text,at int,text text);
      create table if not exists alias(id text primary key,old text);`);
    this.migrate(file);
    const heirs = new Map((this.db.prepare('select id,into_id from heir').all() as Row[]).map(r => [String(r.id), String(r.into_id)]));
    for (const r of this.db.prepare('select * from node_base').all() as Row[])
      this.tree.set(String(r.id), { id: String(r.id), p: r.p === null ? null : String(r.p), o: Number(r.o), t: String(r.t), s: String(r.s) as Node['s'], q: String(r.q), who: String(r.who), src: String(r.src), pend: !!r.pend, gone: !!r.gone, to: heirs.get(String(r.id)) ?? '', ...(r.note ? { note: String(r.note) } : {}), ...(r.url ? { url: String(r.url) } : {}), ...(r.tag ? { tag: Number(r.tag) } : {}) }); // 没备注、链接、标签的条目不带这三个字段：十万条的图 /all 少传两成、不用逐条复制，用到处都按 ?? '' 与真假读
    for (const r of this.db.prepare('select id,due,prog,pri from node_task').all() as Row[]) {
      const n = this.tree.get(String(r.id)); if (!n) continue;
      if (r.due) n.due = String(r.due); if (r.prog !== null && r.prog !== undefined) n.prog = Number(r.prog); if (r.pri) n.pri = Number(r.pri);
    }
    for (const r of this.db.prepare('select * from brace').all() as Row[])
      this.braces.set(String(r.id), { id: String(r.id), parent: String(r.parent), a: String(r.a), b: String(r.b), text: String(r.text ?? ''), gone: !!r.gone });
    for (const r of this.db.prepare('select * from rel').all() as Row[])
      this.rels.set(String(r.id), { id: String(r.id), a: String(r.a), b: String(r.b), kind: String(r.kind) as RelKind, note: String(r.note ?? ''), gone: !!r.gone });
    this.rev = Number((this.db.prepare('select max(rev) r from log').get() as Row).r ?? 0);
  }
  /** 只在真的要迁移时备份一次（VACUUM INTO，WAL 模式也安全），随后在一个事务里补列、建表和索引；任一步失败整体回滚、原库不动 */
  private migrate(file: string): void {
    const ver = Number((this.db.prepare('pragma user_version').get() as Row | undefined)?.user_version ?? 0);
    const kind = String((this.db.prepare("select type from sqlite_master where name='node'").get() as Row | undefined)?.type ?? '');
    if (ver >= SCHEMA_VERSION && kind === 'view') return;
    const v1 = ver < 1 || kind !== 'view'; // 旧库一次做完两版的迁移，只备份一次：从没迁移过的沿用第一版的备份名
    if (file !== ':memory:') {
      const b = backupFile(file, v1 ? '加备注关联标签前' : '加任务标记概要存档前');
      this.db.exec(`vacuum into '${b.replaceAll("'", "''")}'`);
      if (!fs.existsSync(b) || !fs.statSync(b).size) throw new Error('迁移前备份失败，原库没动');
    }
    this.tx(() => {
      if (v1) this.migrateV1(kind);
      // 版本 2：任务标记放单独一张表（旧版代码按整行 insert or replace 写 node_base，列放在那里会被抹掉），概要、存档点两张新表，log 加一列 ai
      this.db.exec('create table if not exists node_task(id text primary key,due text,prog int,pri int)');
      this.db.exec('create table if not exists brace(id text primary key,parent text,a text,b text,text text,gone int default 0)');
      this.db.exec('create index if not exists brace_parent on brace(parent)');
      this.db.exec('create table if not exists snap(id text primary key,ts text,name text,log_id int,gone int default 0)');
      if (!(this.db.prepare('pragma table_info(log)').all() as Row[]).some(c => c.name === 'ai')) this.db.exec('alter table log add column ai text');
      this.db.exec(`pragma user_version = ${SCHEMA_VERSION}`);
    });
  }
  private migrateV1(kind: string): void {
    {
      if (kind === 'table') {
        // 旧版代码按位置写 insert into node values(10 个值)：把 node 留成 10 列的视图，真表 node_base 才有新列；触发器只更新原来的 10 列，不碰备注/链接/标签
        this.db.exec('alter table node rename to node_base');
        this.db.exec('alter table node_base add column note text');
        this.db.exec('alter table node_base add column url text');
        this.db.exec('alter table node_base add column tag int');
        this.db.exec('create view node as select id,p,o,t,s,q,who,src,pend,gone from node_base');
        this.db.exec(`create trigger node_ins instead of insert on node begin
          insert into node_base(id,p,o,t,s,q,who,src,pend,gone) values(new.id,new.p,new.o,new.t,new.s,new.q,new.who,new.src,new.pend,new.gone)
          on conflict(id) do update set p=excluded.p,o=excluded.o,t=excluded.t,s=excluded.s,q=excluded.q,who=excluded.who,src=excluded.src,pend=excluded.pend,gone=excluded.gone;
        end`);
        this.db.exec(`create trigger node_upd instead of update on node begin
          update node_base set p=new.p,o=new.o,t=new.t,s=new.s,q=new.q,who=new.who,src=new.src,pend=new.pend,gone=new.gone where id=old.id;
        end`);
      }
      this.db.exec('create table if not exists rel(id text primary key,a text,b text,kind text,note text,gone int default 0)');
      this.db.exec('create index if not exists rel_a on rel(a)');
      this.db.exec('create index if not exists rel_b on rel(b)');
      this.db.exec("create virtual table if not exists fts using fts5(id unindexed,field unindexed,body,tokenize='unicode61')");
      this.db.exec('delete from fts');
      const ins = this.db.prepare('insert into fts(id,field,body) values(?,?,?)');
      for (const r of this.db.prepare('select id,t,note from node_base').all() as Row[]) {
        const a = bigrams(String(r.t ?? '')), b = bigrams(String(r.note ?? ''));
        if (a) ins.run(String(r.id), '标题', a);
        if (b) ins.run(String(r.id), '备注', b);
      }
      this.db.exec('pragma user_version = 1');
    }
  }
  private ftsSet(id: string, t: string, note: string): void {
    this.db.prepare('delete from fts where id=?').run(id);
    const ins = this.db.prepare('insert into fts(id,field,body) values(?,?,?)'), a = bigrams(t), b = bigrams(note);
    if (a) ins.run(id, '标题', a);
    if (b) ins.run(id, '备注', b);
  }
  /** 一批里字或备注变过的条，统一重做索引：先一次扫表删掉旧的，再按现在的字写回 */
  private ftsFlush(ids: Set<string>): void {
    if (!ids.size) return;
    if (ids.size < 4) { for (const id of ids) { const n = this.tree.get(id); this.ftsSet(id, n?.t ?? '', n?.note ?? ''); } return; }
    this.db.exec('create temp table if not exists ftsdirty(id text primary key); delete from ftsdirty');
    const add = this.db.prepare('insert or ignore into ftsdirty(id) values(?)'); for (const id of ids) add.run(id);
    this.db.exec('delete from fts where id in (select id from ftsdirty)');
    const ins = this.db.prepare('insert into fts(id,field,body) values(?,?,?)');
    for (const id of ids) { const n = this.tree.get(id); if (!n) continue; const a = bigrams(n.t), b = bigrams(n.note ?? ''); if (a) ins.run(id, '标题', a); if (b) ins.run(id, '备注', b); }
    this.db.exec('delete from ftsdirty');
  }
  /** 全文查找：标题和备注一起进索引，结果标明是哪一栏命中 */
  find(q: string, f?: { has?: readonly string[]; no?: readonly string[] }): { id: string; t: string; field: string; note: string }[] {
    const tokens = bigrams(q.trim()), has = (f?.has ?? []).filter(x => TASK_FIELDS.includes(x)), no = (f?.no ?? []).filter(x => TASK_FIELDS.includes(x));
    const pass = (n: Node): boolean => has.every(x => n[x as 'due'] !== undefined) && no.every(x => n[x as 'due'] === undefined); // 按有无日期、进度、优先级筛
    const out: { id: string; t: string; field: string; note: string }[] = [];
    if (!tokens) {
      if (!has.length && !no.length) return [];
      for (const n of this.tree.values()) { if (out.length >= 100) break; if (n.id !== ROOT && !n.gone && pass(n) && alive(this.tree, n.id)) out.push({ id: n.id, t: n.t, field: '标记', note: n.note ?? '' }); }
      return out;
    }
    const rows = this.db.prepare('select id,field from fts where fts match ? limit ' + (has.length || no.length ? 2000 : 100)).all('"' + tokens + '"') as Row[], seen = new Set<string>();
    for (const r of rows) {
      const id = String(r.id), field = String(r.field), key = id + '|' + field;
      if (seen.has(key)) continue; seen.add(key);
      const n = this.tree.get(id); if (!n || !alive(this.tree, id) || !pass(n)) continue;
      if (out.length < 100) out.push({ id, t: n.t, field, note: n.note ?? '' });
    }
    return out;
  }
  /** 现在能看到的概要，每条带它括着的条目编号（顺序）；括着的全没了、上级没了、被移走的隐藏 */
  bracesOf(): BraceView[] {
    const out: BraceView[] = []; let k: Map<string, Node[]> | undefined;
    for (const b of this.braces.values()) {
      if (b.gone) continue;
      const ids = braceMembers(this.tree, b, k ??= kids(this.tree)).map(n => n.id);
      if (ids.length) out.push({ id: b.id, parent: b.parent, a: b.a, b: b.b, text: b.text, ids });
    }
    return out;
  }
  /** 存档点：给此刻起个名字，记下这一刻最后一条 log 的编号。不是改图，不进 log，也不动改动记录；回到存档点走 undoToRev */
  snapAdd(name: string): Snap {
    const ts = new Date().toISOString(), id = 's' + randomUUID().slice(0, 10), p = (n: number): string => String(n).padStart(2, '0'), d = new Date(ts);
    const nm = name.trim().slice(0, 60) || `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
    this.db.prepare('insert into snap(id,ts,name,log_id,gone) values(?,?,?,?,0)').run(id, ts, nm, this.rev);
    return { id, ts, name: nm, log: this.rev };
  }
  snaps(): Snap[] { return (this.db.prepare('select * from snap where gone=0 order by ts desc, rowid desc').all() as Row[]).map(r => ({ id: String(r.id), ts: String(r.ts), name: String(r.name), log: Number(r.log_id) })); }
  /** 只是删标记（软删除），不动改动记录 */
  snapDel(id: string): boolean { return Number(this.db.prepare('update snap set gone=1 where id=? and gone=0').run(id).changes) > 0; }
  snapUndo(id: string, names?: Map<string, string>): { batches: string[]; ops: Op[]; none: boolean } {
    const r = this.db.prepare('select log_id from snap where id=? and gone=0').get(id) as Row | undefined;
    if (!r) return { batches: [], ops: [], none: true };
    return { ...this.undoToRev(Number(r.log_id), names), none: false };
  }
  /** 去掉被删节点的线、合并后两端指向同一条的线，并把并入的编号换成新家；改名、移动不影响 */
  relsOf(): Rel[] {
    const out: Rel[] = [], seen = new Set<string>();
    for (const r of this.rels.values()) {
      if (r.gone) continue;
      const a = heir(this.tree, r.a), b = heir(this.tree, r.b);
      if (a === b || !alive(this.tree, a) || !alive(this.tree, b)) continue;
      const key = (a < b ? a : b) + '\u0000' + (a < b ? b : a) + '\u0000' + r.kind;
      if (seen.has(key)) continue; seen.add(key);
      out.push({ ...r, a, b });
    }
    return out;
  }
  private depth = 0; private jr: [Map<string, unknown>, string, unknown][] = [];
  /** 一次写库：要么全进要么全不进，而且内存跟着一起。库里 rollback；内存按进来之前记下的原样改回（节点、关联线、概要）、log 编号也退回。
   *  可以嵌套（里面的算外面这一次的一部分，只有最外层真提交）。外面先改了内存再调 save 的路径，由 save 失败时从库里重读那几条改回来 */
  atomic<T>(f: () => T): T {
    if (this.depth) { this.depth++; try { return f(); } finally { this.depth--; } }
    this.db.exec('begin immediate'); this.depth = 1; this.jr = []; const rev0 = this.rev;
    try { const r = f(); this.db.exec('commit'); return r; }
    catch (e) {
      try { this.db.exec('rollback'); } catch { /* 提交失败时库已经自己退回 */ }
      for (const [m, id, was] of this.jr.reverse()) { if (was === undefined) m.delete(id); else m.set(id, was); }
      this.rev = rev0; throw e;
    } finally { this.depth = 0; this.jr = []; }
  }
  private tx<T>(f: () => T): T { return this.atomic(f); }
  /** 要改某一条的内存之前先记下它原来的样子（只在一次写库里才记） */
  private touch(op: Op): void {
    if (!this.depth) return;
    const m = (op.k === 'rel-add' || op.k === 'rel-note' || op.k === 'rel-del' ? this.rels : op.k === 'brace-add' || op.k === 'brace-text' || op.k === 'brace-del' ? this.braces : this.tree) as Map<string, unknown>;
    const id = op.k === 'add' ? op.n.id : op.k === 'rel-add' ? op.r.id : op.k === 'brace-add' ? op.br.id : op.id;
    this.jr.push([m, id, m.get(id)]);
  }
  /** 写进已经生效的改动（节点、备注/链接/标签、关联线都走 log 与 back） */
  save(ops: readonly Op[], backs: readonly Op[], by: string, batch: string, ai = ''): void {
    if (!ops.length) return;
    if (this.depth) return this.saveRun(ops, backs, by, batch, ai);
    try { this.saveRun(ops, backs, by, batch, ai); } catch (e) { this.restore(ops); throw e; } // 调用的人是先改了内存再来存的：存不成就按库里的样子把这几条改回去
  }
  /** 从库里重读这些改动碰过的条目，内存改成和磁盘一样（在库里没有的就从内存里拿掉） */
  private restore(ops: readonly Op[]): void {
    for (const op of ops) {
      const id = op.k === 'add' ? op.n.id : op.k === 'rel-add' ? op.r.id : op.k === 'brace-add' ? op.br.id : op.id;
      try {
        if (op.k === 'rel-add' || op.k === 'rel-note' || op.k === 'rel-del') { const r = this.db.prepare('select * from rel where id=?').get(id) as Row | undefined; if (r) this.rels.set(id, { id, a: String(r.a), b: String(r.b), kind: String(r.kind) as RelKind, note: String(r.note ?? ''), gone: !!r.gone }); else this.rels.delete(id); }
        else if (op.k === 'brace-add' || op.k === 'brace-text' || op.k === 'brace-del') { const r = this.db.prepare('select * from brace where id=?').get(id) as Row | undefined; if (r) this.braces.set(id, { id, parent: String(r.parent), a: String(r.a), b: String(r.b), text: String(r.text ?? ''), gone: !!r.gone }); else this.braces.delete(id); }
        else { const n = this.readNode(id); if (n) this.tree.set(id, n); else this.tree.delete(id); }
      } catch { /* 库读不出来就没法对照，留着 */ }
    }
  }
  private readNode(id: string): Node | undefined {
    const r = this.db.prepare('select * from node_base where id=?').get(id) as Row | undefined; if (!r) return undefined;
    const h = this.db.prepare('select into_id from heir where id=?').get(id) as Row | undefined, k = this.db.prepare('select due,prog,pri from node_task where id=?').get(id) as Row | undefined;
    const n: Node = { id, p: r.p === null ? null : String(r.p), o: Number(r.o), t: String(r.t), s: String(r.s) as Node['s'], q: String(r.q), who: String(r.who), src: String(r.src), pend: !!r.pend, gone: !!r.gone, to: h ? String(h.into_id) : '', ...(r.note ? { note: String(r.note) } : {}), ...(r.url ? { url: String(r.url) } : {}), ...(r.tag ? { tag: Number(r.tag) } : {}) };
    if (k) { if (k.due) n.due = String(k.due); if (k.prog !== null && k.prog !== undefined) n.prog = Number(k.prog); if (k.pri) n.pri = Number(k.pri); }
    return n;
  }
  private saveRun(ops: readonly Op[], backs: readonly Op[], by: string, batch: string, ai = ''): void {
    const put = this.db.prepare('insert or replace into node_base(id,p,o,t,s,q,who,src,pend,gone,note,url,tag) values(?,?,?,?,?,?,?,?,?,?,?,?,?)'), log = this.db.prepare('insert into log(rev,at,by,batch,op,back,ai) values(?,?,?,?,?,?,?)');
    const taskPut = this.db.prepare('insert or replace into node_task(id,due,prog,pri) values(?,?,?,?)'), taskDel = this.db.prepare('delete from node_task where id=?'), bracePut = this.db.prepare('insert or replace into brace(id,parent,a,b,text,gone) values(?,?,?,?,?,?)');
    const aiName = aiId(ai) || null;
    const heir = this.db.prepare('insert or replace into heir values(?,?)'), unheir = this.db.prepare('delete from heir where id=?'); // 单独一张表：旧版软件照样能开这个库
    const relPut = this.db.prepare('insert or replace into rel(id,a,b,kind,note,gone) values(?,?,?,?,?,?)');
    const at = new Date().toISOString(), dirty = new Set<string>(); // 查找索引只在字或备注变了的时候重做；而且一批只扫一遍（按 id 删要整表扫，逐条删十万条图上一条 3 毫秒）
    this.tx(() => { ops.forEach((op, i) => {
      const id = op.k === 'add' ? op.n.id : op.k === 'rel-add' ? op.r.id : op.k === 'brace-add' ? op.br.id : op.id;
      if (op.k === 'brace-add' || op.k === 'brace-text' || op.k === 'brace-del') {
        const r = this.braces.get(id); if (!r) return;
        bracePut.run(r.id, r.parent, r.a, r.b, r.text, +r.gone);
      } else if (op.k === 'rel-add' || op.k === 'rel-note' || op.k === 'rel-del') {
        const r = this.rels.get(id); if (!r) return;
        relPut.run(r.id, r.a, r.b, r.kind, r.note, +r.gone);
      } else {
        const n = this.tree.get(id); if (!n) return;
        put.run(n.id, n.p, n.o, n.t, n.s, n.q, n.who, n.src, +n.pend, +n.gone, n.note ?? '', n.url ?? '', n.tag ?? 0);
        if (op.k === 'add' || op.k === 'note' || (op.k === 'set' && op.f.t !== undefined)) dirty.add(n.id);
        if (op.k === 'due' || op.k === 'prog' || op.k === 'pri' || (op.k === 'add' && (n.due || n.pri || n.prog !== undefined))) {
          if (n.due || n.pri || n.prog !== undefined) taskPut.run(n.id, n.due ?? null, n.prog ?? null, n.pri ?? null); else taskDel.run(n.id);
        }
        if (op.k === 'set' && op.f.gone !== undefined) { if (n.to) heir.run(n.id, n.to); else unheir.run(n.id); }
      }
      log.run(++this.rev, at, by, batch, JSON.stringify(op), JSON.stringify(backs[ops.length - 1 - i]), aiName);
    }); this.ftsFlush(dirty); });
  }
  /** 图上的人工改动：逐条生效，不合规则的退回 */
  edit(ops: readonly Op[], batch: string): { done: Op[]; bad: string[] } { return this.editAs(ops, '你', batch); }
  /** 统一入口：人、软件内 AI、外部 AI（MCP）都带作者标记走同一条 log */
  editAs(ops: readonly Op[], by: string, batch: string, ai = ''): { done: Op[]; bad: string[] } {
    return this.atomic(() => {
      const done: Op[] = [], backs: Op[] = [], bad: string[] = [];
      for (const op of ops) { this.touch(op); const r = apply(this.tree, op, this.rels, this.braces); if (r.ok) { done.push(op); backs.unshift(r.back); } else bad.push(r.why); }
      this.save(done, backs, by, batch, ai);
      return { done, bad };
    });
  }
  /** 文档读出来的结果并进图。只改文档里真的变了的地方；人在图上挪过、改名、藏过、并过、拆过的都不动 */
  sync(want: readonly Node[], at: string): Op[] {
    const had = new Map((this.db.prepare('select id,f from doc').all() as Row[]).map(r => [String(r.id), String(r.f)])), put = this.db.prepare('insert or replace into doc values(?,?)'), del = this.db.prepare('delete from doc where id=?');
    return this.atomic(() => {
    const done: Op[] = [], backs: Op[] = [], save: [string, string][] = [], drop: string[] = [], tree = this.tree;
    const run = (op: Op): boolean => { this.touch(op); const r = apply(tree, op); if (r.ok) { done.push(op); backs.unshift(r.back); } return r.ok; };
    for (const n of want) {
      const f = { p: n.p, o: n.o, t: n.t, s: n.s, q: n.q }, now = JSON.stringify(f), was = had.get(n.id), cur = tree.get(n.id);
      had.delete(n.id);
      if (now === was) continue;
      const p = heir(tree, n.p ?? ROOT);
      if (!alive(tree, p)) { // 要去的那栏被藏起来了：跟着藏，不记账，等那栏放出来再补
        if (cur && was && alive(tree, n.id) && run({ k: 'set', id: n.id, f: { gone: true } })) drop.push(n.id);
        continue;
      }
      if (!cur) { if (run({ k: 'add', n: { ...n, p } })) save.push([n.id, now]); continue; }
      if (!was) { if (run({ k: 'set', id: n.id, f: { ...f, p, gone: false } })) save.push([n.id, now]); continue; }
      const old = JSON.parse(was) as typeof f, d: Patch = {};
      if (old.p !== f.p && cur.p === heir(tree, old.p ?? ROOT)) { d.p = p; d.o = f.o; }
      else if (old.o !== f.o && cur.o === old.o) d.o = f.o;
      if (old.t !== f.t && cur.t === old.t) d.t = f.t;
      if (old.s !== f.s) d.s = f.s;
      if (old.q !== f.q) d.q = f.q;
      if (!Object.keys(d).length || run({ k: 'set', id: n.id, f: d })) save.push([n.id, now]);
    }
    // 文档里没了的就收走；但里面还放着别的东西的分类留着，人自己藏掉的也记着，免得下次又冒出来
    const k = kids(tree), stays = (id: string): boolean => (k.get(id) ?? []).some(c => !had.has(c.id) || stays(c.id));
    for (const id of had.keys()) { const n = tree.get(id); if (!n) drop.push(id); else if (!n.gone && !stays(id) && run({ k: 'set', id, f: { gone: true } })) drop.push(id); }
    this.save(done, backs, '文档', 'doc-' + at);
    this.tx(() => { for (const [id, f] of save) put.run(id, f); for (const id of drop) del.run(id); });
    return done;
    });
  }
  /** 连着的文件夹。第一个编号是空串，沿用原来的条目编号，他摆过的不丢；后连的叫 c2、c3… */
  links(first: string): { id: string; path: string }[] {
    const rows = (this.db.prepare('select id,path from link order by o').all() as Row[]).map(r => ({ id: String(r.id), path: String(r.path) }));
    if (rows.length) return rows;
    const fresh = !this.db.prepare("select 1 from node where id like 'd:%' limit 1").get(), was = this.db.prepare("select 1 from flag where k='新用户'").get();
    if (fresh || was || !first) { if (!was) this.db.prepare("insert or ignore into flag values('新用户')").run(); return []; } // 新用户先给空白图，自己拖文件夹进来
    this.db.prepare('insert into link values(?,?,0)').run('', first); return [{ id: '', path: first }];
  }
  /** 换指向；path 为空就断开 */
  setLink(id: string, to: string): void { if (to) this.db.prepare('update link set path=? where id=?').run(to, id); else this.db.prepare('delete from link where id=?').run(id); }
  addLink(to: string): string {
    const used = new Set((this.db.prepare('select id from link').all() as Row[]).map(r => String(r.id))); let n = 2; while (used.has('c' + n)) n++;
    const id = used.has('') ? 'c' + n : ''; // 第一个连上的用空编号：条目编号和原来一样
    const o = Number((this.db.prepare('select max(o) m from link').get() as Row | undefined)?.m ?? 0) + 1; this.db.prepare('insert into link values(?,?,?)').run(id, to, o); return id;
  }
  /** 每个文件夹一个固定编号：改名、挪地方后还是同一个项目，他在图上摆过的不丢 */
  keys(now: readonly { path: string; ino: string }[]): Map<string, string> {
    const rows = (this.db.prepare('select key,path,ino from dir').all() as Row[]).map(r => ({ key: String(r.key), path: String(r.path), ino: String(r.ino) })), live = new Set(now.map(d => d.path)), used = new Set(rows.map(r => r.key));
    const put = this.db.prepare('insert or replace into dir values(?,?,?)'), out = new Map<string, string>();
    this.tx(() => { for (const d of now) {
      const r = rows.find(r => r.path === d.path) ?? rows.find(r => r.ino === d.ino && !live.has(r.path));
      let key = r?.key ?? d.path; if (!r) for (let i = 2; used.has(key); i++) key = `${d.path}~${i}`;
      used.add(key); out.set(d.path, key); if (r?.path !== d.path || r.ino !== d.ino) put.run(key, d.path, d.ino);
      if (r) { r.path = d.path; r.ino = d.ino; }
    } });
    return out;
  }
  spots(): Record<string, Spot> { return Object.fromEntries((this.db.prepare('select * from spot').all() as Row[]).map(r => [String(r.id), [String(r.p), Number(r.x), Number(r.y), Number(r.h)] as Spot])); }
  /** 记下摆的位置，空的就是还原成自动。只收图上有的、数字正常的 */
  place(set: Record<string, unknown>): Record<string, Spot | null> {
    const put = this.db.prepare('insert or replace into spot values(?,?,?,?,?)'), del = this.db.prepare('delete from spot where id=?'), out: Record<string, Spot | null> = {};
    this.tx(() => { for (const [id, s] of Object.entries(set)) {
      if (s === null) { del.run(id); out[id] = null; continue; }
      if (!this.tree.has(id) || !Array.isArray(s) || typeof s[0] !== 'string' || s.length !== 4 || !s.slice(1).every(v => typeof v === 'number' && Math.abs(v) < 1e6)) continue;
      const ok = s as Spot; put.run(id, ...ok); out[id] = ok;
    } });
    return out;
  }
  /** 图上删掉、文档里也删了的原文，撤销时放回 */
  keepCut(id: string, file: string, at: number, text: string): void { this.db.prepare('insert or replace into cut values(?,?,?,?)').run(id, file, at, text); }
  takeCut(ids: readonly string[]): { id: string; file: string; at: number; text: string }[] {
    const get = this.db.prepare('select * from cut where id=?'), del = this.db.prepare('delete from cut where id=?');
    return ids.flatMap(id => { const r = get.get(id) as Row | undefined; if (!r) return []; del.run(id); return [{ id, file: String(r.file), at: Number(r.at), text: String(r.text) }]; });
  }
  /** 改名写回后，新标题的编号仍指向原来那条：宽度、位置、摆法都不丢 */
  aliases(): Map<string, string> { return new Map((this.db.prepare('select id,old from alias').all() as Row[]).map(r => [String(r.id), String(r.old)])); }
  alias(id: string, old: string): void { if (id !== old) this.db.prepare('insert or replace into alias values(?,?)').run(id, old); }
  widths(): Record<string, number> { return Object.fromEntries((this.db.prepare('select * from wide').all() as Row[]).map(r => [String(r.id), Number(r.w)])); }
  /** 记下亲手拉的宽度，空的就是还原成自动 */
  width(set: Record<string, unknown>): Record<string, number | null> {
    const put = this.db.prepare('insert or replace into wide values(?,?)'), del = this.db.prepare('delete from wide where id=?'), out: Record<string, number | null> = {};
    this.tx(() => { for (const [id, w] of Object.entries(set)) {
      if (w === null) { del.run(id); out[id] = null; } else if (this.tree.has(id) && typeof w === 'number' && w >= 64 && w <= 1200) { put.run(id, w); out[id] = w; }
    } });
    return out;
  }
  /** 他的摆法看到哪一步了；第一次问就从现在算起 */
  seen(map: string): number { this.db.prepare('insert or ignore into seen values(?,?)').run(map, this.rev); return Number((this.db.prepare('select rev from seen where map=?').get(map) as Row).rev); }
  see(map: string, rev: number): void { this.db.prepare('insert or replace into seen values(?,?)').run(map, rev); }
  /** 撤掉 AI 最近一批。之后被人改过的条目照样还原成那批之前的样子 */
  undoAI(batch = ''): Op[] { return this.atomic(() => this.undoAIRun(batch)); }
  private undoAIRun(batch: string): Op[] {
    const b = (batch ? this.db.prepare("select batch from log where by='AI' and undone=0 and batch=? limit 1").get(batch) : this.db.prepare("select batch from log where by='AI' and undone=0 order by rev desc limit 1").get()) as Row | undefined;
    if (!b) return [];
    const rows = this.db.prepare('select back from log where batch=? order by rev desc').all(String(b.batch)) as Row[];
    this.db.prepare('update log set undone=1 where batch=?').run(String(b.batch));
    return this.edit(rows.map(r => JSON.parse(String(r.back)) as Op), 'undo-' + b.batch).done;
  }
  /** 版本历史：最近 n 批（最新在上）。撤销、重做都沿用 log 里的 op / back / undone，不另存一套 */
  history(limit = 200): HistBatch[] {
    // 先按批次聚合挑出最近 limit 批（不再按「最近 8000 条记录」切：一次改两万条的批次会把窗口占满，撤回之后撤回记录又占满，历史就空了），
    // 每批只读最新的 HIST_ROWS 条记录来数种类，总条数 total 是准的；超过的标 big，界面写「一批共 N 条」
    const lst = this.db.prepare("select batch, max(rev) m, min(at) a, count(*) n from log where batch not like 'undo-%' and batch not like 'redo-%' and batch not like 'undone-%' group by batch order by m desc limit ?").all(limit) as Row[];
    const pick = this.db.prepare('select rev,at,by,op,undone,ai from log where batch=? order by rev desc limit ' + HIST_ROWS);
    const out: HistBatch[] = []; let live = 0;
    for (const g of lst) {
      const b = String(g.batch), rows = pick.all(b) as Row[]; if (!rows.length) continue;
      const first = rows[0]!, h: HistBatch = { batch: b, rev: Number(g.m), at: String(g.a), by: String(first.by), undone: !!first.undone, redoable: false, add: 0, edit: 0, move: 0, del: 0, meta: 0, rel: 0, ai: '', q: '', ids: [], total: Number(g.n), big: Number(g.n) > rows.length, d: {} };
      out.push(h); if (!h.undone && !live && h.by !== '文档') live = h.rev; // 文档自己重读产生的批次不算「新改动」
      const d = h.d, bump = (k: string): void => { d[k] = (d[k] ?? 0) + 1; };
      for (const r of rows) {
        if (!h.ai && r.ai) h.ai = String(r.ai);
        let op: Op; try { op = JSON.parse(String(r.op)) as Op; } catch { continue; }
        const id = op.k === 'add' ? op.n.id : op.k === 'rel-add' ? op.r.a : op.k === 'rel-note' || op.k === 'rel-del' ? this.rels.get(op.id)?.a ?? '' : op.k === 'brace-add' ? op.br.a : op.k === 'brace-text' || op.k === 'brace-del' ? this.braces.get(op.id)?.a ?? '' : op.id;
        if (id && h.ids.length < 300 && !h.ids.includes(id)) h.ids.push(id);
        if (op.k === 'add') { h.add++; bump(op.n.pend ? 'addPend' : 'add'); if (!h.q && op.n.q) h.q = op.n.q; }
        else if (op.k === 'set') {
          const f = op.f; if (!h.q && f.q) h.q = f.q;
          if (f.gone === true) { h.del++; bump('del'); } else if (f.p !== undefined || (f.o !== undefined && f.t === undefined && f.s === undefined)) { h.move++; bump('move'); } else { h.edit++; bump(f.t !== undefined ? 'text' : f.s !== undefined ? 'state' : 'edit'); }
        } else if (op.k === 'note' || op.k === 'url' || op.k === 'tag' || op.k === 'due' || op.k === 'prog' || op.k === 'pri' || op.k === 'brace-add' || op.k === 'brace-text' || op.k === 'brace-del') { h.meta++; bump(op.k); } else { h.rel++; bump(op.k); }
      }
    }
    // 撤回之后又有过新改动（哪怕那条新改动后来也被撤了），旧的撤回就不能再重做：撤回记录的位置要晚于所有正常批次
    const top = Number((this.db.prepare("select max(rev) m from log where by<>'文档' and batch not like 'undo-%' and batch not like 'redo-%' and batch not like 'undone-%'").get() as Row).m ?? 0);
    for (const h of out) if (h.undone) { const u = this.db.prepare('select max(rev) m from log where batch=?').get('undo-' + h.batch) as Row; h.redoable = h.rev > live && u.m != null && Number(u.m) > top; }
    return out;
  }
  /** 撤回一批：按先后倒着用 back；这一批标成已撤回，之后还能重做 */
  undoBatch(b: string, names?: Map<string, string>): Op[] { return this.atomic(() => this.undoBatchRun(b, names)); }
  private undoBatchRun(b: string, names?: Map<string, string>): Op[] {
    const rows = this.db.prepare('select back from log where batch=? and undone=0 order by rev desc').all(b) as Row[];
    if (!rows.length) return [];
    const ops = rows.map(r => JSON.parse(String(r.back)) as Op);
    if (names) for (const o of ops) if (o.k === 'set' && o.f.t !== undefined && !names.has(o.id)) names.set(o.id, this.tree.get(o.id)?.t ?? '');
    this.db.prepare('update log set undone=1 where batch=?').run(b);
    return this.edit(ops, 'undo-' + b).done;
  }
  /** 重做一批：用撤回那批记下的 back（就是原改动的再还原） */
  redoBatch(b: string, names?: Map<string, string>): Op[] { return this.atomic(() => this.redoBatchRun(b, names)); }
  private redoBatchRun(b: string, names?: Map<string, string>): Op[] {
    const rows = this.db.prepare('select back from log where batch=? order by rev desc').all('undo-' + b) as Row[];
    if (!rows.length) return [];
    const ops = rows.map(r => JSON.parse(String(r.back)) as Op);
    if (names) for (const o of ops) if (o.k === 'set' && o.f.t !== undefined && !names.has(o.id)) names.set(o.id, this.tree.get(o.id)?.t ?? '');
    this.db.prepare("update log set batch='undone-'||batch where batch=?").run('undo-' + b);
    this.db.prepare('update log set undone=0 where batch=?').run(b);
    return this.editAs(ops, '你', 'redo-' + b).done;
  }
  /** 撤销：撤回最近一批还生效的（不含项目文档自己重读产生的批次，那不是你做的）（和历史浮层、重做同一套 log）；没有可撤的返回空 */
  undoLast(names?: Map<string, string>): { batches: string[]; ops: Op[] } {
    const b = ((this.db.prepare("select batch from log where undone=0 and by<>'文档' and batch not like 'undo-%' and batch not like 'redo-%' and batch not like 'undone-%' group by batch order by max(rev) desc limit 1").get() as Row | undefined)?.batch as string | undefined);
    return b ? { batches: [b], ops: this.undoBatch(b, names) } : { batches: [], ops: [] };
  }
  /** 撤到这一批：其后还生效的批次全部撤回（新的先撤）；返回撤回的批次 */
  undoTo(target: string, names?: Map<string, string>): { batches: string[]; ops: Op[] } {
    const at = this.db.prepare('select max(rev) m from log where batch=?').get(target) as Row;
    if (at.m == null) return { batches: [], ops: [] };
    return this.undoToRev(Number(at.m), names);
  }
  /** 撤到这一刻（log 编号）：之后还生效的批次全部撤回，存档点也走这一条 */
  undoToRev(rev: number, names?: Map<string, string>): { batches: string[]; ops: Op[] } { return this.atomic(() => this.undoToRevRun(rev, names)); }
  private undoToRevRun(rev: number, names?: Map<string, string>): { batches: string[]; ops: Op[] } {
    const list = (this.db.prepare('select batch,max(rev) m from log where rev>? and undone=0 group by batch order by m desc').all(rev) as Row[]).map(r => String(r.batch)).filter(b => !SYS.test(b));
    const ops: Op[] = [];
    for (const b of list) ops.push(...this.undoBatch(b, names));
    return { batches: list, ops };
  }
  /** 重做到这一批（含）：最早撤回的先重做；不给就只重做最早的那一批 */
  redoTo(target = '', names?: Map<string, string>): { batches: string[]; ops: Op[] } { return this.atomic(() => this.redoToRun(target, names)); }
  private redoToRun(target: string, names?: Map<string, string>): { batches: string[]; ops: Op[] } {
    const want = this.history(200).filter(h => h.redoable).sort((a, b) => a.rev - b.rev), upTo = target ? want.findIndex(h => h.batch === target) : 0;
    if (upTo < 0) return { batches: [], ops: [] };
    const list = want.slice(0, upTo + 1).map(h => h.batch), ops: Op[] = [];
    for (const b of list) ops.push(...this.redoBatch(b, names));
    return { batches: list, ops };
  }
  addTurns(list: readonly { id: string; sid: string; who: string; at: string; text: string }[], file: string, pos: number): number {
    const ins = this.db.prepare('insert or ignore into turn values(?,?,?,?,?)');
    return this.tx(() => {
      let n = 0;
      for (const t of list) n += Number(ins.run(t.id, t.sid, t.who, t.at, t.text).changes);
      this.db.prepare('insert or replace into tail values(?,?)').run(file, pos);
      return n;
    });
  }
  pos(file: string): number { return Number((this.db.prepare('select pos from tail where file=?').get(file) as Row | undefined)?.pos ?? 0); }
  turns(): Turn[] { return this.db.prepare('select id,who,text from turn order by at').all() as unknown as Turn[]; }
  skip(list: readonly { turn: string; why: string }[]): void { const i = this.db.prepare('insert or replace into skip values(?,?)'); for (const x of list) i.run(x.turn, x.why); }
  /** 他说过、但既没进图也没登记的 */
  pending(): Pending[] {
    const used = new Set<string>();
    for (const n of this.tree.values()) if (n.src) used.add(n.src);
    return (this.db.prepare("select id,text,at from turn where who='你' and id not in (select turn from skip) order by at").all() as unknown as Pending[]).filter(t => !used.has(t.id) && !NOD.test(t.text.trim()));
  }
}
