// 线二 块三：查找替换与筛选（纯逻辑，界面和门禁共用）。大小写不敏感；替换的字原样写入。
export const STATE_OPTS = [['', '不限'], ['ok', '已定'], ['q', '没想清楚'], ['why', '依据'], ['no', '放弃'], ['none', '没标']];
export const TAG_OPTS = [['', '不限'], ['1', '红'], ['2', '橙'], ['3', '黄'], ['4', '绿'], ['5', '蓝'], ['6', '紫'], ['none', '没颜色']];
export const NOTE_OPTS = [['', '不限'], ['has', '有备注'], ['none', '没备注']];
const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** 一段字里有几处命中 */
export function countIn(str, q) {
  if (!q) return 0;
  const s = String(str ?? '').toLowerCase(), k = q.toLowerCase(); let c = 0, i = 0;
  while ((i = s.indexOf(k, i)) >= 0) { c++; i += k.length; }
  return c;
}
export const replaceIn = (str, q, r) => (q ? String(str ?? '').replace(new RegExp(esc(q), 'gi'), () => r) : String(str ?? ''));
/** 筛选条件：状态 / 颜色 / 有无备注，空表示不限 */
export function passes(n, o) {
  if (o.state && (o.state === 'none' ? !!n.s : n.s !== o.state)) return false;
  if (o.tag && (o.tag === 'none' ? !!n.tag : String(n.tag || 0) !== o.tag)) return false;
  if (o.note && (o.note === 'has' ? !String(n.note || '').trim() : !!String(n.note || '').trim())) return false;
  return true;
}
/**
 * 扫一遍：root 往下（不含 root），scope = 只看这些枝（它们自己和下面的都算；没有就是全部）。
 * o = { q, inNote, state, tag, note }。返回 [{ n, t: 标题里几处, b: 备注里几处 }]，按画面顺序（先序）。
 * 没有查找字、只有筛选时，命中就是满足筛选的条（t、b 为 0）。用显式栈，十万条不爆栈。
 */
export function scan(root, o, { alive = () => true, scope = null, cap = 1e9 } = {}) {
  const q = (o.q || '').trim(), res = [];
  if (!q && !(o.state || o.tag || o.note)) return res;
  const roots = scope ? new Set(scope) : null, st = [[root, !roots]];
  while (st.length) {
    const [n, ok] = st.pop();
    for (let i = n.c.length - 1; i >= 0; i--) { const k = n.c[i]; if (!k.ghost && alive(k)) st.push([k, ok || roots?.has(k) || false]); }
    if (n === root || !ok || !passes(n, o)) continue;
    const t = q ? countIn(n.t, q) : 0, b = q && o.inNote ? countIn(n.note, q) : 0;
    if (q && !t && !b) continue;
    res.push({ n, t, b }); if (res.length >= cap) break;
  }
  return res;
}
/** 这一条替换后的样子；没变化返回 null。标题不许替换成空 */
export function planOne(h, o, r) {
  const it = { n: h.n }, q = (o.q || '').trim();
  if (h.t) { const t = replaceIn(h.n.t, q, r); if (t.trim() && t !== h.n.t) it.t = t; }
  if (h.b) { const note = replaceIn(h.n.note, q, r); if (note !== h.n.note) it.note = note.slice(0, 20000); }
  return it.t !== undefined || it.note !== undefined ? it : null;
}
