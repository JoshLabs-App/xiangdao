// 本机服务：网页 + 接 AI（MCP）+ 推送。只监听 127.0.0.1。
import http from 'node:http'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { randomUUID } from 'node:crypto'; import { execFile, type ChildProcess } from 'node:child_process';
import { aiId, saveWhy, Store } from './store.ts'; import { take, outline, squash, findMap } from './lines.ts'; import { watch } from './watch.ts'; import { alive, apply, kids, ROOT, under, type Op, type RelKind } from './core.ts'; import { parse, kindOf } from './sources.ts'; import { isProject, linkTop, shelf, TALK, TOP, type Doc } from './board.ts'; import type { Node } from './core.ts'; import { owner, scan, spots, type Group, type Rules } from './scan.ts'; import { Mirror } from './mirror.ts'; import { desk } from './resume.ts'; import { Threads, type Thread } from './threads.ts'; import { Agents, type Desk } from './agent.ts'; import { Ais, find, HOSTS, hostOf } from './ai.ts'; import { follow, pageSum, parts, sumOf, wholeSum, type Hooks } from './update.ts'; import { boot } from './boot.ts'; import { bypass, gate as runGate, inspect, MAX_TRIES, readJson, RETRY, writeAtomic, type Upgrade } from './gate.ts'; import { backupOnce } from './backup.ts'; import { Versions, type Version } from './version.ts'; import * as talk from './talk.ts'; import { ABOUT, MARK } from './watch.ts'; import { block, lines as planned, moves, writeBack } from './plan.ts'; import * as nodeEdit from './node-edit.ts'; import { exportRich, exportText, importFile, importRich, type RichItem } from './import.ts'; import { cut, fileWhy, mark, move, paste, rename } from './docwrite.ts';
import { Backups, backupPlan } from './backup.ts'; import { localOpenable } from './open-guard.ts'; import { Templates } from './templates.ts'; import { AiGenerate, type Quick } from './ai-generate.ts'; import { AiActions } from './ai-actions.ts'; import { extractText } from './ai-longtext.ts'; import { fakeAis } from './ai-fake.ts'; import { urlKind } from './web/detail.js';
const here = import.meta.dirname, port = Number(process.env.PORT) || 4917;
const gateBoot = await boot(here, process.env.XIANGDAO_CODE ?? here, process.env.XIANGDAO_DB ?? path.join(here, 'data/xiangdao.db'), port); // 上线闸门：没过闸门的代码在这里就退出，不打开真库（第 79 节）
const dbFile = process.env.XIANGDAO_DB ?? path.join(here, 'data/xiangdao.db'), store = new Store(dbFile), base = process.env.XIANGDAO_APPS ?? path.resolve(here, '../../..');
const tpls = new Templates(path.join(path.dirname(dbFile), 'templates')); // 自己存的模板：数据库旁边的小文件，不进库
const code = process.env.XIANGDAO_CODE ?? here, versions = new Versions(path.dirname(dbFile)); let ver: Version | undefined; // 现在是第几版
const bk = backupPlan(dbFile, [path.join(here, 'data/xiangdao.db'), path.join(code, 'data/xiangdao.db')], process.env), backups = new Backups(store.db, dbFile, bk.dir, bk.on, st => push('backup', st), { first: Number(process.env.XIANGDAO_BACKUP_FIRST) || 15e3 }); // 每天一份库副本放工作区之外（第 78 节）
const renew = (): void => { try { ver = versions.use(wholeSum(here), here !== code); } catch (e) { console.log('版本记录没写进去：' + (e as Error).message); return; } console.log('版本 V' + String(ver.n).padStart(3, '0')); };
// 网页文件：闸门开着时只在启动和换页时读一次、放进内存，请求从内存给——没过闸门的改动，刷新页面也看不到
const webNames = ['index.html', ...parts], webMem = new Map<string, Buffer>(); let webSumMem = '';
const loadWeb = (): void => { webMem.clear(); for (const f of webNames) webMem.set(f, fs.readFileSync(path.join(here, 'web', f))); webSumMem = sumOf(webNames.map(f => [path.join(here, 'web', f), webMem.get(f) as Buffer])); };
if (gateBoot.gateOn) loadWeb();
const webFile = (f: string): Buffer => (gateBoot.gateOn ? webMem.get(f) : undefined) ?? fs.readFileSync(path.join(here, 'web', f)), pageNow = (): string => gateBoot.gateOn ? webSumMem : pageSum(here);
const glog = gateBoot.log, startSum = gateBoot.sum, diskSum = (): string => { try { return wholeSum(code); } catch { return ''; } };
const byNow = (): string => (gateBoot.gateOn ? bypass(gateBoot.support) : ''); // 旁路开关随时看：放上文件，下一次换版检查就不过闸门（不用重开服务）
const gateInfo = (): Record<string, unknown> => {
  const disk = gateBoot.gateOn ? diskSum() : '', rec = disk && disk !== startSum ? glog.get(disk) : undefined, up = gateBoot.gateOn ? readJson<Upgrade | null>(gateBoot.upPath, null).v : null;
  return { on: gateBoot.gateOn, bypass: byNow(), settled: !gateBoot.gateOn || !!byNow() || here !== code || (disk === startSum && glog.get(startSum)?.state === 'ok'), blockedNow: !!rec && rec.state !== 'ok', badLog: glog.bad,
    blocked: glog.blocked(3).map(r => ({ at: r.at, state: r.state, why: r.why, tries: r.tries, backup: r.backup })), upgrade: up?.state === 'handled' && !up.seen ? { kind: up.kind, outcome: up.outcome, backup: up.backup, aside: up.aside, wrote: up.wrote } : null };
};
const gitDir = fs.existsSync(path.join(code, '..', '.git', 'HEAD')) ? path.resolve(code, '..', '.git') : '';
const judge = async (sum: string): Promise<{ ok: boolean; why: string; wait?: number }> => { // 这一版能不能换：测试过的记着，没过的同一指纹不重跑，没跑完的隔 5 分钟再试、最多 6 次
  const rec = glog.get(sum); if (rec?.state === 'ok') return { ok: true, why: '' };
  if (rec?.state === 'fail') return { ok: false, why: rec.why };
  if (rec) { if (rec.tries >= MAX_TRIES) return { ok: false, why: rec.why + `（试了 ${MAX_TRIES} 次，已停下，再改文件才会重试）` }; const left = RETRY() - (Date.now() - rec.at); if (left > 0) return { ok: false, why: rec.why, wait: left }; }
  const r = await runGate({ code, sum, dbFile, db: store.db, backupDir: gateBoot.backupDir, gitDir, same: () => diskSum() === sum, log: glog, say: m => console.log(m) });
  console.log('闸门：' + (r.state === 'ok' ? '通过' : r.why)); return r.state === 'ok' ? { ok: true, why: '' } : { ok: false, why: r.why, wait: r.state !== 'fail' && r.tries < MAX_TRIES ? RETRY() : 0 };
};
const hooks: Hooks = !gateBoot.gateOn ? {} : {
  recheck: here !== code || gateBoot.unverified, // 被退回的旧版 / 硬开的没验过的版本：开机就去验主文件夹现在的代码
  gate: async (sum: string) => (byNow() ? { ok: true, why: '' } : judge(sum)),
  before: async (restart, sum) => { // 真换服务之前：真库先备份（上线前，另留最近 10 份），记下备份里的改动记录最大编号，供「新版没站住」时判断
    if (!restart) return '';
    const b = await backupOnce(store.db, dbFile, { dir: gateBoot.backupDir, prefix: '上线前', keep: 10 }); if (!b.ok || !b.file) return byNow() ? '' : '换版前真库备份没成功：' + b.why;
    const i = inspect(b.file); writeAtomic(gateBoot.upPath, { state: 'pending', to: sum, from: startSum, backup: b.file, rev: i.rev ?? 0, nodes: i.nodes, logs: i.logs, at: Date.now() } satisfies Upgrade); return '';
  },
};
const open = new Set<http.ServerResponse>();
const push = (type: string, data: unknown): void => { for (const s of open) s.write(`event: ${type}\ndata: ${JSON.stringify(data)}\n\n`); };
/** 老界面只认 add/set 两种 op：新字段的 op 另走 detail 事件，免得老界面合并时读 op.f 出错 */
const pushOps = (by: string, ops: readonly Op[]): void => {
  const old = ops.filter(o => o.k === 'add' || o.k === 'set'), fresh = ops.filter(o => o.k !== 'add' && o.k !== 'set');
  if (old.length) push('ops', { rev: store.rev, by, ops: old });
  if (fresh.length) push('detail', { rev: store.rev, by, ops: fresh });
};
const left = (): void => push('left', store.pending());
/** 真路径：记录按真路径归档，软链（/tmp → /private/tmp）先折算 */
const realOf = (p: string): string => { try { return fs.realpathSync(p); } catch { return p; } };
const readJsonOr = (f: string, fallback: unknown): unknown => { try { return JSON.parse(fs.readFileSync(path.join(here, f), 'utf8')); } catch { return fallback; } }; // 开源版：agents.json/sources.json 是本机配置，缺了用空配置起服务
const desks = readJsonOr('agents.json', []) as Desk[], ais = process.env.XIANGDAO_FAKE_AI ? fakeAis() : new Ais(), agents = new Agents(desks, store, base, port, path.dirname(dbFile), (t, d) => { push(t, d); if (t === 'busy') left(); }, ais);
const listAis = () => ais.look(), gen = new AiGenerate(store, push, listAis), actions = new AiActions(store, (a, s, k, o) => agents.quick(a, s, k, o), push, listAis);
const active = new Map<string, { kill: () => void; halted: () => boolean }>();
const quickFor = (job: string): Quick => (ask, system, key, opts) => {
  let cur: ChildProcess | undefined; const flag = { on: false };
  active.set(job, { kill: () => { flag.on = true; try { cur?.kill('SIGTERM'); } catch { /* 已经结束 */ } }, halted: () => flag.on });
  return agents.quick(ask, system, key, { child: p => { cur = p; opts?.child?.(p); }, halted: () => flag.on || !!opts?.halted?.() }).finally(() => active.delete(job));
};

const chats = new Map<string, Thread[]>(); // 每个项目最近的对话，新的在前
/** Claude 那边装了等话的钩子没有 */
const hooked = (): boolean => { try { return fs.readFileSync(process.env.XIANGDAO_HOOKS ?? path.join(os.homedir(), '.claude/settings.json'), 'utf8').includes('wake.sh'); } catch { return false; } };
const mirror = new Mirror(store.db, push, process.env.XIANGDAO_THREADS, undefined, { ais, side: () => agents.side });

// 他点头的计划、他新的摆法，写回项目的交接文档。只换自己那一段；试开新版（另用库、没指定目录）时不写
const mayWrite = !process.env.XIANGDAO_DB || !!process.env.XIANGDAO_APPS;
const testDb = !!process.env.XIANGDAO_DB && path.resolve(process.env.XIANGDAO_DB) !== path.join(here, 'data/xiangdao.db'); // 测试库：写回原文档只许写在 XIANGDAO_APPS 之下。真库副本里的「连着的文件夹」记的是真路径，不拦会改到真文档（12-22 审查时就误改过两处）
 let planT: NodeJS.Timeout | undefined;
const told = new Map<string, number>(), shown = new Map<string, string>(); // AI 已经知道到哪一步；上次写回的计划
function toPlan(): void {
  clearTimeout(planT); planT = setTimeout(() => {
    for (const { top, file, whole } of mayWrite ? agents.plans() : []) {
      const list = planned(store.tree, top.id), news = whole ? moves(store, top.id, store.seen(top.id)) : []; // 项目文档平时不碰：只写他点过头的计划
      if (!whole && shown.get(top.id) === list.join('\n')) continue;
      const r = file ? writeBack(file, block(list, news), !list.length && !news.length) : { wrote: false, bad: list.length ? '这个项目没有交接文档，计划先留在图上' : '' }, text = list.join('\n'), was = shown.get(top.id);
      if (agents.busy !== top.id) told.set(top.id, store.rev);
      shown.set(top.id, text); if (r.bad || (was !== undefined && was !== text)) push('plan', { bad: r.bad, n: list.length }); }
  }, 1500);
}
const maps = (): Set<string> => new Set(agents.maps()), placed = new Map<string, string>(); // 每个对话上次听到他点着哪条，没换就不重说
/** 右栏送话：带上他点着的那条；hand=把图上的改动一起交出去 */
function sayTo(x: { sid: string; text: string; node?: string; nodes?: string[]; hand?: string }): string {
  const ids = picked(x.nodes, x.node).filter(id => id !== x.hand), node = ids.join(','); // 同时点着几条，就一起带上
  const own = maps(), list = x.hand && own.has(x.hand) ? talk.news(store, x.hand, own) : [], spot = node && placed.get(x.sid) !== node ? nodeEdit.aboutMany(store.tree, ids, mapOf) : ''; // 换了一条才带整条思路，同一条不重带
  if (x.hand && !list.length && !x.text.trim()) return '图上没有新的改动'; const text = x.text.trim().slice(0, 8000) || (list.length ? '照我在图上改的做' : ''); if (!text) return '没有字';
  const about = [...(spot ? [spot] : []), ...(list.length ? [`他刚在图「${store.tree.get(x.hand ?? '')?.t ?? ''}」上亲手改的，新加的就是他要你做的；照着理解、照着做，看不懂的先问；上线、花钱、删除仍要他点头：`, ...list.map(l => '- ' + l)] : [])].join('\n');
  const was = list.length ? talk.heard(store, x.hand ?? '') : 0, bad = mirror.say(x.sid, text, about ? { about, map: list.length ? x.hand ?? '' : '', was } : undefined); if (bad) return bad;
  if (node) placed.set(x.sid, node); if (list.length) talk.hear(store, x.hand ?? '', store.rev); return '';
}
/** 右栏「新开一个对话」：在这张图（或项目）的文件夹里开，用右栏选的那家；没选就按可用顺序。先读交接，再接着他说的做 */
async function newThread(x: { node?: string; nodes?: string[]; text?: string }): Promise<{ bad?: string; sid?: string }> {
  const node = String(x.node ?? ''), p = talk.find(store.tree, node, maps(), chats, m => agents.home(m)); if (!p) return { bad: '这一条不属于哪个项目，没法新开对话' };
  // 开在项目的文件夹（对话记录按这个归到项目下面）；这张图自己的资料夹只在说明里告诉它
  let dir = ''; for (let n = store.tree.get(node); !dir && n && n.id !== ROOT; n = n.p === null ? undefined : store.tree.get(n.p)) { const d = places.get(n.id); if (d?.proj) dir = d.dir; } // 只认项目，不认大类和连着的文件夹本身
  const own = agents.home(p.anchor); dir ||= own; if (!dir) return { bad: '找不到这个项目的文件夹' };
  const ids = picked(x.nodes, x.node).filter(id => id !== p.anchor && !id.includes('/对话/')), said = String(x.text ?? '').trim().slice(0, 8000);
  const list = await ais.look(), want = agents.side || (list.find(a => !a.why && HOSTS.find(h => h.id === a.id)?.fresh)?.id ?? '');
  const pick = HOSTS.find(h => h.id === want), why = pick && list.find(a => a.id === want)?.why;
  if (!pick?.fresh) return { bad: want ? `${pick?.name ?? want} 还不能在这里新开对话，先用 WorkBuddy 或 Claude` : '没有能新开对话的 AI：要装好并登录 WorkBuddy 或 Claude' };
  if (why) return { bad: `${pick.name}${why}，新开不了。可以改成「自动」，由能用的那家开` }; // 点名的家不行就只说原因，不偷换
  const how = p.list[0] ? mirror.modeOf(p.list[0].id) : '', day = new Date().toLocaleDateString('zh-CN', { month: '2-digit', day: '2-digit' });
  const about = ['这是 JOSHUA 在「想到」右栏新开的对话，接着这个项目做。先读交接文档（docs/HANDOFF.md；没有就看 README 和最近的提交），' + (own && own !== dir ? `这张图的资料在 ${own}，` : '') + (said ? '然后照他说的做。' : '用几句话告诉他现在做到哪、下一步是什么，然后等他说。'), ...(ids.length ? ['', nodeEdit.aboutMany(store.tree, ids, mapOf)] : [])].join('\n');
  const sid = mirror.start(dir, `${p.name}：新对话 ${day}`, how, `${MARK}\n${said || '新开一个对话，接着这个项目做'}\n\n${ABOUT}\n${about}`, soon, want);
  if (ids.length) placed.set(sid, ids.join(',')); return { sid };
}
/** 网页送来的条目：单条 node 或多条 nodes，只留还在的，最多 20 条 */
const picked = (nodes: unknown, node: unknown): string[] => [...new Set((Array.isArray(nodes) && nodes.length ? nodes : node ? [node] : []).map(String))].filter(id => id !== ROOT && alive(store.tree, id)).slice(0, 20);
/** 这条归哪张图：最近的一张图，没有就取最上面那一级 */
function mapOf(node: string): string { const own = maps(); let map = ''; for (let n = store.tree.get(node); n && n.id !== ROOT; n = n.p === null ? undefined : store.tree.get(n.p)) { if (own.has(n.id)) return n.id; if (n.p === ROOT) map = n.id; } return map; }
const editing = new Set<string>();
/** 点哪条改哪条：AI 看懂整条线，只改这一块；整批算一次，能撤回 */
async function editNode(ids: string[], text: string, pend = false): Promise<{ bad?: string; reply?: string; sum?: string; batch?: string; ai?: string; miss?: string[] }> {
  if (!text) return { bad: '没有字' }; if (!ids.length) return { bad: '这一条不在了' }; if (ids.some(id => editing.has(id))) return { bad: '这一条正在改' };
  const node = ids.join(','), b = nodeEdit.briefMany(store.tree, ids, mapOf, text, store.rels); ids.forEach(id => editing.add(id)); push('node-edit', { node, busy: true });
  try {
    const r = await agents.quick(b.ask, nodeEdit.RULES, 'node-edit'); if (!r.ok) return { bad: r.err };
    if (!ids.every(id => alive(store.tree, id))) return { bad: '改的时候这一条被删了' };
    const x = nodeEdit.parse(store.tree, r.text, b.labels, () => 'a' + randomUUID().slice(0, 12), b.top, pend, store.rels, b.relLabels), batch = 'edit-' + randomUUID();
    store.save(x.ops, x.backs, 'AI', batch, r.ai); if (x.ops.length) { pushOps('AI', x.ops); left(); toPlan(); }
    return { reply: x.reply || (x.ops.length ? '改好了' : '没改什么'), sum: x.sum, batch: x.ops.length ? batch : '', ai: r.ai, miss: x.bad.slice(0, 5) };
  } finally { ids.forEach(id => editing.delete(id)); push('node-edit', { node, busy: false }); }
}
const HOW = `把这轮聊出来的结论记进「想到」。每轮一次，只写新增和改动，不要先读整张图，尽量和别的工具同一条消息里调用。每行一条：
图: 图名
+ 上级标题 > 新标题 |状态|原话片段
~ 旧标题 => 新标题 |状态|他的原话
! 他的原话片段 | 不用进图的原因
状态：ok 已定 / q 没想清楚 / why 依据 / no 放弃 / 空。标题最多 28 字，单看就懂。上级可省略。已定要引用户拍板的那句原话；没有用户原话的会画成虚线等他留下。
返回里说「他刚亲手摆的」时：新加的分类和清单就是他要做的事，照着做；看不懂的先问。再排一次先后：
= 要做的事 |为什么排这里（整份交齐；他写过的用他的原标题，直接算数；你自己添的会画虚线等他点头）
= 先不做 > 那件事 |为什么
! 摆法 | 不用改计划的原因
完成: 计划或他清单里的那条 | 怎么检查过的`;
function record(text: string, ai = ''): string {
  const r = take(store.tree, text, store.turns(), () => 'a' + randomUUID().slice(0, 12), id => agents.plans().some(p => p.top.id === id));
  store.save(r.ops, r.backs, 'AI', randomUUID(), ai); store.skip(r.skips); if (r.planned) store.see(r.planned, told.get(r.planned) ?? store.rev);
  const name = /^图[:：]\s*(.+)$/m.exec(text)?.[1], top = name && findMap(store.tree, name), news = top && agents.plans().some(p => p.top.id === top.id) ? moves(store, top.id, store.seen(top.id)) : [];
  if (top && news.length) { told.set(top.id, store.rev); talk.hear(store, top.id, store.rev); }
  toPlan();
  if (r.ops.length) pushOps('AI', r.ops);
  left();
  const p = store.pending();
  return [`收下 ${r.done} 条`, ...(news.length ? [`他刚亲手摆的（新加的就是他要做的；按先后用 = 行整份交一次，或用「! 摆法 | 原因」说明不用排）：`, ...news.slice(0, 20).map(x => '- ' + x)] : []), ...(r.bad.length ? ['退回：', ...r.bad] : []), ...(p.length ? [`他还有 ${p.length} 句没收进图也没登记：`, ...p.slice(-5).map(t => '「' + t.text.replace(/\s+/g, ' ').slice(0, 40) + '」')] : [])].join('\n');
}
function read(map: string, node: string): string {
  const k = kids(store.tree), maps = k.get(ROOT) ?? [], m = findMap(store.tree, map, true);
  if (!map || !m) return '有这些图：\n' + [...maps.filter(n => n.id !== TOP), ...[...store.tree.values()].filter(n => isProject(n.id) && alive(store.tree, n.id))].map(n => '- ' + n.t).join('\n');
  const top = !node ? m.id : (() => { const walk = (id: string): string => { for (const n of k.get(id) ?? []) { if (squash(n.t).includes(squash(node))) return n.id; const x = walk(n.id); if (x) return x; } return ''; }; return walk(m.id) || m.id; })();
  const lines: string[] = [outline(store.tree, top, node ? 3 : 2)];
  const ids = new Set([...store.tree.values()].filter(n => alive(store.tree, n.id) && under(store.tree, n.id, top)).map(n => n.id));
  // 备注（超长截断）、链接、颜色标签
  const notes = [...ids].map(id => store.tree.get(id)!).filter(n => n.note || n.url || n.tag || n.due || n.prog !== undefined || n.pri).map(n => {
    const s = String(n.note ?? '').replace(/\s+/g, ' '), note = s ? '：备注「' + s.slice(0, 120) + (s.length > 120 ? '…' : '') + '」' : '';
    return `- ${n.t}${n.tag ? ' [颜色标签 ' + n.tag + ']' : ''}${n.due ? ' [截止 ' + n.due + ']' : ''}${n.prog !== undefined ? ' [进度 ' + n.prog + '%]' : ''}${n.pri ? ' [优先级 ' + n.pri + ']' : ''}${note}${n.url ? ' 链接：' + String(n.url).slice(0, 200) : ''}`;
  });
  if (notes.length) lines.push('', '备注、标签与任务标记：', ...notes.slice(0, 40));
  const brs = store.bracesOf().filter(b => ids.has(b.parent));
  if (brs.length) lines.push('', '概要：', ...brs.slice(0, 40).map(b => `- 「${(store.tree.get(b.a)?.t ?? '').slice(0, 20)}」到「${(store.tree.get(b.b)?.t ?? '').slice(0, 20)}」（共 ${b.ids.length} 条）：${b.text.replace(/\s+/g, ' ').slice(0, 100) || '（没写话）'}`));
  const rels = store.relsOf().filter(r => ids.has(r.a) && ids.has(r.b));
  if (rels.length) lines.push('', '关联线：', ...rels.slice(0, 40).map(r => `- 「${(store.tree.get(r.a)?.t ?? r.a).slice(0, 20)}」—[${r.kind}]—「${(store.tree.get(r.b)?.t ?? r.b).slice(0, 20)}」${r.note ? '：' + r.note.replace(/\s+/g, ' ').slice(0, 100) : ''}`));
  return lines.join('\n');
}
/** 备注/链接/颜色标签/关联线的六种写操作，网页与外部 AI 共用，一律走 store 的 log 与 back */
function applyDetail(x: { act?: string; by?: string; id?: string; a?: string; b?: string; kind?: string; v?: unknown; note?: string; parent?: string; ai?: string }, by: string, ai = ''): { bad: string; done: number; id?: string } {
  const ops: Op[] = [], id = String(x.id ?? '');
  if (x.act === 'note' || x.act === 'url' || x.act === 'tag') {
    const v = x.v === null || x.v === undefined || x.v === '' ? null : x.act === 'tag' ? Number(x.v) : String(x.v);
    ops.push({ k: x.act, id, v });
  } else if (x.act === 'due' || x.act === 'prog' || x.act === 'pri') { // 截止日期、进度、优先级：空就是清除
    const v = x.v === null || x.v === undefined || x.v === '' ? null : x.act === 'due' ? String(x.v) : Number(x.v);
    ops.push({ k: x.act, id, v } as Op);
  } else if (x.act === 'brace-add') { // 概要：括起同一父下 a 到 b 这几条；parent 不给就取 a 的上级
    const a = String(x.a ?? ''), pa = String(x.parent ?? store.tree.get(a)?.p ?? ''), rid = 'b' + randomUUID().slice(0, 12);
    ops.push({ k: 'brace-add', br: { id: rid, parent: pa, a, b: String(x.b ?? x.a ?? ''), text: String(x.note ?? ''), gone: false } });
  } else if (x.act === 'brace-text') ops.push({ k: 'brace-text', id, v: String(x.v ?? '') });
  else if (x.act === 'brace-del') ops.push({ k: 'brace-del', id });
  else if (x.act === 'rel-add') {
    const rid = 'r' + randomUUID().slice(0, 12);
    ops.push({ k: 'rel-add', r: { id: rid, a: String(x.a ?? ''), b: String(x.b ?? ''), kind: String(x.kind ?? 'rel') as RelKind, note: String(x.note ?? ''), gone: false } });
  } else if (x.act === 'rel-note') ops.push({ k: 'rel-note', id, v: String(x.v ?? '') });
  else if (x.act === 'rel-del') ops.push({ k: 'rel-del', id });
  else return { bad: '不认得这个操作', done: 0 };
  const r = store.editAs(ops, by, 'd-' + randomUUID(), by === 'AI' ? (x.ai ?? ai) : '');
  if (r.done.length) pushOps(by, r.done);
  return { bad: r.bad.join('；'), done: r.done.length, id: ops[0]?.k === 'rel-add' ? ops[0].r.id : ops[0]?.k === 'brace-add' ? ops[0].br.id : undefined };
}
type Rpc = { id?: string | number; method?: string; params?: { name?: string; protocolVersion?: string; arguments?: { text?: string; map?: string; node?: string; act?: string; id?: string; a?: string; b?: string; kind?: string; v?: unknown; note?: string; parent?: string; ai?: string }; clientInfo?: { name?: string } } };
function mcp(q: Rpc, ai = ''): unknown {
  const str = { type: 'string' }, a = q.params?.arguments ?? {};
  if (q.method === 'initialize') return { protocolVersion: q.params?.protocolVersion ?? '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'xiangdao', version: '0.1.0' }, instructions: '每轮讨论有结论时调用 record 一次。' };
  if (q.method === 'ping') return {};
  if (q.method === 'tools/list') return { tools: [
    { name: 'record', description: HOW, inputSchema: { type: 'object', properties: { text: str }, required: ['text'] } },
    { name: 'read', description: '看一张图的两层，带上备注（超长截断）、链接、颜色标签与关联线；给 node 就只看那一枝。平时不用先读。', inputSchema: { type: 'object', properties: { map: str, node: str } }, annotations: { readOnlyHint: true } },
    { name: 'detail', description: '设备注、链接、颜色标签、截止日期、进度、优先级，或画关联线、加概要。act 取 note/url/tag/due/prog/pri/rel-add/rel-note/rel-del/brace-add/brace-text/brace-del；due 的 v 写 YYYY-MM-DD，prog 的 v 只能是 0/25/50/75/100，pri 的 v 是 1（最高）到 5，v 给空就是清除；rel-add 用 a、b、kind（support/contra/rel）与 note；brace-add 用 a、b（同一父下相邻的第一条和最后一条的编号）与 note（一句结论，可空）；其余用 id 与 v。', inputSchema: { type: 'object', properties: { act: str, id: str, a: str, b: str, kind: str, v: {}, note: str }, required: ['act'] } }] };
  if (q.method === 'tools/call' && q.params?.name === 'record') return { content: [{ type: 'text', text: record(a.text ?? '', ai) }] };
  if (q.method === 'tools/call' && q.params?.name === 'read') return { content: [{ type: 'text', text: read(a.map ?? '', a.node ?? '') }] };
  if (q.method === 'tools/call' && q.params?.name === 'detail') { const r = applyDetail(a, 'AI', ai); return { content: [{ type: 'text', text: r.bad || `记下了 ${r.done} 处${r.id ? '，编号 ' + r.id : ''}` }] }; }
  return undefined;
}
const aiOfMcp = new Map<string, string>(); // MCP 会话号 → 哪一家 AI
const body = (q: http.IncomingMessage, max = 2e6): Promise<string> => new Promise((ok, no) => { const b: Buffer[] = []; let n = 0; q.on('data', (d: Buffer) => { n += d.length; if (n > max) { q.destroy(); no(new Error('太大')); } else b.push(d); }).on('end', () => ok(Buffer.concat(b).toString('utf8'))).on('error', no); });

http.createServer(async (q, s) => {
  // 别的网页不能偷读偷写：主机名必须是本机，带来源的必须是自己
  const host = q.headers.host ?? '', from = q.headers.origin;
  if (!/^(localhost|127\.0\.0\.1):\d+$/.test(host) || (from !== undefined && from !== 'http://' + host)) { s.writeHead(403).end(); return; }
  const json = (v: unknown, code = 200): void => { s.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(JSON.stringify(v)); };
  const u = (q.url ?? '/').split('?')[0];
  try {
    if (q.method === 'GET') {
      if (u === '/') { s.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' }).end(webFile('index.html').toString('utf8').replace('<html ', `<html data-v="${pageNow()}" `)); return; }
      if (u === '/all') return json({ rev: store.rev, nodes: [...store.tree.values()].filter(n => !n.gone), rels: store.relsOf(), ...(store.braces.size ? { braces: store.bracesOf() } : {}), left: store.pending(), desks: agents.maps(), plans: agents.plans().map(p => p.top.id), busy: agents.busy, spots: store.spots(), widths: store.widths() });
      if (u === '/history') return json({ rev: store.rev, list: store.history(200) });
      if (u === '/templates') return json({ list: tpls.list() });
      if (u === '/find') { const sp = new URL(q.url ?? '/', 'http://x').searchParams, list = (k: string): string[] => (sp.get(k) ?? '').split(',').filter(Boolean); return json({ hits: store.find(sp.get('q') ?? '', { has: list('has'), no: list('no') }) }); } // has=due,prog,pri / no=…：只要有（没有）这些标记的
      if (u === '/braces') return json({ rev: store.rev, list: store.bracesOf() });
      if (u === '/snaps') return json({ rev: store.rev, list: store.snaps() });
      if (u === '/health') return json({ app: 'xiangdao', page: pageNow(), v: { n: ver?.n ?? 0, at: ver?.at ?? 0 }, back: here !== code || (gateInfo().blockedNow as boolean), recent: versions.recent(9), backup: backups.state, gate: gateInfo() });
      if (u === '/backup') return json(backups.state);
      if (parts.includes(u.slice(1))) { s.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'no-store' }).end(webFile(u.slice(1))); return; }
      if (u === '/thread') { const k = new URL(q.url ?? '/', 'http://x').searchParams, sid = k.get('sid') ?? '', r = mirror.open(sid, k.has('more')), { host } = hostOf(sid); return json(r ? { ...r, hooked: hooked(), can: host.id === 'claude' ? hooked() : !!find(host.cmd) } : { bad: '找不到这个线程的记录' }); }
      if (u === '/threads') { const p = talk.find(store.tree, new URL(q.url ?? '/', 'http://x').searchParams.get('node') ?? '', maps(), chats, m => agents.home(m)); if (!p) return json(null);
        return json({ ...p, about: ABOUT, list: p.list.filter((t, i) => i < 30 || t.id === p.want).map(t => ({ id: t.id, title: t.title, at: t.at, ai: t.ai })), news: maps().has(p.anchor) ? talk.news(store, p.anchor, maps()) : [] }); }
      if (u === '/ais') return json(await agents.choices());
      if (u === '/talk') return json(agents.history(new URL(q.url ?? '/', 'http://x').searchParams.get('node') ?? ''));
      if (u === '/live') { s.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' }); s.write(`event: hello\ndata: ${JSON.stringify({ rev: store.rev, page: pageNow() })}\n\n`); open.add(s); q.on('close', () => open.delete(s)); return; }
      s.writeHead(u === '/mcp' ? 405 : 404).end(); return;
    }
    if (q.method !== 'POST' || !(q.headers['content-type'] ?? '').startsWith('application/json')) { s.writeHead(405).end(); return; }
    const d: unknown = JSON.parse(await body(q, u === '/export-file' ? 160e6 : u === '/import' || u === '/extract-text' ? 40e6 : u === '/ops' ? 30e6 : u === '/ai-generate' ? 8e6 : 2e6)); // 导入的文件大一些
    if (u === '/ops') {
      const x = d as { me: string; batch: string; ops: Op[] }, names = new Map(x.ops.flatMap(o => o.k === 'set' && o.f.t !== undefined ? [[o.id, store.tree.get(o.id)?.t ?? '']] : [])), r = store.edit(x.ops, x.batch);
      if (r.done.length) pushOps(x.me, r.done);
      const w = toDocs(r.done, names); if (w.wrote) soon(); if (w.said.length) push('docs', { said: w.said });
      if (r.done.some(o => o.k === 'set' && o.f.gone === false)) soon(); // 藏过的又放出来：这段时间文档里新写的补进来
      left(); toPlan(); return json({ rev: store.rev, bad: r.bad, docs: w.said });
    }
    if (u === '/detail') return json(applyDetail(d as Parameters<typeof applyDetail>[0], (d as { by?: string }).by === 'AI' ? 'AI' : '你'));
    if (u === '/width') { const x = d as { me: string; set: Record<string, unknown> }, set = store.width(x.set); if (Object.keys(set).length) push('width', { by: x.me, set }); return json({}); } // 每条多宽：同样不算改图
    if (u === '/place') { const x = d as { me: string; set: Record<string, unknown> }, set = store.place(x.set); if (Object.keys(set).length) push('place', { by: x.me, set }); return json({}); } // 自由布局的位置：只管画在哪，不算改图
    if (u === '/say') { const x = d as { node: string; text: string }; const bad = x.text.trim() ? agents.send(x.node, x.text.trim().slice(0, 8000)) : '没有字'; return json({ bad }); }
    if (u === '/wait') { const x = d as { sid: string; who: string }; mirror.wait(String(x.sid), String(x.who), s); return; }
    if (u === '/thread-new') { if (from === undefined) { s.writeHead(403).end(); return; } return json(await newThread(d as { node?: string; nodes?: string[]; text?: string })); }
    if (u === '/thread-say' || u === '/thread-drop' || u === '/thread-open') { // 能指挥 AI 干活的入口，只认自己的网页
      if (from === undefined) { s.writeHead(403).end(); return; }
      const x = d as { sid: string; id: string; text: string; node?: string; nodes?: string[]; hand?: string; took?: boolean };
      if (u === '/thread-drop') { const r = mirror.drop(x.id); if (!r.bad && !x.took) { placed.clear(); if (r.back) talk.hear(store, r.back.map, Math.min(r.back.was, talk.heard(store, r.back.map))); } return json({ bad: r.bad }); } // took：他自己拿去 AI 里发了
      if (u === '/thread-say') return json({ bad: sayTo(x) });
      const t = store.links(base).flatMap(l => threads.recent(realOf(l.path))).find(y => y.id === x.sid); if (!t) return json({ bad: '找不到这个线程' });
      const { host } = hostOf(t.id); // 在它自家的窗口里打开
      if (host.id === 'claude') { desk(t.id, t.cwd, w => { if (w) console.log('没能在 Claude 里打开', w); }); return json({ bad: '' }); } // 原来直接跑没有终端，claude --desktop 不肯开
      if (host.openApp) { execFile('open', ['-a', host.openApp]); return json({ bad: '', done: `打开了 ${host.openApp}（只是开了 app，没定位到这条对话）` }); }
      return json({ bad: `${host.name} 没有能打开的窗口` });
    }
    if (u === '/ai') { const x = d as { id: string; side?: boolean }; if (x.side) agents.side = String(x.id); else agents.pick = String(x.id); return json(await agents.choices()); }
    if (u === '/gate-ack') { const up = readJson<Upgrade | null>(gateBoot.upPath, null).v; if (up) writeAtomic(gateBoot.upPath, { ...up, seen: true }); return json({}); }
    if (u === '/backup-open') { fs.mkdirSync(backups.dir, { recursive: true, mode: 0o700 }); if (!process.env.XIANGDAO_NO_OPEN) execFile('open', [backups.dir]); return json({ bad: '' }); }
    if (u === '/open') { const p = places.get((d as { node: string }).node); if (!p) return json({ bad: '这个文件夹不在了' }); execFile('open', [p.dir]); return json({ bad: '' }); }
    // 打开备注里的链接：只收网址或本机绝对路径，和「打开文件夹」一样 execFile('open', [路径])，不给 shell 拼命令
    if (u === '/template-save') { const x = d as { name?: string; text?: string }; return json({ bad: tpls.save(x.name, x.text) }); }
    if (u === '/template-del') return json({ bad: tpls.del((d as { name?: string }).name) });
    if (u === '/open-url') { const v = String((d as { path?: string }).path ?? '').trim(); const kind = urlKind(v); if (!kind) return json({ bad: '只认网址或本机绝对路径' }); if (kind === 'jump') return json({ bad: '软件里的跳转，在图上点开，不交给系统打开' });
      let target = v;
      if (kind === 'local') { const r = localOpenable(v); if (typeof r === 'string') return json({ bad: r }); target = r.path; } // 校验和真正打开的是同一个解析后的路径
      const bad = await new Promise<string>(ok => execFile('open', [target], e => ok(e ? '没打开' : ''))); return json({ bad }); }
    if (u === '/link') { if (from === undefined) { s.writeHead(403).end(); return; } return json(await linkTo(d as { node: string; act: string; path?: string })); }
    if (u === '/import') { const x = d as { name: string; b64: string }; try { return json(importRich(String(x.name), Buffer.from(String(x.b64), 'base64'))); } catch (e) { return json({ bad: e instanceof Error ? e.message : '读不出来' }); } }
    if (u === '/export-file') { // 图片、PDF、SVG：网页画好整份文件，这里只管存到「下载」（Mac 壳和浏览器同一条路）
      const x = d as { title?: string; kind?: string; b64?: string }, kind = String(x.kind ?? ''), buf = Buffer.from(String(x.b64 ?? ''), 'base64');
      const magic: Record<string, (b: Buffer) => boolean> = { png: b => b.subarray(1, 4).toString() === 'PNG', pdf: b => b.subarray(0, 5).toString() === '%PDF-', svg: b => b.subarray(0, 120).toString().includes('<svg') || b.subarray(0, 60).toString().includes('<?xml') };
      if (!magic[kind] || !buf.length || !magic[kind](buf)) return json({ bad: '这份文件不对，没有存' });
      return json(saveOut(String(x.title ?? ''), '', kind as 'png' | 'pdf' | 'svg', buf));
    }
    if (u === '/export') { const x = d as { title: string; text: string; kind: string; map?: string }; return json(x.map ? exportMap(String(x.title ?? ''), String(x.map), String(x.kind ?? 'md')) : saveOut(String(x.title), String(x.text), x.kind === 'opml' ? 'opml' : 'md')); }
    if (u === '/stop') { agents.stop(); return json({}); }
    if (u === '/take-back') return json({ bad: await agents.undo((d as { id: string }).id) });
    if (u === '/node-edit') { if (from === undefined) { s.writeHead(403).end(); return; } const x = d as { node?: string; nodes?: string[]; text: string; pend?: boolean }; return json(await editNode(picked(x.nodes, x.node), String(x.text ?? '').trim().slice(0, 4000), !!x.pend)); }
    // 第三批 C：整图生成（保留/重试/丢弃）与右键 AI 一键动作；全部走用户自己的 AI，一次动作只调一次
    if (u === '/ai-gen-discard') {
      if (from === undefined) { s.writeHead(403).end(); return; }
      const x = d as { batch?: string; mapId?: string }, ops = store.undoAI(String(x.batch ?? ''));
      if (x.mapId && store.tree.has(x.mapId) && !(kids(store.tree).get(x.mapId) ?? []).length) {
        const op: Op = { k: 'set', id: x.mapId, f: { gone: true } }, back: Op = { k: 'set', id: x.mapId, f: { gone: false } };
        if (apply(store.tree, op).ok) { store.save([op], [back], '你', 'discard-' + randomUUID()); ops.push(op); }
      }
      if (ops.length) pushOps('undo', ops); left(); toPlan(); return json({ n: ops.length });
    }
    if (u === '/ai-generate' || u === '/ai-gen-cancel' || u === '/ai-gen-keep' || u === '/ai-action' || u === '/ai-action-apply' || u === '/ai-review-note' || u === '/ai-cancel') {
      if (from === undefined) { s.writeHead(403).end(); return; }
      if (u === '/ai-gen-cancel' || u === '/ai-cancel') {
        const job = String((d as { job?: string }).job ?? ''), at = active.get(job), ok = !!at || gen.cancel(job);
        at?.kill(); active.delete(job); gen.cancel(job); return json({ ok });
      }
      if (u === '/ai-gen-keep') return json({ n: gen.keep((d as { ids?: string[] }).ids ?? []) });
      if (u === '/ai-action-apply') {
        const x = d as { key?: string; adopt?: string[]; text?: string }, key = String(x.key ?? ''); return json(key.startsWith('note-') ? actions.applyNote(key, x.text) : actions.apply(key, x.adopt ?? []));
      }
      if (u === '/ai-review-note') return json(actions.reviewToNote(((d as { ids?: string[] }).ids ?? []).map(String)));
      if (u === '/ai-generate') {
        const x = d as { input?: string; title?: string; mode?: 'logic' | 'pros' | 'steps'; parent?: string; newMap?: boolean; job?: string }, job = String(x.job ?? randomUUID());
        return json(await gen.start({ input: String(x.input ?? ''), title: x.title ? String(x.title) : undefined, mode: x.mode, parent: x.parent, newMap: !!x.newMap, job }, quickFor(job)));
      }
      // /ai-action：补漏、总结、精简去重、分类整理
      const x = d as { act?: 'gaps' | 'summary' | 'brace' | 'dedup' | 'group' | 'note' | 'rels' | 'review' | 'review-all'; node?: string; job?: string };
      const act = x.act ?? 'gaps', node = String(x.node ?? ''), job = String(x.job ?? randomUUID());
      if (!['gaps', 'summary', 'brace', 'dedup', 'group', 'note', 'rels', 'review', 'review-all'].includes(act)) return json({ bad: '不认得这个动作' });
      return json(await actions.run(act, node, mapOf, quickFor(job)));
    }
    if (u === '/snap-add') return json({ snap: store.snapAdd(String((d as { name?: string }).name ?? '')) });
    if (u === '/snap-del') return json({ ok: store.snapDel(String((d as { id?: string }).id ?? '')) });
    if (u === '/undo-to' && (d as { snap?: string }).snap) { // 存档点：就是「撤到这里」那一套，只是起点换成存档点记下的 log 编号
      const names = new Map<string, string>(), r = store.snapUndo(String((d as { snap?: string }).snap), names);
      if (r.none) return json({ n: 0, bad: '这个存档点不在了' });
      let docs: string[] = []; if (r.ops.length) { pushOps('undo', r.ops); const w = toDocs(r.ops, names); docs = w.said; if (w.wrote) soon(); if (w.said.length) push('docs', { said: w.said }); }
      left(); toPlan(); return json({ n: r.batches.length, batches: r.batches, rev: store.rev, docs });
    }
    if (u === '/undo-to' || u === '/redo' || u === '/undo-last') { // 版本历史：撤到某一批 / 重做；和图上的撤销同一套 log
      const x = d as { batch?: string }, names = new Map<string, string>(), r = u === '/redo' ? store.redoTo(String(x.batch ?? ''), names) : u === '/undo-last' ? store.undoLast(names) : store.undoTo(String(x.batch ?? ''), names);
      let docs: string[] = []; if (r.ops.length) { pushOps('undo', r.ops); const w = toDocs(r.ops, names); docs = w.said; if (w.wrote) soon(); if (w.said.length) push('docs', { said: w.said }); }
      left(); toPlan(); return json({ n: r.batches.length, batches: r.batches, rev: store.rev, docs });
    }
    if (u === '/extract-text') { // 选文件生成：txt/md 直接读，docx 用本机 textutil，PDF 明说不支持
      if (from === undefined) { s.writeHead(403).end(); return; }
      const x = d as { name?: string; data?: string }; return json(await extractText(String(x.name ?? ''), Buffer.from(String(x.data ?? ''), 'base64')));
    }
    if (u === '/undo-ai') { const ops = store.undoAI(String((d as { batch?: string }).batch ?? '')); if (ops.length) pushOps('undo', ops); left(); toPlan(); return json({ n: ops.length }); }
    if (u === '/mcp') {
      const x = d as Rpc; if (x.id === undefined) { s.writeHead(202).end(); return; }
      // 哪一家 AI 在写：握手时记下客户端名并发一个会话号，之后的请求带回来；没握手的看 User-Agent；都认不出就空
      let ai = aiOfMcp.get(String(q.headers['mcp-session-id'] ?? '')) ?? '', sid = '';
      if (x.method === 'initialize') { ai = aiId((x.params as { clientInfo?: { name?: string } } | undefined)?.clientInfo?.name); sid = randomUUID(); aiOfMcp.set(sid, ai); if (aiOfMcp.size > 200) aiOfMcp.delete(aiOfMcp.keys().next().value as string); }
      ai ||= aiId(String(q.headers['user-agent'] ?? '').split(/[\s/]/)[0]);
      const r = mcp(x, ai === 'node' || ai === 'curl' ? '' : ai);
      s.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store', ...(sid ? { 'mcp-session-id': sid } : {}) }).end(JSON.stringify({ jsonrpc: '2.0', id: x.id, ...(r === undefined ? { error: { code: -32601, message: '没有这个方法' } } : { result: r }) })); return;
    }
    s.writeHead(404).end();
  } catch (e) { const why = q.method === 'POST' ? saveWhy(e) : ''; if (why) { console.log('没保存上：' + why + '（' + (e as Error).message + '）'); json({ error: (e as Error).message, bad: '没保存上：' + why, saved: false }, 500); } else json({ error: e instanceof Error ? e.message : '出错' }, 400); } // 写库失败：内存已由 Store 改回库里的样子，这里给界面一个明确的「没保存上」
}).listen(port, '127.0.0.1', () => { console.log('http://localhost:' + port); renew(); backups.start(); });
watch(store, process.env.XIANGDAO_PROJECT ?? path.dirname(code), left);
follow(here, code, process.env.XIANGDAO_SHELL === '1', () => agents.busy !== '', v => { if (gateBoot.gateOn) loadWeb(); renew(); push('page', v); }, hooks);
if (gateBoot.gateOn) { // 新版站稳 60 秒才算确认
  setTimeout(() => { const u = readJson<Upgrade | null>(gateBoot.upPath, null).v; if (u?.state === 'pending' && u.to === startSum) writeAtomic(gateBoot.upPath, { ...u, state: 'confirmed' }); }, Number(process.env.XIANGDAO_CONFIRM_MS) || 60e3).unref();
}
const rules = readJsonOr('sources.json', { hide: [], park: [], add: {}, name: {}, was: {} }) as Rules, threads = new Threads(process.env.XIANGDAO_THREADS);
const cache = new Map<string, { m: number; doc: Doc }>(), eyes = new Map<string, fs.FSWatcher>(), places = new Map<string, { dir: string; proj: boolean }>();
const ino = (dir: string): string => { try { return String(fs.statSync(dir).ino); } catch { return ''; } };
function readDoc(root: string, f: string): Doc[] {
  const full = path.join(root, f), old = cache.get(full);
  try { const m = fs.statSync(full).mtimeMs; if (old?.m === m) return [old.doc]; const doc = { file: f, parsed: parse(fs.readFileSync(full, 'utf8'), kindOf(f)) }; cache.set(full, { m, doc }); return [doc]; } catch { console.log('读不到', full); return old ? [old.doc] : []; }
}
function look(dirs: readonly string[]): void {
  const want = new Set(dirs);
  for (const [d, w] of eyes) if (!want.has(d)) { w.close(); eyes.delete(d); }
  for (const d of want) if (!eyes.has(d)) try {
    const w = fs.watch(d, (_, name) => { if (!name || /^(HANDOFF|OPEN-ITEMS|DECISIONS)\.md$/.test(name) || (!/(^|\/)docs$/.test(d) && !path.extname(name))) soon(); });
    w.on('error', () => { w.close(); eyes.delete(d); }); eyes.set(d, w);
  } catch { /* 正好没了，下次再看 */ }
}
/** 连着的文件夹叫什么：桌面上的写「桌面 APP」 */
const linkName = (dir: string): string => (path.dirname(dir) === path.join(os.homedir(), 'Desktop') ? '桌面 ' : '') + path.basename(dir);
const forced = new Set<string>(), last = new Map<string, Node[]>(); // 刚换过的不拦；读不到时先用上次的，不把图清掉
// 连着的文件夹就是项目清单：文件夹新建、改名、删掉，文档一改，图就跟着变（只读）。例外写在 sources.json
function readDocs(): void {
  const t = performance.now(), ls = store.links(base), want: Node[] = [], dirs: string[] = [], projects: Desk[] = []; let n = 0, stop = false;
  const scans = ls.map(l => ({ l, pre: l.id ? l.id + '~' : '', groups: scan(l.path, rules) }));
  const keys = store.keys(scans.flatMap(x => x.groups.flatMap(g => g.projects).map(p => ({ path: x.pre + p.dir, ino: ino(path.join(x.l.path, p.dir)) }))));
  chats.clear(); places.clear(); units.clear();
  const mine = new Set(desks.map(d => d.plan && path.resolve(base, d.plan))), was = JSON.stringify(agents.maps());
  scans.forEach(({ l, pre, groups }, i) => {
    const all = groups.flatMap(g => g.projects), top = linkTop(l.id), own = (id: string): boolean => l.id ? id.startsWith('d:' + pre) : !/^d:c\d+~/.test(id);
    const had = [...store.tree.values()].filter(x => isProject(x.id) && !x.gone && own(x.id)).length;
    if (!forced.has(l.id) && had && all.length < had / 2) { console.log(`「${l.path}」只读到 ${all.length} 个项目，原来有 ${had} 个，先不动这一枝`); const was = last.get(l.id); if (was) want.push(...was); else stop = true; return; } // 盘没插、没权限；刚开软件还没读到过就整张图都先不动
    const key = (p: { dir: string }): string => keys.get(pre + p.dir) ?? pre + p.dir;
    const rp = realOf(l.path); // /tmp 这类软链：记录里存的是真路径
    const by = new Map<string, Thread[]>(); for (const x of threads.recent(rp)) if (x.cwd === rp || x.cwd.startsWith(rp + '/') || x.cwd === l.path || x.cwd.startsWith(l.path + '/')) { const o = owner(groups, rules, rp, x.cwd); by.set(o, [...by.get(o) ?? [], x]); }
    chats.set('d:' + pre + 'loose', by.get('') ?? []); for (const p of all) chats.set('d:' + key(p), by.get(p.dir) ?? []);
    places.set(top, { dir: l.path, proj: false }); for (const g of groups) { places.set('d:' + pre + g.dir, { dir: path.join(l.path, g.dir), proj: false }); for (const p of g.projects) places.set('d:' + key(p), { dir: path.join(l.path, p.dir), proj: true }); }
    const nodes = shelf(groups, key, p => p.files.flatMap(f => readDoc(l.path, f)), by, { top, name: linkName(l.path), pre, o: i + 0.5 });
    const al = store.aliases();
    for (const x of nodes) { const at = x.id.indexOf('.md:'); if (x.who === '文档' && x.src.endsWith('.md') && at > 0) { const raw = x.id; x.id = al.get(raw) ?? raw; const file = path.join(l.path, x.src); if (!testDb || path.resolve(file).startsWith(path.resolve(base) + path.sep)) units.set(x.id, { file, key: raw.slice(at + 4), raw }); } }
    last.set(l.id, nodes); want.push(...nodes); n += all.length;
    projects.push(...all.filter(p => !p.parked).map(p => { const doc = p.files.find(f => f.endsWith('HANDOFF.md')), only = l.id ? undefined : rules.only?.[p.dir], abs = path.join(l.path, p.dir), plan = doc ? path.join(l.path, doc) : '';
      return { top: 'd:' + key(p), map: p.name, name: p.name, cwd: abs, read: abs, edit: {}, check: [], model: 'sonnet', about: p.files.map(f => f.slice(p.dir.length + 1)).join('、'), plan: plan && !mine.has(plan) ? plan : '', ...(only ? { only } : {}) }; }));
    dirs.push(...spots(groups).map(d => path.join(l.path, d)));
  });
  if (stop) return; forced.clear();
  const ops = store.sync(want, String(Date.now()));
  agents.projects = projects;
  for (const p of agents.projects) if (p.top && store.tree.has(p.top)) store.seen(p.top); // 他的摆法从现在算起
  if (ops.length) pushOps(ops.every(o => (o.k === 'add' ? o.n.id : o.id).includes(TALK)) ? '对话' : '文档', ops);
  if (was !== JSON.stringify(agents.maps())) { push('desks', { desks: agents.maps(), plans: agents.plans().map(p => p.top.id) }); toPlan(); }
  look(dirs);
  if (ops.length) console.log(`读 ${ls.length} 个文件夹 ${n} 个项目 ${Math.round(performance.now() - t)}ms，改 ${ops.length} 处`);
}
/** 导出到「下载」文件夹，在访达里点出来；同名的加 (2)(3) */
function saveOut(title: string, text: string, kind: 'md' | 'opml' | 'png' | 'pdf' | 'svg', buf?: Buffer): { bad?: string; done?: string } {
  if (!text.trim() && !buf) return { bad: '这一条是空的' };
  const dir = process.env.XIANGDAO_DOWNLOADS ?? path.join(os.homedir(), 'Downloads'), name = (title.replace(/[/\\:*?"<>|\n]/g, ' ').trim().slice(0, 60) || '想到'), ext = buf ? kind : kind;
  let f = path.join(dir, `${name}.${ext}`); for (let i = 2; fs.existsSync(f); i++) f = path.join(dir, `${name} (${i}).${ext}`);
  try { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(f, buf ?? exportText(title, text, kind as 'md' | 'opml')); } catch { return { bad: '存不进「下载」文件夹' }; }
  if (!process.env.XIANGDAO_DOWNLOADS) execFile('open', ['-R', f]); return { done: '存到「下载」：' + path.basename(f) };
}
/** 带备注、链接、颜色标签、关联线的整图导出（web 传 map 才走这条，老用法不变） */
function exportMap(title: string, map: string, kind: string): { bad?: string; done?: string } {
  const m = findMap(store.tree, map, true); if (!m) return { bad: '找不到这张图' };
  const k = kids(store.tree), items: RichItem[] = [], walk = (id: string, d: number): void => {
    for (const n of k.get(id) ?? []) { if (!alive(store.tree, n.id)) continue; items.push({ key: n.id, t: n.t, d, note: n.note || undefined, url: n.url || undefined, due: n.due, prog: n.prog, pri: n.pri, ...(sums.has(n.id) ? { sum: sums.get(n.id) } : {}) }); walk(n.id, d + 1); }
  };
  const sums = new Map<string, { n: number; text: string }>(); // 概要挂在被括起的最后一条上
  for (const b of store.bracesOf()) { const last = b.ids.at(-1); if (last && !sums.has(last)) sums.set(last, { n: b.ids.length, text: b.text }); }
  items.push({ key: m.id, t: m.t, d: 0, note: m.note || undefined, url: m.url || undefined, due: m.due, prog: m.prog, pri: m.pri }); walk(m.id, 1);
  const ids = new Set(items.map(x => x.key)), edges = store.relsOf().filter(r => ids.has(r.a) && ids.has(r.b)).map(r => ({ from: r.a, to: r.b, kind: r.kind, note: r.note || undefined }));
  const ext = kind === 'xmind' ? 'xmind' : kind === 'mm' || kind === 'freemind' ? 'mm' : kind === 'opml' ? 'opml' : 'md';
  return saveOut(title || m.t, '', ext, exportRich(title || m.t, items, ext, edges));
}
/** 弹出 Mac 的选文件夹窗口；测试时用 XIANGDAO_PICK 代替 */
const pick = (from: string): Promise<string> => process.env.XIANGDAO_PICK !== undefined ? Promise.resolve(process.env.XIANGDAO_PICK) : new Promise(ok => execFile('osascript', ['-e', `POSIX path of (choose folder with prompt "选一个文件夹，里面的项目会自动成图" default location (POSIX file ${JSON.stringify(from)}))`], { timeout: 600000 }, (e, out) => ok(e ? '' : out.trim().replace(/\/+$/, ''))));
/** 右键连着的文件夹：换文件夹、再连一个、断开。只改连到哪，不动文件夹里的东西 */
async function linkTo(x: { node: string; act: string; path?: string }): Promise<{ bad?: string; done?: string }> {
  const ls = store.links(base), l = ls.find(y => linkTop(y.id) === x.node);
  if (!l && x.act !== 'add') return { bad: '这一条不是连着的文件夹' };
  if (x.act === 'drop' && l) { if (ls.length < 2) return { bad: '只剩这一个，不能断开' }; store.setLink(l.id, ''); last.delete(l.id); readDocs(); return { done: '断开了，文件夹里的东西没动' }; }
  if (x.act !== 'swap' && x.act !== 'add') return { bad: '不认得' };
  const dir = x.path ? path.resolve(String(x.path)) : await pick(l?.path ?? os.homedir()); if (!dir) return {}; // 拖进窗口的文件夹，壳直接给路径
  try { if (!fs.statSync(dir).isDirectory()) return { bad: '选的不是文件夹' }; } catch { return { bad: '这个文件夹打不开' }; }
  if (ls.some(y => y.path === dir)) return { bad: '这个文件夹已经连着了' };
  if (x.act === 'swap' && l) { store.setLink(l.id, dir); forced.add(l.id); } else forced.add(store.addLink(dir));
  readDocs(); return { done: (x.act === 'swap' ? '换成了「' : '连上了「') + path.basename(dir) + '」' };
}
/** 图上删、改名文档里的一条：原文档当场跟着改；撤销就把删掉的原文放回（2026-12-18 JOSHUA「这里改，文档就改」）。分栏、项目删了仍只是藏 */
const units = new Map<string, { file: string; key: string; raw: string }>();
const LANE_NAMES = ['等你决定', '还没做完', '下一步', '别踩的坑', '已完成'] as const; // 「已完成」并了原来的「最近做了什么」「刚关掉的」，拖进去按做完写回
/** 写回原文档从不抛错、不让库和文档悄悄分叉：库里他的改动保留（不丢他的操作），没写成的每一条都说清「哪一条、为什么、现在什么状态」，随接口（docs）和事件一起报给界面 */
function toDocs(ops: readonly Op[], names: ReadonlyMap<string, string>): { wrote: boolean; said: string[] } {
  const said: string[] = [], gone = new Map<string, string[]>(), back: string[] = []; let wrote = false;
  if (!mayWrite) return { wrote, said };
  const T = (id: string): string => '「' + (store.tree.get(id)?.t ?? id).slice(0, 30) + '」';
  const miss = (id: string, why: string): void => { said.push(/只改了图/.test(why) ? T(id) + '：' + why : `${T(id)}没写回原文档：${why}；图上已改，原文档没改`); };
  for (const o of ops) {
    // 备注、链接、颜色标签、关联线只存在「想到」库里，不写回项目原文档（2026-12-22 JOSHUA）
    if (o.k !== 'set') continue;
    try {
      if (o.f.gone === true && !o.f.to) { const u = units.get(o.id); if (u) gone.set(u.file, [...gone.get(u.file) ?? [], o.id]); }
      else if (o.f.gone === false) back.push(o.id);
      else if (o.f.gone === undefined) {
        const u = units.get(o.id); if (!u) continue;
        if (o.f.t !== undefined) { const was = names.get(o.id) ?? ''; if (was !== o.f.t) { const r = rename(u.file, u.key, was, o.f.t); if (r.bad) miss(o.id, r.bad); else { wrote = true; store.alias(u.raw.slice(0, u.raw.length - u.key.length) + r.key, o.id); } } }
        if (o.f.s !== undefined) { const bad = mark(u.file, u.key, o.f.s); if (bad) miss(o.id, bad); else wrote = true; }
        if (o.f.p) { // 拖到同一个项目的别的分栏
          const top = o.id.slice(0, o.id.indexOf(':', 2)), lane = LANE_NAMES.find(L => o.f.p === top + '/' + L);
          if (lane) { const to = lane === '已完成' ? '刚关掉的' : lane, b = store.takeCut([o.id + '#搬'])[0];
            try { const r = move(u.file, u.key, to, b ? { at: b.at, lane: b.text } : undefined);
              if (r.keep) store.keepCut(o.id + '#搬', u.file, r.keep.at, r.keep.lane); else if (b && r.bad) store.keepCut(o.id + '#搬', b.file, b.at, b.text);
              if (r.bad) miss(o.id, r.bad); else wrote = true;
            } catch (e) { if (b) store.keepCut(o.id + '#搬', b.file, b.at, b.text); throw e; } }
        }
      }
    } catch (e) { miss(o.id, fileWhy(e)); }
  }
  for (const [file, ids] of gone) {
    try {
      const r = cut(file, ids.map(id => units.get(id)?.key ?? ''));
      for (const c of r.cuts) { const id = ids.find(i => units.get(i)?.key === c.key); if (id) store.keepCut(id, file, c.at, c.text); }
      said.push(...r.bad.map(b => `${ids.map(T).join('')}文档里没删成：${b}；图上已删`)); if (r.cuts.length) wrote = true; // 删成了不另说，免得盖掉「撤销」那条提示
    } catch (e) { for (const id of ids) miss(id, fileWhy(e)); }
  }
  const put = new Map<string, { key: string; at: number; text: string }[]>();
  for (const c of store.takeCut(back)) put.set(c.file, [...put.get(c.file) ?? [], { key: c.id, at: c.at, text: c.text }]);
  for (const [file, list] of put) {
    try { if (paste(file, list)) wrote = true; else said.push('文档打不开，删掉的原文没能放回；图上已放回'); }
    catch (e) { said.push(`删掉的原文没能放回文档：${fileWhy(e)}；图上已放回`); for (const c of list) store.keepCut(c.key, file, c.at, c.text); }
  }
  return { wrote, said };
}
let again: NodeJS.Timeout | undefined;
toPlan();
function soon(): void { clearTimeout(again); again = setTimeout(readDocs, 500); }
readDocs();
// 新用户：没连文件夹、图上什么都没有，就先给一张空白图，打开就能写
if (!store.links(base).length && !(kids(store.tree).get(ROOT) ?? []).some(n => !n.gone)) store.edit([{ k: 'add', n: { id: 'u' + Date.now().toString(36), p: ROOT, o: 1, t: '我的想法', s: '', q: '', who: '你', src: '', pend: false, gone: false, to: '' } }], 'start');
setInterval(readDocs, 60000).unref(); // 对话标题一分钟看一次（哪家新装了、新聊了，都会跟着出来）
let aisSig = ''; setInterval(() => { void agents.choices().then(c => { const s = JSON.stringify(c); if (s !== aisSig) { aisSig = s; push('ais', c); } }); }, 60000).unref(); // 能用的 AI 变了（新装、没登录、没额度）就告诉界面，最多一分钟
setInterval(() => push('ping', 0), 25000).unref();
// 壳没了就跟着退，不留没人管的服务
if (process.env.XIANGDAO_SHELL === '1') { const mum = process.ppid; setInterval(() => { if (process.ppid !== mum) process.exit(0); }, 2000).unref(); }
