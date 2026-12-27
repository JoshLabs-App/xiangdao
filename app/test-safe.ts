// 防丢数据三条的验收（第 78–80 节）：全部用临时库、临时目录、另开端口；不碰 app/data/ 的真库，不往 ~/Backups 写。
import assert from 'node:assert/strict';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import net from 'node:net';
import { spawn, type ChildProcess } from 'node:child_process';
import { backupOnce, Backups, backupPlan, listBackups, synced } from './backup.ts';
import { saveWhy, Store } from './store.ts'; import { Versions } from './version.ts'; import { apply, type Op } from './core.ts'; import { DatabaseSync } from 'node:sqlite';

/** 代码副本：.ts、.json 和 web（agents.json、sources.json 不进 git，工作区里没有就从主文件夹拿）；测试文件默认不带 */
export function copyCode(from: string, to: string, tests = false): string {
  fs.mkdirSync(to, { recursive: true });
  for (const f of fs.readdirSync(from)) if (/\.(ts|json)$/.test(f) && (tests || !/^test/.test(f))) fs.copyFileSync(path.join(from, f), path.join(to, f));
  fs.cpSync(path.join(from, 'web'), path.join(to, 'web'), { recursive: true });
  const main = process.env.XIANGDAO_MAIN_APP ?? '/Users/you/Desktop/APP/商用软件/想到/app';
  for (const f of ['agents.json', 'sources.json']) if (!fs.existsSync(path.join(to, f)) && fs.existsSync(path.join(main, f))) fs.copyFileSync(path.join(main, f), path.join(to, f));
  return to;
}
const here = import.meta.dirname, tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'xiangdao-safe-'));
let copy = ''; const codeDir = (): string => copy ||= copyCode(here, path.join(tmp, 'code')); // 服务从一份副本里起：agents.json、sources.json 不进 git，工作区里没有
const wait = (ms: number): Promise<void> => new Promise(r => setTimeout(r, ms));
const freePort = (): Promise<number> => new Promise((ok, no) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = (s.address() as net.AddressInfo).port; s.close(() => ok(p)); }); s.on('error', no); });
async function start(port: number, env: Record<string, string>): Promise<ChildProcess> {
  const base = { ...process.env }; for (const k of ['XIANGDAO_BACKUP_DIR', 'XIANGDAO_SHELL', 'XIANGDAO_CODE', 'XIANGDAO_BACKUP_FIRST', 'XIANGDAO_BUSY_MS']) delete base[k];
  const p = spawn(process.execPath, [path.join(codeDir(), 'server.ts')], { env: { ...base, PORT: String(port), XIANGDAO_NO_OPEN: '1', XIANGDAO_APPS: path.join(tmp, 'empty-apps'), XIANGDAO_PROJECT: path.join(tmp, 'empty-apps'), ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = ''; p.stdout?.on('data', d => log += d); p.stderr?.on('data', d => log += d);
  for (let i = 0; i < 150; i++) { try { if ((await fetch(`http://127.0.0.1:${port}/health`)).ok) return p; } catch { /* 还没起 */ } await wait(60); }
  p.kill(); throw new Error('服务没起来：' + log.slice(-1200));
}
const get = async (port: number, u: string): Promise<any> => (await fetch(`http://127.0.0.1:${port}${u}`)).json();
const post = async (port: number, u: string, d: unknown): Promise<{ status: number; body: any }> => { const r = await fetch(`http://127.0.0.1:${port}${u}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(d) }); return { status: r.status, body: await r.json().catch(() => ({})) }; };
const mode = (f: string): number => fs.statSync(f).mode & 0o777;
const seed = (name: string, n = 5): Store => { const s = new Store(path.join(tmp, name)); for (let i = 0; i < n; i++) s.edit([{ k: 'add', n: { id: 'n' + i, p: 'root', o: i, t: '条' + i, s: '', q: '', who: '你', src: '', pend: false, gone: false, to: '' } }], 'b' + i); return s; };

export async function run(): Promise<void> {
  // ===== 第一条：每天一份库副本 =====
  { // 备份本身：位置、权限、文件名、校验、跳过没改动的
    const s = seed('b1.db'), dir = path.join(tmp, 'bk1'), file = path.join(tmp, 'b1.db');
    const r1 = await backupOnce(s.db, file, { dir }); assert(r1.ok && !r1.skipped, r1.why);
    const l1 = listBackups(dir); assert.equal(l1.length, 1); assert(/^xiangdao-\d{8}-\d{4}\.db$/.test(l1[0]!.name), '文件名 xiangdao-YYYYMMDD-HHMM.db');
    assert.equal(mode(dir), 0o700, '文件夹 700'); assert.equal(mode(l1[0]!.file), 0o600, '文件 600');
    assert(fs.readdirSync(dir).every(n => !n.startsWith('.tmp')), '临时名不留');
    const r2 = await backupOnce(s.db, file, { dir }); assert(r2.ok && r2.skipped, '库没改动就跳过'); assert.equal(listBackups(dir).length, 1);
    await wait(30); s.edit([{ k: 'add', n: { id: 'z', p: 'root', o: 9, t: '新', s: '', q: '', who: '你', src: '', pend: false, gone: false, to: '' } }], 'bz');
    const r3 = await backupOnce(s.db, file, { dir }); assert(r3.ok && !r3.skipped, '改动之后要备'); assert.equal(listBackups(dir).length, 2);
    const copy = new Store(r3.file!); assert(copy.tree.has('z') && copy.tree.has('n0'), '备份里有全部条目'); copy.db.close();
    assert.equal(synced(path.join(os.homedir(), 'Desktop', 'x')), 'Desktop'); assert.equal(synced(path.join(os.homedir(), 'Library/Mobile Documents/x')), 'Library/Mobile Documents'); assert.equal(synced(path.join(os.homedir(), 'Backups/xiangdao')), '');
    const bad = await backupOnce(s.db, file, { dir: path.join(os.homedir(), 'Documents', 'xd-test-never-created'), force: true }); assert(!bad.ok && /同步/.test(bad.why)); assert(!fs.existsSync(path.join(os.homedir(), 'Documents', 'xd-test-never-created')), '不往会同步的地方建文件夹');
    s.db.close();
  }
  { // 留 30 份：凑满才删最旧的；新的失败时一份旧的都不删；磁盘不足不备
    const s = seed('b2.db'), dir = path.join(tmp, 'bk2'), file = path.join(tmp, 'b2.db'); fs.mkdirSync(dir, { mode: 0o700 });
    for (let i = 0; i < 30; i++) { const f = path.join(dir, `xiangdao-202611${String(i + 1).padStart(2, '0')}-0900.db`); fs.writeFileSync(f, 'old' + i); fs.utimesSync(f, 1e9 + i * 86400, 1e9 + i * 86400); }
    const free = await backupOnce(s.db, file, { dir, force: true, free: () => 5e8 }); assert(!free.ok && /1 GB/.test(free.why), free.why); assert.equal(listBackups(dir).length, 30, '磁盘不足时一份不删');
    const dead = seed('b2x.db'); dead.db.close(); const fail = await backupOnce(dead.db, file, { dir, force: true }); // 取库失败（库句柄已关）：备份不成，旧的一份不动
    assert(!fail.ok, '文件夹写不进去要失败'); assert.equal(listBackups(dir).length, 30, '新的失败时一份旧的都不删'); assert(fs.existsSync(path.join(dir, 'xiangdao-20261101-0900.db')));
    const ok = await backupOnce(s.db, file, { dir, force: true }); assert(ok.ok, ok.why); const l = listBackups(dir); assert.equal(l.length, 30, '凑满 30 份后每多一份删一份最旧的');
    assert(!fs.existsSync(path.join(dir, 'xiangdao-20261101-0900.db')), '最旧的被删'); assert(fs.existsSync(path.join(dir, 'xiangdao-20261102-0900.db')));
    s.db.close();
  }
  { // 只备真库：测试库默认不备，除非同时给了备份文件夹
    const real = ['/x/app/data/xiangdao.db'];
    assert.equal(backupPlan('/x/app/data/xiangdao.db', real, { XIANGDAO_SHELL: '1' }).on, true);
    assert.equal(backupPlan('/x/app/data/xiangdao.db', real, {}).on, false, '没壳开的服务不备');
    assert.equal(backupPlan('/tmp/t.db', real, { XIANGDAO_SHELL: '1' }).on, false, '测试库不备');
    assert.equal(backupPlan('/tmp/t.db', real, { XIANGDAO_BACKUP_DIR: '/tmp/bk' }).on, true);
    assert(backupPlan('/x/app/data/xiangdao.db', real, { XIANGDAO_SHELL: '1' }).dir.endsWith(path.join('Backups', 'xiangdao')));
  }
  { // 服务：启动后备一份、/health 报结果；失败时报原因、不拖垮服务；失败后换好目录一小时后再试（这里用 tick 强制）
    const port = await freePort(), dir = path.join(tmp, 'bk3'), db = path.join(tmp, 'svc.db'); seed('svc.db').db.close();
    const p = await start(port, { XIANGDAO_DB: db, XIANGDAO_BACKUP_DIR: dir, XIANGDAO_BACKUP_FIRST: '100' });
    try {
      let h = await get(port, '/health'); for (let i = 0; i < 60 && !h.backup?.at; i++) { await wait(100); h = await get(port, '/health'); }
      assert(h.backup?.on && h.backup.ok && h.backup.at > 0, '/health 报上次备份的时间和结果：' + JSON.stringify(h.backup)); assert.equal(listBackups(dir).length, 1);
      assert.equal((await get(port, '/backup')).count, 1);
      assert.equal((await post(port, '/backup-open', {})).status, 200, '打开备份文件夹');
    } finally { p.kill(); }
    const port2 = await freePort(), blocked = path.join(tmp, 'bk4'); fs.mkdirSync(blocked, { mode: 0o500 });
    const q = await start(port2, { XIANGDAO_DB: db, XIANGDAO_BACKUP_DIR: path.join(blocked, 'sub'), XIANGDAO_BACKUP_FIRST: '100' });
    try {
      let h = await get(port2, '/health'); for (let i = 0; i < 60 && h.backup?.ok !== false; i++) { await wait(100); h = await get(port2, '/health'); }
      assert.equal(h.backup.ok, false, '备份失败要报出来'); assert(h.backup.why, '带原因'); assert.equal((await get(port2, '/all')).nodes.length > 0, true, '服务照常');
    } finally { q.kill(); fs.chmodSync(blocked, 0o700); }
    const port3 = await freePort(), r = await start(port3, { XIANGDAO_DB: db, XIANGDAO_BACKUP_FIRST: '100', HOME: path.join(tmp, 'fakehome') });
    try { await wait(500); const h = await get(port3, '/health'); assert.equal(h.backup.on, false, '测试库没给备份文件夹就不备'); assert(!fs.existsSync(path.join(tmp, 'fakehome', 'Backups')), '不往 ~/Backups 灌文件'); } finally { r.kill(); }
  }
  { // 到点规则：最近一份不到 24 小时不备；超过 24 小时且库有改动就备
    const s = seed('b5.db'), dir = path.join(tmp, 'bk5'), file = path.join(tmp, 'b5.db');
    const first = await backupOnce(s.db, file, { dir }); assert(first.ok); const bk = new Backups(s.db, file, dir, true, () => {}, { first: 1e9 });
    assert.equal(bk.state.count, 1); const r = await bk.tick(); assert(r.skipped && /还没到/.test(r.why), '不到 24 小时不备'); bk.stop();
    const old = listBackups(dir)[0]!.file, day = Date.now() / 1000 - 25 * 3600; fs.utimesSync(old, day, day); await wait(20); s.edit([{ k: 'set', id: 'n1', f: { t: '改了' } }], 'bx');
    const bk2 = new Backups(s.db, file, dir, true, () => {}, { first: 1e9 }); const r2 = await bk2.tick(); assert(r2.ok && !r2.skipped, '超过 24 小时又有改动要备：' + r2.why); assert.equal(listBackups(dir).length, 2); bk2.stop(); s.db.close();
  }
  // ===== 第三条：写库失败时内存与磁盘必须一致 =====
  const nd = (id: string, t = '条' + id, p = 'root', o = 1): Op => ({ k: 'add', n: { id, p, o, t, s: '', q: '', who: '你', src: '', pend: false, gone: false, to: '' } });
  const verify = (st: Store): string => { // 从库里重读一份和内存对比：差在哪，空串 = 一致
    const f = new Store(st.db.location() as string), a = (t: Map<string, { id: string }>): string => JSON.stringify([...t.values()].sort((x, y) => x.id < y.id ? -1 : 1));
    try { for (const [k, x, y] of [['节点', st.tree, f.tree], ['关联线', st.rels, f.rels], ['概要', st.braces, f.braces]] as const) if (a(x as Map<string, { id: string }>) !== a(y as Map<string, { id: string }>)) return k + '不一致'; return st.rev === f.rev ? '' : `编号不一致 ${st.rev}/${f.rev}`; } finally { f.db.close(); }
  };
  const same = (st: Store, what: string): void => assert.equal(verify(st), '', what + '：内存和磁盘要一致');
  const logN = (st: Store): number => Number((st.db.prepare('select count(*) c from log').get() as { c: number }).c);
  { // 只读（query_only 模拟写不进去）：编辑、批量、撤销、重做都失败，内存回到库里的样子，之后能正常写
    const st = new Store(path.join(tmp, 'w1.db'), 200);
    st.edit([nd('a'), nd('b')], 'ok1'); st.edit([{ k: 'set', id: 'a', f: { t: '甲' } }], 'ok2'); same(st, '起点');
    const rev0 = st.rev, log0 = logN(st), tree0 = JSON.stringify([...st.tree.values()]);
    st.db.exec('pragma query_only = 1');
    assert.throws(() => st.edit([{ k: 'set', id: 'a', f: { t: '乙' } }], 'x1'), /readonly|read-only|只读/i, '写失败要抛错');
    same(st, '改字失败后'); assert.equal(st.tree.get('a')?.t, '甲'); assert.equal(st.rev, rev0, '失败不占 log 编号');
    assert.throws(() => st.edit([nd('c'), nd('d'), { k: 'set', id: 'a', f: { t: '丙' } }, { k: 'note', id: 'b', v: '备注' }, { k: 'rel-add', r: { id: 'r1', a: 'a', b: 'b', kind: 'rel', note: '', gone: false } }], 'x2'));
    same(st, '批量失败后'); assert(!st.tree.has('c') && !st.tree.has('d') && st.rels.size === 0, '批量不留半截'); assert.equal(logN(st), log0);
    assert.throws(() => st.undoLast(), undefined, '撤销写不进去也要报错'); same(st, '撤销失败后'); assert.equal(st.tree.get('a')?.t, '甲', '失败的撤销不改内存');
    assert.equal(Number((st.db.prepare('select count(*) c from log where undone=1').get() as { c: number }).c), 0, '失败的撤销不留「已撤」标记');
    assert.throws(() => st.sync([{ id: 'dd', p: 'root', o: 1, t: '文档来的', s: '', q: '', who: '文档', src: 'f', pend: false, gone: false, to: '' }], 'x'));
    same(st, '读文档失败后'); assert(!st.tree.has('dd'));
    assert.equal(JSON.stringify([...st.tree.values()]), tree0, '整张图和失败前一模一样');
    st.db.exec('pragma query_only = 0');
    st.edit([{ k: 'set', id: 'a', f: { t: '丁' } }], 'ok3'); same(st, '恢复后写'); assert.equal(st.rev, rev0 + 1, 'log 编号接着走、没有空洞');
    const u = st.undoLast(); assert.equal(u.ops.length, 1); assert.equal(st.tree.get('a')?.t, '甲', '撤销撤的是上一次成功的，不是失败的'); same(st, '撤销后');
    st.db.exec('pragma query_only = 1'); assert.throws(() => st.redoTo('')); same(st, '重做失败后'); assert.equal(st.tree.get('a')?.t, '甲'); st.db.exec('pragma query_only = 0');
    assert.equal(st.redoTo('').ops.length, 1); assert.equal(st.tree.get('a')?.t, '丁'); same(st, '重做后');
    // 直接 save 的路径（AI 先改内存再来存）：存不成也要改回去
    const ops: Op[] = [nd('e')], backs: Op[] = [{ k: 'set', id: 'e', f: { gone: true } }]; apply(st.tree, ops[0]!); st.db.exec('pragma query_only = 1');
    assert.throws(() => st.save(ops, backs, 'AI', 'ai1')); same(st, 'AI 路径失败后'); assert(!st.tree.has('e'), '没存上的新条目要从内存拿掉'); st.db.exec('pragma query_only = 0');
    st.db.close();
  }
  { // 另一个连接占着写锁超过超时：写失败；放开后能写
    const f = path.join(tmp, 'w2.db'), st = new Store(f, 300); st.edit([nd('a')], 'ok');
    const other = new DatabaseSync(f); other.exec('begin immediate'); const t0 = Date.now();
    assert.throws(() => st.edit([{ k: 'set', id: 'a', f: { t: '乙' } }], 'x'), /locked|busy/i); const waited = Date.now() - t0; assert(waited >= 250 && waited < 4000, '等了超时那么久才放弃：' + waited);
    other.exec('rollback'); other.close(); same(st, '锁超时后'); assert.equal(st.tree.get('a')?.t, '条a');
    st.edit([{ k: 'set', id: 'a', f: { t: '乙' } }], 'ok2'); same(st, '放开后'); assert.equal(saveWhy(Object.assign(new Error('x'), { code: 'ERR_SQLITE_ERROR', errcode: 5 })), '数据库正被别的程序占着'); st.db.close();
  }
  { // 磁盘满（max_page_count 模拟）：大批量写不进去，一条不留
    const f = path.join(tmp, 'w3.db'), st = new Store(f, 200); st.edit([nd('a')], 'ok');
    const pages = Number((st.db.prepare('pragma page_count').get() as { page_count: number }).page_count); st.db.exec(`pragma max_page_count = ${pages + 2}`);
    const big: Op[] = Array.from({ length: 400 }, (_, i) => nd('x' + i, '长'.repeat(600) + i, 'root', i));
    assert.throws(() => st.edit(big, 'fat'), /full|磁盘/i); same(st, '磁盘满后'); assert(![...st.tree.keys()].some(k => k.startsWith('x')), '一批要么全进要么全不进');
    assert.equal(saveWhy(Object.assign(new Error('x'), { code: 'ERR_SQLITE_ERROR', errcode: 13 })), '磁盘满了');
    st.db.exec('pragma max_page_count = 1073741823'); st.edit([nd('y')], 'ok2'); same(st, '腾出地方后'); assert(st.tree.has('y')); st.db.close();
  }
  { // 服务：写失败 → 接口 500 + saved:false，图上没有这条；/place 失败也报错；放开后正常
    const f = path.join(tmp, 'w4.db'); seed('w4.db').db.close();
    const port = await freePort(), p = await start(port, { XIANGDAO_DB: f, XIANGDAO_BUSY_MS: '300' });
    try {
      const n0 = (await get(port, '/all')).nodes.length, other = new DatabaseSync(f); other.exec('begin immediate');
      const r = await post(port, '/ops', { me: 'm', batch: 'b', ops: [nd('nn', '会丢的')] }); assert.equal(r.status, 500); assert.equal(r.body.saved, false); assert(/没保存上/.test(r.body.bad), JSON.stringify(r.body));
      const pl = await post(port, '/place', { me: 'm', set: { n0: ['root', 10, 10, 20] } }); assert.equal(pl.status, 500, '位置写失败也要报错');
      const d = await post(port, '/detail', { act: 'note', id: 'n0', v: '备注' }); assert.equal(d.status, 500, '备注写失败要报错');
      other.exec('rollback'); other.close();
      assert.equal((await get(port, '/all')).nodes.length, n0, '失败后图上没有多出这条');
      const ok = await post(port, '/ops', { me: 'm', batch: 'b2', ops: [nd('nn', '这次能存')] }); assert.equal(ok.status, 200); assert.equal((await get(port, '/all')).nodes.length, n0 + 1);
      const ok2 = await post(port, '/detail', { act: 'note', id: 'n0', v: '备注' }); assert.equal(ok2.status, 200); assert.equal((await get(port, '/all')).nodes.find((x: { id: string }) => x.id === 'n0').note, '备注');
    } finally { p.kill(); }
  }
  { // versions.json：坏了按没有记录处理；写不进去时内存不抢先
    const d = path.join(tmp, 'ver'); fs.mkdirSync(d); fs.writeFileSync(path.join(d, 'versions.json'), '{坏'); const v = new Versions(d); assert.equal(v.recent(5).length, 0); assert(fs.readdirSync(d).some(n => n.startsWith('versions.json.坏-')), '坏文件改名留着');
    assert.equal(v.use('a').n, 1); fs.chmodSync(d, 0o500); assert.throws(() => v.use('b')); fs.chmodSync(d, 0o700); assert.equal(v.recent(5).length, 1, '写不进去时内存里没有多出一版'); assert.equal(v.use('b').n, 2);
  }
  { // 界面：写失败（saved:false）不再无限重发假象——记下、重载成库里的样子、提示并给重试；撤销重做不再把失败说成「没有可以撤销的」
    const page = fs.readFileSync(path.join(here, 'web/index.html'), 'utf8');
    for (const k of ["e.saved===false", "sessionStorage.xdLost", "function lose(url,bodies,why)", "lose('detail',[op],d.bad)", "['重试',undo]", "['重试',redoBatch]", "没保存上，已恢复成库里的样子"]) assert(page.includes(k), '界面要有：' + k);
  }
  // ===== 第四条（防丢数据收尾）：写回原文档失败、聊天记录写库失败 =====
  { // 写回原文档失败而库已写：不留悄悄的分叉——接口明说哪一条、什么原因；图上保留他的改动（不丢他的操作）；服务不倒、重发不报「编号重复」
    const proj = path.join(tmp, 'proj4'), docs = path.join(proj, '测试组/测试项目/docs'); fs.mkdirSync(docs, { recursive: true });
    const docFile = path.join(docs, 'HANDOFF.md'), docText = '# 下一步\n- **测试条目** 这是原文档的一句话\n# 别踩的坑\n- 坑的内容\n'; fs.writeFileSync(docFile, docText);
    const f = path.join(tmp, 'w5.db'); { const d = new DatabaseSync(f); d.exec(`create table node(id text primary key,p text,o real,t text,s text,q text,who text,src text,pend int,gone int); insert into node values('d:seed',null,0,'桌面 APP','','','你','',0,0);`); d.close(); }
    const port = await freePort(), p = await start(port, { XIANGDAO_DB: f, XIANGDAO_APPS: proj });
    try {
      let id = ''; for (let i = 0; i < 60 && !id; i++) { id = (await get(port, '/all')).nodes.find((n: any) => n.t.includes('测试条目'))?.id ?? ''; if (!id) await wait(100); }
      assert(id, '读到文档里的条目');
      fs.chmodSync(docs, 0o555); // 文档所在文件夹不能写：写临时文件就失败
      try {
        const r = await post(port, '/ops', { me: 'm', batch: 'rn1', ops: [{ k: 'set', id, f: { t: '改过的标题' } }] });
        assert.equal(r.status, 200, '库已写，不能因为文档没写成就回 400/500：' + JSON.stringify(r.body)); assert.deepEqual(r.body.bad, []);
        assert(Array.isArray(r.body.docs) && r.body.docs.length === 1, '接口要明说文档没写回：' + JSON.stringify(r.body));
        assert(/改过的标题/.test(r.body.docs[0]) && /没写回原文档/.test(r.body.docs[0]) && /不能写|没有权限|只读/.test(r.body.docs[0]) && /图上已改/.test(r.body.docs[0]), '要说哪一条、为什么、现在是什么状态：' + r.body.docs[0]);
        assert.equal((await get(port, '/all')).nodes.find((n: any) => n.id === id).t, '改过的标题', '他在图上的改动保留');
        const d = await post(port, '/ops', { me: 'm', batch: 'del1', ops: [{ k: 'set', id, f: { gone: true } }] });
        assert.equal(d.status, 200); assert(d.body.docs?.length === 1 && /没写回原文档/.test(d.body.docs[0]), '删除写回失败也要说：' + JSON.stringify(d.body));
        assert.equal(fs.readFileSync(docFile, 'utf8'), docText, '文档原样'); assert(!fs.readdirSync(docs).some(n => n.endsWith('.想到临时')), '不留临时文件');
        assert.equal((await get(port, '/health')).ok ?? true, true, '服务还活着');
      } finally { fs.chmodSync(docs, 0o755); }
      const again = await post(port, '/ops', { me: 'm', batch: 'rn2', ops: [{ k: 'set', id, f: { gone: false } }] }); assert.equal(again.status, 200, '放开后正常');
    } finally { p.kill(); }
  }
  { // 写回失败（库保留、文档没改）之后，文档同步（每分钟 / 重开软件）不会拿文档里的旧内容把图上的改动改回去
    const proj = path.join(tmp, 'proj5'), docs = path.join(proj, '测试组/测试项目/docs'); fs.mkdirSync(docs, { recursive: true });
    const docFile = path.join(docs, 'HANDOFF.md'), docText = '# 下一步\n- **测试条目** 这是原文档的一句话\n# 别踩的坑\n- 坑的内容\n'; fs.writeFileSync(docFile, docText);
    const f = path.join(tmp, 'w6.db'); { const d = new DatabaseSync(f); d.exec(`create table node(id text primary key,p text,o real,t text,s text,q text,who text,src text,pend int,gone int); insert into node values('d:seed',null,0,'桌面 APP','','','你','',0,0);`); d.close(); }
    const find = async (port: number, t: string): Promise<any> => { for (let i = 0; i < 60; i++) { const n = (await get(port, '/all')).nodes.find((x: any) => x.t.includes(t)); if (n) return n; await wait(100); } return undefined; };
    let port = await freePort(), p = await start(port, { XIANGDAO_DB: f, XIANGDAO_APPS: proj });
    try {
      const a = await find(port, '测试条目'), b = await find(port, '坑的内容'); assert(a && b);
      fs.chmodSync(docs, 0o555);
      try {
        const r = await post(port, '/ops', { me: 'm', batch: 'r1', ops: [{ k: 'set', id: a.id, f: { t: '图上改的标题', s: 'ok' } }] }); assert(r.body.docs?.length >= 1, '先确认写回确实失败了');
        // 触发一轮文档同步：藏起又放出另一条（放出时服务会重读文档）
        await post(port, '/ops', { me: 'm', batch: 'h1', ops: [{ k: 'set', id: b.id, f: { gone: true } }] }); await post(port, '/ops', { me: 'm', batch: 'h2', ops: [{ k: 'set', id: b.id, f: { gone: false } }] }); await wait(2500);
        const now = (await get(port, '/all')).nodes.find((x: any) => x.id === a.id); assert.equal(now?.t, '图上改的标题', '同步后图上的标题没被文档旧内容改回'); assert.equal(now?.s, 'ok', '状态也没被改回');
      } finally { fs.chmodSync(docs, 0o755); }
      p.kill(); await wait(300); port = await freePort(); p = await start(port, { XIANGDAO_DB: f, XIANGDAO_APPS: proj }); await wait(2000);
      const again = (await get(port, '/all')).nodes.find((x: any) => x.id === a.id); assert.equal(again?.t, '图上改的标题', '重开软件、重读文档后仍是图上的样子'); assert.equal(again?.s, 'ok');
      assert.equal(fs.readFileSync(docFile, 'utf8'), docText, '文档仍是原样');
    } finally { p.kill(); }
  }
  { // 聊天记录：一条消息的两张表要么都写要么都不写；写不进去要报出来、不丢，之后补写
    const { Agents } = await import('./agent.ts'); const f = path.join(tmp, 'chat4.db'), st = new Store(f, 300), sent: Array<[string, any]> = [];
    st.edit([{ k: 'add', n: { id: 'm1', p: 'root', o: 1, t: '图', s: '', q: '', who: '你', src: '', pend: false, gone: false, to: '' } }, { k: 'add', n: { id: 'c1', p: 'm1', o: 1, t: '条', s: '', q: '', who: '你', src: '', pend: false, gone: false, to: '' } }], 'seed4');
    const ag = new Agents([{ map: '', name: 'm', cwd: '.', read: '.', edit: {}, check: [], model: '', about: '', top: 'm1' }], st, tmp, 0, path.join(tmp, 'agdata'), (t, d) => sent.push([t, d]));
    const rows = (): number => Number((st.db.prepare('select count(*) c from chat').get() as { c: number }).c);
    const msg = { id: 'k1', node: 'c1', who: 'AI' as const, at: new Date().toISOString(), text: '答', run: 'r', changes: [], check: '', state: 'done' as const, ai: '某家' };
    st.db.exec('drop table answered; create view answered as select 1 as id, 2 as ai'); // 第二张表写不进去
    assert.equal(ag.record(msg), false, '写失败要返回 false'); assert.equal(rows(), 0, '第二张表失败，第一张也不能留半截');
    assert(sent.some(([t, d]) => t === 'docs' && /聊天记录没存上/.test(String(d.said?.[0]))), '要报出来：' + JSON.stringify(sent));
    assert(ag.history('c1').some(m => m.id === 'k1'), '没存上的消息仍在界面上看得到，不丢');
    st.db.exec('drop view answered; create table answered(id text primary key,ai text)'); ag.retry(); assert.equal(rows(), 1, '库好了之后补写进去'); assert.equal(ag.history('c1').filter(m => m.id === 'k1').length, 1, '补写后不重复');
    // 他说的一句：库只读时 send 不能留下半条，也不开工
    st.db.exec('pragma query_only = 1'); const bad = ag.send('c1', '你好'); st.db.exec('pragma query_only = 0');
    assert(/没保存上/.test(bad), 'send 要说没保存上：' + bad); assert.equal(rows(), 1, 'send 失败不留半条'); assert.equal(ag.busy, '', '没有开工');
    // 设置：写失败时抛错（单条语句，由接口报 500），不改内存里的值
    st.db.exec('pragma query_only = 1'); assert.throws(() => { ag.pick = 'codex'; }); st.db.exec('pragma query_only = 0'); assert.equal(ag.pick, ''); st.db.close();
  }
  { // 体检低 1：压缩包解出来太大（压缩炸弹）要拒绝，不能吃光内存
    const { unzip } = await import('./import.ts'), zlib = await import('node:zlib');
    const zip = (name: string, data: Buffer): Buffer => { const raw = zlib.deflateRawSync(data), nm = Buffer.from(name), lh = Buffer.alloc(30), ch = Buffer.alloc(46), en = Buffer.alloc(22);
      lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(8, 8); lh.writeUInt32LE(raw.length, 18); lh.writeUInt32LE(data.length, 22); lh.writeUInt16LE(nm.length, 26);
      ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(8, 10); ch.writeUInt32LE(raw.length, 20); ch.writeUInt32LE(data.length, 24); ch.writeUInt16LE(nm.length, 28); ch.writeUInt32LE(0, 42);
      const cd = Buffer.concat([ch, nm]); en.writeUInt32LE(0x06054b50, 0); en.writeUInt16LE(1, 8); en.writeUInt16LE(1, 10); en.writeUInt32LE(cd.length, 12); en.writeUInt32LE(30 + nm.length + raw.length, 16);
      return Buffer.concat([lh, nm, raw, cd, en]); };
    assert.equal(unzip(zip('a.xml', Buffer.from('<a/>'))).get('a.xml')?.toString(), '<a/>', '正常的包照常解');
    assert.throws(() => unzip(zip('b.xml', Buffer.alloc(300e6))), /压缩包|太大|maxOutputLength|larger/i, '解出来超过上限要拒绝');
  }
  console.log('通过：第 80 节 写库失败时内存与磁盘一致（只读、锁超时、磁盘满；编辑、批量、撤销重做、AI 先改后存的路径、接口报错、恢复后正常）');
  console.log('通过：第 78 节 每天一份库副本（位置与权限、校验、跳过没改动、留 30 份、失败不删旧的、磁盘不足、只备真库、/health 报结果）');
}
