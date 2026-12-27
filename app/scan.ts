// 主目录就是项目清单：照着文件夹读，不用手工加。只读，不改任何文件。
// 主目录 › 大类 › 项目。sources.json 只写例外：不显示的、放在别处也算项目的、收起来的、换个叫法的、以前叫什么。
import fs from 'node:fs'; import path from 'node:path';
export type Rules = { hide: string[]; park: string[]; add: Record<string, string>; name: Record<string, string>; was: Record<string, string>; only?: Record<string, string[]> };
export type Project = { dir: string; name: string; files: string[]; parked: string[] | null };
export type Group = { dir: string; projects: Project[]; skipped: string[] };
const DOCS = ['HANDOFF.md', 'OPEN-ITEMS.md', 'DECISIONS.md'], NOISE = /^(\.|node_modules$|dist$|build$|target$|Pods$|venv$|archive|归档|备份|TEMP$|worktrees$)/i;
const list = (dir: string): fs.Dirent[] => { try { return fs.readdirSync(dir, { withFileTypes: true }); } catch { return []; } };
const byName = (a: string, b: string): number => a.localeCompare(b, 'zh', { numeric: true });
const folders = (dir: string, hide: readonly string[]): string[] => list(dir).filter(d => d.isDirectory() && !NOISE.test(d.name) && !hide.includes(d.name)).map(d => d.name).sort(byName);
/** 文件夹前面排序用的数字不显示 */
export const nice = (name: string): string => name.replace(/^\d{2}(?!\d)\s*(?=\S)/, '') || name;

function docs(base: string, dir: string, deep: number): string[] {
  const names = new Set(list(path.join(base, dir)).filter(d => d.isFile()).map(d => d.name)), inner = new Set(list(path.join(base, dir, 'docs')).filter(d => d.isFile()).map(d => d.name));
  const own = DOCS.flatMap(f => inner.has(f) ? [`${dir}/docs/${f}`] : names.has(f) ? [`${dir}/${f}`] : []);
  return deep ? own.concat(folders(path.join(base, dir), ['docs']).flatMap(d => docs(base, `${dir}/${d}`, deep - 1))) : own;
}
// 另一个仓库的临时副本：.git 是文件不是文件夹
const copy = (dir: string): boolean => { try { return fs.statSync(path.join(dir, '.git')).isFile(); } catch { return false; } };
export function scan(base: string, r: Rules): Group[] {
  return folders(base, r.hide).map(g => {
    const all = folders(path.join(base, g), r.hide), skipped = all.filter(d => copy(path.join(base, g, d)));
    const projects = all.filter(d => !skipped.includes(d)).map((d): Project => {
      const dir = `${g}/${d}`, parked = r.park.includes(d) ? folders(path.join(base, dir), r.hide) : null;
      return { dir, name: r.name[dir] ?? nice(d), files: parked ? [] : docs(base, dir, 2), parked };
    });
    for (const [dir, to] of Object.entries(r.add)) if (to === g && fs.existsSync(path.join(base, dir))) projects.push({ dir, name: r.name[dir] ?? nice(path.basename(dir)), files: docs(base, dir, 0), parked: null });
    return { dir: g, projects: [...projects.filter(p => !p.parked), ...projects.filter(p => p.parked)], skipped };
  }).filter(g => g.projects.length);
}
/** 要盯着的文件夹：新建、改名、删掉都看得到 */
export const spots = (groups: readonly Group[]): string[] => ['', ...groups.flatMap(g => [g.dir, ...g.projects.flatMap(p => p.parked ? [] : [p.dir, ...p.files.map(f => path.dirname(f))])])];

const same = (s: string): string => s.toLowerCase().replace(/^\d{2}(?!\d)/, '').replace(/[\s-]/g, '');
/** 一段对话在哪个项目里聊的。文件夹挪过、改过名的也认 */
export function owner(groups: readonly Group[], r: Rules, base: string, cwd: string): string {
  if (cwd !== base && !cwd.startsWith(base + '/')) return '';
  const parts = cwd.slice(base.length + 1).split('/').filter(Boolean), all = groups.flatMap(g => g.projects), here = parts.slice(0, 2).join('/');
  if (all.some(p => p.dir === here)) return here;
  const name = groups.some(g => g.dir === parts[0]) ? parts[1] : parts[0]; // 以前项目直接放在主目录下
  if (!name) return '';
  const old = r.was[name]; if (old && all.some(p => p.dir === old)) return old;
  const hit = all.filter(p => same(path.basename(p.dir)) === same(name)); return hit.length === 1 ? hit[0]?.dir ?? '' : '';
}
