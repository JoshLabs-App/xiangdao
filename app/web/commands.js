// 命令表：单一真源。右键菜单（含空白处、「更多」）、⌘K 命令区、快捷键提示全从这里读。
// 每条 = { id, 名字, 图标名, 快捷键(展示用), 分组, 别名, 何时可用, 执行, 是否 AI }。
// 往表里加一条：在 LIST 里加一项，icon 用 icons.js 里已有的名字，when 只依赖传入的 view，run 调 api。
import { icon } from './icons.js';
import { taskMatch, viewParts } from './task.js';

export const KEYS = {
  addChild: 'Tab', addNext: 'Enter', edit: 'F2', del: '⌫', undo: '⌘Z',
  cut: '⌘X', copy: '⌘C', paste: '⌘V', seek: '⌘K', find: '/', space: '空格',
  navUp: '↑', navDown: '↓', navLeft: '←', navRight: '→',
  expand1: '⌥1', expand2: '⌥2', expand3: '⌥3', expandAll: '⌥0',
  fitAll: '⇧1', fitSel: '⇧2', zoomIn: '⌃=', zoomOut: '⌃-', zoom100: '⌃0', detail: '⌘⇧N', replace: '⌘⌥F', jumpBack: '⌘[',
  dup: '⌘D', moveUp: '⌘↑', moveDown: '⌘↓', selSibs: '⌘A', keys: '⌘/', redo: '⌘⇧Z', outline: '⌘⇧O', arrange: '⌘⌥L'
};
/** 不属于某条命令、但常按的键（快捷键一览里单列一组） */
export const EXTRA = [['Esc', '退出锁定、收起浮层、放弃改字'], ['Shift + 方向键', '延伸多选'], ['⌘ + 点', '多选'], ['双击一条', '展开 / 收起它的下级'], ['已选中的再点一下', '改字（也可 F2、右键）'], ['⌥ + 数字', '展开到第几层']];
/** 节点工具栏（点选中节点左上角的「…」弹出）：两排各 6 个，内容全是命令表里的命令；@ 开头的是一组命令（点开再选） */
export const BAR = [['copy', 'cut', 'paste', 'del', 'dup', 'edit'], ['note', '@color', 'rel-to', 'ai-next', 'fold', '@ai']];
export const BAR_SETS = { '@color': { name: '颜色标签', icon: 'palette' }, '@ai': { name: '智能', icon: 'wand-sparkles' } };
export const GROUPS = ['常用', '查看', '剪贴', '关联', 'AI', '导出', '标记', '删除'];

/** 方向键走图（纯逻辑，画布与测试共用）：同一级上下走、右进第一个下级、左回上级 */
export function navStep(n, dir, home = null) {
  if (!n) return { to: null, open: null };
  const sibs = n.p ? n.p.c : [n], i = sibs.indexOf(n);
  if (dir === 'left') return { to: n === home ? (home.p || null) : n.p, open: null };
  if (dir === 'right') return { to: n.c[0] || null, open: n.c.length ? n : null };
  if (dir === 'up') return { to: sibs[i - 1] || null, open: null };
  if (dir === 'down') return { to: n === home ? (n.c[0] || null) : sibs[i + 1] || null, open: null };
  return { to: null, open: null };
}
/** Shift 加方向键：同一级从锚点延伸多选到目标 */
export function navRange(anchor, to) {
  if (!anchor || !to || !anchor.p || anchor.p !== to.p) return to ? [to] : [];
  const s = anchor.p.c, a = s.indexOf(anchor), b = s.indexOf(to);
  return a < 0 || b < 0 ? [to] : s.slice(Math.min(a, b), Math.max(a, b) + 1);
}
/** 自动展开（第 57 节）：这一帧画到第几层。自动 = 按缩放（q = 屏幕高度 / 行高）逐级长出来；手动 = 一直画到展开状态允许的最深，缩放和平移不改。
 *  stick：从手动切回自动时，先停在原来的层数，直到下一次缩放。E = 每一层要占几行（升序）。纯函数，画布与测试共用 */
export function depthPlan(E, q, auto, stick = null) {
  const last = E.length - 1;
  if (!auto) return { D: last, t: 0 };
  if (stick != null) return { D: Math.min(stick, last), t: 0 };
  let D = 0;
  while (D < last && E[D + 1] <= q) D++;
  return { D, t: D === last ? 0 : Math.max(0, Math.min(1, (q - E[D]) / (E[D + 1] - E[D]))) };
}
/** 取列表：连不上或状态不对返回 {ok:false}，绝不当成空列表；只有真取回来的空列表才是「没有」 */
export async function pull(f, url) {
  try { const r = await f(url); if (!r.ok) return { ok: false }; return { ok: true, data: await r.json() } } catch { return { ok: false } }
}
/** 取不到就隔一会儿再取，最多 max 次（默认每 2 秒、15 次）；stop() 为真就不再试 */
export async function pullRetry(f, url, { every = 2000, max = 15, sleep = ms => new Promise(r => setTimeout(r, ms)), stop = () => false } = {}) {
  for (let i = 1; i <= max; i++) { const r = await pull(f, url); if (r.ok) return { ...r, tries: i }; if (stop()) break; if (i < max) await sleep(every) }
  return { ok: false, tries: max };
}
/** 展开到第 N 层：沿用现有 folded / opened 收起状态；level=0 为全部展开，只改这一枝 */
export function expandPlan(root, level, folded, opened, { get, doneLane, doneIds, under, cap = 20000 }) {
  const keep = new Set(), open = new Set();
  for (const id of folded) { const m = get(id); if (!m || !under(m, root)) keep.add(id) }
  for (const id of opened) { const m = get(id); if (!m || !under(m, root)) open.add(id) }
  if (level === 0 && doneIds) {
    for (const id of doneIds) { const m = get(id); if (m && under(m, root)) open.add(id) }
    return { folded: keep, opened: open };
  }
  let visited = 0;
  const walk = (x, d) => {
    if (!x.c.length || visited++ > cap) return;
    if (level > 0 && d >= level) { if (x !== root) { keep.add(x.id); open.delete(x.id) } return }
    keep.delete(x.id); if (doneLane(x)) open.add(x.id);
    for (const k of x.c) walk(k, d + 1);
  };
  walk(root, 0);
  return { folded: keep, opened: open };
}
/** 视角筛选：符合条件的是状态「没想清楚」和「等你决定」栏（待决定），或「还没做完」「下一步」栏（待办） */
export function viewMatch(n, mode) {
  const parts = viewParts(mode); // 看法可以叠加：待办 / 待决定 / 颜色 再加上 已逾期 / 7 天内到期 / 高优先级，要全部符合
  if (parts.length > 1) return parts.every(x => viewMatch(n, x));
  if (mode === 'overdue' || mode === 'soon' || mode === 'high') return taskMatch(n, mode);
  if (mode.startsWith('tag')) return (n.tag || 0) === +mode.slice(3);
  const p = n.p;
  if (mode === 'decide') return n.s === 'q' || !!(p && p.who === '文档' && /\/等你决定$/.test(p.id) && !/\/old$/.test(n.id) && n !== p);
  if (mode === 'todo') return !!(p && p.who === '文档' && /\/(还没做完|下一步)$/.test(p.id) && !/\/old$/.test(n.id) && n !== p);
  return false;
}
/** 符合条目的上级一路保留；命中祖先即停，大图不逐条全扫 */
export function viewKeep(matches, get) {
  const keep = new Set();
  for (const id of matches) for (let n = get(id); n; n = n.p) {
    if (keep.has(n.id)) break;
    keep.add(n.id);
  }
  return keep;
}
/** 演示（逐枝聚焦）的键：左右换前 / 后一条兄弟，下进第一个下级，上回上一层（不退到整张图本身） */
export function presentStep(n, key, root = null) {
  if (!n) return null;
  const sibs = n.p ? n.p.c : [n], i = sibs.indexOf(n);
  if (key === 'ArrowLeft') return sibs[i - 1] || null;
  if (key === 'ArrowRight') return sibs[i + 1] || null;
  if (key === 'ArrowDown') return n.c[0] || null;
  if (key === 'ArrowUp') return n.p && n.p !== root ? n.p : null;
  return null;
}
/** 适合屏幕 / 适合选中：从一组格子的包围盒算目标缩放和镜头（纯逻辑，测试共用） */
export function fitPlan(items, { top, bottom, width, minK, maxK, capK = maxK }) {
  let minY = 1e9, maxY = -1e9, minX = 1e9, maxX = -1e9;
  for (const it of items) {
    minY = Math.min(minY, it.y); maxY = Math.max(maxY, it.y + it.h);
    minX = Math.min(minX, it.x); maxX = Math.max(maxX, it.x + it.w);
  }
  if (minY > maxY) return null;
  const v = bottom - top, k = Math.max(minK, Math.min(capK, maxK, v * .9 / Math.max(1, maxY - minY), (width - 40) / Math.max(1, maxX - minX)));
  return { k, camY: (minY + maxY) / 2 - (top + v / 2) / k, camX: (minX + maxX) / 2 + 18 - width / 2 };
}
export const MARKS = [['标「已定」', 'ok', 'check'], ['标「没想清楚」', 'q', 'circle-help'], ['标「依据」', 'why', 'book-open'], ['标「放弃」', 'no', 'circle-x'], ['不标', '', 'circle-slash']];
export const COLORS = [['颜色标签：红', 1, 'tag-1'], ['颜色标签：橙', 2, 'tag-2'], ['颜色标签：黄', 3, 'tag-3'], ['颜色标签：绿', 4, 'tag-4'], ['颜色标签：蓝', 5, 'tag-5'], ['颜色标签：紫', 6, 'tag-6'], ['颜色标签：清除', 0, '']];
export const REL_ACTIONS = [['改说明…', 'rel-note', 'square-pen', 'relNote'], ['改类型', 'rel-kind', 'repeat-2', 'relKind'], ['删除关联', 'rel-del', 'trash-2', 'relDel']];

/** api：由 index.html 注入的现有动作（不改行为），全部是函数或取值器 */
export function build(api) {
  const L = [];
  const add = c => L.push(c);
  const n = v => v.n, many = v => v.many, isAI = c => !!c.ai;
  const editable = v => !v.top && !v.doc && !n(v).pend;
  const single = v => v.kind === 'node';
  const notHome = v => !v.top && !v.at;
  const canTouch = v => notHome(v) && !v.doc && v.canDel;

  // 常用：待处理
  add({ id: 'keep', name: '留下', icon: 'check', key: '', group: '常用', alias: ['留下', '接受'], when: v => single(v) && !!n(v).pend, run: v => api.keep([n(v)]) });
  add({ id: 'drop-pend', name: '不要', icon: 'x', key: '', group: '删除', alias: ['不要', '拒绝'], danger: true, when: v => single(v) && !!n(v).pend, run: v => api.del(n(v)) });
  add({ id: 'keep-all', name: '全部留下', icon: 'check-check', key: '', group: '常用', alias: ['全部留下', '都留下'], when: v => single(v) && v.wait.length > 0, run: v => api.keep(v.wait) });

  // 常用：结构与查看
  add({ id: 'fold', label: '收起 / 展开', name: v => api.spreadOut(n(v)) ? '收起来' : '展开', icon: 'chevron-down', key: KEYS.space, group: '常用', alias: ['收起', '展开', '折叠'], when: v => single(v) && !v.top && !v.at && v.kids && v.alive, run: v => api.fold(n(v)) });
  add({ id: 'tight', name: v => n(v).tg ? '跟别的对齐' : '这一枝收紧', icon: 'align-justify', key: '', group: '常用', alias: ['对齐', '收紧', '整齐'], when: v => single(v) && !v.top && !v.at && v.kids && !v.F.on, run: v => api.setTight(n(v), !n(v).tg) });
  add({ id: 'exit', name: '退出，看全部', icon: 'maximize-2', key: '', group: '常用', alias: ['退出', '看全部', '全部'], when: v => single(v) && v.at, run: () => api.lock(api.root) });
  add({ id: 'only', name: '只看这里', icon: 'focus', key: '', group: '常用', alias: ['只看', '锁定'], when: v => single(v) && !v.top && !v.at, run: v => api.lock(n(v)) });
  add({ id: 'doc', name: '原文', icon: 'file-text', key: '', group: '常用', alias: ['原文', '备注', '出处'], when: v => single(v) && !!n(v).q && v.doc, run: v => api.openDoc(n(v)) });
  add({ id: 'note', name: '备注与链接…', icon: 'sticky-note', key: KEYS.detail, group: '常用', alias: ['备注', '链接', '备注与链接', '写备注', '记备注', '网址'], when: v => single(v) && !v.top && !v.at, run: v => api.noteEdit(n(v)) });
  add({ id: 'open-link', name: '打开链接', icon: 'external-link', key: '', group: '常用', alias: ['打开链接', '打开网址', '链接'], when: v => single(v) && !!n(v).url, run: v => api.openLink(n(v)) });
  add({ id: 'folder', name: '打开文件夹', icon: 'folder-open', key: '', group: '常用', alias: ['打开文件夹', '访达'], when: v => single(v) && v.folder, run: v => api.post('open', { node: n(v).id }).then(d => { if (d.bad) api.say(d.bad) }, () => api.say('没打开，软件没连上')) });
  add({ id: 'new-map', name: '新建图', icon: 'file-plus', key: '', group: '常用', alias: ['新建图', '新图', '新建'], when: v => single(v) && (v.top || v.isProj), run: v => api.newMapDialog(v.top ? api.root : n(v)) });
  add({ id: 'link-add', name: '连接文件夹…', icon: 'folder-plus', key: '', group: '常用', alias: ['连接文件夹', '连上', '主目录'], when: v => single(v) && v.top, run: () => api.linkAct({ id: '' }, 'add') });
  add({ id: 'new-from-tpl', name: '从模板新建…', icon: 'layout-template', key: '', group: '常用', alias: ['模板', '从模板', '决策矩阵', '会议记录', '读书笔记', '周复盘', '项目启动', '方案对比'], when: v => (single(v) && (v.top || v.isProj)) || v.kind === 'more' || v.kind === 'command', run: v => api.TP.pick(v.kind === 'node' && !v.top ? n(v) : api.root) });
  add({ id: 'save-tpl', name: '存为模板…', icon: 'layout-template', key: '', group: '常用', alias: ['存为模板', '保存模板', '做成模板'], when: v => single(v) && notHome(v) && !v.top, run: v => api.TP.save(n(v)) });
  add({ id: 'import', name: '导入文件…', icon: 'upload', key: '', group: '常用', alias: ['导入', '导入文件'], when: v => single(v) && v.top, run: () => api.importTo(api.root) });
  add({ id: 'import-here', name: '导入文件到这里…', icon: 'file-down', key: '', group: '常用', alias: ['导入到这里', '导入'], when: v => single(v) && !v.top && !v.doc && !api.readonly(n(v)) && !n(v).pend, run: v => api.importTo(n(v)) });
  add({ id: 'link-swap', name: '换文件夹…', icon: 'folder', key: '', group: '常用', alias: ['换文件夹', '改目录'], when: v => single(v) && v.isLink, run: v => api.linkAct(n(v), 'swap') });
  add({ id: 'link-more', name: '再连一个文件夹…', icon: 'folders', key: '', group: '常用', alias: ['再连一个', '连文件夹'], when: v => single(v) && v.isLink, run: v => api.linkAct(n(v), 'add') });
  add({ id: 'link-drop', name: '断开这个文件夹', icon: 'folder-x', key: '', group: '常用', alias: ['断开', '取消连接'], when: v => single(v) && v.isLink && api.root.c.filter(api.isLink).length > 1, run: v => api.linkAct(n(v), 'drop') });
  add({ id: 'see-thread', name: '看对话', icon: 'messages-square', key: '', group: '常用', alias: ['看对话', '对话', '线程'], when: v => single(v) && !!api.side?.has(n(v).id), run: v => api.side.show(n(v).id) });

  // 常用：编辑
  add({ id: 'edit', name: '改字', icon: 'pencil', key: KEYS.edit, group: '常用', alias: ['改字', '改名', '编辑', '重命名'], when: v => single(v) && !v.top && !api.readonly(n(v)), run: v => api.edit(n(v)) });
  add({ id: 'dup', name: '复制一枝', icon: 'copy-plus', key: KEYS.dup, group: '常用', alias: ['复制一枝', '复制', '副本', '再来一份'], when: v => (single(v) || v.kind === 'many') && notHome(v), run: () => api.K.dupe() });
  add({ id: 'move-up', name: '同级上移', icon: 'chevron-up', key: KEYS.moveUp, group: '常用', alias: ['同级上移', '上移', '往前挪'], when: v => (single(v) || v.kind === 'many') && notHome(v), run: () => api.moveSib(-1) });
  add({ id: 'move-down', name: '同级下移', icon: 'chevron-down', key: KEYS.moveDown, group: '常用', alias: ['同级下移', '下移', '往后挪'], when: v => (single(v) || v.kind === 'many') && notHome(v), run: () => api.moveSib(1) });
  add({ id: 'sel-sibs', name: '选中同级', icon: 'list-checks', key: KEYS.selSibs, group: '常用', alias: ['选中同级', '全选同级', '全选'], when: v => single(v) && notHome(v), run: () => api.selSibs() });
  add({ id: 'add-child', name: '里面加一条', icon: 'plus', key: KEYS.addChild, group: '常用', alias: ['加', '加一条', '里面加', '子级', '下级'], when: v => single(v), run: () => api.grow('child') });
  add({ id: 'add-next', name: '旁边加一条', icon: 'list-plus', key: KEYS.addNext, group: '常用', alias: ['旁边加', '同级', '加一条'], when: v => single(v) && notHome(v), run: () => api.grow('next') });
  add({ id: 'move', name: '移到…', icon: 'move-right', key: '', group: '常用', alias: ['移到', '移动', '搬'], when: v => notHome(v) && (single(v) || v.kind === 'many'), run: v => api.aimAt('move', v.kind === 'many' ? [...many(v)] : [n(v)]) });
  add({ id: 'reset-pos', name: '位置还原', icon: 'rotate-ccw', key: '', group: '常用', alias: ['位置还原', '还原位置'], when: v => single(v) && notHome(v) && !!v.F.placed?.(n(v)), run: v => v.F.reset(n(v)) });
  add({ id: 'reset-width', name: '宽度还原', icon: 'stretch-horizontal', key: '', group: '常用', alias: ['宽度还原', '还原宽度'], when: v => single(v) && notHome(v) && !!v.wid.get(n(v)), run: v => v.wid.reset([n(v)]) });
  add({ id: 'back-home', name: '放回原位', icon: 'corner-up-left', key: '', group: '常用', alias: ['放回原位', '恢复原位'], when: v => single(v) && notHome(v) && !!api.camePlace(n(v)), run: v => api.sendBack(n(v)) });
  add({ id: 'merge', name: '合并到…', icon: 'combine', key: '', group: '常用', alias: ['合并', '合并到'], when: v => single(v) && notHome(v) && v.kids && v.canDel, run: v => api.aimAt('merge', [n(v)]) });
  add({ id: 'lift', name: '只去掉这层', icon: 'lift', key: '', group: '常用', alias: ['去掉一层', '去层', '提上来'], when: v => single(v) && notHome(v) && v.kids && v.canDel, run: v => api.lift(n(v)) });
  add({ id: 'add-blank', name: '加分类', icon: 'plus', key: '', group: '常用', alias: ['加分类', '加一条'], when: v => v.kind === 'blank', run: () => { api.pick(api.home); api.grow('child') } });
  add({ id: 'group', name: '归成一类', icon: 'group', key: '', group: '常用', alias: ['归成一类', '归类', '分组'], when: v => v.kind === 'many', run: v => api.group([...many(v)]) });
  add({ id: 'combine-many', name: v => '合并，留「' + [...many(v)][0].t.slice(0, 10) + '」这个名字', icon: 'combine', key: '', group: '常用', alias: ['合并'], when: v => v.kind === 'many' && [...many(v)].every(k => k.c.length), run: v => api.combine([...many(v)].slice(1), [...many(v)][0], true) });

  // 常用：整体
  add({ id: 'neat', global: true, name: '整齐', icon: 'align-justify', key: '', group: '常用', alias: ['整齐', '对齐布局'], radio: 'layout', when: v => (v.kind === 'blank' || v.kind === 'more') && !v.F.on, run: v => v.F.use(false) });
  add({ id: 'free', global: true, name: '自由', icon: 'move', key: '', group: '常用', alias: ['自由', '自由布局'], radio: 'layout', when: v => (v.kind === 'blank' || v.kind === 'more') && v.F.on, run: v => v.F.use(true) });
  add({ id: 'arrange', global: true, name: '排齐', icon: 'arrange', key: KEYS.arrange, group: '常用', alias: ['排齐', '整理', '自动排齐', '对齐', '整理位置'], when: v => single(v) || v.kind === 'many' || v.kind === 'blank' || v.kind === 'more' || v.kind === 'command', run: v => api.arrange(single(v) ? n(v) : undefined) });
  add({ id: 'reset-all', global: true, name: '位置全部还原', icon: 'rotate-ccw', key: '', group: '常用', alias: ['位置全部还原', '还原'], when: v => (v.kind === 'blank' || v.kind === 'more') && !!v.F.any?.(), run: v => v.F.reset(api.home) });
  add({ id: 'see-all', global: true, name: '看全图', icon: 'maximize-2', key: '', group: '常用', alias: ['看全图', '全图'], when: v => v.kind === 'blank' || v.kind === 'more', run: () => api.home === api.root ? api.goto(api.root) : api.lock(api.root, api.root) });
  add({ id: 'undo', global: true, name: '撤销', icon: 'undo-2', key: KEYS.undo, group: '常用', alias: ['撤销', '退回', '还原'], when: v => v.kind === 'command' || v.kind === 'blank' || v.kind === 'more', run: () => api.undo() });
  add({ id: 'auto-width', global: true, name: '宽度恢复自动', icon: 'stretch-horizontal', key: '', group: '常用', alias: ['宽度恢复自动', '自动宽度'], when: v => v.kind === 'blank' || v.kind === 'more', run: v => v.F.on ? v.wid.reset(v.wid.inside(api.home)) : api.resetAuto() });

  // 查看：方向键走图、展开到第 N 层、适合屏幕、视角筛选；全是确定性功能，不走 AI
  for (const [dir, label, ic, key] of [['up', '往上走', 'chevron-up', KEYS.navUp], ['down', '往下走', 'chevron-down', KEYS.navDown], ['left', '回到上级', 'arrow-left', KEYS.navLeft], ['right', '进到下一级', 'arrow-right', KEYS.navRight]])
    add({ id: 'nav-' + dir, name: label, icon: ic, key, group: '查看', alias: [label, '方向键', '走图', '导航'], when: v => v.kind === 'command', run: () => api.nav(dir, false) });
  for (const [lv, key] of [[1, KEYS.expand1], [2, KEYS.expand2], [3, KEYS.expand3], [4, ''], [5, ''], [0, KEYS.expandAll]])
    add({ id: 'expand-' + lv, name: lv ? '展开到第 ' + lv + ' 层' : '全部展开', icon: lv ? 'layers' : 'maximize-2', key, group: '查看', radio: 'expand', alias: [lv ? '展开到第 ' + lv + ' 层' : '全部展开', '展开', '层级', '第 ' + lv + ' 层'], when: v => lv < 4 || v.kind === 'more' || v.kind === 'command', run: v => api.expandTo(lv, v.scope) });
  add({ id: 'collapse-here', name: v => '收起到这一层（第 ' + v.level + ' 层）', icon: 'layers', key: '', group: '查看', alias: ['收起到这一层', '收起到这层', '收起更深的', '折叠到这一层', '层级'], when: v => single(v) && v.level >= 1, run: v => api.expandTo(v.level, null) });
  add({ id: 'zoom-in', global: true, name: '放大', icon: 'zoom-in', key: KEYS.zoomIn, group: '查看', alias: ['放大', '放大一档', '缩放'], when: v => v.kind === 'blank' || v.kind === 'more' || v.kind === 'command', run: () => api.zoomStep(1) });
  add({ id: 'zoom-out', global: true, name: '缩小', icon: 'zoom-out', key: KEYS.zoomOut, group: '查看', alias: ['缩小', '缩小一档', '缩放'], when: v => v.kind === 'blank' || v.kind === 'more' || v.kind === 'command', run: () => api.zoomStep(-1) });
  add({ id: 'zoom-100', global: true, name: v => '回到 100%' + (v.zoomPct != null ? '（现在 ' + v.zoomPct + '%）' : ''), icon: 'scan-search', key: KEYS.zoom100, group: '查看', alias: ['回到100%', '原始大小', '实际大小', '100%', '缩放'], when: v => v.kind === 'blank' || v.kind === 'more' || v.kind === 'command', run: () => api.zoomStep(0) });
  add({ id: 'fit-all', name: '适合屏幕', icon: 'scan', key: KEYS.fitAll, group: '查看', alias: ['适合屏幕', '全图', '缩放', '看得全'], when: () => true, run: () => api.fitAll() });
  add({ id: 'fit-sel', name: v => v.kind === 'node' || v.kind === 'many' ? '放大看这里' : '适合选中', icon: 'focus', key: KEYS.fitSel, group: '查看', alias: ['适合选中', '放大看这里', '凑近看', '选中'], when: () => true, run: () => api.fitSel() });
  add({ id: 'view-all', name: '视角：全部', icon: 'layers', key: '', group: '查看', radio: 'view', on: v => (v.viewMode || 'all') === 'all', alias: ['视角', '全部', '退出视角'], when: () => true, run: () => api.setView('all') });
  add({ id: 'view-todo', name: '视角：待办', icon: 'list-checks', key: '', group: '查看', radio: 'view', on: v => viewParts(v.viewMode).includes('todo'), alias: ['视角', '待办', '还没做完', '下一步'], when: () => true, run: () => api.viewTo('todo') });
  add({ id: 'view-decide', name: '视角：待决定', icon: 'circle-help', key: '', group: '查看', radio: 'view', on: v => viewParts(v.viewMode).includes('decide'), alias: ['视角', '待决定', '没想清楚', '等你决定'], when: () => true, run: () => api.viewTo('decide') });
  add({ id: 'view-tag', name: '视角：颜色…', icon: 'palette', key: '', group: '查看', radio: 'view', on: v => viewParts(v.viewMode).some(x => x.startsWith('tag')), alias: ['视角', '颜色', '颜色标签', '按颜色看'], when: () => true, run: () => api.viewColor() });
  // 任务视角：和待办 / 待决定 / 颜色叠加（已完成的不算）
  for (const [id, part, name, ic, al] of [['view-overdue', 'overdue', '视角：已逾期', 'calendar', ['逾期', '过期', '超期', '没按时']], ['view-soon', 'soon', '视角：7 天内到期', 'calendar', ['快到期', '本周到期', '七天', '马上到期']], ['view-high', 'high', '视角：高优先级', 'flag', ['优先级', '重要', '紧急', '最高']]])
    add({ id, name, icon: ic, key: '', group: '查看', radio: 'view', on: v => viewParts(v.viewMode).includes(part), alias: ['视角', ...al], when: () => true, run: () => api.viewTo(part) });

  // 键盘、历史、演示、大纲：确定性功能，不走 AI；只在「更多」和 ⌘K 里出现，不挤右键菜单
  const aside = v => v.kind === 'more' || v.kind === 'command';
  add({ id: 'seek', global: true, name: '查找或搜命令', icon: 'search', key: KEYS.seek, group: '查看', alias: ['查找', '搜索', '命令'], when: aside, run: () => api.seek() });
  add({ id: 'replace', global: true, name: '查找替换…', icon: 'arrow-left-right', key: KEYS.replace, group: '查看', alias: ['替换', '查找替换', '批量替换', '筛选', '按状态找', '按颜色找'], when: aside, run: () => api.B.findPanel() });
  add({ id: 'redo', global: true, name: '重做', icon: 'redo-2', key: KEYS.redo, group: '查看', alias: ['重做', '恢复撤销'], when: aside, run: () => api.redo() });
  add({ id: 'history', global: true, name: '历史…', icon: 'history', key: '', group: '查看', alias: ['历史', '版本', '版本历史', '撤到这里'], when: aside, run: () => api.showHistory() });
  add({ id: 'backup-open', global: true, name: () => '打开备份文件夹' + (api.backupNote?.() ?? ''), icon: 'folder-open', key: '', group: '查看', alias: ['备份', '备份文件夹', '恢复', '库副本'], when: aside, run: () => api.backupOpen() });
  add({ id: 'keys', global: true, name: '快捷键一览', icon: 'keyboard', key: KEYS.keys, group: '查看', alias: ['快捷键', '键位', '帮助'], when: aside, run: () => api.showKeys() });

  add({ id: 'outline', global: true, name: v => v.outline ? '回到图' : '大纲', icon: 'list-tree', key: KEYS.outline, group: '查看', alias: ['大纲', '列表', '线性', '图'], when: aside, run: () => api.toggleOutline() });
  add({ id: 'minimap', global: true, name: v => v.miniOn ? '关小地图' : '小地图', icon: 'map', key: '', group: '查看', alias: ['小地图', '缩略图', '导航', '鸟瞰', '全局'], when: aside, run: () => api.toggleMini() });
  add({ id: 'focus-branch', name: v => v.focusOn ? '取消聚焦' : '聚焦这一枝', icon: 'scan-eye', key: '', group: '查看', alias: ['聚焦', '聚焦这一枝', '只看这一枝', '淡出其他', '突出这一枝', '取消聚焦'], when: v => v.focusOn || ((v.kind === 'node' || v.kind === 'command') && !v.top && !v.at), run: v => api.toggleFocus(n(v)) });
  for (const [m, label, ic] of [['auto', '外观：跟随系统', 'sun-moon'], ['light', '外观：浅色', 'sun'], ['dark', '外观：深色', 'moon']])
    add({ id: 'theme-' + m, global: true, name: label, icon: ic, key: '', group: '查看', radio: 'theme', on: v => (v.theme || 'auto') === m, alias: ['外观', '主题', '深色', '暗色', '浅色', '夜间', '跟随系统', label], when: aside, run: () => api.setTheme(m) });
  add({ id: 'present', name: '演示', icon: 'presentation', key: '', group: '查看', alias: ['演示', '逐枝', '汇报', '放映'], when: v => single(v) && !v.top && !v.at, run: v => api.present(n(v)) });

  // 剪贴
  add({ id: 'cut', name: '剪切', icon: 'scissors', key: KEYS.cut, group: '剪贴', alias: ['剪切', '剪'], when: v => v.kind === 'node' || v.kind === 'many', run: () => api.K.cut() });
  add({ id: 'copy', name: '拷贝', icon: 'copy', key: KEYS.copy, group: '剪贴', alias: ['拷贝', '复制'], when: v => v.kind === 'node' || v.kind === 'many', run: () => api.K.copy() });
  add({ id: 'copy-md', name: '拷成 Markdown 列表', icon: 'list', key: '', group: '剪贴', alias: ['拷成markdown', 'markdown', '拷为列表', '复制为文字'], when: v => v.kind === 'node' || v.kind === 'many', run: () => api.K.copyMd() });
  add({ id: 'paste', name: '贴到这里', icon: 'clipboard-paste', key: KEYS.paste, group: '剪贴', alias: ['粘贴', '贴'], when: v => (v.kind === 'node' || v.kind === 'many' || v.kind === 'blank') && (!!api.K.clip || !api.K.fresh), run: v => api.K.paste(v.kind === 'node' ? n(v) : api.sel) });

  // 导出
  add({ id: 'export-md', name: '导出 Markdown', icon: 'download', key: '', group: '导出', alias: ['导出', 'markdown', 'md'], when: v => single(v) && v.kids && !v.top, run: v => api.exportOut(n(v), 'md') });
  add({ id: 'export-opml', name: '导出 OPML', icon: 'file-down', key: '', group: '导出', alias: ['导出', 'opml'], when: v => single(v) && v.kids && !v.top, run: v => api.exportOut(n(v), 'opml') });

  add({ id: 'export-img-branch', name: '导出这一枝为图片', icon: 'image', key: '', group: '导出', alias: ['导出图片', '图片', 'png', '这一枝'], when: v => single(v) && !v.top, run: v => api.exportImage(n(v)) });
  add({ id: 'export-img-all', global: true, name: '导出整张图为图片', icon: 'image', key: '', group: '导出', alias: ['导出图片', '图片', 'png', '整张图'], when: aside, run: () => api.exportImage(null) });
  add({ id: 'export-pdf', global: true, name: '导出为 PDF', icon: 'file-down', key: '', group: '导出', alias: ['导出pdf', 'pdf'], when: aside, run: () => api.exportPdf() });
  add({ id: 'export-svg', global: true, name: '导出为 SVG', icon: 'file-down', key: '', group: '导出', alias: ['导出svg', 'svg', '矢量'], when: aside, run: () => api.exportSvg() });
  // 关联线（节点菜单给创建/查看，线中点右键给改说明、改类型、删除）
  add({ id: 'rel-to', name: '关联到…', icon: 'share-2', key: '', group: '关联', alias: ['关联', '关联到', '连线', '连一条'], when: v => single(v) && !v.top && !v.at, run: v => api.relTo(n(v)) });
  add({ id: 'link-map', name: '链接到图或条目…', icon: 'network', key: '', group: '关联', alias: ['跳到图', '链接到图', '图间跳转', '跳转链接', '链接到另一张图'], when: v => single(v) && notHome(v) && !v.doc && !v.pend, run: v => api.J.link(n(v)) });
  add({ id: 'jump-back', global: true, name: '返回跳转前', icon: 'corner-up-left', key: KEYS.jumpBack, group: '关联', alias: ['返回', '跳转返回', '回到原处'], when: v => aside(v) && (api.J?.depth || 0) > 0, run: () => api.J.back() });
  add({ id: 'rel-see', name: '查看关联', icon: 'layout-list', key: '', group: '关联', alias: ['查看关联', '关联线', '看关联'], when: v => single(v) && v.relCount > 0, run: v => api.relSee(n(v)) });
  for (const [label, id, ic, act] of REL_ACTIONS)
    add({ id, name: label, icon: ic, key: '', group: '关联', danger: id === 'rel-del', alias: [label.replace('…', ''), '关联'], when: v => v.kind === 'rel', run: v => api[act](v.rel) });

  // 标记（单条、菜单里排成一行单选）
  for (const [label, state, ic] of MARKS)
    add({ id: 'mark-' + (state || 'none'), name: label, icon: ic, key: '', group: '标记', radio: 'mark', alias: [label, label.replace('标「', '').replace('」', ''), state || '不标'], when: v => (single(v) || v.kind === 'many') && editable(v) && !v.doc && !v.pend, run: v => v.kind === 'many' ? api.B.mark([...many(v)], state) : api.mark1(n(v), state) });
  // 格式刷与批量：全部一批写库、一次撤销
  add({ id: 'brush-take', name: '格式刷：取样', icon: 'paintbrush', key: '', group: '标记', alias: ['格式刷', '取样', '刷子', '复制格式'], when: v => single(v) && notHome(v), run: v => api.B.take(n(v)) });
  add({ id: 'brush-apply', name: () => '格式刷：刷上 ' + api.B.label, icon: 'paintbrush', key: '', group: '标记', alias: ['格式刷', '刷上', '刷到这里', '粘贴格式'], when: v => !!api.B?.brush && (single(v) || v.kind === 'many') && notHome(v) && !v.doc, run: v => api.B.apply(v.kind === 'many' ? [...many(v)] : [n(v)]) });
  add({ id: 'note-prefix', name: '批量加备注前缀…', icon: 'sticky-note', key: '', group: '标记', alias: ['备注前缀', '批量备注', '加前缀'], when: v => v.kind === 'many' && notHome(v), run: v => api.B.notePrefix([...many(v)]) });
  // 任务标记：截止日期、进度、优先级（轻量标记，不做排期、负责人、提醒）；多选时一起设，一批写库、一次撤销
  const taskOk = v => (single(v) || v.kind === 'many') && notHome(v), targets = v => v.kind === 'many' ? [...many(v)] : [n(v)];
  add({ id: 'task-due', name: '设截止日期…', icon: 'calendar', key: '', group: '标记', alias: ['截止日期', '截止', '日期', '到期', '期限', '什么时候做完'], when: taskOk, run: v => api.TK.due(targets(v)) });
  add({ id: 'task-prog', name: '设进度…', icon: 'gauge', key: '', group: '标记', alias: ['进度', '完成度', '做到哪了', '百分比'], when: taskOk, run: v => api.TK.prog(targets(v)) });
  add({ id: 'task-pri', name: '设优先级…', icon: 'flag', key: '', group: '标记', alias: ['优先级', '重要', '紧急', '先做哪个'], when: taskOk, run: v => api.TK.pri(targets(v)) });
  // 概要：把同一父下相邻的几条括起来，旁边画括号和一句话（双击括号改字，可空）
  add({ id: 'brace-add', name: '加概要', icon: 'braces', key: '', group: '标记', alias: ['概要', '括起来', '括号', '总结括号', '一句话概括', 'summary'], when: taskOk, run: v => api.BR.add(targets(v)) });
  add({ id: 'task-clear', name: '清除任务标记', icon: 'circle-slash', key: '', group: '标记', alias: ['清除日期', '清除进度', '清除优先级', '去掉任务标记'], when: v => taskOk(v) && (v.kind === 'many' || n(v).due || n(v).prog !== undefined || n(v).pri), run: v => api.TK.clear(targets(v)) });
  // 颜色标签（六色点 + 无，多选时应用到全部选中）
  for (const [label, val, token] of COLORS)
    add({ id: 'tag-' + val, name: label, short: val ? '' : '无', icon: token ? 'palette' : 'circle-slash', color: token ? '--' + token : '', key: '', group: '标记', radio: 'color', on: v => (v.kind === 'many' ? false : (n(v).tag || 0) === val), alias: [label, label.slice(5), val ? '颜色' + val : '清除', val ? '标签' + val : ''], when: v => (single(v) || v.kind === 'many') && !v.top && !v.at && !api.readonly(n(v)), run: v => api.tag(v.kind === 'many' ? [...many(v)] : [n(v)], val) });

  // AI 一组
  add({ id: 'ai-next', name: 'AI 帮想下一级', icon: 'sparkles', key: '', group: 'AI', alias: ['AI', '帮想', '下一级', '建议', '扩写'], ai: true, when: v => single(v) && n(v) !== api.root && !api.readonly(n(v)) && !n(v).pend, run: v => api.aiNext(n(v)) });
  add({ id: 'talk', name: '跟 AI 说', icon: 'message-circle-more', key: '', group: 'AI', alias: ['跟AI说', 'AI', '对话', '聊天'], ai: true, when: v => single(v) && v.talkable, run: v => api.openTalk(n(v)) });
  add({ id: 'brace-ai', name: 'AI：总结为概要', icon: 'braces', key: '', group: 'AI', alias: ['总结为概要', '概要', 'AI概要', '一句话概括下级'], ai: true, when: v => single(v) && n(v) !== api.root && !!n(v).c?.length && !n(v).pend, run: v => api.aiAction('brace', n(v)) });
  add({ id: 'in-talk', name: '在对话里说这条', icon: 'message-square-plus', key: '', group: 'AI', alias: ['在对话里说', '对话'], ai: true, when: v => single(v) && !api.side?.has(n(v).id) && !!api.side && v.talkable, run: v => api.side.show(n(v).id, true) });
  add({ id: 'arrange', name: '按我的摆法排', icon: 'wand-sparkles', key: '', group: 'AI', alias: ['摆法', '排一下', '计划'], ai: true, when: v => single(v) && v.plan, run: v => api.openTalk(v.plan ? n(v).p : n(v)).then(() => api.sendSay('按我现在的摆法，排一下接下来怎么做。')) });
  add({ id: 'choose-ai', global: true, name: '用哪家 AI…', icon: 'bot', key: '', group: 'AI', alias: ['用哪家AI', '换AI', '选AI', '模型'], ai: true, when: v => v.kind === 'blank' || v.kind === 'more', run: () => api.askAi() });
  add({ id: 'undo-ai', global: true, name: '撤掉 AI 刚记的一批', icon: 'history', key: '', group: 'AI', alias: ['撤掉AI', '撤回AI'], ai: true, when: v => v.kind === 'blank' || v.kind === 'more', run: () => api.post('undo-ai', {}).then(d => { if (!d.n) api.say('AI 没有可以撤的了') }, () => api.say('没撤成，软件没连上')) });

  // 第三批 C：一句话生成整张图（生成方式只做成命令，⌘K 里找）
  add({ id: 'ai-gen-logic', global: true, name: 'AI 生成：逻辑结构', icon: 'sparkles', key: '', group: 'AI', alias: ['AI生成', '生成整张图', '逻辑结构', '一句话生成'], ai: true, when: v => v.kind === 'blank' || v.kind === 'more' || v.kind === 'command', run: () => api.aiGenMode('logic') });
  add({ id: 'ai-gen-pros', global: true, name: 'AI 生成：利弊对比', icon: 'sliders-horizontal', key: '', group: 'AI', alias: ['AI生成', '利弊对比', '对比'], ai: true, when: v => v.kind === 'blank' || v.kind === 'more' || v.kind === 'command', run: () => api.aiGenMode('pros') });
  add({ id: 'ai-gen-steps', global: true, name: 'AI 生成：步骤清单', icon: 'list-plus', key: '', group: 'AI', alias: ['AI生成', '步骤清单', '步骤'], ai: true, when: v => v.kind === 'blank' || v.kind === 'more' || v.kind === 'command', run: () => api.aiGenMode('steps') });

  // 第三批 C：对选中的一枝，右键「AI 一组」与 ⌘K 同一批命令
  const branch = v => single(v) && n(v) !== api.root && !v.doc && !api.readonly(n(v)) && !n(v).pend;
  add({ id: 'ai-gaps', name: '补漏：问没想到的', icon: 'circle-help', key: '', group: 'AI', alias: ['补漏', '没想到', '缺口', '问题'], ai: true, when: branch, run: v => api.aiAction('gaps', n(v)) });
  add({ id: 'ai-summary', name: '总结这一枝', icon: 'align-left', key: '', group: 'AI', alias: ['总结', '归纳', '缩成一句'], ai: true, when: v => branch(v) && v.kids, run: v => api.aiAction('summary', n(v)) });
  add({ id: 'ai-dedup', name: '精简去重', icon: 'combine', key: '', group: 'AI', alias: ['精简', '去重', '合并重复'], ai: true, when: v => branch(v) && v.kids, run: v => api.aiAction('dedup', n(v)) });
  add({ id: 'ai-group', name: '分类整理', icon: 'group', key: '', group: 'AI', alias: ['分类', '整理', '归类'], ai: true, when: v => branch(v) && api.flatCount(n(v)) >= 6, run: v => api.aiAction('group', n(v)) });
  // 第三轮线一：AI 写备注、AI 建议关联、挑错（都只出建议，接受才写入）
  const plain = v => single(v) && n(v) !== api.root && !api.readonly(n(v)) && !n(v).pend;
  add({ id: 'ai-note', name: 'AI 写备注', icon: 'sticky-note', key: '', group: 'AI', alias: ['写备注', '备注', '补充说明', 'AI备注'], ai: true, when: plain, run: v => api.aiAction('note', n(v)) });
  add({ id: 'ai-rels', name: 'AI 建议关联', icon: 'share-2', key: '', group: 'AI', alias: ['建议关联', '关联', '找关联', '支持', '矛盾'], ai: true, when: plain, run: v => api.aiAction('rels', n(v)) });
  add({ id: 'ai-review', name: '挑错：这一枝', icon: 'scan-search', key: '', group: 'AI', alias: ['挑错', '找问题', '检查', '矛盾', '缺依据', '含糊', '重复', '审查'], ai: true, when: v => branch(v) && v.kids, run: v => api.aiAction('review', n(v)) });
  add({ id: 'ai-review-all', name: '挑错：整张图', icon: 'scan-search', key: '', group: 'AI', alias: ['挑错', '整张图挑错', '找问题', '检查'], ai: true, when: v => v.kind === 'blank' || v.kind === 'more' || v.kind === 'command' || (branch(v) && !v.kids), run: v => api.aiAction('review-all', v.kind === 'node' ? n(v) : api.home) });
  add({ id: 'review-note', name: '批注转成备注', icon: 'sticky-note', key: '', group: 'AI', alias: ['批注转备注', '转成备注'], ai: true, when: v => single(v) && n(v).pend && n(v).q === '挑错', run: v => api.reviewNote([n(v)]) });
  add({ id: 'ai-ask', name: '问这一条', icon: 'message-circle-more', key: '', group: 'AI', alias: ['问这一条', '问', '提问'], ai: true, when: v => single(v) && v.talkable, run: v => api.aiAsk(n(v)) });

  // 删除放最后
  add({ id: 'del', label: '删除', name: v => (api.fromDoc(n(v)) ? '删掉（文档里也删）' : v.doc ? '藏起来' : '删掉') + (n(v).n ? '，连里面 ' + n(v).n + ' 条' : ''), icon: 'trash-2', key: KEYS.del, group: '删除', alias: ['删', '删除', '移除', '藏起来', '去掉'], danger: true, when: v => single(v) && v.canDel && !n(v).pend, run: v => api.del(n(v)) });

  const nameOf = (c, v) => typeof c.name === 'function' ? c.name(v) : c.name;
  const viewOf = (c, v) => ({ ...c, name: nameOf(c, v), on: typeof c.on === 'function' ? c.on(v) : c.on });
  /** 右键菜单分组：常用在上、AI 一组、删除最后；radio 合成一行 */
  const menu = (kind, v) => {
    const view = { ...v, kind }, out = [];
    for (const g of GROUPS) {
      const items = L.filter(c => c.group === g && c.when(view) && (kind !== 'rel' || g === '关联')); // 线中点的菜单只管这条线，不混进展开层数、视角这些整张图的命令
      if (!items.length) continue;
      const group = [], radios = new Map();
      for (const c of items) {
        const item = { ...viewOf(c, view), run: () => c.run(view) };
        if (c.radio) { if (!radios.has(c.radio)) { const r = []; radios.set(c.radio, r); group.push(r) } radios.get(c.radio).push(item) }
        else group.push(item);
      }
      out.push(group);
    }
    return out;
  };
  /** ⌘K 命令区：空查询给常用 6 条，输入按名字和别名匹配；当前不适用的不出现 */
  const TOP = ['add-child', 'edit', 'ai-next', 'add-next', 'copy', 'undo', 'del', 'paste', 'add-blank', 'choose-ai'];
  const search = (q, v) => {
    const s = q.trim().toLowerCase(), ok = L.filter(c => c.when(v) || (c.global && c.when({ ...v, kind: 'command' })));
    const hit = !s ? ok.filter(c => !c.radio).sort((a, b) => (TOP.indexOf(a.id) < 0 ? 99 : TOP.indexOf(a.id)) - (TOP.indexOf(b.id) < 0 ? 99 : TOP.indexOf(b.id))).slice(0, 6)
      : ok.filter(c => {
        const name = nameOf(c, v).toLowerCase();
        return name.includes(s) || (c.alias || []).some(a => a.toLowerCase().includes(s));
      });
    return hit.slice(0, 8).map(c => ({ ...viewOf(c, v), run: () => c.run(v) }));
  };
  /** 节点工具栏：和右键菜单同一批命令、同一个 when（不能用的置灰，不是藏掉）；@ 开头的给一组子菜单 */
  const bar = v => {
    const view = { ...v, kind: v.kind || 'node' }, groups = menu(view.kind, view);
    const sets = { '@color': () => groups.map(g => g.filter(i => Array.isArray(i) && i.some(x => x.radio === 'color'))).filter(g => g.length), '@ai': () => groups.filter(g => g.some(i => i.group === 'AI')) };
    return BAR.map(row => row.map(id => {
      if (id[0] === '@') {
        const sub = sets[id](), meta = BAR_SETS[id];
        return { id, ...meta, key: '', sub, disabled: !sub.length, ai: id === '@ai' };
      }
      const c = L.find(x => x.id === id);
      return { ...viewOf(c, view), disabled: !c.when(view), run: () => c.run(view) };
    }));
  };
  /** 点收起钮（右键 / 手机长按）：折叠下级 / 展开下级用「收起 / 展开」，全部折叠 / 全部展开用「展开到第 N 层」，范围换成这一条 */
  const foldMenu = v => {
    const nn = n(v), open = api.spreadOut(nn), at = { ...v, kind: 'node', scope: nn }, f = L.find(c => c.id === 'fold'), e1 = L.find(c => c.id === 'expand-1'), e0 = L.find(c => c.id === 'expand-0');
    const ok = nn.c.length > 0 && v.alive !== false;
    return [[
      { name: '折叠下级', icon: 'chevron-right', key: KEYS.space, disabled: !ok || !open, run: () => f.run(at) },
      { name: '全部折叠', icon: e1.icon, key: '', disabled: !ok, run: () => e1.run(at) },
      { name: '展开下级', icon: 'chevron-down', key: KEYS.space, disabled: !ok || open, run: () => f.run(at) },
      { name: '全部展开', icon: e0.icon, key: '', disabled: !ok, run: () => e0.run(at) }
    ]];
  };
  const keys = () => Object.fromEntries(L.filter(c => c.key).map(c => [c.id, c.key]));
  return { all: L, menu, bar, foldMenu, search, keys, nameOf };
}
