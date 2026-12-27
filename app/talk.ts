// 右栏跟图连起来：点着哪条就是哪个对话；他在图上改的，点一下交给那个对话。都不花 AI。
import path from 'node:path';
import { ROOT, under, type Tree } from './core.ts'; import { moves } from './plan.ts'; import type { Store } from './store.ts'; import type { Thread } from './threads.ts';
export type Place = { anchor: string; name: string; list: Thread[]; want: string };
/** 从点着的那条往上找：最近的一张图管「说的是什么」，最近的项目管「有哪些对话」 */
export function find(tree: Tree, node: string, maps: ReadonlySet<string>, chats: ReadonlyMap<string, Thread[]>, cwd: (map: string) => string): Place | null {
  let anchor = '', said = '';
  for (let n = tree.get(node); n && n.id !== ROOT; n = n.p === null ? undefined : tree.get(n.p)) {
    if (!said && n.id.includes('/对话/')) said = n.id.split('/对话/')[1] ?? '';
    if (!anchor && maps.has(n.id)) anchor = n.id;
    const key = /^d:(?:c\d+~)?loose\//.exec(n.id)?.[0].slice(0, -1) ?? n.id, list = chats.get(key); if (!list) continue;
    const at = anchor || key, dir = cwd(at), here = dir ? list.find(t => t.cwd === dir || t.cwd.startsWith(dir + path.sep)) : undefined; // 这张图有自己的文件夹：先找就在那里聊的
    return { anchor: at, name: tree.get(at)?.t ?? '', list, want: list.some(t => t.id === said) ? said : (here ?? list[0])?.id ?? '' };
  }
  return null;
}
const mark = (map: string): string => 'say:' + map;
/** 他改的东西，这个对话听到哪一步了。第一次从 AI 上回动这张图算起 */
export function heard(store: Store, map: string): number {
  const r = store.db.prepare('select rev from seen where map=?').get(mark(map)) as { rev: number } | undefined; if (r) return r.rev;
  let rev = 0;
  for (const x of store.db.prepare("select rev,op from log where by='AI' or batch='import' order by rev desc").all() as { rev: number; op: string }[]) {
    const op = JSON.parse(x.op) as { id?: string; n?: { id: string } }; if (under(store.tree, op.n?.id ?? op.id ?? '', map)) { rev = x.rev; break; }
  }
  rev = Math.max(rev, (store.db.prepare('select rev from seen where map=?').get(map) as { rev: number } | undefined)?.rev ?? 0);
  store.see(mark(map), rev); return rev;
}
export const hear = (store: Store, map: string, rev: number): void => store.see(mark(map), rev);
/** 还没交给它的改动。项目里面另有一张图的，归那张图管，不重复报 */
export function news(store: Store, map: string, maps: ReadonlySet<string>): string[] {
  const mine = (id: string): boolean => { for (let n = store.tree.get(id); n; n = n.p === null ? undefined : store.tree.get(n.p)) if (maps.has(n.id)) return n.id === map; return true; };
  return moves(store, map, heard(store, map), mine);
}
