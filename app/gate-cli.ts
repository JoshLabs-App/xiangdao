// 手动过一遍闸门（第一次上线闸门、或合并前想先验）：node app/gate-cli.ts <代码文件夹 app> <数据文件夹 app/data>
// 做的事和服务里的闸门一样：快照 → 备份真库（只读）→ 整套测试；结果记在数据文件夹的 gate.json，指纹对得上才算数。
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { DatabaseSync } from 'node:sqlite';
import { gate, GateLog } from './gate.ts'; import { defaultDir } from './backup.ts'; import { wholeSum } from './update.ts';
let code = path.resolve(process.argv[2] ?? ''); const data = path.resolve(process.argv[3] ?? ''), dbFile = path.join(data, 'xiangdao.db');
if (!process.argv[2] || !process.argv[3]) { console.log('用法：node app/gate-cli.ts <代码文件夹> <数据文件夹>'); process.exit(2); }
// 从工作区里过：agents.json、sources.json 不进 git，工作区里没有——拷一份代码副本并补上主文件夹的那两个文件，指纹才和合并之后主文件夹算出来的一样
if (['agents.json', 'sources.json'].some(f => !fs.existsSync(path.join(code, f)))) {
  const copy = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'xd-clicode-')), 'app'); fs.cpSync(code, copy, { recursive: true, filter: f => !f.includes(path.sep + 'data' + path.sep) && !f.endsWith(path.sep + 'data') });
  for (const f of ['agents.json', 'sources.json']) if (!fs.existsSync(path.join(copy, f)) && fs.existsSync(path.join(data, '..', f))) fs.copyFileSync(path.join(data, '..', f), path.join(copy, f)); code = copy;
}
const db = new DatabaseSync(dbFile, { readOnly: true }), sum = wholeSum(code);
const r = await gate({ code, sum, dbFile, db, backupDir: path.resolve(process.env.XIANGDAO_BACKUP_DIR || defaultDir()), gitDir: process.env.GIT_DIR ?? '', same: () => wholeSum(code) === sum, log: new GateLog(data), say: m => console.log(m) });
db.close(); console.log(JSON.stringify({ sum, state: r.state, why: r.why, backup: r.backup, warn: r.warn })); process.exit(r.state === 'ok' ? 0 : 1);
