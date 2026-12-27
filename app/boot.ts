// 服务一启动、还没打开真库之前先过一道（第 79 节）：①被退回的旧版看新版有没有写过东西、能证明没丢才还原；②库打不开就出「恢复页」让人选；
// ③主文件夹这版代码没过闸门就不打开真库：直接退出，壳连挂两次会改用「上一版好的」，再由那一版在后台验证新代码。
import fs from 'node:fs'; import path from 'node:path'; import http from 'node:http';
import { AGAIN, wholeSum } from './update.ts';
import { afterRollback, bypass, GateLog, inspect, readJson, restoreFrom, supportDir, writeAtomic, type Upgrade } from './gate.ts';
import { backupOnce, defaultDir, listBackups } from './backup.ts';
export type Boot = { gateOn: boolean; bypassWhy: string; sum: string; support: string; log: GateLog; upPath: string; backupDir: string; unverified: boolean };
const same = (a: string, b: string): boolean => path.resolve(a) === path.resolve(b);
const html = (list: { name: string; file: string }[], note: string): string => `<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width"><title>想到：数据库要你来定</title>
<body style="font:16px/1.7 -apple-system,system-ui,sans-serif;max-width:640px;margin:48px auto;padding:0 20px;color:#1b1f23"><h2>数据库打不开，要你来定</h2><p>${note}</p>
<p>坏的那份不会被删：还原时它会另存在原位置旁边（名字带「坏」）。</p>${list.map(b => `<p><button data-f="${b.file.replace(/"/g, '&quot;')}" style="font:inherit;padding:8px 14px">用「${b.name}」还原</button></p>`).join('')}
<p><button data-f="" style="font:inherit;padding:8px 14px">保持现状（什么都不动）</button></p><p id=r></p>
<script>for(const b of document.querySelectorAll('button'))b.onclick=async()=>{const r=await fetch('/recover',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({file:b.dataset.f})}).then(r=>r.json()).catch(()=>({bad:'没连上'}));document.getElementById('r').textContent=r.bad||r.done||''}</script>`;
/** 恢复页：只起一个很小的服务，不打开库。永远不返回（选了还原就退出让壳重开） */
function recovery(port: number, dbFile: string, dir: string, upPath: string, note: string): Promise<never> {
  const pick = [...listBackups(dir, '上线前').slice(-1), ...listBackups(dir, 'xiangdao').slice(-1)].reverse();
  http.createServer((q, s) => {
    const send = (v: unknown, c = 200): void => { s.writeHead(c, { 'content-type': 'application/json' }).end(JSON.stringify(v)); };
    if (q.method === 'GET' && q.url === '/health') return send({ app: 'xiangdao', recovery: true, v: { n: 0, at: 0 }, back: true, recent: [], gate: { settled: true, recovery: note } });
    if (q.method === 'POST' && q.url === '/recover') {
      let b = ''; q.on('data', d => { b += d; }); q.on('end', () => {
        try {
          const f = String((JSON.parse(b) as { file?: string }).file ?? '');
          if (!f) return send({ done: '好，保持现状，什么都没动。' });
          if (!pick.some(x => x.file === f)) return send({ bad: '不是备份文件夹里的备份' }, 400);
          const aside = restoreFrom(f, dbFile); writeAtomic(upPath, { state: 'handled', kind: 'chosen', to: '', from: '', backup: f, rev: 0, nodes: 0, logs: 0, at: Date.now(), outcome: '你选了用备份还原，坏库另存在 ' + aside, aside, seen: false } satisfies Upgrade);
          send({ done: '还原好了，软件马上重开。' }); setTimeout(() => process.exit(AGAIN), 500);
        } catch (e) { send({ bad: String((e as Error).message) }, 500); }
      }); return;
    }
    if (q.method === 'GET' && q.url === '/') { s.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(html(pick, note)); return; }
    s.writeHead(404).end();
  }).listen(port, '127.0.0.1', () => console.log('恢复页：' + note));
  return new Promise<never>(() => {});
}
export async function boot(here: string, code: string, dbFile: string, port: number): Promise<Boot> {
  const sum = wholeSum(here), support = supportDir(port), dataDir = path.dirname(dbFile), upPath = path.join(dataDir, 'upgrade.json');
  const gateOn = process.env.XIANGDAO_SHELL === '1' && !process.env.XIANGDAO_GATE_RUN && same(dbFile, path.join(code, 'data/xiangdao.db')); // 只有壳开的、用着真库那个服务才有闸门；工人的测试服务、闸门里的测试服务都没有
  const backupDir = path.resolve(process.env.XIANGDAO_BACKUP_DIR || defaultDir()), log = new GateLog(dataDir), b: Boot = { gateOn, bypassWhy: gateOn ? bypass(support) : '', sum, support, log, upPath, backupDir, unverified: false };
  if (!gateOn) return b;
  if (log.bad) console.log(log.bad);
  const up = readJson<Upgrade | null>(upPath, null); if (up.bad) console.log(up.bad);
  if (up.v?.state === 'pending' && up.v.to !== sum) { // 新版没站住，现在跑的是被退回的旧版
    const r = afterRollback(up.v, dbFile); console.log('被退回后的体检：' + r.note);
    if (r.act === 'choose') return recovery(port, dbFile, backupDir, upPath, r.note);
    const was = log.get(up.v.to); log.put({ sum: up.v.to, state: 'fail', why: '新版没站住：' + r.note, test: '', at: Date.now(), tries: was?.tries ?? 1, backup: up.v.backup, warn: [], gh: was?.gh }); // 过了测试但一启动就坏的，同一份代码不再重试（改了文件才再验）
    writeAtomic(upPath, { ...up.v, state: 'handled', kind: r.act === 'restored' ? 'restored' : r.wrote ? 'wrote' : 'kept', outcome: r.note, wrote: r.wrote, aside: r.aside, seen: false } satisfies Upgrade);
  } else if (!up.v || up.v.state !== 'pending') { const i = inspect(dbFile); if (i.exists && i.rev === null) return recovery(port, dbFile, backupDir, upPath, '库打不开，也读不出改动记录的最大编号。'); }
  if (!b.bypassWhy && here === code && log.get(sum)?.state !== 'ok') { // 这一版没过闸门：不打开真库
    if (fs.existsSync(path.join(support, '上一版好的', 'server.ts'))) { console.log('这一版代码没过闸门，不打开真库（退出，请壳改用上一版好的，由它在后台验证）'); process.exit(3); }
    b.unverified = true; // 没有「上一版好的」可退：至少先把真库备份出来再开
    if (fs.existsSync(dbFile)) { const r = await backupOnce(new (await import('node:sqlite')).DatabaseSync(dbFile, { readOnly: true }), dbFile, { dir: backupDir, prefix: '启动前', keep: 5, force: true }); console.log('没有上一版好的可退，先备份真库再开：' + (r.ok ? r.file : r.why)); }
  }
  return b;
}
