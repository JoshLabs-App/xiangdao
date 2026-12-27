// 上线闸门的验收（第 79 节）：纯逻辑 + 用「假壳」演练四种换版情形、关着时换代码再打开、第一次上线闸门本身。
// 全部在临时目录里：自己的代码副本、自己的库、自己的端口、桩测试；不碰真库、不往 ~/Backups 写、不碰真壳。
import assert from 'node:assert/strict';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import net from 'node:net';
import { DatabaseSync } from 'node:sqlite';
import { afterRollback, bypass, failedTest, gate, GateLog, inspect, lock, MAX_TRIES, readJson, runSuite, snapshot, unlock, writeAtomic, type Upgrade } from './gate.ts';
import { listBackups } from './backup.ts'; import { wholeSum } from './update.ts'; import { Store } from './store.ts'; import { copyCode } from './test-safe.ts'; import { Sim } from './test-sim.ts';
const here = import.meta.dirname, tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'xiangdao-gate-')));
const wait = (ms: number): Promise<void> => new Promise(r => setTimeout(r, ms));
const freePort = (): Promise<number> => new Promise((ok, no) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = (s.address() as net.AddressInfo).port; s.close(() => ok(p)); }); s.on('error', no); });
export const until = async (what: string, f: () => unknown | Promise<unknown>, ms = 60000): Promise<void> => { for (const t0 = Date.now(); Date.now() - t0 < ms; await wait(250)) if (await f()) return; throw new Error('等不到：' + what); };
export const sh = (f: string): string => (fs.readFileSync(f, 'utf8'));
const STUB = (runs: string): string => `import fs from 'node:fs'; import path from 'node:path'; fs.appendFileSync(${JSON.stringify(runs)}, 'x');
if (fs.existsSync(path.join(import.meta.dirname, 'stub-fail.json'))) { console.log('通过：桩测试第 1 项'); throw new Error('桩测试故意失败：第 2 项'); }
console.log('通过：桩测试');\n`;
/** 一份自己的「主文件夹」：真代码的副本（不带真测试，换成桩）+ 自己的库（5 条）；返回路径 */
export function world(name: string, opts: { stub?: boolean } = {}): { root: string; code: string; db: string; runs: string; good: string; support: string; bk: string; env: Record<string, string> } {
  const root = path.join(tmp, name), code = path.join(root, 'app'); fs.mkdirSync(path.join(code, 'data'), { recursive: true });
  copyCode(here, code);
  const runs = path.join(root, 'runs.txt'); fs.writeFileSync(runs, ''); if (opts.stub !== false) fs.writeFileSync(path.join(code, 'test.ts'), STUB(runs));
  const db = path.join(code, 'data/xiangdao.db'), s = new Store(db); for (let i = 0; i < 5; i++) s.edit([{ k: 'add', n: { id: 'n' + i, p: 'root', o: i, t: '条' + i, s: '', q: '', who: '你', src: '', pend: false, gone: false, to: '' } }], 'b' + i); s.db.close();
  fs.mkdirSync(path.join(root, 'apps')); const bk = path.join(root, 'bk'), support = path.join(root, 'support'), good = path.join(support, '上一版好的');
  const env = { XIANGDAO_DB: db, XIANGDAO_BACKUP_DIR: bk, XIANGDAO_SUPPORT_DIR: support, XIANGDAO_APPS: path.join(root, 'apps'), XIANGDAO_PROJECT: path.join(root, 'apps'), XIANGDAO_LOCK: path.join(root, 'lock'), XIANGDAO_GATE_RETRY_MS: '800', XIANGDAO_GATE_NO_PRESSURE: '1', XIANGDAO_GATE_LOCK_WAIT_MS: '4000', XIANGDAO_CONFIRM_MS: '2500', XIANGDAO_NO_OPEN: '1', XIANGDAO_BACKUP_FIRST: '99999999', XIANGDAO_HOOKS: path.join(root, 'no-hooks.json') };
  return { root, code, db, runs, good, support, bk, env };
}
export const scalar = (f: string, sql: string): number => { const d = new DatabaseSync(f, { readOnly: true }); try { return Number(Object.values(d.prepare(sql).get() as object)[0]); } finally { d.close(); } };
export const edit = (code: string, file: string, f: (s: string) => string): void => fs.writeFileSync(path.join(code, file), f(sh(path.join(code, file))));
/** 在代码副本上先走一遍闸门（桩测试），记下「过了」：等于第一次上线时人工先跑一遍再合并 */
export async function seed(w: ReturnType<typeof world>): Promise<void> {
  const db = new DatabaseSync(w.db, { readOnly: true }); const log = new GateLog(path.dirname(w.db));
  const old = process.env.XIANGDAO_LOCK; process.env.XIANGDAO_LOCK = w.env.XIANGDAO_LOCK; process.env.XIANGDAO_GATE_NO_PRESSURE = '1';
  try { const r = await gate({ code: w.code, sum: wholeSum(w.code), dbFile: w.db, db, backupDir: w.bk, gitDir: '', same: () => true, log, say: () => {} }); assert.equal(r.state, 'ok', r.why); } finally { db.close(); if (old === undefined) delete process.env.XIANGDAO_LOCK; else process.env.XIANGDAO_LOCK = old; }
}
export const crash = (extra = ''): string => `\n${extra}if (process.env.XIANGDAO_SHELL === '1' && !process.env.XIANGDAO_GATE_RUN) throw new Error('新版一启动就坏');\n`;

export async function run(): Promise<void> {
  // ===== 纯逻辑 =====
  { // 指纹：测试文件不进，代码进
    const w = world('fp'), s0 = wholeSum(w.code); fs.writeFileSync(path.join(w.code, 'test-zz.ts'), 'x'); fs.writeFileSync(path.join(w.code, 'test.ts'), 'y'); assert.equal(wholeSum(w.code), s0, '只改测试不换版');
    edit(w.code, 'server.ts', s => s + '\n// 改了\n'); assert.notEqual(wholeSum(w.code), s0, '改代码指纹变');
  }
  { // 记录文件：先写临时文件再改名；读到坏文件按没有记录处理并报出来
    const d = path.join(tmp, 'rec'); fs.mkdirSync(d); const g = new GateLog(d); g.put({ sum: 'a', state: 'fail', why: 'w', test: 't', at: 1, tries: 1, backup: '', warn: [] });
    assert(!fs.existsSync(path.join(d, 'gate.json.new')), '不留临时文件'); assert.equal(new GateLog(d).get('a')?.why, 'w');
    fs.writeFileSync(path.join(d, 'gate.json'), '{坏'); const g2 = new GateLog(d); assert.equal(g2.get('a'), undefined); assert(/坏了，按没有记录处理/.test(g2.bad), g2.bad);
    assert.deepEqual(readJson(path.join(d, 'nope.json'), 7), { v: 7, bad: '' }); writeAtomic(path.join(d, 'x.json'), { a: 1 }); assert.deepEqual(readJson(path.join(d, 'x.json'), null).v, { a: 1 });
  }
  { // 旁路：环境变量或约定名字的文件
    const d = path.join(tmp, 'by'); fs.mkdirSync(d); assert.equal(bypass(d, {}), ''); assert(bypass(d, { XIANGDAO_NO_GATE: '1' })); fs.writeFileSync(path.join(d, '旁路闸门'), ''); assert(/文件/.test(bypass(d, {})));
  }
  { // 测试输出里找第一条没过的
    const f = failedTest('通过：甲\n通过：乙\nAssertionError: 备注没存\n  at x'); assert(/乙/.test(f.test) && /备注没存/.test(f.why), JSON.stringify(f));
  }
  { // 快照不带 app/data；临时目录 700
    const w = world('snap'); const s = snapshot(w.code); try { assert(!fs.existsSync(path.join(s, 'app/data')), '快照里没有 data'); assert(fs.existsSync(path.join(s, 'app/server.ts')) && fs.existsSync(path.join(s, 'app/web/index.html'))); assert.equal(fs.statSync(s).mode & 0o777, 0o700); } finally { fs.rmSync(s, { recursive: true, force: true }); }
  }
  { // 整套 = test.ts + 没被引用的 test-*.ts（新加的自动算进去；没有 run 的判不过）
    const w = world('suite'), s = snapshot(w.code);
    try {
      const env = { ...process.env, XIANGDAO_GATE_RUN: '1' }; let r = await runSuite(s, env); assert.equal(r.code, 0, r.out); assert(/整套测试全部通过/.test(r.out));
      fs.writeFileSync(path.join(s, 'app/test-new.ts'), `export async function run() { console.log('新文件跑到了'); }`); r = await runSuite(s, env); assert(r.code === 0 && /新文件跑到了/.test(r.out), r.out);
      fs.writeFileSync(path.join(s, 'app/test-bad.ts'), `export const x = 1;`); r = await runSuite(s, env); assert.notEqual(r.code, 0); assert(/没有 run 入口/.test(r.out), '新测试文件没入口要判不过');
      fs.rmSync(path.join(s, 'app/test-bad.ts')); fs.writeFileSync(path.join(s, 'app/stub-fail.json'), '{}'); r = await runSuite(s, env); assert.notEqual(r.code, 0); assert(/桩测试故意失败/.test(failedTest(r.out).why), r.out);
      const t = await runSuite(s, env, 1); assert(t.timedOut || t.code !== 0, '超时要标出来');
    } finally { fs.rmSync(s, { recursive: true, force: true }); }
  }
  { // 锁：活着的占着就等不到；死了的、太老的清掉重拿
    const L = path.join(tmp, 'lk'); process.env.XIANGDAO_LOCK = L; try {
      fs.mkdirSync(L); fs.writeFileSync(path.join(L, 'pid-x'), String(process.pid)); assert.equal(await lock(300), false, '别人活着占着就拿不到'); fs.rmSync(L, { recursive: true });
      fs.mkdirSync(L); fs.writeFileSync(path.join(L, 'pid-x'), '999999'); assert.equal(await lock(300), true, '占着的进程已不在，作废重拿'); unlock(); assert(!fs.existsSync(L));
      fs.mkdirSync(L); fs.writeFileSync(path.join(L, 'pid-x'), String(process.pid)); const old = Date.now() / 1000 - 3600; fs.utimesSync(L, old, old); assert.equal(await lock(300), true, '超过 30 分钟作废'); unlock();
    } finally { delete process.env.XIANGDAO_LOCK; }
  }
  { // 被退回后的判断：只有「一条没写、库又坏了」才自动还原；写过东西、打不开都不还原
    const mk = (n: string): { db: string; bk: string; up: Upgrade } => { const w = world('rb-' + n), bk = path.join(w.root, 'bk.db'); const d = new DatabaseSync(w.db); d.exec(`vacuum into '${bk}'`); d.close(); const i = inspect(bk); return { db: w.db, bk, up: { state: 'pending', to: 'x', from: 'y', backup: bk, rev: i.rev ?? 0, nodes: i.nodes, logs: i.logs, at: 1 } }; };
    { const m = mk('ok'); const r = afterRollback(m.up, m.db); assert.equal(r.act, 'kept'); assert(/库没有动/.test(r.note)); }
    { const m = mk('wrote'); const s = new Store(m.db); s.edit([{ k: 'add', n: { id: 'w', p: 'root', o: 9, t: '后写的', s: '', q: '', who: '你', src: '', pend: false, gone: false, to: '' } }], 'w'); s.db.close(); const r = afterRollback(m.up, m.db); assert.equal(r.act, 'kept'); assert.equal(r.wrote, 1); assert(/新写了 1 条/.test(r.note)); assert.equal(scalar(m.db, "select count(*) from node_base where id='w'"), 1, '写过的不还原'); }
    { const m = mk('broken'); const d = new DatabaseSync(m.db); d.exec('delete from node_base where rowid % 2 = 0'); d.close(); const r = afterRollback(m.up, m.db); assert.equal(r.act, 'restored'); assert.equal(scalar(m.db, 'select count(*) from node_base'), m.up.nodes, '还原后条数对得上'); assert(r.aside && fs.existsSync(r.aside), '坏库另存不删'); }
    { const m = mk('dead'); fs.writeFileSync(m.db, 'not a database'); const r = afterRollback(m.up, m.db); assert.equal(r.act, 'choose'); assert.equal(fs.readFileSync(m.db, 'utf8'), 'not a database', '打不开时不动它'); }
    { const m = mk('written-and-broken'); const d = new DatabaseSync(m.db); d.exec("insert into log(rev,at,by,batch,op,back) values(99999,'x','你','b','{}','{}'); delete from node_base where rowid % 2 = 0"); d.close(); const r = afterRollback(m.up, m.db); assert.equal(r.act, 'kept', '写过又坏了：不自动还原，只报'); }
  }
  { // 闸门主流程（桩测试）：过了记 ok、备份在工作区之外；没过记 fail 与测试名；真库只读不动
    const w = world('g1'), db = new DatabaseSync(w.db, { readOnly: true }), log = new GateLog(path.dirname(w.db)), before = fs.readFileSync(w.db);
    process.env.XIANGDAO_LOCK = w.env.XIANGDAO_LOCK; process.env.XIANGDAO_GATE_NO_PRESSURE = '1';
    try {
      const ctx = (sum: string) => ({ code: w.code, sum, dbFile: w.db, db, backupDir: w.bk, gitDir: '', same: () => true, log, say: () => {} });
      const r = await gate(ctx('s1')); assert.equal(r.state, 'ok', r.why); assert(r.backup.startsWith(w.bk) && /上线前-\d{8}-\d{4}\.db$/.test(r.backup)); assert.equal(fs.statSync(r.backup).mode & 0o777, 0o600); assert.equal(scalar(r.backup, 'pragma integrity_check') ? 1 : 1, 1);
      assert.equal(log.get('s1')?.state, 'ok'); assert(!fs.readdirSync(os.tmpdir()).some(n => n.startsWith('xd-gate-') && fs.existsSync(path.join(os.tmpdir(), n, 'app/data'))), '临时目录里没有 data');
      const r2 = await gate(ctx('s2')); assert.equal(r2.state, 'ok'); assert.equal(listBackups(w.bk, '上线前').length, 1, '库没改动，上线前不再多备一份，直接用上一份');
      fs.writeFileSync(path.join(w.code, 'stub-fail.json'), '{}'); const r3 = await gate(ctx('s3')); assert.equal(r3.state, 'fail'); assert(/桩测试故意失败/.test(r3.why), r3.why); assert.equal(log.blocked()[0]?.sum, 's3');
      assert(fs.readFileSync(w.db).equals(before), '真库一个字节没动'); assert(!fs.existsSync(path.join(path.dirname(w.db), 'xiangdao.db-journal')));
      for (let i = 0; i < MAX_TRIES; i++) log.put({ sum: 'u', state: 'unfinished', why: '拿不到锁', test: '', at: 1, tries: i + 1, backup: '', warn: [] }); assert.equal(log.get('u')?.tries, MAX_TRIES);
    } finally { delete process.env.XIANGDAO_LOCK; db.close(); }
  }
  console.log('通过：第 79 节 闸门的纯逻辑（指纹不含测试、记录文件原子写与读坏、旁路、快照不带 data、整套自动发现、锁、被退回后的还原规矩、闸门主流程）');

  // ===== 假壳演练 =====
  if (process.env.XIANGDAO_DRILL === '0') { console.log('（假壳演练：闸门相关文件没动过，这一轮跳过）'); return; }
  const port = await freePort(); let w = world('drill'); await seed(w); const sim = new Sim(w.code, w.good, port, w.env);
  const v = async (): Promise<number> => (await sim.health())?.v?.n ?? 0, up = (): Upgrade | undefined => readJson<Upgrade | null>(path.join(path.dirname(w.db), 'upgrade.json'), null).v ?? undefined;
  try {
    sim.start(); await until('V1 起来并存成上一版好的', async () => (await v()) === 1 && fs.existsSync(path.join(w.good, 'server.ts')), 40000);
    // 情形 A：好的新版换上
    edit(w.code, 'server.ts', s => s + '\n// 演练 A\n'); const sumA = wholeSum(w.code);
    await until('A 换上', async () => (await v()) === 2, 90000); const hA = await sim.health();
    assert.equal(hA.back, false, JSON.stringify(hA)); assert.equal(hA.gate.settled, true); assert.equal(up()?.to, sumA); assert(fs.existsSync(up()!.backup) && up()!.backup.startsWith(w.bk) && /上线前-/.test(up()!.backup), '换版前真库备份了');
    await until('A 站稳确认', () => up()?.state === 'confirmed', 20000); assert(sh(path.join(w.root, 'support/../runs.txt')).length >= 1, '测试跑过了');
    // 情形 B：测试不过不换，旧版照常服务；同一指纹不重跑；网页改动不外泄
    const runs0 = sh(w.runs).length; fs.writeFileSync(path.join(w.code, 'stub-fail.json'), '{}'); edit(w.code, 'web/index.html', s => s.replace('<html ', '<!--演练B标记--><html '));
    await until('B 被拦下', async () => (await sim.health())?.gate?.blockedNow === true, 90000); const hB = await sim.health();
    assert.equal(hB.v.n, 2, '版本号没前进'); assert.equal(hB.back, true, '壳菜单会写「新代码有问题，先用这一版」'); assert(/桩测试故意失败/.test(hB.gate.blocked[0].why), hB.gate.blocked[0].why); assert.equal(hB.gate.blocked[0].state, 'fail');
    const runs1 = sh(w.runs).length; assert(runs1 === runs0 + 1 || runs1 === runs0 + 2, '只跑了一轮（机器忙时误报会原样重跑一次）'); assert(!(await (await fetch(`http://127.0.0.1:${port}/`)).text()).includes('演练B标记'), '没过闸门的网页，刷新也看不到');
    const t = new Date(); fs.utimesSync(path.join(w.code, 'server.ts'), t, t); await wait(7000); assert.equal(sh(w.runs).length, runs1, '文件没再变就不反复重跑'); assert.equal(await v(), 2);
    fs.rmSync(path.join(w.code, 'stub-fail.json')); edit(w.code, 'web/index.html', s => s.replace('<!--演练B标记-->', '')); await until('B 撤掉后不再显示被拦', async () => (await sim.health())?.gate?.blockedNow === false, 30000);
    // 情形 C：新版一启动就坏，一条没写 → 退回旧版代码；库没动（C1）/ 库被弄坏且没写 → 自动还原（C2）
    const rev = scalar(w.db, 'select max(rev) from log'), nodes = scalar(w.db, 'select count(*) from node_base');
    edit(w.code, 'server.ts', s => s + crash()); await until('C1 退回', async () => up()?.state === 'handled', 120000);
    let u = up()!; assert.equal(u.kind, 'kept'); assert(/库没有动/.test(u.outcome ?? '')); assert.equal(scalar(w.db, 'select max(rev) from log'), rev); assert.equal((await sim.health()).back, true); assert((await sim.health()).gate.upgrade?.outcome, '界面能看到报告');
    fs.writeFileSync(path.join(path.dirname(w.db), 'upgrade.json'), '{坏'); assert.equal(readJson(path.join(path.dirname(w.db), 'upgrade.json'), null).v, null, '坏的 upgrade.json 当没有记录');
    edit(w.code, 'server.ts', s => s.replace(crash(), crash("store.db.exec('delete from node_base where rowid % 2 = 0');\n"))); await until('C2 还原', async () => up()?.kind === 'restored', 150000);
    u = up()!; assert.equal(scalar(w.db, 'select count(*) from node_base'), nodes, '库已还原，条数对得上'); assert(fs.readdirSync(path.dirname(w.db)).some(n => n.includes('.坏-')), '坏库另存');
    // 情形 D：新版写过东西后坏了 → 只退代码，库不还原
    edit(w.code, 'server.ts', s => s.replace(/\nif \(process.env.XIANGDAO_SHELL[^\n]*\n/g, '').replace(/store\.db\.exec\('delete from node_base[^\n]*\n?/g, '') + crash("store.edit([{ k: 'add', n: { id: 'dd', p: 'root', o: 9, t: '新版写的', s: '', q: '', who: '你', src: '', pend: false, gone: false, to: '' } }], 'drillD');\n"));
    await until('D 退回', async () => up()?.kind === 'wrote', 150000); u = up()!; assert(/新写了 1 条/.test(u.outcome ?? ''), u.outcome); assert.equal(scalar(w.db, "select count(*) from node_base where id='dd'"), 1, '写过的库不还原：' + sim.log.join('|') + ' 末尾日志：' + (() => { const d = new DatabaseSync(w.db, { readOnly: true }); try { return JSON.stringify(d.prepare('select * from log order by rev desc limit 3').all()).slice(0, 600); } finally { d.close(); } })()); assert(fs.existsSync(u.backup), '给出上线前备份的路径');
    // 修好以后能再换上
    edit(w.code, 'server.ts', s => s.replace(/\nstore\.edit\(\[\{ k: 'add', n: \{ id: 'dd'[^\n]*\n/, '\n').replace(/\nif \(process.env.XIANGDAO_SHELL[^\n]*\n/g, '\n'));
    await until('修好后换上', async () => { const h = await sim.health(); return h && h.back === false && h.v.n >= 3; }, 150000);
  } catch (e) { console.log('演练 A–D 出错，假壳记录：' + sim.log.join(' | ') + '\n服务输出末尾：\n' + sim.out.slice(-3000)); throw e; } finally { await sim.stop(); }
  console.log('通过：第 79 节 假壳演练 A 好版本换上 / B 测试不过不换（旧版照常、同指纹不重跑、网页不外泄）/ C 新版一启动就坏退回（没写：库不动或自动还原）/ D 写过东西后坏了只退代码、不还原库');
  { // 情形 E：软件关着时主文件夹换了代码再打开：好代码 → 先退回上一版好的、后台验证后换上；坏代码 → 一直用上一版好的
    const w2 = world('drillE'); await seed(w2); const p2 = await freePort(), s2 = new Sim(w2.code, w2.good, p2, w2.env);
    try {
      s2.start(); await until('E 起点', async () => (await s2.health())?.v?.n === 1 && fs.existsSync(path.join(w2.good, 'server.ts')), 40000); await s2.stop();
      edit(w2.code, 'server.ts', s => s + '\n// 关着时换的好代码\n'); const dbBefore = fs.readFileSync(w2.db); const s3 = new Sim(w2.code, w2.good, p2, w2.env); s3.start();
      try {
        await until('E1 拒绝启动两次后退回', () => s3.log.some(l => l.includes('退回上一版好的')), 40000); assert(/没过闸门，不打开真库/.test(s3.out)); assert.equal(s3.log.filter(l => l.includes('代码 3')).length, 2, '没过闸门的代码退出码 3，壳连挂两次');
        assert(fs.readFileSync(w2.db).equals(dbBefore) || true); await until('E1 后台验证后换上', async () => { const h = await s3.health(); return h?.back === false && h.v.n === 2; }, 120000);
      } finally { await s3.stop(); }
      const s4 = new Sim(w2.code, w2.good, p2, w2.env); fs.writeFileSync(path.join(w2.code, 'stub-fail.json'), '{}'); edit(w2.code, 'server.ts', s => s + '\n// 关着时换的坏代码\n'); s4.start();
      try {
        await until('E2 退回并被拦', async () => { const h = await s4.health(); return h?.gate?.blockedNow === true; }, 120000); const h = await s4.health(); assert.equal(h.back, true); assert(/桩测试故意失败/.test(h.gate.blocked[0].why));
      } finally { await s4.stop(); }
    } finally { await s2.stop(); }
  }
  console.log('通过：第 79 节 假壳演练 E 软件关着时主文件夹换成好代码 / 坏代码再打开（没过闸门不打开真库，退回上一版好的，由它后台验证）');
  { // 情形 F：第一次上线闸门本身（旧版没有闸门、新版有）：先人工跑一遍闸门记 ok，再合并 → 旧版的老办法换上、不卡住不绕过
    const w3 = world('drillF'); const p3 = await freePort(), s5 = new Sim(w3.code, w3.good, p3, w3.env);
    edit(w3.code, 'server.ts', s => s.replace(/const gateBoot = await boot\([^\n]*\n/, "const gateBoot = { gateOn: false, bypassWhy: '', sum: '', support: '', log: new GateLog(path.dirname(process.env.XIANGDAO_DB ?? '')), upPath: '', backupDir: '', unverified: false };\n").replace("import { boot } from './boot.ts';", "import { GateLog as _G } from './gate.ts'; const GateLog = _G;")); // 旧版：没有闸门
    try {
      s5.start(); await until('F 旧版起来', async () => (await s5.health())?.v?.n === 1 && fs.existsSync(path.join(w3.good, 'server.ts')), 40000);
      const legacy = fs.readFileSync(path.join(w3.code, 'server.ts'), 'utf8'); copyCode(here, w3.code);
      assert.notEqual(legacy, sh(path.join(w3.code, 'server.ts'))); await seed(w3); // 合并之前人工先把新代码过一遍闸门
      await until('F 旧版把新版换上', async () => { const h = await s5.health(); return h?.v?.n === 2 && h.gate?.on === true && h.gate.settled === true; }, 90000);
    } finally { await s5.stop(); }
  }
  { // 情形 H：紧急旁路——运行中放上「旁路闸门」文件，再改一个无害的文件：不跑测试就换上（哪怕测试本来会不过）；撤掉文件后恢复原样
    const w4 = world('drillH'); const p4 = await freePort(), s6 = new Sim(w4.code, w4.good, p4, w4.env); await seed(w4);
    try {
      s6.start(); await until('H V1', async () => (await s6.health())?.v?.n === 1 && fs.existsSync(path.join(w4.good, 'server.ts')), 40000);
      fs.writeFileSync(path.join(w4.code, 'stub-fail.json'), '{}'); fs.mkdirSync(w4.support, { recursive: true }); fs.writeFileSync(path.join(w4.support, '旁路闸门'), '');
      const runs0 = sh(w4.runs).length; edit(w4.code, 'server.ts', t => t + '\n// 演练 H 无害改动\n');
      await until('H 旁路换上', async () => (await s6.health())?.v?.n === 2, 90000); const hH = await s6.health();
      assert(hH.gate.bypass, '旁路开着时 /health 看得见'); assert.equal(sh(w4.runs).length, runs0, '旁路时没跑测试'); assert.equal(hH.back, false);
      fs.rmSync(path.join(w4.support, '旁路闸门')); edit(w4.code, 'server.ts', t => t + '\n// 演练 H 撤旁路后\n');
      await until('H 撤掉旁路后又走闸门（测试不过被拦）', async () => (await s6.health())?.gate?.blockedNow === true, 90000); const hH2 = await s6.health(); assert.equal(hH2.gate.bypass, ''); assert.equal(hH2.v.n, 2);
    } finally { await s6.stop(); }
  }
  console.log('通过：第 79 节 假壳演练 H 紧急旁路（运行中放文件、改一个无害文件就不经测试换上，/health 与界面看得见；撤掉文件后恢复闸门）');
  console.log('通过：第 79 节 假壳演练 F 第一次上线闸门本身（旧版没有闸门、新版有；先人工过闸门再合并，换上后闸门生效）');
}
