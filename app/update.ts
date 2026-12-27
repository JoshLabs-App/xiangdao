// 无感更新：代码一改好，网页自己换新；服务自己退出，由 Mac 壳马上重开。改坏了不换，继续跑现在这版。
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { createHash } from 'node:crypto'; import { spawn, spawnSync } from 'node:child_process';
const QUIET = 4000; // 停手这么久才算改完
export const AGAIN = 75; // 退出码：请壳重开我
const list = (dir: string): string[] => fs.readdirSync(dir).filter(f => /\.(ts|json)$/.test(f) && !/^test(-.+)?\.ts$/.test(f) && f !== 'nt.ts').sort(); // 测试文件不进指纹：只改测试不触发换版
export const sumOf = (entries: [string, Buffer | string][]): string => { const h = createHash('sha1'); for (const [f, b] of entries) h.update(f.slice(f.lastIndexOf('/'))).update(b); return h.digest('hex').slice(0, 12); };
const sum = (files: string[]): string => sumOf(files.map(f => [f, fs.readFileSync(f)]));
export const parts = ['icons.js', 'ring.js', 'detail.js', 'commands.js', 'mirror.js', 'free.js', 'width.js', 'later.js', 'clip.js', 'ai-ui.js', 'vlist.js', 'sheet.js', 'panels.js', 'outline.js', 'export.js', 'lens.js', 'textree.js', 'minimap.js', 'bulk.js', 'find.js', 'jump.js', 'task.js', 'task-ui.js', 'templates.js', 'brace-ui.js']; // 网页另外分出来的几块
export const pageSum = (dir: string): string => sum(['index.html', ...parts].map(f => path.join(dir, 'web', f)));
/** 整份代码的指纹：网页或服务动了一个字就不同 */
export const wholeSum = (dir: string): string => pageSum(dir) + codeSum(dir);
const codeSum = (dir: string): string => sum(list(dir).map(f => path.join(dir, f)));
/** 新代码能不能用：网页读得通，服务在旁边用空库真开得起来，才算 */
export async function sound(dir: string): Promise<string> {
  const js = /<script type="module">([\s\S]*)<\/script>/.exec(fs.readFileSync(path.join(dir, 'web/index.html'), 'utf8'))?.[1];
  if (!js) return 'index.html 不完整';
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'xiangdao-')), file = path.join(tmp, 'page.mjs');
  try {
    fs.writeFileSync(file, js);
    const r = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8', timeout: 15000 }); if (r.status !== 0) return 'index.html：' + r.stderr.trim().slice(0, 300);
    for (const f of parts) { const m = spawnSync(process.execPath, ['--check', '--input-type=module'], { input: fs.readFileSync(path.join(dir, 'web', f), 'utf8'), encoding: 'utf8', timeout: 15000 }); if (m.status !== 0) return f + '：' + m.stderr.trim().slice(0, 300); }
    const port = 20000 + Math.floor(Math.random() * 20000);
    const p = spawn(process.execPath, ['server.ts'], { cwd: dir, env: { ...process.env, PORT: String(port), XIANGDAO_DB: path.join(tmp, 't.db'), XIANGDAO_SHELL: '', XIANGDAO_CODE: dir }, stdio: ['ignore', 'ignore', 'pipe'] });
    let err = '', dead = false; p.stderr.on('data', (c: Buffer) => { err = (err + c.toString()).slice(0, 2000); }); p.on('error', () => { dead = true; }).on('exit', () => { dead = true; });
    try {
      for (let i = 0; i < 60 && !dead; i++) {
        await new Promise(r => setTimeout(r, 250));
        const ok = await fetch(`http://127.0.0.1:${port}/all`).then(r => r.ok, () => false);
        if (ok) { await new Promise(r => setTimeout(r, 500)); if (!dead) return ''; }
      }
      return '服务开不起来：' + (/^.*Error.*$/m.exec(err)?.[0] ?? '没反应');
    } finally { p.kill(); }
  } finally { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 3 }); }
}
/** 上线闸门的接线（server.ts 给）：gate 判这一版过没过（wait = 隔多久再试）；before 在真正换之前做最后的事（备份、写记录），返回非空就不换 */
export type Hooks = { recheck?: boolean; gate?: (sum: string) => Promise<{ ok: boolean; why: string; wait?: number }>; before?: (restart: boolean, sum: string) => Promise<string> };
/** run=正在跑的这份，code=改代码的那份（退回旧版时两者不同） */
export function follow(run: string, code: string, shell: boolean, busy: () => boolean, newPage: (v: string) => void, hooks: Hooks = {}): void {
  let page = hooks.recheck ? '' : pageSum(code), prog = hooks.recheck ? '' : codeSum(code), told = '', trying = false, t: NodeJS.Timeout | undefined; // recheck：启动时主文件夹的代码还没验过（被退回的旧版、或没得退的硬开），开机就当「刚改过」去验
  const look = async (): Promise<void> => {
    if (trying) { t = setTimeout(() => void look(), 1000); return; }
    let p: string, c: string; try { p = pageSum(code); c = codeSum(code); } catch { return; }
    if (p === page && c === prog) return;
    trying = true; let bad = '', wait = 0;
    try {
      bad = await sound(code);
      if (!bad && hooks.gate) { const g = await hooks.gate(p + c); bad = g.ok ? '' : g.why || '没过闸门'; wait = g.wait ?? 0; }
      if (pageSum(code) !== p || codeSum(code) !== c) { t = setTimeout(() => void look(), QUIET); return; }
    } catch (e) { bad = String(e); } finally { trying = false; }
    if (bad) { if (bad !== told) console.log('新代码先不用：' + bad); told = bad; if (wait) { clearTimeout(t); t = setTimeout(() => void look(), wait); } return; }
    if (busy()) { t = setTimeout(() => void look(), 2000); return; } // AI 正在改稿，等它做完
    const restart = c !== prog || run !== code;
    if (hooks.before) { const why = await hooks.before(restart, p + c).catch((e: unknown) => String(e)); if (why) { if (why !== told) console.log('先不换：' + why); told = why; return; } }
    if (pageSum(code) !== p || codeSum(code) !== c) { t = setTimeout(() => void look(), QUIET); return; } // 备份期间代码又变了
    page = p; prog = c;
    if (!restart) { console.log('网页换新 ' + p); newPage(p); } else if (shell) { console.log('服务换新 ' + c); process.exit(AGAIN); } else console.log('服务代码改了，重开才生效');
  };
  const soon = (): void => { clearTimeout(t); t = setTimeout(() => void look(), QUIET); };
  if (hooks.recheck) soon();
  for (const d of [code, path.join(code, 'web')]) fs.watch(d, (_, f) => { if (!f || /\.(ts|json|html|js)$/.test(f)) soon(); });
}
