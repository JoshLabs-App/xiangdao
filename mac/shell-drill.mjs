// 真测试壳演练（第 79 节）：用 mac/test-shell.sh 编出来的「想到测试壳.app」（同一份 main.swift），端口 4920、自己的代码副本和库副本、桩测试。
// 用法：sh mac/test-shell.sh /tmp/测试壳 ；node mac/shell-drill.mjs <app/test-gate.ts 的绝对路径> /tmp/测试壳/想到测试壳.app   （先拿重活的锁 /tmp/xiangdao-heavy.lock；约 2 分钟）
// 三种：G1 好版本换上 / G2 测试不过不换 / G3 新版一启动就坏退回。只按 pid 关，不碰 /Applications/想到.app 和 4917。
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { execFileSync, spawnSync } from 'node:child_process';
const T = await import(process.argv[2]); const app = process.argv[3], PORT = 4920;
const support = path.join(os.homedir(), 'Library/Application Support/想到-4920'), bin = path.join(app, 'Contents/MacOS/xiangdao');
const w = T.world('shell4920'); delete w.env.XIANGDAO_SUPPORT_DIR; fs.rmSync(support, { recursive: true, force: true });
await T.seed(w);
const health = async () => { try { return await (await fetch(`http://127.0.0.1:${PORT}/health`)).json(); } catch { return null; } };
const log = () => { try { return fs.readFileSync(path.join(support, '日志.txt'), 'utf8'); } catch { return ''; } };
const pids = () => { const r = spawnSync('pgrep', ['-f', bin], { encoding: 'utf8' }).stdout.split('\n').filter(Boolean).map(Number); return r; };
const srvPid = () => spawnSync('lsof', ['-ti', ':' + PORT, '-sTCP:LISTEN'], { encoding: 'utf8' }).stdout.split('\n').filter(Boolean).map(Number);
const envArgs = Object.entries({ ...w.env, PORT: String(PORT), XIANGDAO_CODE: w.code }).flatMap(([k, v]) => ['--env', `${k}=${v}`]);
const out = [];
try {
  execFileSync('open', ['-g', '-n', '-a', app, ...envArgs]);
  await T.until('测试壳起来、网页画出来、存成上一版好的', async () => (await health())?.v?.n === 1 && fs.existsSync(path.join(support, '上一版好的/server.ts')), 120000); out.push('壳起来了：V1，已存「上一版好的」');
  if (process.argv[4] === 'bypass') { // G4 紧急旁路：运行中放「旁路闸门」文件，测试本来会不过，改一个无害文件，不跑测试就换上
    fs.writeFileSync(path.join(w.code, 'stub-fail.json'), '{}'); fs.mkdirSync(support, { recursive: true }); fs.writeFileSync(path.join(support, '旁路闸门'), ''); const r0 = fs.readFileSync(w.runs, 'utf8').length;
    T.edit(w.code, 'server.ts', s => s + '\n// 真壳演练 G4 无害改动\n'); await T.until('G4 旁路换上', async () => (await health())?.v?.n === 2, 240000); const h4 = await health();
    out.push(`G4 紧急旁路：V${h4.v.n}，没跑测试（测试跑过的次数 ${r0} → ${fs.readFileSync(w.runs, 'utf8').length}），/health 的 gate.bypass=「${h4.gate.bypass}」，back=${h4.back}`); throw 0;
  }
  T.edit(w.code, 'server.ts', s => s + '\n// 真壳演练 G1\n'); await T.until('G1 换上', async () => (await health())?.v?.n === 2, 240000);
  out.push('G1 好版本换上：V2；壳日志：' + (log().includes('换新版') ? '有「换新版」' : '没有'));
  fs.writeFileSync(path.join(w.code, 'stub-fail.json'), '{}'); await T.until('G2 被拦', async () => (await health())?.gate?.blockedNow === true, 240000); const h2 = await health();
  out.push(`G2 测试不过不换：V${h2.v.n} 不变，back=${h2.back}，原因：${h2.gate.blocked[0].why.slice(0, 50)}`); fs.rmSync(path.join(w.code, 'stub-fail.json'));
  await new Promise(r => setTimeout(r, 25000));
  T.edit(w.code, 'server.ts', s => s + T.crash()); await T.until('G3 退回', async () => { const h = await health(); return h?.back === true && h.gate?.upgrade?.kind; }, 300000); const h3 = await health();
  out.push(`G3 新版一启动就坏：壳日志「${log().includes('新版起不来，退回上一版好的') ? '新版起不来，退回上一版好的' : '（没找到）'}」，back=${h3.back}，库：${h3.gate.upgrade.outcome}`);
} catch (e) { if (e !== 0) { out.push('出错：' + e); } } finally {
  for (const p of srvPid()) try { process.kill(p); } catch {} for (const p of pids()) try { process.kill(p); } catch {}
  await new Promise(r => setTimeout(r, 1500)); for (const p of [...srvPid(), ...pids()]) try { process.kill(p, 9); } catch {}
  console.log(out.join('\n'));
}
