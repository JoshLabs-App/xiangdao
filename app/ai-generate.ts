// 一句话 / 一段文字 / 用户给的文件 → 整张图（2026-12-22，第三批 C1）
// 整批一个 AI 批次，可一次撤销；所有条目 pend、作者 AI、出处记那句输入。
import { randomUUID } from 'node:crypto';
import { apply, kids, ROOT, type Node, type Op } from './core.ts';
import type { Store } from './store.ts';
import { cleanInput, parseOutline } from './ai-outline.ts';
import { CHUNK_ASK, genAsk, GEN_SYSTEM, type GenMode } from './ai-prompts.ts';
import { CHUNK, LONG_LIMIT, sourceOf, splitChunks } from './ai-longtext.ts';
import type { Seen } from './ai.ts';
import type { ChildProcess } from 'node:child_process';

export type Quick = (ask: string, system: string, key: string, opts?: { child?: (p: ChildProcess) => void; halted?: () => boolean }) =>
  Promise<{ ok: boolean; text: string; err: string; ai: string; noai?: boolean; tried?: string[] }>;
export type Start = { title?: string; input: string; mode?: GenMode; parent?: string; newMap?: boolean; job: string };
export type GenResult = { bad?: string; noai?: boolean; cut?: boolean; batch?: string; ids?: string[]; title?: string; mapId?: string; ai?: string; tried?: string[] };

export class AiGenerate {
  private readonly jobs = new Map<string, { kill: () => void; halted: () => boolean }>();
  private readonly store: Store; private readonly push: (t: string, d: unknown) => void; private readonly listAis: () => Promise<Seen[]>;
  constructor(store: Store, push: (t: string, d: unknown) => void, listAis: () => Promise<Seen[]>) { this.store = store; this.push = push; this.listAis = listAis; }

  cancel(job: string): boolean {
    const at = this.jobs.get(job); if (!at) return false;
    at.halted(); at.kill(); this.jobs.delete(job); return true;
  }
  async start(x: Start, quick: Quick): Promise<GenResult> {
    const probe = cleanInput(x.input, LONG_LIMIT);
    if (probe.text.length > CHUNK) return this.long(x, probe, quick);
    const { text, cut } = cleanInput(x.input);
    if (!text) return { bad: '没有字' };
    const able = (await this.listAis()).filter(a => !a.why);
    if (!able.length) return { noai: true, bad: '没连上 AI，到右栏选一家' };
    const mode: GenMode = x.mode && ['logic', 'pros', 'steps'].includes(x.mode) ? x.mode : 'logic';
    const parent = x.parent && this.store.tree.has(x.parent) ? x.parent : ROOT;
    const job = x.job || randomUUID(), flag = { on: false };
    const kill = { kill: () => undefined, halted: () => flag.on };
    this.jobs.set(job, kill);
    this.push('ai-gen', { job, busy: true });
    let r: Awaited<ReturnType<Quick>>;
    try {
      r = await quick(genAsk(text, mode), GEN_SYSTEM, 'ai-gen-' + mode, {
        child: p => { kill.kill = () => { flag.on = true; try { p.kill('SIGTERM'); } catch { /* 已经结束了 */ } }; },
        halted: () => flag.on
      });
    } finally { this.jobs.delete(job); this.push('ai-gen', { job, busy: false }); }
    if (flag.on) return { bad: '停下了' };
    if (!r.ok) return { bad: r.noai ? '没连上 AI，到右栏选一家' : `没生成（${r.tried?.join('、') || r.err || '没答上'}）`, noai: r.noai, tried: r.tried };
    const outline = parseOutline(r.text);
    if (!outline.rows.length) return { bad: `AI 没交回能用的大纲${r.ai ? '（' + r.ai + '）' : ''}，再试一次` };
    const tree = this.store.tree, k = kids(tree);
    const ops: Op[] = [], backs: Op[] = [], ids: string[] = [];
    const run = (op: Op): void => { const got = apply(tree, op); if (got.ok) { ops.push(op); backs.unshift(got.back); } };
    const order = (p: string): number => Math.max(0, ...(k.get(p) ?? []).map(n => n.o)) + 1;
    const fresh = (p: string, t: string, o: number): Node => ({ id: 'a' + randomUUID().slice(0, 12), p, o, t, s: '', q: text, who: 'AI', src: '', pend: true, gone: false, to: '' });
    const title = fresh(parent, outline.title, order(parent));
    run({ k: 'add', n: title }); ids.push(title.id);
    const stack: Node[] = [title];
    for (const row of outline.rows) {
      while (stack.length > row.depth) stack.pop();
      const p = stack.at(-1) ?? title, n = fresh(p.id, row.t, order(p.id));
      run({ k: 'add', n }); ids.push(n.id); stack.push(n);
    }
    const batch = 'gen-' + randomUUID();
    this.store.save(ops, backs, 'AI', batch, r.ai);
    if (ops.length) this.push('ops', { rev: this.store.rev, by: 'AI', ops });
    return { cut, batch, ids, title: outline.title, mapId: x.newMap ? title.id : '', ai: r.ai, tried: r.tried };
  }
  /** 长文：先切块（每块约 3000 字），三块一起逐段提炼，最后一次性长成整张虚线草稿；每条的出处 q 记第几段。任何一段两次都没提炼成，整张图不生成（不留半截） */
  private async long(x: Start, got: { text: string; cut: boolean }, quick: Quick): Promise<GenResult> {
    const able = (await this.listAis()).filter(a => !a.why);
    if (!able.length) return { noai: true, bad: '没连上 AI，到右栏选一家' };
    const parent = x.parent && this.store.tree.has(x.parent) ? x.parent : ROOT;
    const job = x.job || randomUUID(), flag = { on: false }, kills = new Set<() => void>(), chunks = splitChunks(got.text);
    this.jobs.set(job, { kill: () => { flag.on = true; for (const k of kills) k(); }, halted: () => flag.on });
    let done = 0, ai = ''; const tried = new Set<string>();
    const progress = (): void => this.push('ai-gen', { job, busy: true, done, total: chunks.length });
    progress();
    const results: (ReturnType<typeof parseOutline> | string)[] = new Array(chunks.length).fill('没轮到');
    const one = async (i: number): Promise<void> => {
      const c = chunks[i]!;
      for (let tryNo = 0; tryNo < 2 && !flag.on; tryNo++) {
        let kill = (): void => undefined;
        const r = await quick(CHUNK_ASK(c.text, c.n, chunks.length), GEN_SYSTEM, 'ai-gen-chunk', { child: p => { kill = () => { try { p.kill('SIGTERM'); } catch { /* 已经结束了 */ } }; kills.add(kill); }, halted: () => flag.on });
        kills.delete(kill);
        if (flag.on) return;
        if (!r.ok) { results[i] = r.noai ? '没连上 AI' : r.tried?.join('、') || r.err || '没答上'; if (r.noai) return; continue; }
        const o = parseOutline(r.text, 60);
        if (!o.rows.length) { results[i] = 'AI 没交回能用的大纲'; continue; }
        results[i] = o; ai = r.ai || ai; for (const t of r.tried ?? []) tried.add(t); return;
      }
    };
    try {
      let next = 0, bail = false; // 有一段两次都不成，就不再开新的段（省额度），整张图不生成
      const worker = async (): Promise<void> => { while (!flag.on && !bail) { const i = next++; if (i >= chunks.length) return; await one(i); done++; progress(); if (typeof results[i] === 'string' && results[i] !== '没轮到') bail = true; } };
      await Promise.all([worker(), worker(), worker()]);
    } finally { this.jobs.delete(job); this.push('ai-gen', { job, busy: false }); }
    if (flag.on) return { bad: '停下了' };
    const failed = results.map((r, i) => typeof r === 'string' && r !== '没轮到' ? `第 ${i + 1} 段（${r}）` : '').filter(Boolean);
    if (failed.length) return { bad: `${failed.slice(0, 3).join('、')}没提炼成${failed.length > 3 ? '等 ' + failed.length + ' 段' : ''}，整张图没生成，再试一次`, noai: failed.every(f => f.includes('没连上 AI')) };
    const tree = this.store.tree, k = kids(tree), ops: Op[] = [], backs: Op[] = [], ids: string[] = [];
    const run = (op: Op): void => { const g = apply(tree, op); if (g.ok) { ops.push(op); backs.unshift(g.back); } };
    const order = (p: string): number => Math.max(0, ...(k.get(p) ?? []).map(n => n.o)) + 1;
    const fresh = (p: string, t: string, o: number, q: string): Node => ({ id: 'a' + randomUUID().slice(0, 12), p, o, t, s: '', q, who: 'AI', src: '', pend: true, gone: false, to: '' });
    const firstTitle = (results[0] as ReturnType<typeof parseOutline>).title;
    const title = fresh(parent, (x.title ?? '').replace(/^[#>*\-\s]+/, '').trim().slice(0, 40) || firstTitle, order(parent), `全文共 ${chunks.length} 段`);
    run({ k: 'add', n: title }); ids.push(title.id);
    chunks.forEach((c, i) => {
      const o = results[i] as ReturnType<typeof parseOutline>, q = sourceOf(c, chunks.length);
      const head = fresh(title.id, o.title, order(title.id), q); run({ k: 'add', n: head }); ids.push(head.id);
      const stack: Node[] = [head];
      for (const row of o.rows) {
        while (stack.length > Math.min(row.depth, 2)) stack.pop();
        const p = stack.at(-1) ?? head, n = fresh(p.id, row.t, order(p.id), q);
        run({ k: 'add', n }); ids.push(n.id); stack.push(n);
      }
    });
    const batch = 'gen-' + randomUUID();
    this.store.save(ops, backs, 'AI', batch);
    if (ops.length) this.push('ops', { rev: this.store.rev, by: 'AI', ops });
    return { cut: got.cut, batch, ids, title: title.t, mapId: x.newMap ? title.id : '', ai, tried: [...tried] };
  }
  /** 草稿条「全部留下」：把这批 pend 一次清掉，仍是一个可撤的 AI 批次 */
  keep(ids: readonly string[]): number {
    const ops: Op[] = [], backs: Op[] = [];
    for (const id of ids) {
      const n = this.store.tree.get(id);
      if (n && !n.gone && n.pend) { const op: Op = { k: 'set', id, f: { pend: false } }; const r = apply(this.store.tree, op); if (r.ok) { ops.push(op); backs.unshift(r.back); } }
    }
    if (ops.length) { const batch = 'keep-' + randomUUID(); this.store.save(ops, backs, 'AI', batch); this.push('ops', { rev: this.store.rev, by: 'AI', ops }); }
    return ops.length;
  }
}
