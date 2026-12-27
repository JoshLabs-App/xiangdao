// 这台电脑上有哪些 AI，自动接上：谁装了、登录了、有额度就用谁。他也可以自己指定。
// 除 Claude 外都不碰原稿：在临时副本里改，只有准改的那几个文件由软件写回去。
import { spawn, execFile, type ChildProcess } from 'node:child_process'; import { createHash } from 'node:crypto';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { ABOUT, MARK, bare } from './watch.ts';
export type Job = { cwd: string; read: string; edit: string[]; base: string; system: string; ask: string; sid: string; key: string; mcp: string; model: string;
  live: (text: string) => void; doing: (tool: string, file: string) => void; child: (p: ChildProcess) => void };
export type Answer = { ok: boolean; text: string; sid: string; err: string };
export type Seen = { id: string; name: string; why: string };
type Ai = { id: string; name: string; cmd: string; login?: (bin: string) => Promise<boolean>; run: (bin: string, j: Job) => Promise<Answer> };
type Event = { type?: string; subtype?: string; is_error?: boolean; result?: string; errors?: string[]; session_id?: string; sessionID?: string; thread_id?: string;
  event?: { type?: string; delta?: { type?: string; text?: string } }; message?: string | { content?: { type?: string; text?: string; name?: string; input?: { file_path?: string } }[] };
  item?: { type?: string; text?: string }; part?: { type?: string; text?: string; tool?: string; state?: { input?: { filePath?: string } } }; error?: { message?: string; type?: string; data?: { message?: string } } };
const HOME = os.homedir(), DIRS = [path.join(HOME, '.local/bin'), '/opt/homebrew/bin', '/usr/local/bin', path.join(HOME, '.npm-global/bin'), path.join(HOME, '.bun/bin'), path.join(HOME, '.opencode/bin')];
// 项目里放密钥的文件，哪家都读不到
const SECRET = ['.env*', '.dev.vars*', '*adminsdk*.json', '*.p8', '*.p12', '*.pem', '*.key', '*.keystore', '*.jks', '*.mobileprovision'];
const PATHS = [...new Set([...DIRS, path.dirname(process.execPath), ...(process.env.PATH ?? '').split(':')])].filter(Boolean); // 从 Mac 壳里打开时系统给的路径不全
// 用他自己电脑上的登录；不带进别的会话的身份和任何接口密钥
export const env = (): NodeJS.ProcessEnv => ({ ...Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(CLAUDE|ANTHROPIC|OPENAI|CODEX|OPENCODE|CODEBUDDY)|KEY|TOKEN|SECRET/.test(k))), PATH: PATHS.join(':') });
export const find = (cmd: string): string => PATHS.map(d => path.join(d, cmd)).find(p => { try { fs.accessSync(p, fs.constants.X_OK); return true; } catch { return false; } }) ?? '';
const quiet = (bin: string, args: string[]): Promise<{ ok: boolean; out: string }> => new Promise(done => { execFile(bin, args, { env: env(), timeout: 15000 }, (e, out, err) => done({ ok: !e, out: out + err })).stdin?.end(); });

function lines(bin: string, args: string[], j: Job, cwd: string, input: string, more: NodeJS.ProcessEnv, on: (e: Event, stop: (why: string) => void) => void): Promise<string> {
  return new Promise(done => {
    const p = spawn(bin, args, { cwd, env: { ...env(), ...more }, stdio: ['pipe', 'pipe', 'pipe'] }); j.child(p);
    let buf = '', err = '', why = '';
    const stop = (s: string): void => { why = s; p.kill('SIGTERM'); }, one = (l: string): void => { let e: Event; try { e = JSON.parse(l) as Event; } catch { return; } on(e, stop); };
    p.stdin.on('error', () => undefined).end(input);
    p.stdout.setEncoding('utf8').on('data', (c: string) => { buf += c; const a = buf.split('\n'); buf = a.pop() ?? ''; a.forEach(one); });
    p.stderr.setEncoding('utf8').on('data', (c: string) => { err = (err + c).slice(-600); });
    const t = setTimeout(() => stop('太久没做完，停掉了'), 10 * 60000);
    p.on('error', e => { err = e.message; }).on('close', () => { clearTimeout(t); if (buf) one(buf); done(why || err); });
  });
}
/** Claude Code 和跟它同一套用法的 */
async function claudeLike(bin: string, before: string[], args: string[], j: Job, cwd: string): Promise<Answer> {
  const allow = [`Read(/${j.read}/**)`, 'Grep', 'Glob', ...j.edit.map(f => `Edit(/${path.join(cwd, f)})`), 'mcp__xiangdao__record'];
  let text = '', live = '', sid = j.sid, ok = false, bad = '', sent = 0;
  const err = await lines(before[0] ?? bin, [...before.slice(1), ...(before.length ? [bin] : []), '-p', '--output-format', 'stream-json', '--verbose', '--include-partial-messages', '--effort', 'medium', '--permission-mode', 'dontAsk', '--setting-sources', '',
    '--tools', 'Read,Grep,Glob,Edit', '--allowedTools', allow.join(','), '--strict-mcp-config', '--mcp-config', JSON.stringify({ mcpServers: { xiangdao: { type: 'http', url: j.mcp } } }), '--append-system-prompt', j.system, ...args, ...(j.sid ? ['--resume', j.sid] : [])], j, cwd, j.ask, {}, e => {
    if (e.session_id) sid = e.session_id;
    if (e.event?.type === 'message_start') live = '';
    if (e.event?.delta?.type === 'text_delta') { live += e.event.delta.text ?? ''; if (Date.now() - sent > 60) { sent = Date.now(); j.live(live); } }
    if (e.type === 'assistant' && typeof e.message === 'object') for (const b of e.message.content ?? []) if (b.type === 'tool_use') j.doing(b.name ?? '', path.basename(b.input?.file_path ?? ''));
    if (e.type === 'result') { ok = !e.is_error; text = e.result ?? ''; if (!ok) bad = text || e.errors?.join(' ') || e.subtype || ''; }
  });
  return { ok, text: ok ? text : '', sid, err: ok ? '' : bad || err };
}
async function codex(bin: string, j: Job, cwd: string): Promise<Answer> {
  const q = JSON.stringify, rights = `{":minimal"="read",${q(j.read)}="read",${q(cwd)}="write",${SECRET.map(s => `${q(j.read + '/**/' + s)}="deny"`).join(',')}}`; // 别处读不到，资料只能读，不能联网
  const set = ['default_permissions="xd"', `permissions.xd.filesystem=${rights}`, 'permissions.xd.network={enabled=false}', 'approval_policy="never"', `mcp_servers.xiangdao.url=${q(j.mcp)}`, 'mcp_servers.xiangdao.default_tools_approval_mode="approve"', 'web_search="disabled"', `developer_instructions=${q(j.system)}`];
  let text = '', sid = j.sid, ok = false, bad = '';
  const err = await lines(bin, ['exec', ...(j.sid ? ['resume'] : []), '--json', '--skip-git-repo-check', '--ignore-user-config', '--ignore-rules', ...set.flatMap(s => ['-c', s]), ...(j.sid ? [j.sid] : []), '-'], j, cwd, j.ask, {}, e => {
    if (e.thread_id) sid = e.thread_id;
    const i = e.item;
    if (e.type === 'item.completed' && i?.type === 'agent_message' && i.text) { text = i.text; j.live(text); }
    if (e.type === 'item.started' && i) j.doing(i.type === 'mcp_tool_call' ? 'record' : i.type === 'file_change' ? 'Edit' : '', '');
    if (e.type === 'turn.completed') ok = true;
    if (e.type === 'turn.failed' || e.type === 'error') bad = e.error?.message ?? (typeof e.message === 'string' ? e.message : '');
  });
  return { ok, text: ok ? text : '', sid, err: ok ? '' : bad || err };
}
async function opencode(bin: string, before: string[], j: Job, cwd: string): Promise<Answer> {
  const may = { '*': 'deny', read: 'allow', grep: 'allow', glob: 'allow', edit: 'allow', 'xiangdao_*': 'allow', external_directory: { '*': 'deny', [j.read + '/**']: 'allow' } };
  let text = '', sid = j.sid, ok = false, bad = '';
  const err = await lines(before[0] ?? bin, [...before.slice(1), bin, 'run', '--standalone', '--format', 'json', ...(j.model ? ['-m', j.model] : []), ...(j.sid ? ['--session', j.sid] : []), j.sid ? j.ask : `${j.system}\n\n${j.ask}`], j, cwd, '', { OPENCODE_CONFIG_CONTENT: JSON.stringify({ permission: may, mcp: { xiangdao: { type: 'remote', url: j.mcp } } }) }, (e, stop) => {
    if (e.sessionID) sid = e.sessionID;
    if (e.type === 'text' && e.part?.text) { text = e.part.text; ok = true; j.live(text); }
    if (e.type === 'tool_use') j.doing(e.part?.tool === 'edit' ? 'Edit' : e.part?.tool ?? '', path.basename(e.part?.state?.input?.filePath ?? ''));
    if (e.type === 'retry' && /transport|ECONN/i.test(`${e.error?.type} ${e.error?.message}`)) stop(e.error?.message ?? '连不上'); // 它会自己重试一分多钟，不等
    if (e.type === 'error') { ok = false; bad = e.error?.data?.message ?? e.error?.message ?? ''; }
  });
  return { ok, text: ok ? text : '', sid, err: ok ? '' : bad || err };
}
/** 系统级的围栏：不管那家软件自己怎么管，桌面、文稿、密钥都碰不到，只有资料能读、副本能写 */
export function fence(read: string, work: string, base: string, own = ''): string[] {
  const rx = SECRET.map(x => x.replace(/\./g, '\\.').replace(/\*/g, '[^/]*')).join('|'), safe = base.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const s = (p: string): string => `(subpath ${JSON.stringify(p)})`, shut = ['Desktop', 'Documents', 'Downloads', '.ssh', '.claude', '.codex', '.config/gh'].filter(d => d !== own).map(d => s(path.join(HOME, d))).join(' ');
  return ['/usr/bin/sandbox-exec', '-p', `(version 1)(allow default)(deny file-read-data file-write* ${shut})(allow file-read* ${s(read)} ${s(work)})(deny file-write* ${s(read)})(allow file-write* ${s(work)})(deny file-read* file-write* ${s(path.join(base, '00'))})(deny file-read-data file-write* (regex #"^${safe}/.*/(${rx})$"))`];
}
/** 在副本里做完，只把准改的文件写回；原稿中途被别处改过就不写 */
async function aside(j: Job, go: (j: Job, cwd: string) => Promise<Answer>): Promise<Answer> {
  const root = path.join(fs.realpathSync(os.tmpdir()), 'xiangdao-work'), cwd = path.join(root, createHash('sha1').update(j.key).digest('hex').slice(0, 12)), was = new Map(j.edit.map(f => [f, fs.readFileSync(path.join(j.cwd, f), 'utf8')]));
  fs.rmSync(cwd, { recursive: true, force: true }); fs.mkdirSync(cwd, { recursive: true, mode: 0o700 });
  try {
    for (const [f, s] of was) fs.writeFileSync(path.join(cwd, f), s);
    const note = j.edit.length ? `\n- 准改的文件就在当前文件夹里，只改这里的；其它资料在 ${j.read}，只能读。` : `\n- 资料在 ${j.read}，只能读。`;
    const r = await go({ ...j, system: j.system + note }, cwd).catch((e: unknown): Answer => ({ ok: false, text: '', sid: '', err: String(e) }));
    if (!r.ok) return r;
    const now = j.edit.map((f): [string, string] => { const p = path.join(cwd, f); return [f, fs.lstatSync(p, { throwIfNoEntry: false })?.isFile() ? fs.readFileSync(p, 'utf8') : was.get(f) ?? '']; }).filter(([f, s]) => s !== was.get(f));
    if (now.some(([f]) => fs.readFileSync(path.join(j.cwd, f), 'utf8') !== was.get(f))) return { ...r, ok: false, err: '改的时候原稿被别处动过，这次没写进去，再说一次就行' };
    for (const [f, s] of now) fs.writeFileSync(path.join(j.cwd, f), s);
    return r;
  } finally { fs.rmSync(cwd, { recursive: true, force: true }); }
}
// 排在前面的先用：他现在的默认订阅是 WorkBuddy（JOSHUA 2026-12-21）
const ALL: Ai[] = [
  { id: 'codebuddy', name: 'WorkBuddy', cmd: 'codebuddy', run: (b, j) => aside(j, (j, cwd) => claudeLike(b, fence(j.read, cwd, j.base), ['--disallowedTools', 'Bash,Write,WebFetch,WebSearch,Agent,PowerShell'], j, cwd)) },
  { id: 'claude', name: 'Claude', cmd: 'claude', login: async b => /"loggedIn":\s*true/.test((await quiet(b, ['auth', 'status'])).out), run: (b, j) => j.edit.length ? claudeLike(b, [], ['--model', j.model || 'opus'], j, j.cwd) : aside(j, (j, cwd) => claudeLike(b, fence(j.read, cwd, j.base, '.claude'), ['--model', j.model || 'opus'], j, cwd)) },
  { id: 'codex', name: 'Codex', cmd: 'codex', login: async b => (await quiet(b, ['login', 'status'])).ok, run: (b, j) => aside(j, (j, cwd) => codex(b, j, cwd)) },
  { id: 'opencode', name: 'OpenCode', cmd: 'opencode', run: (b, j) => aside(j, (j, cwd) => opencode(b, fence(j.read, cwd, j.base), { ...j, model: '' }, cwd)) }];
/** 出错的原因归成一句人话。归得出来的，换一家就能接着做 */
export function reason(err: string): string {
  if (/429|额度|quota|usage limit|rate.?limit|limit reached|hit your|insufficient|credit balance/i.test(err)) return '额度用完';
  if (/not logged|log ?in\b|\/login|unauthori[sz]ed|\b401\b|api key|authenticat/i.test(err)) return '没登录';
  if (/ECONN|ENOTFOUND|ETIMEDOUT|unable to connect|network error|fetch failed|stream disconnected/i.test(err)) return '连不上';
  return '';
}
/** 有的家（WorkBuddy）没额度时不报错退出，而是把「429 …额度…」当一句回复写进记录：最后一句是这种短话就算没跑成 */
export const bounced = (last: string): string => last.length < 300 && /^\s*(\d{3}\b|API Error|Error)/i.test(last) ? reason(last) : '';
export class Ais {
  private readonly all: Ai[]; private readonly off = new Map<string, { why: string; until: number }>(); private list: (Seen & { bin: string })[] = []; private at = 0;
  constructor(all: Ai[] = ALL) { this.all = all; }
  /** 装了哪些、现在能不能用。装了新的、登录了，最多一分钟就认到 */
  async look(now = false): Promise<Seen[]> {
    if (now || Date.now() - this.at > 60000) {
      this.list = await Promise.all(this.all.map(async a => { const bin = find(a.cmd); return { id: a.id, name: a.name, bin, why: !bin ? '没装' : a.login && !await a.login(bin) ? '没登录' : '' }; })); this.at = Date.now();
    }
    return this.list.filter(a => a.bin).map(({ id, name, why }) => { const o = this.off.get(id); return { id, name, why: why || (o && o.until > Date.now() ? o.why : '') }; });
  }
  /** 别处（右栏）发现这家跑不成：一段时间内别再选它（改稿那路也跟着避开） */
  mark(id: string, why: string): void { if (why) this.off.set(id, { why, until: Date.now() + (why === '额度用完' ? 30 : 2) * 60000 }); }
  name(id: string): string { return this.all.find(a => a.id === id)?.name ?? id; }
  async run(id: string, j: Job): Promise<Answer & { why: string }> {
    const a = this.all.find(a => a.id === id), bin = a ? find(a.cmd) : ''; if (!a || !bin) return { ok: false, text: '', sid: '', err: '没装', why: '没装' };
    const r = await a.run(bin, j), why = r.ok ? '' : reason(r.err);
    if (r.ok) this.off.delete(id); else if (why) this.off.set(id, { why, until: Date.now() + (why === '额度用完' ? 30 : 2) * 60000 }); // 过一会儿再试它
    return { ...r, why };
  }
}

// ---------- 右栏（AI 对话）：每家一个适配器，读记录、接着说、新开 ----------
/** 一行记录 → 右栏能显示的一条 */
export type Chat = { id: string; who: '你' | 'AI' | '做'; at: string; text: string };
export type Host = {
  id: string; name: string; cmd: string;
  dir: string;                       // 本机会话记录根目录；空 = 这家看不出历史对话
  deep?: boolean;                    // 记录按日期分层，要递归找（codex）
  parse?: (line: string) => { items: Chat[]; over?: boolean };  // 读不懂就不给 parse，右栏显示空而不是崩
  resume?: (sid: string, mode: string) => string[];             // 接着这条对话跑一轮
  fresh?: (sid: string, name: string, mode: string) => string[]; // 新开一个（要能自己定线程号才能在这新开）
  arg?: boolean;                     // 话当最后一个参数传，不进 stdin
  openApp?: string;                  // 自家桌面 app 的名字；没有就不给「打开」按钮
};
type Line = { type?: string; id?: string; role?: string; timestamp?: number; content?: { type?: string; text?: string }[] };
const wbText = (d: Line): string => (d.content ?? []).filter(b => b.type === 'input_text' || b.type === 'output_text').map(b => b.text ?? '').join('\n').replace(/<system-reminder[^>]*>[\s\S]*?<\/system-reminder>/g, '').trim();
/** WorkBuddy 的记录：type:"message"，role:"user|assistant"，content 是 input_text/output_text 块 */
const wbParse = (line: string): { items: Chat[]; over?: boolean } => {
  const out: { items: Chat[]; over?: boolean } = { items: [] };
  let d: Line; try { d = JSON.parse(line) as Line; } catch { return out; }
  if (d.type !== 'message' || (d.role !== 'user' && d.role !== 'assistant')) return out;
  const text = wbText(d); if (!text) return out;
  const at = typeof d.timestamp === 'number' ? new Date(d.timestamp).toISOString() : '', id = d.id ?? at;
  if (d.role === 'user') {
    const t = text.trimStart();
    if (t.startsWith(MARK)) { const said = bare(t.slice(MARK.length)); out.over = false; if (said) out.items.push({ id, who: '你', at, text: said }); return out; }
  }
  out.items.push({ id, who: d.role === 'user' ? '你' : 'AI', at, text }); out.over = d.role !== 'user';
  return out;
};
/** Codex 的记录：外层 {type:"response_item", timestamp, payload}，payload 跟 WorkBuddy 的一行同样子；它自己塞的环境说明（<environment_context> 之类）不算你说的 */
const cxParse = (line: string): { items: Chat[]; over?: boolean } => {
  let d: { type?: string; timestamp?: string; payload?: Line }; try { d = JSON.parse(line); } catch { return { items: [] }; }
  const p = d.payload; if (d.type !== 'response_item' || !p) return { items: [] };
  if (p.role === 'user' && /^\s*<(environment_context|user_instructions|permissions|turn_aborted)/.test(wbText(p))) return { items: [] };
  const ms = d.timestamp ? Date.parse(d.timestamp) : NaN;
  return wbParse(JSON.stringify({ ...p, timestamp: Number.isNaN(ms) ? undefined : ms }));
};
export const HOSTS: Host[] = [
  { id: 'codebuddy', name: 'WorkBuddy', cmd: 'codebuddy', dir: path.join(HOME, '.codebuddy/projects'),
    parse: wbParse, openApp: 'WorkBuddy',
    resume: (sid, mode) => ['--resume', sid, '-p', '--permission-mode', mode],
    fresh: (sid, _name, mode) => ['--session-id', sid, '-p', '--permission-mode', mode] },
  { id: 'claude', name: 'Claude', cmd: 'claude', dir: path.join(HOME, '.claude/projects'),
    resume: (sid, mode) => ['--resume', sid, '-p', '--permission-mode', mode, '--output-format', 'json'],
    fresh: (sid, name, mode) => ['--session-id', sid, '--name', name, '-p', '--permission-mode', mode, '--output-format', 'json'] },
  { id: 'codex', name: 'Codex', cmd: 'codex', dir: path.join(HOME, '.codex/sessions'), deep: true,
    parse: cxParse,
    resume: sid => ['exec', 'resume', sid, '--skip-git-repo-check', '-'] },
  { id: 'opencode', name: 'OpenCode', cmd: 'opencode', dir: '', arg: true,
    resume: sid => ['run', '--session', sid] }];
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
/** 线程号认家：claude 的不带前缀（旧的记录都是这样），别家带「家:号」 */
export const hostOf = (sid: string): { host: Host; sid: string } => {
  const i = sid.indexOf(':'), host = i > 0 ? HOSTS.find(h => h.id === sid.slice(0, i)) : undefined;
  return host ? { host, sid: sid.slice(i + 1) } : { host: HOSTS[1]!, sid };
};
export const isSid = (sid: string): boolean => UUID.test(hostOf(sid).sid);
