// 备注、链接、关联线、颜色标签的数据层验收：全部在真库副本、临时目录和另开端口上跑，不碰 app/data/ 的真数据。
import assert from 'node:assert/strict';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import net from 'node:net';
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { Store } from './store.ts';
import { apply, ROOT, type Node, type Op, type Rel } from './core.ts';

const here = import.meta.dirname, root = path.resolve(here, '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'xiangdao-rel-'));
const mainDb = process.env.XIANGDAO_TEST_REAL_DB ?? '/Users/you/Desktop/APP/商用软件/想到/app/data/xiangdao.db'; // 上线闸门里指向「上线前备份」这份副本，测试碰不到真库
const source = [path.join(root, 'app/data/xiangdao.db'), mainDb].find(f => fs.existsSync(f));
let realDb = source && execFileSync('sqlite3', [source, 'pragma user_version'], { encoding: 'utf8' }).trim() === '0' ? source : ''; // 真库已迁移过（壳自动更新会迁）就用造的迁移前库
if (!realDb) { // 没有本机真库时造一份迁移前的库做底，测试照跑
  realDb = path.join(tmp, 'seed.db');
  execFileSync('sqlite3', [realDb, `create table node(id text primary key,p text,o real,t text,s text,q text,who text,src text,pend int,gone int);
    create table log(rev integer primary key,at text,by text,batch text,op text,back text,undone int default 0);
    insert into node values('seed','root',0,'迁移前的条目','','','你','',0,0),('seed2','seed',1,'迁移前的下级','','','你','',0,0);`]);
}
let seq = 0;
const wait = (ms: number): Promise<void> => new Promise(r => setTimeout(r, ms));
const backup = (src: string, name: string): string => {
  const f = path.join(tmp, name + '-' + (++seq) + '.db');
  execFileSync('sqlite3', [src, `.backup '${f}'`]);
  return f;
};
const scalar = (f: string, sql: string): unknown => execFileSync('sqlite3', [f, sql], { encoding: 'utf8' }).trim();
const freePort = (): Promise<number> => new Promise((ok, no) => {
  const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = (s.address() as net.AddressInfo).port; s.close(() => ok(p)); }); s.on('error', no);
});
async function start(dir: string, port: number, env: Record<string, string>): Promise<ChildProcess> {
  const p = spawn(process.execPath, [path.join(dir, 'server.ts')], { env: { ...process.env, PORT: String(port), ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = ''; p.stdout?.on('data', d => log += d); p.stderr?.on('data', d => log += d);
  for (let i = 0; i < 150; i++) { try { if ((await fetch(`http://127.0.0.1:${port}/health`)).ok) return p; } catch { /* 还没起 */ } await wait(60); }
  p.kill(); throw new Error('服务没起来：' + log.slice(-1200));
}
const post = async (port: number, u: string, d: unknown): Promise<any> => (await fetch(`http://127.0.0.1:${port}${u}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(d) })).json();
const get = async (port: number, u: string): Promise<any> => (await fetch(`http://127.0.0.1:${port}${u}`)).json();
const node = (id: string, p: string, t: string): Node => ({ id, p, o: 1, t, s: '', q: '', who: '你', src: '', pend: false, gone: false, to: '' });

export async function run(): Promise<void> {
  // 开源快照无历史：旧提交不在仓里时跳过旧版兼容验收（本机完整仓照常跑）
  try { execFileSync('git', ['-C', root, 'cat-file', '-e', '5fd46e1^{commit}'], { stdio: 'ignore' }); }
  catch { console.log('跳过：旧提交 5fd46e1 不在仓里（开源快照无历史）'); return; }
  // 1. 迁移幂等 + 备份（真库副本上做）
  const db = backup(realDb, 'mig');
  assert.equal(scalar(db, 'pragma user_version'), '0', '副本应是迁移前的库');
  const before = Number(scalar(db, 'select count(*) from node'));
  const s = new Store(db);
  assert.equal(scalar(db, 'pragma user_version'), '2');
  const baks = fs.readdirSync(tmp).filter(f => /^加备注关联标签前-\d{8}-\d{4}\.db$/.test(f));
  assert.equal(baks.length, 1, '只在真的要迁移时备份一次');
  assert.equal(scalar(path.join(tmp, baks[0]!), 'pragma user_version'), '0', '备份是迁移前的库');
  assert.equal(Number(scalar(path.join(tmp, baks[0]!), 'select count(*) from node')), before, '旧数据一条不动');
  assert.equal(s.tree.size, before + 1, '含根节点，旧数据一条不动');
  s.db.close();
  const s2 = new Store(db);
  assert.equal(s2.tree.size, before + 1);
  assert.equal(fs.readdirSync(tmp).filter(f => /^加备注关联标签前-\d{8}-\d{4}\.db$/.test(f)).length, 1, '重复启动不重复备份');
  s2.db.close();

  // 2. 六种操作的撤销与重做（反操作严格可逆；一批里多条合并撤销）
  const d = backup(realDb, 'ops'); const st = new Store(d);
  st.editAs([{ k: 'add', n: node('ra', ROOT, '甲') }, { k: 'add', n: node('rb', ROOT, '乙') }, { k: 'add', n: node('rc', ROOT, '丙') }], '你', 'setup');
  const ops: Op[] = [
    { k: 'note', id: 'ra', v: '第一行\n第二行' },
    { k: 'url', id: 'ra', v: 'https://example.com/a' },
    { k: 'tag', id: 'ra', v: 3 },
    { k: 'rel-add', r: { id: 're1', a: 'ra', b: 'rb', kind: 'support', note: '支撑', gone: false } },
  ];
  const beforeState = JSON.stringify([st.tree.get('ra'), st.relsOf()]);
  const r1 = st.editAs(ops, 'AI', 'batch-1'); assert.deepEqual(r1.bad, []);
  const r2 = st.editAs([{ k: 'rel-note', id: 're1', v: '改成补充' }], 'AI', 'batch-1'); assert.deepEqual(r2.bad, []);
  const r3 = st.editAs([{ k: 'rel-del', id: 're1' }], 'AI', 'batch-1'); assert.deepEqual(r3.bad, []);
  const all: Op[] = [...r1.done, ...r2.done, ...r3.done];
  assert.equal(st.tree.get('ra')?.note, '第一行\n第二行');
  assert.equal(st.tree.get('ra')?.url, 'https://example.com/a');
  assert.equal(st.tree.get('ra')?.tag, 3);
  assert.equal(st.relsOf().length, 0);
  const afterState = JSON.stringify([st.tree.get('ra'), st.relsOf()]);
  // 一批里多条合并撤销：undoAI 一次退回整批，再重做精确回到撤前
  assert.equal(st.undoAI('batch-1').length, 6, '一批多条合并撤销');
  assert.equal(JSON.stringify([st.tree.get('ra'), st.relsOf()]), beforeState, '撤销回到整批之前');
  for (const op of all) assert.equal(apply(st.tree, op, st.rels).ok, true, '重做 ' + op.k);
  assert.equal(JSON.stringify([st.tree.get('ra'), st.relsOf()]), afterState, '重做精确还原');
  // 六种操作逐条的反操作严格可逆（含删关联撤销后回来、改关联说明撤销后回来）
  const stOne = new Store(backup(realDb, 'one'));
  stOne.editAs([{ k: 'add', n: node('ra', ROOT, '甲') }, { k: 'add', n: node('rb', ROOT, '乙') }], '你', 's');
  const snap = (): string => JSON.stringify([stOne.tree.get('ra'), stOne.relsOf()]);
  stOne.editAs([ops[3]!], '你', 'seed'); // 先放一条关联线，下面单独验改说明与删关联
  const one = (op: Op): void => {
    const was = snap(), r = stOne.editAs([op], 'AI', 'one'); assert.deepEqual(r.bad, [], op.k);
    assert.notEqual(snap(), was, '操作确实生效 ' + op.k);
    const back = JSON.parse(String((stOne.db.prepare('select back from log order by rev desc limit 1').get() as any).back)) as Op;
    assert.equal(apply(stOne.tree, back, stOne.rels).ok, true, '反操作生效 ' + op.k);
    assert.equal(snap(), was, '逐条精确可逆 ' + op.k);
  };
  for (const op of [...ops.slice(0, 3), { k: 'rel-note', id: 're1', v: '改成补充' } as Op, { k: 'rel-del', id: 're1' } as Op]) one(op);
  one({ k: 'rel-add', r: { id: 're2', a: 'ra', b: 'rb', kind: 'contra', note: '矛盾', gone: false } });
  stOne.db.close();

  // 3. 删节点、合并节点时关联线的处理；改名、移动、文档重扫不影响
  st.editAs([{ k: 'note', id: 'rb', v: '乙备注' }, { k: 'tag', id: 'rb', v: 2 },
    { k: 'rel-add', r: { id: 'rAB', a: 'ra', b: 'rb', kind: 'support', note: '支撑', gone: false } },
    { k: 'rel-add', r: { id: 'rBC', a: 'rb', b: 'rc', kind: 'rel', note: '相关', gone: false } },
    { k: 'rel-add', r: { id: 'rAC', a: 'ra', b: 'rc', kind: 'rel', note: '旧线', gone: false } }], '你', 'links');
  const pick = (id: string): Rel | undefined => st.relsOf().find(x => x.id === id);
  assert.equal(st.relsOf().length, 3);
  st.editAs([{ k: 'set', id: 'rb', f: { gone: true } }], '你', 'del-b');
  assert.equal(pick('rAB'), undefined, '节点删了，关联线隐藏');
  assert.equal(pick('rBC'), undefined); assert.equal(pick('rAC')?.note, '旧线');
  st.editAs([{ k: 'set', id: 'rb', f: { gone: false } }], '你', 'un-del-b');
  assert.equal(pick('rAB')?.note, '支撑', '撤销删节点，关联线跟着回来');
  assert.equal(pick('rBC')?.note, '相关');
  st.editAs([{ k: 'set', id: 'rb', f: { gone: true, to: 'ra' } }], '你', 'merge-b');
  assert.equal(pick('rAB'), undefined, '两端合成一条，这条线丢掉');
  assert.equal(pick('rBC')?.a, 'ra', '合并后改指向并入的那条');
  assert.equal(st.relsOf().filter(x => x.a === 'ra' && x.b === 'rc' && x.kind === 'rel').length, 1, '并到同一对同一类型只剩一条');
  st.editAs([{ k: 'set', id: 'rb', f: { gone: false, to: '' } }, { k: 'set', id: 'rb', f: { p: 'ra', t: '乙改名' } }], '你', 'restore');
  assert.equal(pick('rAB')?.note, '支撑');
  st.sync([node('ra', ROOT, '甲'), node('rb', 'ra', '乙改名'), node('rc', ROOT, '丙')], 'x');
  assert.equal(st.tree.get('rb')?.note, '乙备注', '文档重扫不改备注');
  assert.equal(st.tree.get('rb')?.tag, 2, '文档重扫不改标签');
  assert.equal(pick('rAB')?.a, 'ra'); assert.equal(pick('rAB')?.b, 'rb', '关联线仍挂在原编号上');
  st.db.close();

  // 4. 老界面写请求不冲掉新字段；全文索引能搜到备注并标明命中栏
  const d2 = backup(realDb, 'compat'); const st2 = new Store(d2);
  st2.editAs([{ k: 'add', n: node('ca', ROOT, '测试标题') }, { k: 'note', id: 'ca', v: '这里有个独特词：紫晶石' }, { k: 'url', id: 'ca', v: '/tmp/a' }, { k: 'tag', id: 'ca', v: 5 }], '你', 'c1');
  st2.edit([{ k: 'set', id: 'ca', f: { t: '新标题', s: 'ok' } }], 'old-ui');
  assert.equal(st2.tree.get('ca')?.note, '这里有个独特词：紫晶石', '老界面 set 不冲掉备注');
  assert.equal(st2.tree.get('ca')?.url, '/tmp/a'); assert.equal(st2.tree.get('ca')?.tag, 5);
  const hits = st2.find('紫晶石'); assert.equal(hits.length, 1); assert.equal(hits[0]?.field, '备注'); assert.equal(hits[0]?.id, 'ca');
  st2.db.close();

  // 5. 旧版代码（5fd46e1）起服务连迁移后的库副本：读、写、撤销都正常
  const oldDir = path.join(tmp, 'old'), oldDb = backup(realDb, 'old');
  fs.mkdirSync(oldDir); fs.mkdirSync(path.join(tmp, 'empty-apps'));
  execFileSync('sh', ['-c', `git -C '${root}' archive 5fd46e1 app | tar -x -C '${oldDir}'`]);
  for (const f of ['agents.json', 'sources.json']) {
    const from = [path.join(root, 'app', f), path.join(path.dirname(path.dirname(mainDb)), f)].find(x => fs.existsSync(x));
    if (from) fs.copyFileSync(from, path.join(oldDir, 'app', f));
  }
  const newStore = new Store(oldDb); const live = [...newStore.tree.values()].find(n => n.id !== ROOT && !n.gone)!;
  newStore.editAs([{ k: 'note', id: live.id, v: '旧版别抹掉我' }, { k: 'tag', id: live.id, v: 4 }], '你', 'pre-old'); newStore.db.close();
  // 服务启动前放一条旧格式的 AI 批次，后面由旧版服务自己撤销（单写入者）
  const sOld = new (await import(path.join(oldDir, 'app/store.ts'))).Store(oldDb);
  sOld.save([{ k: 'set', id: live.id, f: { t: '旧版 AI 改' } }], [{ k: 'set', id: live.id, f: { t: '旧版写回' } }], 'AI', 'old-ai'); sOld.db.close();
  const oldPort = await freePort(), oldProc = await start(path.join(oldDir, 'app'), oldPort, { XIANGDAO_DB: oldDb, XIANGDAO_APPS: path.join(tmp, 'empty-apps') });
  try {
    const all = await get(oldPort, '/all'); assert.equal(all.nodes.length, Number(scalar(oldDb, 'select count(*) from node where gone=0')) + 1, '旧版读图正常');
    const edited = await post(oldPort, '/ops', { me: 'old', batch: 'old-1', ops: [{ k: 'set', id: live.id, f: { t: '旧版写回' } }] });
    assert.deepEqual(edited.bad, []); assert.equal((await get(oldPort, '/all')).nodes.find((n: any) => n.id === live.id).t, '旧版写回');
    const undone = await post(oldPort, '/undo-ai', { batch: 'old-ai' }); assert.equal(undone.n, 1, '旧版撤销正常 ' + JSON.stringify(undone));
    assert.equal((await get(oldPort, '/all')).nodes.find((n: any) => n.id === live.id).t, '旧版写回');
  } finally { oldProc.kill(); }
  const afterOld = new Store(oldDb);
  assert.equal(afterOld.tree.get(live.id)?.note, '旧版别抹掉我', '旧版写回不抹掉备注');
  assert.equal(afterOld.tree.get(live.id)?.tag, 4, '旧版写回不抹掉颜色标签');
  afterOld.db.close();

  // 6. 真服务接口 + MCP read + 写回原文档不动（临时项目文档，字节对比）
  const proj = path.join(tmp, 'proj'); fs.mkdirSync(path.join(proj, '测试组/测试项目/docs'), { recursive: true });
  const docFile = path.join(proj, '测试组/测试项目/docs/HANDOFF.md');
  const docText = '# 下一步\n- **测试条目** 这是原文档的一句话，别动我\n# 别踩的坑\n- 坑的内容\n';
  fs.writeFileSync(docFile, docText);
  const svcDb = path.join(tmp, 'svc.db');
  execFileSync('sqlite3', [svcDb, `create table node(id text primary key,p text,o real,t text,s text,q text,who text,src text,pend int,gone int);
    insert into node values('d:seed',null,0,'桌面 APP','','','你','',0,0);`]);
  const port = await freePort(), newDir = path.join(tmp, 'new');
  fs.cpSync(here, newDir, { recursive: true });
  for (const f of ['agents.json', 'sources.json']) {
    const from = [path.join(root, 'app', f), path.join(path.dirname(path.dirname(mainDb)), f)].find(x => fs.existsSync(x));
    if (from) fs.copyFileSync(from, path.join(newDir, f));
  }
  const svc = await start(newDir, port, { XIANGDAO_DB: svcDb, XIANGDAO_APPS: proj, XIANGDAO_DOWNLOADS: path.join(tmp, 'dl'), XIANGDAO_PROJECT: path.join(tmp, 'empty-apps') });
  try {
    let docId = '';
    for (let i = 0; i < 40; i++) { const all = await get(port, '/all'); docId = all.nodes.find((n: any) => n.t.includes('测试条目'))?.id ?? ''; if (docId) break; await wait(100); }
    assert(docId, '临时项目文档读到图上 ' + JSON.stringify((await get(port, '/all')).nodes.filter((n: any) => n.t.includes('测试')).slice(0, 5)));
    const bytes = fs.readFileSync(docFile);
    const r = await post(port, '/detail', { act: 'note', id: docId, v: '这条备注只进库' });
    assert.deepEqual(r.bad, '');
    assert.equal((await post(port, '/detail', { act: 'url', id: docId, v: 'https://a.b' })).bad, '');
    assert.equal((await post(port, '/detail', { act: 'tag', id: docId, v: 6 })).bad, '');
    const otherId = (await get(port, '/all')).nodes.find((n: any) => n.t === '坑的内容')?.id ?? '';
    assert(otherId, '找到同一张图里的另一条');
    const rel = await post(port, '/detail', { act: 'rel-add', a: docId, b: otherId, kind: 'rel', note: '连到坑' });
    assert(rel.id, '加关联返回编号');
    assert.equal((await post(port, '/detail', { act: 'rel-note', id: rel.id, v: '改过的说明' })).bad, '');
    await wait(1200); // 等 toDocs / soon 可能触发
    assert.deepEqual(fs.readFileSync(docFile), bytes, '改备注、链接、标签、关联线后原文档字节完全不变');
    const all = await get(port, '/all');
    const got = all.nodes.find((n: any) => n.id === docId);
    assert.equal(got.note, '这条备注只进库'); assert.equal(got.url, 'https://a.b'); assert.equal(got.tag, 6);
    assert(all.rels.some((x: any) => x.id === rel.id && x.note === '改过的说明'));
    assert.equal((await get(port, '/find?q=' + encodeURIComponent('只进库'))).hits.some((h: any) => h.id === docId && h.field === '备注'), true, '查找能搜到备注并标明备注命中');
    const rpc = async (name: string, args: any): Promise<string> => (await post(port, '/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } })).result.content[0].text;
    const txt = await rpc('read', { map: '测试项目' });
    assert(txt.includes('这条备注只进库') && txt.includes('颜色标签 6') && txt.includes('改过的说明'), 'MCP read 带上备注、标签、关联线：' + txt.slice(-400));
    assert.equal((await post(port, '/ops', { me: 'old', batch: 'old-2', ops: [{ k: 'set', id: docId, f: { s: 'ok' } }] })).bad.length, 0);
    const after = (await get(port, '/all')).nodes.find((n: any) => n.id === docId);
    assert.equal(after.note, '这条备注只进库', '老界面 /ops 不冲掉新字段');
    assert.equal((await post(port, '/detail', { act: 'rel-del', id: rel.id })).bad, '');
    assert.equal((await get(port, '/all')).rels.some((x: any) => x.id === rel.id), false, '删关联生效');
    // ⌘Z / ⌘⇧Z（/undo-last、/redo）对来自文档的条目：撤销与重做之后原文档也跟着对（只写在副本目录下）
    const R = async (id: string, t: string): Promise<void> => { assert.equal((await post(port, '/ops', { me: 'w', batch: 'w-' + t, ops: [{ k: 'set', id, f: { t } }] })).bad.length, 0); await wait(1500); };
    await R(otherId, '坑改了名'); assert(fs.readFileSync(docFile, 'utf8').includes('坑改了名'), '改名写回了文档');
    const U = await post(port, '/undo-last', {}); await wait(1500); assert.equal(U.n, 1);
    assert(fs.readFileSync(docFile, 'utf8').includes('坑的内容') && !fs.readFileSync(docFile, 'utf8').includes('坑改了名'), '撤销后原文档回到原样');
    assert.equal((await post(port, '/redo', {})).n, 1); await wait(1500);
    assert(fs.readFileSync(docFile, 'utf8').includes('坑改了名'), '重做后原文档跟着改回');
  } finally { svc.kill(); }
  fs.rmSync(tmp, { recursive: true, force: true });
  console.log('通过：迁移与备份、六种操作撤销重做、删/合并关联线、旧代码兼容、原文档不动、接口与 MCP');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await run();
