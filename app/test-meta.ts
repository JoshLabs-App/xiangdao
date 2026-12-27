// 任务标记（截止日期、进度、优先级）、概要、存档点、历史记哪家 AI 的数据层验收：
// 全部在临时目录、库副本和另开端口上跑，不碰 app/data/ 的真数据。
import assert from 'node:assert/strict';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import net from 'node:net';
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { Store, aiId } from './store.ts';
import { apply, ROOT, type Node, type Op } from './core.ts';
import { exportRich, importRich, type RichItem } from './import.ts'; import { soft } from './soft.ts';

const here = import.meta.dirname, root = path.resolve(here, '..');
const OLD = '1580ba3'; // 本批之前的提交（库版本 1）：旧版兼容、改前性能都用它
const mainDb = process.env.XIANGDAO_TEST_REAL_DB ?? '/Users/you/Desktop/APP/商用软件/想到/app/data/xiangdao.db'; // 上线闸门里指向「上线前备份」这份副本，测试碰不到真库
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'xiangdao-meta-'));
let seq = 0;
const wait = (ms: number): Promise<void> => new Promise(r => setTimeout(r, ms));
const scalar = (f: string, sql: string): string => execFileSync('sqlite3', [f, sql], { encoding: 'utf8' }).trim();
const freePort = (): Promise<number> => new Promise((ok, no) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = (s.address() as net.AddressInfo).port; s.close(() => ok(p)); }); s.on('error', no); });
async function start(dir: string, port: number, env: Record<string, string>): Promise<ChildProcess> {
  const p = spawn(process.execPath, [path.join(dir, 'server.ts')], { env: { ...process.env, PORT: String(port), ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = ''; p.stdout?.on('data', d => log += d); p.stderr?.on('data', d => log += d);
  for (let i = 0; i < 500; i++) { try { if ((await fetch(`http://127.0.0.1:${port}/health`)).ok) return p; } catch { /* 还没起 */ } await wait(60); }
  p.kill(); throw new Error('服务没起来：' + log.slice(-1200));
}
const post = async (port: number, u: string, d: unknown, headers: Record<string, string> = {}): Promise<any> => (await fetch(`http://127.0.0.1:${port}${u}`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(d) })).json();
const get = async (port: number, u: string): Promise<any> => (await fetch(`http://127.0.0.1:${port}${u}`)).json();
const node = (id: string, p: string, t: string, o = 1): Node => ({ id, p, o, t, s: '', q: '', who: '你', src: '', pend: false, gone: false, to: '' });
const conf = (dir: string): void => { for (const f of ['agents.json', 'sources.json']) { const from = [path.join(root, 'app', f), path.join(path.dirname(path.dirname(mainDb)), f)].find(x => fs.existsSync(x)); if (from) fs.copyFileSync(from, path.join(dir, f)); } };

export async function run(): Promise<void> {
  // 开源快照无历史：旧提交不在仓里时跳过旧版兼容验收（本机完整仓照常跑）
  try { execFileSync('git', ['-C', root, 'cat-file', '-e', '1580ba3^{commit}'], { stdio: 'ignore' }); }
  catch { console.log('跳过：旧提交 1580ba3 不在仓里（开源快照无历史）'); return; }
  // 改前的代码（库版本 1）解出来，用它造「迁移前」的库、起旧版服务
  const oldDir = path.join(tmp, 'old'); fs.mkdirSync(oldDir); fs.mkdirSync(path.join(tmp, 'empty-apps'));
  execFileSync('sh', ['-c', `git -C '${root}' archive ${OLD} app | tar -x -C '${oldDir}'`]); conf(path.join(oldDir, 'app'));
  const { Store: OldStore } = await import(path.join(oldDir, 'app/store.ts'));
  const realV1 = (): string => { // 真库已被壳迁移过就用迁移前留的备份（版本 1 的真数据）
    const dir = path.dirname(mainDb), cand = [mainDb, ...(fs.existsSync(dir) ? fs.readdirSync(dir).filter(x => /^加任务标记概要存档前-.*\.db$/.test(x)).sort().reverse().map(x => path.join(dir, x)) : [])];
    return cand.find(f => fs.existsSync(f) && scalar(f, 'pragma user_version') === '1') ?? '';
  };
  const v1db = (name: string, n = 0): string => { // 版本 1 的库：真库是版本 1 就用它的副本，否则用旧代码造一份
    const f = path.join(tmp, name + '-' + (++seq) + '.db');
    const real = realV1();
    if (real) execFileSync('sqlite3', [real, `.backup '${f}'`]);
    else { const s = new OldStore(f); s.editAs([{ k: 'add', n: node('seed', ROOT, '迁移前的条目') }, { k: 'add', n: node('seed2', 'seed', '迁移前的下级') }], '你', 'seed'); s.db.close(); }
    if (n) execFileSync('sqlite3', [f, `with recursive c(i) as (select 1 union all select i+1 from c where i<${n}) insert or replace into node_base(id,p,o,t,s,q,who,src,pend,gone) select 'big'||i, case when i%50=1 then 'root' else 'big'||(i-1-(i-1)%50+1) end, i, '大图条目'||i,'','','你','',0,0 from c`]);
    return f;
  };

  // 1. 迁移幂等 + 一次备份 + 完整性（版本 1 的库副本上做）
  const db = v1db('mig'), before = Number(scalar(db, 'select count(*) from node'));
  assert.equal(scalar(db, 'pragma user_version'), '1');
  const sum0 = scalar(db, 'select count(*), sum(o), length(group_concat(t)) from node_base');
  const s = new Store(db);
  assert.equal(scalar(db, 'pragma user_version'), '2');
  const baks = () => fs.readdirSync(tmp).filter(f => /^加任务标记概要存档前-\d{8}-\d{4}(-\d+)?\.db$/.test(f));
  assert.equal(baks().length, 1, '只在真的要迁移时备份一次');
  const bak = path.join(tmp, baks()[0]!);
  assert.equal(scalar(bak, 'pragma user_version'), '1', '备份是迁移前的库');
  assert.equal(scalar(bak, 'select count(*), sum(o), length(group_concat(t)) from node_base'), sum0, '备份里旧数据一条不少');
  assert.equal(scalar(bak, 'pragma integrity_check'), 'ok');
  assert.equal(scalar(db, 'pragma integrity_check'), 'ok');
  assert.equal(scalar(db, 'select count(*), sum(o), length(group_concat(t)) from node_base'), sum0, '迁移后旧数据一条不动');
  assert.equal(Number(scalar(db, 'select count(*) from node')), before);
  for (const t of ['node_task', 'brace', 'snap']) assert.equal(scalar(db, `select count(*) from sqlite_master where name='${t}'`), '1', '新表 ' + t);
  assert(scalar(db, "select group_concat(name) from pragma_table_info('log')").split(',').includes('ai'), 'log 加了 ai 列');
  s.db.close(); new Store(db).db.close();
  assert.equal(baks().length, 1, '重复启动不重复迁移、不重复备份');
  // 从没迁移过的库：一次迁到最新，只备份一次（沿用第一版的名字）
  const f0 = path.join(tmp, 'v0.db'); execFileSync('sqlite3', [f0, `create table node(id text primary key,p text,o real,t text,s text,q text,who text,src text,pend int,gone int);
    create table log(rev integer primary key,at text,by text,batch text,op text,back text,undone int default 0);
    insert into node values('x','root',0,'老条目','','','你','',0,0);`]);
  const had0 = fs.readdirSync(tmp).filter(f => /^加备注关联标签前-/.test(f)).length;
  new Store(f0).db.close();
  assert.equal(scalar(f0, 'pragma user_version'), '2');
  assert.equal(fs.readdirSync(tmp).filter(f => /^加备注关联标签前-/.test(f)).length - had0, 1, '版本 0 的库一次迁完，只备份一次');

  // 2. 三种标记：设置、清除、撤销、重做；不合规的退回
  const st = new Store(v1db('ops'));
  st.editAs([{ k: 'add', n: node('ta', ROOT, '甲') }, { k: 'add', n: node('tb', ROOT, '乙', 2) }], '你', 'setup');
  const canon = (x: unknown): string => JSON.stringify(x, (_, v) => v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a < b ? -1 : 1)) : v);
  const snap = (): string => canon([st.tree.get('ta'), st.tree.get('tb')]);
  const mk: Op[] = [{ k: 'due', id: 'ta', v: '2026-12-31' }, { k: 'prog', id: 'ta', v: 50 }, { k: 'pri', id: 'ta', v: 2 }];
  for (const op of mk) {
    const was = snap(), r = st.editAs([op], '你', 'one-' + op.k); assert.deepEqual(r.bad, [], op.k);
    assert.notEqual(snap(), was, '生效 ' + op.k);
    const back = JSON.parse(String((st.db.prepare('select back from log order by rev desc limit 1').get() as any).back)) as Op;
    assert.equal(apply(st.tree, back).ok, true); assert.equal(snap(), was, '反操作精确还原 ' + op.k);
    assert.equal(apply(st.tree, op).ok, true);
  }
  assert.equal(st.tree.get('ta')?.due, '2026-12-31'); assert.equal(st.tree.get('ta')?.prog, 50); assert.equal(st.tree.get('ta')?.pri, 2);
  assert.equal(st.editAs([{ k: 'prog', id: 'tb', v: 0 }], '你', 'p0').done.length, 1); assert.equal(st.tree.get('tb')?.prog, 0, '进度 0 和没设不是一回事');
  for (const bad of [{ k: 'due', id: 'ta', v: '2026-02-30' }, { k: 'due', id: 'ta', v: '明天' }, { k: 'prog', id: 'ta', v: 30 }, { k: 'pri', id: 'ta', v: 6 }, { k: 'pri', id: 'ta', v: 0 }, { k: 'due', id: ROOT, v: '2026-01-01' }, { k: 'pri', id: 'nope', v: 1 }] as Op[])
    assert.equal(st.editAs([bad], '你', 'bad').done.length, 0, '退回 ' + JSON.stringify(bad));
  // 一批多条 + 清除，整批撤销与重做
  const full = snap();
  const r = st.editAs([{ k: 'due', id: 'ta', v: null }, { k: 'prog', id: 'ta', v: null }, { k: 'pri', id: 'ta', v: null }, { k: 'pri', id: 'tb', v: 1 }], 'AI', 'clear', 'Claude Code');
  assert.equal(r.done.length, 4); assert.equal(st.tree.get('ta')?.due, undefined); assert.equal('prog' in st.tree.get('ta')!, false, '没设的不带字段');
  assert.equal(st.undoAI('clear').length, 4); assert.equal(snap(), full, '整批撤销');
  assert.equal(st.undoLast().batches.length, 1); // 撤掉 p0
  assert.equal(st.redoTo().ops.length, 1);
  assert.equal(snap(), full, '重做回来');
  // 持久化：重新打开库
  const reopened = new Store(path.join(tmp, fs.readdirSync(tmp).find(f => f.startsWith('ops-'))!));
  assert.equal(reopened.tree.get('ta')?.due, '2026-12-31'); assert.equal(reopened.tree.get('ta')?.prog, 50); assert.equal(reopened.tree.get('ta')?.pri, 2); reopened.db.close();

  // 3. 查找按有无标记筛
  assert.deepEqual(st.find('', { has: ['due'] }).map(h => h.id), ['ta']);
  assert.equal(st.find('', { has: ['prog'] }).length, 2 - (st.tree.get('tb')?.prog === undefined ? 1 : 0));
  assert.equal(st.find('', { no: ['due'] }).some(h => h.id === 'ta'), false);
  assert.equal(st.find('甲', { has: ['pri'] }).length, 1); assert.equal(st.find('乙', { has: ['due'] }).length, 0);

  // 4. 历史记哪家 AI；老记录空
  const hist = st.history(50);
  assert.equal(aiId('Claude Code'), 'claude'); assert.equal(aiId('CodeBuddy'), 'workbuddy'); assert.equal(aiId('opencode-cli'), 'opencode'); assert.equal(aiId(''), '');
  assert.equal(hist.find(h => h.batch === 'clear')?.ai, 'claude'); assert.equal(hist.find(h => h.batch === 'setup')?.ai, '', '老记录和人改的是空');
  assert.equal(scalar(path.join(tmp, fs.readdirSync(tmp).find(f => f.startsWith('ops-'))!), "select count(*) from log where batch='clear' and ai='claude'"), '4');

  // 5. 概要：加、改字、删；撤销重做；节点增删移动时的处理
  const bs = new Store(v1db('brace'));
  bs.editAs([{ k: 'add', n: node('bpar', ROOT, '容器', 9999) }, ...['b1', 'b2', 'b3', 'b4', 'b5'].map((id, i) => ({ k: 'add', n: node(id, 'bpar', id, i + 1) }) as Op), { k: 'add', n: node('c1', 'b1', '下级') }], '你', 'bsetup');
  const B = (id: string, a: string, b: string, text = ''): Op => ({ k: 'brace-add', br: { id, parent: 'bpar', a, b, text, gone: false } });
  assert.deepEqual(bs.editAs([B('br1', 'b2', 'b4', '一句结论')], '你', 'bx').bad, []);
  assert.deepEqual(bs.bracesOf().map(x => [x.a, x.b, x.ids.join(), x.text]), [['b2', 'b4', 'b2,b3,b4', '一句结论']]);
  for (const bad of [B('x1', 'b4', 'b2'), B('x2', 'b1', 'c1'), B('x3', 'b2', 'zz'), B('x4', 'b2', 'b4'), { k: 'brace-add', br: { id: 'x5', parent: 'b1', a: 'b2', b: 'b3', text: '', gone: false } } as Op, { k: 'brace-add', br: { id: 'x6', parent: 'bpar', a: 'b1', b: 'b1', text: 'x'.repeat(501), gone: false } } as Op])
    assert.equal(bs.editAs([bad], '你', 'bad').done.length, 0, '退回 ' + JSON.stringify(bad));
  assert.equal(bs.editAs([B('br0', 'b1', 'b1')], '你', 'single').done.length, 1, '一条也能加概要');
  // 单条逐种操作可逆
  const bsnap = (): string => canon([...bs.braces.values()]);
  for (const op of [{ k: 'brace-text', id: 'br1', v: '改过的话' }, { k: 'brace-del', id: 'br1' }] as Op[]) {
    const was = bsnap(); assert.equal(bs.editAs([op], 'AI', 'o-' + op.k).done.length, 1);
    const back = JSON.parse(String((bs.db.prepare('select back from log order by rev desc limit 1').get() as any).back)) as Op;
    assert.equal(apply(bs.tree, back, bs.rels, bs.braces).ok, true); assert.equal(bsnap(), was, '逐条精确可逆 ' + op.k);
    assert.equal(apply(bs.tree, op, bs.rels, bs.braces).ok, true);
  }
  assert.equal(bs.bracesOf().some(x => x.id === 'br1'), false, '删掉的概要不显示');
  assert.equal(bs.undoLast().batches.length, 1); assert.equal(bs.bracesOf().find(x => x.id === 'br1')?.text, '改过的话');
  assert.equal(bs.undoLast().batches.length, 1); assert.equal(bs.bracesOf().find(x => x.id === 'br1')?.text, '一句结论'); assert.equal(bs.redoTo().ops.length, 1);
  const ids = (id = 'br1'): string => bs.bracesOf().find(x => x.id === id)?.ids.join() ?? '(隐藏)';
  assert.equal(ids(), 'b2,b3,b4');
  bs.editAs([{ k: 'add', n: node('bn', 'bpar', '新插入', 3.5) }], '你', 'ins'); assert.equal(ids(), 'b2,b3,bn,b4', '括着的中间新插入的兄弟并入');
  bs.editAs([{ k: 'add', n: node('bo', 'bpar', '外面', 0.5) }, { k: 'add', n: node('bp', 'bpar', '外面后', 9) }], '你', 'ins2'); assert.equal(ids(), 'b2,b3,bn,b4', '括着的两头外面新插入的不并入');
  bs.editAs([{ k: 'set', id: 'b3', f: { gone: true } }], '你', 'del-mid'); assert.equal(ids(), 'b2,bn,b4', '中间删了，其余照括');
  bs.editAs([{ k: 'set', id: 'b2', f: { gone: true } }], '你', 'del-a'); assert.equal(ids(), 'bn,b4', '第一条删了，范围照原来的位置缩小');
  bs.editAs([{ k: 'set', id: 'b4', f: { gone: true } }, { k: 'set', id: 'bn', f: { gone: true } }], '你', 'del-rest'); assert.equal(ids(), '(隐藏)', '全删了就隐藏，不物理删');
  assert.equal(scalar(path.join(tmp, fs.readdirSync(tmp).find(f => f.startsWith('brace-'))!), "select count(*) from brace where id='br1'"), '1');
  for (let i = 0; i < 4; i++) bs.undoLast(); assert.equal(ids(), 'b2,b3,bn,b4', '撤销删除，概要回来');
  bs.editAs([{ k: 'set', id: 'b2', f: { p: 'b5', o: 1 } }], '你', 'move-a'); assert.equal(ids(), '(隐藏)', '第一条被移去别处，概要隐藏');
  bs.undoLast(); assert.equal(ids(), 'b2,b3,bn,b4', '撤销移动，概要回来');
  bs.editAs([{ k: 'set', id: 'b2', f: { o: 9.5 } }], '你', 'reorder'); assert.equal(ids(), '(隐藏)', '顺序倒过来变得不相邻，概要隐藏');
  bs.undoLast(); assert.equal(ids(), 'b2,b3,bn,b4');
  bs.editAs([{ k: 'set', id: 'b3', f: { o: 99 } }], '你', 'out'); assert.equal(ids(), 'b2,bn,b4', '兄弟被拖到范围外，自然不在括里');
  bs.undoLast();
  bs.editAs([{ k: 'set', id: 'b4', f: { gone: true, to: 'b5' } }], '你', 'merge'); assert.equal(ids(), 'b2,b3,bn', '括着的并去别处，等同删');
  bs.undoLast();
  bs.editAs([{ k: 'add', n: node('d1', 'b5', '孙') }, { k: 'add', n: node('d2', 'b5', '孙二', 2) }], '你', 'kids');
  bs.editAs([{ k: 'brace-add', br: { id: 'br2', parent: 'b5', a: 'd1', b: 'd2', text: '', gone: false } }], '你', 'br2'); bs.editAs([{ k: 'set', id: 'b5', f: { gone: true } }], '你', 'del-parent');
  assert.equal(ids('br2'), '(隐藏)', '上级删了，概要隐藏'); bs.undoLast(); assert.equal(ids('br2'), 'd1,d2');
  // 重新打开库，概要还在
  const bsFile = path.join(tmp, fs.readdirSync(tmp).find(f => f.startsWith('brace-'))!);
  const bs2 = new Store(bsFile); assert.equal(bs2.bracesOf().find(x => x.id === 'br1')?.ids.join(), 'b2,b3,bn,b4'); bs2.db.close();

  // 6. 存档点：给此刻起名，点它 = 撤到这里；删存档点只删标记
  const ss = new Store(v1db('snap'));
  ss.editAs([{ k: 'add', n: node('s1', ROOT, '存档前') }], '你', 'e1');
  const sp = ss.snapAdd(''); assert(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(sp.name), '默认名是日期时间'); assert.equal(sp.log, ss.rev);
  const named = ss.snapAdd('第一版定稿'); assert.equal(ss.snaps()[0]?.name, '第一版定稿');
  ss.editAs([{ k: 'set', id: 's1', f: { t: '存档后改的' } }, { k: 'due', id: 's1', v: '2027-01-01' }], 'AI', 'e2', 'codex'); ss.editAs([{ k: 'add', n: node('s2', ROOT, '存档后加的', 2) }], '你', 'e3');
  const logN = Number(scalar(path.join(tmp, fs.readdirSync(tmp).find(f => f.startsWith('snap-'))!), 'select count(*) from log'));
  const back = ss.snapUndo(sp.id); assert.equal(back.none, false); assert.deepEqual(back.batches.sort(), ['e2', 'e3']);
  assert.equal(ss.tree.get('s1')?.t, '存档前'); assert.equal(ss.tree.get('s1')?.due, undefined); assert.equal(ss.tree.get('s2')?.gone, true, '撤到存档点');
  assert.equal(ss.redoTo().batches.length >= 1, true, '撤回的能重做');
  assert.equal(ss.snapDel(named.id), true); assert.equal(ss.snaps().length, 1); assert.equal(ss.snapUndo(named.id).none, true);
  assert.equal(Number(scalar(path.join(tmp, fs.readdirSync(tmp).find(f => f.startsWith('snap-'))!), 'select count(*) from log')) >= logN, true, '删存档点不动改动记录');
  assert.equal(scalar(path.join(tmp, fs.readdirSync(tmp).find(f => f.startsWith('snap-'))!), "select count(*) from snap where gone=1"), '1', '只是软删除');

  // 7. 导出导入往返：日期、进度、优先级、概要
  const items: RichItem[] = [{ t: '根', d: 0, key: 'r' }, { t: '甲', d: 1, key: 'a', due: '2026-12-31', prog: 75, pri: 1 }, { t: '乙', d: 1, key: 'b', prog: 0 }, { t: '乙下', d: 2, key: 'b1', pri: 5 }, { t: '丙', d: 1, key: 'c', due: '2027-02-03', sum: { n: 3, text: '这三条是一组' } }, { t: '丁', d: 1, key: 'e' }];
  for (const [kind, ext] of [['md', 'md'], ['opml', 'opml'], ['mm', 'mm'], ['xmind', 'xmind']] as const) {
    const buf = exportRich('图', items, kind), got = importRich('图.' + ext, buf).items;
    assert.equal(got.length, items.length, kind + ' 条数');
    for (const w of items) { const g = got.find(x => x.t === w.t)!; assert(g, kind + ' 有 ' + w.t); assert.equal(g.due, w.due, `${kind} ${w.t} 截止`); assert.equal(g.prog, w.prog, `${kind} ${w.t} 进度`); assert.equal(g.pri, w.pri, `${kind} ${w.t} 优先级`); assert.deepEqual(g.sum, w.sum, `${kind} ${w.t} 概要`); }
  }
  assert(exportRich('图', items, 'md').toString().includes('[截止:2026-12-31] [进度:75%] [优先:1]'), 'Markdown 行尾记号');

  // 8. 真服务：接口、MCP、写回原文档字节不变、老界面不冲掉新字段、旧版代码读写迁移后的库
  const proj = path.join(tmp, 'proj'); fs.mkdirSync(path.join(proj, '测试组/测试项目/docs'), { recursive: true });
  const docFile = path.join(proj, '测试组/测试项目/docs/HANDOFF.md');
  fs.writeFileSync(docFile, '# 下一步\n- **测试条目** 这是原文档的一句话，别动我\n- **第二条** 另一句\n- **第三条** 又一句\n# 别踩的坑\n- 坑的内容\n');
  const svcDb = path.join(tmp, 'svc.db'); { const sv = new OldStore(svcDb); sv.editAs([{ k: 'add', n: { ...node('d:seed', ROOT, '桌面 APP') } }], '你', 'seed'); sv.db.close(); }
  const port = await freePort(), newDir = path.join(tmp, 'new'); fs.cpSync(here, newDir, { recursive: true }); conf(newDir);
  const svc = await start(newDir, port, { XIANGDAO_DB: svcDb, XIANGDAO_APPS: proj, XIANGDAO_DOWNLOADS: path.join(tmp, 'dl'), XIANGDAO_PROJECT: path.join(tmp, 'empty-apps') });
  let kept: Buffer = Buffer.alloc(0);
  try {
    const find1 = async (t: string): Promise<string> => { for (let i = 0; i < 40; i++) { const id = (await get(port, '/all')).nodes.find((n: any) => n.t.includes(t))?.id ?? ''; if (id) return id; await wait(100); } throw new Error('没读到 ' + t); };
    const A = await find1('测试条目'), Bn = await find1('第二条'), C = await find1('第三条');
    const [lo, hi] = [Bn, C].sort(); // 文档条目的顺序号都是 0，同级顺序按编号排
    const bytes = fs.readFileSync(docFile);
    for (const x of [{ act: 'due', id: A, v: '2026-12-25' }, { act: 'prog', id: A, v: 25 }, { act: 'pri', id: A, v: 3 }]) assert.equal((await post(port, '/detail', x)).bad, '');
    assert.notEqual((await post(port, '/detail', { act: 'due', id: A, v: '2026-13-40' })).bad, '', '坏日期退回');
    const br = await post(port, '/detail', { act: 'brace-add', a: lo, b: hi, note: '这两条一起' }); assert.equal(br.bad, ''); assert(br.id);
    assert.equal((await post(port, '/detail', { act: 'brace-text', id: br.id, v: '改了话' })).bad, '');
    await wait(1300);
    assert.deepEqual(fs.readFileSync(docFile), bytes, '设标记、加概要后原文档字节完全不变');
    const all = await get(port, '/all'), got = all.nodes.find((n: any) => n.id === A);
    assert.equal(got.due, '2026-12-25'); assert.equal(got.prog, 25); assert.equal(got.pri, 3);
    assert.equal('due' in all.nodes.find((n: any) => n.id === Bn), false, '没设的不带字段');
    assert.deepEqual(all.braces.map((b: any) => [b.text, b.ids.length]), [['改了话', 2]]);
    assert.equal((await get(port, '/braces')).list.length, 1);
    assert.equal((await get(port, '/find?has=due')).hits.some((h: any) => h.id === A), true); assert.equal((await get(port, '/find?has=due,prog&q=' + encodeURIComponent('测试条目'))).hits.length, 1); assert.equal((await get(port, '/find?no=due&q=' + encodeURIComponent('测试条目'))).hits.length, 0); assert((await get(port, '/find?no=due&q=' + encodeURIComponent('第二条'))).hits.length >= 1);
    // 老界面的写请求（只带自己的字段）不冲掉新字段
    assert.equal((await post(port, '/ops', { me: 'old', batch: 'old-1', ops: [{ k: 'set', id: A, f: { s: 'ok' } }, { k: 'set', id: A, f: { t: '测试条目改名' } }] })).bad.length, 0);
    const after = (await get(port, '/all')).nodes.find((n: any) => n.id === A);
    assert.equal(after.due, '2026-12-25'); assert.equal(after.prog, 25); assert.equal(after.pri, 3, '老界面 /ops 不冲掉新字段'); await wait(1300);
    // MCP：握手认出是哪家，read 带上三项与概要，写入记到 log.ai
    const h = await fetch(`http://127.0.0.1:${port}/mcp`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 0, method: 'initialize', params: { protocolVersion: '2025-06-18', clientInfo: { name: 'codex-mcp-client', version: '1' } } }) });
    const sid = h.headers.get('mcp-session-id') ?? ''; assert(sid, '握手发会话号');
    const rpc = async (name: string, args: any, hs: Record<string, string> = { 'mcp-session-id': sid }): Promise<string> => (await post(port, '/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }, hs)).result.content[0].text;
    assert.equal((await rpc('detail', { act: 'pri', id: Bn, v: 1 })).startsWith('记下了 1'), true);
    const txt = await rpc('read', { map: '测试项目' });
    assert(txt.includes('截止 2026-12-25') && txt.includes('进度 25%') && txt.includes('优先级 3') && txt.includes('概要：') && txt.includes('改了话'), 'MCP read 带三项与概要：' + txt.slice(-500));
    const hist = (await get(port, '/history')).list; assert.equal(hist[0].ai, 'codex', '历史记哪家 AI'); assert.equal(hist.find((x: any) => x.batch === 'old-1')?.ai, '', '人改的没有');
    // 存档点接口 + 撤到存档点
    const sn = (await post(port, '/snap-add', { name: '加概要后' })).snap; assert.equal((await get(port, '/snaps')).list[0].name, '加概要后');
    assert.equal((await post(port, '/detail', { act: 'pri', id: Bn, v: 5 })).bad, '');
    assert.equal((await post(port, '/undo-to', { snap: sn.id })).n, 1); assert.equal((await get(port, '/all')).nodes.find((n: any) => n.id === Bn).pri, 1, '撤到存档点');
    assert.equal((await post(port, '/snap-del', { id: sn.id })).ok, true); assert.equal((await get(port, '/snaps')).list.length, 0);
    await wait(1300); kept = fs.readFileSync(docFile); assert.equal(kept.toString().includes('测试条目改名'), true, '改名照旧写回文档（只有标记不写回）');
    // 导出整张图（OPML）带上标记
    const ex = await post(port, '/export', { title: '测试项目', map: '测试项目', kind: 'opml' }); assert(ex.done, JSON.stringify(ex));
    const out = fs.readdirSync(path.join(tmp, 'dl')).find(f => f.endsWith('.opml'))!; assert(fs.readFileSync(path.join(tmp, 'dl', out), 'utf8').includes('_due="2026-12-25"'), '整图导出带日期');
  } finally { svc.kill(); }

  // 旧版代码（改前提交）连迁移后的库副本：读、写、撤销都正常，写回不抹掉新字段
  const oldDb = v1db('compat'); const mid = new Store(oldDb), live = [...mid.tree.values()].find(n => n.id !== ROOT && !n.gone)!;
  mid.editAs([{ k: 'due', id: live.id, v: '2026-12-31' }, { k: 'prog', id: live.id, v: 50 }, { k: 'pri', id: live.id, v: 2 }, { k: 'note', id: live.id, v: '旧版别抹掉备注' }], '你', 'pre-old');
  mid.editAs([{ k: 'brace-add', br: { id: 'ob', parent: live.p ?? ROOT, a: live.id, b: live.id, text: '旧版别抹掉概要', gone: false } }], '你', 'pre-old2'); mid.snapAdd('旧版别动我'); mid.db.close();
  const so = new OldStore(oldDb); so.save([{ k: 'set', id: live.id, f: { t: '旧版 AI 改' } }], [{ k: 'set', id: live.id, f: { t: '旧版写回' } }], 'AI', 'old-ai'); so.db.close();
  const oldPort = await freePort(), oldProc = await start(path.join(oldDir, 'app'), oldPort, { XIANGDAO_DB: oldDb, XIANGDAO_APPS: path.join(tmp, 'empty-apps') });
  try {
    assert.equal((await get(oldPort, '/all')).nodes.length, Number(scalar(oldDb, 'select count(*) from node where gone=0')) + 1, '旧版读图正常');
    assert.deepEqual((await post(oldPort, '/ops', { me: 'old', batch: 'old-1', ops: [{ k: 'set', id: live.id, f: { t: '旧版写回' } }] })).bad, []);
    assert.equal((await post(oldPort, '/undo-ai', { batch: 'old-ai' })).n, 1, '旧版撤销正常');
  } finally { oldProc.kill(); }
  const afterOld = new Store(oldDb);
  assert.equal(afterOld.tree.get(live.id)?.due, '2026-12-31'); assert.equal(afterOld.tree.get(live.id)?.prog, 50); assert.equal(afterOld.tree.get(live.id)?.pri, 2, '旧版写回不抹掉任务标记');
  assert.equal(afterOld.tree.get(live.id)?.note, '旧版别抹掉备注'); assert.equal(afterOld.bracesOf().length, 1, '旧版不动概要'); assert.equal(afterOld.snaps().length, 1, '旧版不动存档点'); afterOld.db.close();

  // 9. 十万条图：读图不比改前慢（改前代码与现在各读一次同一份库）
  const bigOld = v1db('big', 100000), bigNew = path.join(tmp, 'big-new.db'); fs.copyFileSync(bigOld, bigNew);
  const t1 = performance.now(); const nw = new Store(bigNew); const tNew = performance.now() - t1;
  assert(nw.tree.size > 100000); nw.db.close();
  let tOld = 1e9, tAgain = 1e9; // 新旧交替各量六次取最快：机器上别的东西在跑时单次会飘；第二次起不再迁移，才是日常的读图速度
  for (let i = 0; i < 6; i++) {
    let t = performance.now(); const a = new OldStore(bigOld); tOld = Math.min(tOld, performance.now() - t); a.db.close();
    t = performance.now(); const b = new Store(bigNew); tAgain = Math.min(tAgain, performance.now() - t); b.db.close();
  }
  soft(tAgain < tOld * 1.4 + 40, `十万条读图变慢了：改前 ${tOld.toFixed(0)}ms，现在 ${tAgain.toFixed(0)}ms`);
  console.log(`十万条图读库：改前 ${tOld.toFixed(0)} ms，改后（含首次迁移）${tNew.toFixed(0)} ms，改后（已迁移）${tAgain.toFixed(0)} ms`);

  // 10. 界面规则（纯逻辑）：日期快捷项、逾期、视角叠加、进度与状态联动、命令都在命令表里
  const task = await import('./web/task.js'), cmdSrc = fs.readFileSync(path.join(here, 'web/commands.js'), 'utf8');
  assert.equal(task.nextMonday('2026-12-23'), '2026-12-28'); assert.equal(task.nextMonday('2026-12-21'), '2026-12-28', '周一问下周一是下一个周一'); assert.equal(task.nextMonday('2026-12-27'), '2026-12-28');
  assert.deepEqual(task.quick('2026-12-23').map(x => x[1]), ['2026-12-23', '2026-12-24', '2026-12-28', '2026-12-30']);
  assert.equal(task.dueState('2026-12-22', '2026-12-23'), 'over'); assert.equal(task.dueState('2026-12-23', '2026-12-23'), 'today'); assert.equal(task.dueState('2026-12-30', '2026-12-23'), 'soon'); assert.equal(task.dueState('2026-12-31', '2026-12-23'), 'later');
  assert.equal(task.taskMatch({ due: '2026-12-01' }, 'overdue', '2026-12-23'), true); assert.equal(task.taskMatch({ due: '2026-12-01', prog: 100 }, 'overdue', '2026-12-23'), false, '做完的不算逾期'); assert.equal(task.taskMatch({ due: '2026-12-01', s: 'ok' }, 'overdue', '2026-12-23'), false);
  assert.equal(task.taskMatch({ due: '2026-12-25' }, 'soon', '2026-12-23'), true); assert.equal(task.taskMatch({ pri: 2 }, 'high'), true); assert.equal(task.taskMatch({ pri: 3 }, 'high'), false);
  assert.equal(task.mergeView('todo', 'overdue'), 'todo+overdue'); assert.equal(task.mergeView('todo+overdue', 'decide'), 'decide+overdue'); assert.equal(task.mergeView('todo+overdue', 'high'), 'todo+high'); assert.equal(task.mergeView('tag3+high', 'tag2'), 'tag2+high'); assert.equal(task.mergeView('todo+overdue', 'all'), 'all');
  const { viewMatch } = await import('./web/commands.js');
  assert.equal(viewMatch({ s: 'q', due: '2020-01-01' }, 'decide+overdue'), true); assert.equal(viewMatch({ s: 'q' }, 'decide+overdue'), false, '叠加要两边都符合'); assert.equal(viewMatch({ tag: 3, pri: 1 }, 'tag3+high'), true);
  const L = task.linkOf;
  assert.deepEqual(L({ s: '', who: '你' }, { prog: 100 }), { s: 'ok' }, '进度 100 同一批标成已定'); assert.deepEqual(L({ s: 'ok', prog: 100, who: '你' }, { prog: 50 }), { s: '' }, '进度离开 100，状态回到没标');
  assert.deepEqual(L({ s: 'ok', who: '你' }, { prog: 50 }), {}, '本来就是已定又没设过进度，设进度不动状态'); assert.deepEqual(L({ s: '', prog: 50, who: '你' }, { s: 'ok' }), { prog: 100 }, '标成已定且设过进度，进度补满');
  assert.deepEqual(L({ s: '', who: '你' }, { s: 'ok' }), {}, '没设过进度就不凭空加进度'); assert.deepEqual(L({ s: 'ok', prog: 100, who: '你' }, { s: 'q' }), { prog: null });
  assert.deepEqual(L({ s: '', who: '文档' }, { prog: 100 }), {}, '项目文档来的条目不联动（状态会写回原文档，任务标记只存想到的库里）');
  for (const id of ['task-due', 'task-prog', 'task-pri', 'task-clear', 'view-overdue', 'view-soon', 'view-high']) assert(cmdSrc.includes(`'${id}'`) || cmdSrc.includes(id), '命令表里有 ' + id);
  const ui = fs.readFileSync(path.join(here, 'web/task-ui.js'), 'utf8'); assert(!/#[0-9a-f]{3,8}\b/i.test(ui) && !/rgb\(/.test(ui), '任务标记界面不写死颜色');
  // 概要的界面逻辑：大纲里是括着最后一条之后的一行假行；导出图里括号包住成员和它们的下级
  for (const id of ['brace-add', 'brace-ai']) assert(cmdSrc.includes(id), '命令表里有 ' + id);
  const { withBraces, rangeRows, dropPlan } = await import('./web/outline.js'), { layout, draw } = await import('./web/export.js');
  const mkn = (t: string, c: any[] = []) => { const n: any = { id: t, t, c, p: null }; c.forEach(k => k.p = n); return n; };
  const k3 = mkn('三'), k2 = mkn('二', [k3]), k1 = mkn('一'), k4 = mkn('四'), top = mkn('上', [k1, k2, k4]);
  const nodes = [k1, k2, k3, k4], depths = [0, 0, 1, 0];
  const wb = withBraces(nodes, depths, [{ id: 'b1', text: '总结', ids: ['一', '二'] }]);
  assert.deepEqual(wb.nodes.map((n: any) => n.brace ? '概:' + n.t : n.t), ['一', '二', '三', '概:总结', '四'], '概要行排在最后一条被括的条连同它的下级之后');
  assert.deepEqual(wb.depths, [0, 0, 1, 0, 0]); assert.equal(withBraces(nodes, depths, []).nodes, nodes, '没有概要时不动');
  assert.deepEqual(rangeRows(wb.nodes, k1, k4).map((n: any) => n.t), ['一', '二', '三', '四'], '范围选择不含概要假行');
  assert.equal(dropPlan(wb.nodes, 3, .5, [k4], { open: () => true, home: top, under: () => false }), null, '不能把东西拖到概要行里');
  const lay = layout(top, (n: any) => n.c, (t: string) => t.length * 10, { braces: [{ ids: ['一', '二'], text: '总结' }] });
  assert.equal(lay.braces.length, 1); const w0 = layout(top, (n: any) => n.c, (t: string) => t.length * 10).w;
  assert(lay.braces[0].x > Math.max(...lay.boxes.filter((b: any) => ['一', '二', '三'].includes(b.t)).map((b: any) => b.x + b.w)), '括号在成员和它们下级的右边');
  assert(lay.w > w0, '导出图为括号和字加宽'); assert(lay.braces[0].y1 > lay.braces[0].y0);
  const calls: string[] = []; const g: any = new Proxy({}, { get: (_, k: string) => (k === 'measureText' ? () => ({ width: 10 }) : (...a: any[]) => { calls.push(k); }), set: () => true });
  draw(g, lay, { cw: 800, ch: 600, margin: 10 }, { paper: 'p', ink: 'i', soft: 's', ai: 'a', 'ai-bg': 'b', yes: 'y', ask: 'k', line: 'l' }, 'x'); assert(calls.includes('bezierCurveTo'), '导出时画出括号');
  // 历史面板：每行记哪家、存档点撤回的批次数
  const { whoOf, afterSnap } = await import('./web/panels.js');
  assert.equal(whoOf({ by: '你', ai: '' }), '你'); assert.equal(whoOf({ by: '文档', ai: '' }), '文档');
  assert.equal(whoOf({ by: 'AI', ai: 'codex' }), 'AI · Codex'); assert.equal(whoOf({ by: 'AI', ai: '' }), 'AI', '老记录没记哪家就只写 AI'); assert.equal(whoOf({ by: 'AI', ai: 'foo' }), 'AI · foo');
  const hl = [{ rev: 9, undone: false }, { rev: 8, undone: true }, { rev: 6, undone: false }, { rev: 3, undone: false }];
  assert.equal(afterSnap(hl, { log: 5 }), 2, '存档点之后还生效的批次'); assert.equal(afterSnap(hl, { log: 9 }), 0, '存档点就是现在：没有可撤的');
  const pnl = fs.readFileSync(path.join(here, 'web/panels.js'), 'utf8'); for (const k of ["'snap-add'", "'snap-del'", 'snap: snapId', "fetch('snaps')"]) assert(pnl.includes(k), '历史面板接了存档点：' + k);
  assert(!pnl.includes("'undo-snap'"), '回到存档点走撤到这里那一套，没有第二套恢复');
  const brSrc = fs.readFileSync(path.join(here, 'web/brace-ui.js'), 'utf8'); assert(!/#[0-9a-f]{3,8}\b/i.test(brSrc) && !/rgb\(/.test(brSrc), '概要界面不写死颜色');
  fs.rmSync(tmp, { recursive: true, force: true });
  console.log('通过：任务标记/概要/存档点/历史记哪家 AI 的数据层（迁移与备份、撤销重做、概要隐藏与并入、旧版兼容、原文档不动、导出导入、十万条不变慢）');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await run();
