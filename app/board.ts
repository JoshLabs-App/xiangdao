// 项目文档 → 图上的条目。只决定「显示什么、放哪一栏」，不存第二份进度。
import { ROOT, type Node, type State } from './core.ts';
import type { Lane, Parsed, Unit } from './sources.ts';
import type { Group, Project } from './scan.ts';
import { DAYS, type Thread } from './threads.ts';
export type Doc = { file: string; parsed: Parsed };
export const TOP = 'd:all', TALK = '/对话/';
/** 项目那一条的编号：d:大类/项目；下面的分栏和条目都比它长 */
export const isProject = (id: string): boolean => /^d:[^/:]+\/[^/:]+$/.test(id);
// 显示出来的栏（2026-12-21 JOSHUA：已完成、近期做的默认不铺开）。「已完成」把文档里的「最近做了什么」「刚关掉的」并成一栏，点开才看
const LANES: { name: string; pick: Lane[]; max: number; days: number; old: string }[] = [
  { name: '等你决定', pick: ['等你决定'], max: 40, days: 45, old: '更早的 N 条，还要不要没人确认' },
  { name: '还没做完', pick: ['还没做完'], max: 40, days: 45, old: '更早的 N 条，还要不要没人确认' },
  { name: '下一步', pick: ['下一步'], max: 8, days: 45, old: '' },
  { name: '已完成', pick: ['最近做了什么', '刚关掉的'], max: 12, days: 30, old: '更早的 N 条，在文档里' },
  { name: '别踩的坑', pick: ['别踩的坑'], max: 10, days: 9999, old: '' }];
const ago = (days: number): string => new Date(Date.now() - days * 864e5).toISOString().slice(0, 10);
const num = (d: string): number => d ? -Number(d.replaceAll('-', '')) : 0;

const row = (id: string, p: string, o: number, t: string, q = '', src = '', s: State = ''): Node => ({ id, p, o, t, s, q, who: '文档', src, pend: false, gone: false, to: '' });
/** 最近的对话：每个项目最多 8 段，多的只报数 */
function talks(top: string, p: string, o: number, list: readonly Thread[]): Node[] {
  if (!list.length) return [];
  const now = list.slice(0, 8), rest = list.slice(8), day = (t: Thread): string => new Date(t.at).toLocaleDateString('sv'), lane = top + '/最近的对话';
  return [row(lane, p, o, '最近的对话', rest.length ? `${DAYS} 天内还有 ${rest.length} 段：\n` + rest.slice(0, 60).map(t => `${day(t)}  ${t.title}`).join('\n') : ''),
    ...now.map(t => row(top + TALK + t.id, lane, num(day(t)), t.title, `在「${t.cwd.split('/').slice(-2).join('/')}」聊的${t.said ? '\n你最后说的：' + t.said : ''}`, 'Claude 对话'))];
}
/** 整个主目录：大类、项目、没归到项目的对话。key 给每个项目一个不随改名变的编号 */
/** 一个连着的文件夹：top 是它那一条，pre 加在下面每条编号前，免得两个文件夹里同名的撞在一起 */
export type At = { top: string; name: string; pre: string; o: number };
export const linkTop = (id: string): string => id ? 'd:' + id : TOP;
export function shelf(groups: readonly Group[], key: (p: Project) => string, docs: (p: Project) => Doc[], threads: ReadonlyMap<string, Thread[]>, at: At = { top: TOP, name: '桌面 APP', pre: '', o: 0.5 }): Node[] {
  const out = [row(at.top, ROOT, at.o, at.name, '')];
  groups.forEach((g, i) => {
    const id = 'd:' + at.pre + g.dir;
    out.push(row(id, at.top, i + 1, g.dir, g.skipped.length ? '没列出来的临时副本：' + g.skipped.join('、') : ''));
    g.projects.forEach((p, j) => {
      const top = 'd:' + key(p);
      if (p.parked) out.push(row(top, id, j + 1, p.name, '收起来的，只列名字'), ...p.parked.map((t, n) => row(`${top}/${t}`, top, n + 1, t, '', p.dir + '/' + t)));
      else out.push(...board(top, id, p, j + 1, docs(p)), ...talks(top, top, 9, threads.get(p.dir) ?? []));
    });
  });
  const loose = 'd:' + at.pre + 'loose';
  out.push(...talks(loose, at.top, groups.length + 1, threads.get('') ?? []).map(n => n.id === loose + '/最近的对话' ? { ...n, t: '没归到项目的对话' } : n));
  return out;
}
function board(top: string, parent: string, p: Project, order: number, docs: readonly Doc[]): Node[] {
  const out: Node[] = [];
  const add = (id: string, p: string, o: number, t: string, s: State, q: string, src: string): void => { out.push(row(id, p, o, t, q, src, s)); };
  const all: (Unit & { n: string; file: string })[] = docs.flatMap(d => d.parsed.units.map(u => ({ ...u, n: `${top}:${d.file.slice(p.dir.length + 1)}:${u.key}`, file: d.file })));
  const missed = docs.reduce((a, d) => a + d.parsed.missed.length, 0);
  add(top, parent, order, p.name, '', !docs.length ? `${p.dir}\n这个文件夹里没有交接、待办、决定这三种文档` : `${p.dir}\n从 ${docs.length} 份文档读到 ${all.length} 条，${missed} 条没认出：${docs.flatMap(d => d.parsed.missed).slice(0, 12).join('；')}`, '');
  // 同一件事在「决定」和「交接」里各写一次的，只留决定那条
  const decided = new Set(all.filter(u => u.kind === 'decision' && u.id).map(u => u.id));
  const shown = all.filter(u => !(u.lane === '最近做了什么' && u.kind === 'handoff' && u.refs[0] && decided.has(u.refs[0])));
  LANES.forEach((L, i) => {
    const mine = shown.filter(u => L.pick.includes(u.lane)).sort((a, b) => num(a.date) - num(b.date)), from = ago(L.days);
    const now = mine.filter(u => u.date ? u.date >= from : L.name === '下一步' || L.name === '别踩的坑').slice(0, L.max), rest = mine.length - now.length;
    if (!now.length && !(rest && L.old)) return;
    const lane = `${top}/${L.name}`;
    add(lane, top, i + 1, L.name, '', '', '');
    const twice = (t: string): boolean => now.filter(u => u.title === t).length > 1; // 同名的带上日期
    now.forEach(u => add(u.n, lane, num(u.date), twice(u.title) ? `${u.title} ${u.date.slice(5)}` : u.title, u.s, u.body, u.file));
    if (rest && L.old) add(lane + '/old', lane, 1, L.old.replace('N', String(rest)), '', mine.slice(now.length, now.length + 60).map(u => `${u.date || '没写日期'}  ${u.title}`).join('\n'), '');
  });
  return out;
}
