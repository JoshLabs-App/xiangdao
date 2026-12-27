// 任务标记（截止日期、进度、优先级）的共用规则：界面和门禁都读这一份，别在 index.html 里另写一套。
// 只是轻量标记：不做甘特、排期、负责人、提醒、重复任务。
export const PROGS = [0, 25, 50, 75, 100];
export const PRI_NAMES = ['', '最高', '高', '中', '低', '最低'];
export const TASK_PARTS = ['overdue', 'soon', 'high']; // 视角里的三种任务看法，和「待办 / 待决定 / 颜色」叠加
export const PART_NAME = { overdue: '已逾期', soon: '7 天内到期', high: '高优先级', todo: '待办', decide: '待决定' };
const p2 = n => String(n).padStart(2, '0');
export const ymd = d => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
export const parse = s => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s || ''); return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null };
export const today = () => ymd(new Date());
export const addDays = (s, k) => { const d = parse(s); if (!d) return s; d.setDate(d.getDate() + k); return ymd(d) };
/** 严格晚于 s 的下一个周一 */
export const nextMonday = s => { const d = parse(s); if (!d) return s; d.setDate(d.getDate() + ((8 - d.getDay()) % 7 || 7)); return ymd(d) };
export const quick = (t = today()) => [['今天', t], ['明天', addDays(t, 1)], ['下周一', nextMonday(t)], ['一周后', addDays(t, 7)]];
/** 已完成 = 进度 100 或状态「已定」（同一个含义，不另起一套） */
export const isDone = n => n.prog === 100 || n.s === 'ok';
/** over 已逾期 / today 今天到 / soon 7 天内 / later 更晚 */
export const dueState = (due, t = today()) => !due ? '' : due < t ? 'over' : due === t ? 'today' : due <= addDays(t, 7) ? 'soon' : 'later';
export const dueText = (due, t = today()) => {
  if (!due) return '';
  if (due === t) return '今天'; if (due === addDays(t, 1)) return '明天';
  return (due.slice(0, 4) === t.slice(0, 4) ? '' : due.slice(2, 4) + '/') + due.slice(5, 7) + '/' + due.slice(8, 10);
};
export const dueTip = (due, t = today()) => {
  const s = dueState(due, t); if (!s) return '';
  const d = Math.round((parse(due) - parse(t)) / 864e5);
  return '截止 ' + due + (s === 'over' ? '（已逾期 ' + -d + ' 天）' : s === 'today' ? '（今天）' : '（' + d + ' 天后）');
};
export const taskMatch = (n, part, t = today()) => {
  if (part === 'overdue') return !!n.due && !isDone(n) && n.due < t;
  if (part === 'soon') return !!n.due && !isDone(n) && n.due >= t && n.due <= addDays(t, 7);
  if (part === 'high') return !!n.pri && n.pri <= 2 && !isDone(n);
  return false;
};
/** 视角是几个看法用 + 连起来：待办/待决定/颜色只能留一个，已逾期/7 天内/高优先级也只留一个，两类互相叠加 */
export const viewParts = mode => !mode || mode === 'all' ? [] : String(mode).split('+').filter(Boolean);
export const mergeView = (cur, part) => {
  if (!part || part === 'all') return 'all';
  const task = TASK_PARTS.includes(part), keep = viewParts(cur).filter(x => TASK_PARTS.includes(x) !== task);
  return [...keep, part].sort((a, b) => TASK_PARTS.includes(a) - TASK_PARTS.includes(b)).join('+');
};
export const viewLabel = mode => viewParts(mode).map(x => x.startsWith('tag') ? '颜色' + ['', '红', '橙', '黄', '绿', '蓝', '紫'][+x.slice(3)] : PART_NAME[x] || x).join(' + ');
/** 进度和状态是同一个「完成」：设进度 100 时，同一批里状态设为已定；进度离开 100 时状态回到没标；
 * 状态设为已定且设过进度时进度补到 100；状态离开已定而进度是 100 时清掉进度。
 * 项目文档里的条目不联动（状态会写回原文档，而任务标记只存在想到的库里）。patch 用 null 表示清除；返回要一起改的另一半。 */
export const linkOf = (n, patch) => {
  if (!n || n.who === '文档') return {};
  if ('prog' in patch) {
    const p = patch.prog ?? null;
    if (p === 100 && n.s !== 'ok' && !('s' in patch)) return { s: 'ok' };
    if (p !== 100 && n.prog === 100 && n.s === 'ok' && !('s' in patch)) return { s: '' };
  } else if ('s' in patch) {
    if (patch.s === 'ok' && n.prog !== undefined && n.prog !== null && n.prog !== 100) return { prog: 100 };
    if (patch.s !== 'ok' && n.prog === 100) return { prog: null };
  }
  return {};
};
/** 一条上要画哪些任务小标记，以及它们的重要程度（标记一多时先留逾期和高优先级）；宽度固定，排版不用量字 */
export const taskBadges = (n, t = today()) => {
  const o = [], over = !!n.due && !isDone(n) && n.due < t;
  if (n.due) o.push({ kind: 12, name: 'due', w: 40, hot: over, score: over ? 100 : 30 });
  if (n.prog !== undefined && n.prog !== null) o.push({ kind: 13, name: 'prog', w: 16, hot: false, score: 40 });
  if (n.pri) o.push({ kind: 14, name: 'pri', w: 16, hot: n.pri <= 2, score: n.pri <= 2 ? 90 : 20 });
  return o;
};
