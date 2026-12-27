// 备注、链接、关联线、颜色标签的共用规则：令牌名、显示与隐藏、撤销反操作、链接校验。
// 界面和门禁都读这一份，别在 index.html 里另写一套。
export const TAGS = ['', '红', '橙', '黄', '绿', '蓝', '紫']; // 1–6 对应 --tag-1..--tag-6，0/空=无
export const REL = {
  support: { name: '支持', icon: 'thumbs-up', token: '--tag-4', dash: [], arrow: true },
  contra: { name: '矛盾', icon: 'thumbs-down', token: '--ask', dash: [6, 4], arrow: true },
  rel: { name: '相关', icon: 'link-2', token: '--soft', dash: [2, 4], arrow: false }
};
export const REL_KINDS = Object.keys(REL);
/** 关联线的唯一键：同一对节点同一类型不分方向只留一条 */
export const relKey = (a, b, kind) => (a < b ? a + '|' + b : b + '|' + a) + '|' + kind;
/** 某条有多少条可见关联线（决定平时出不出关联小图标）；给 alive 时按端点存活过滤 */
export const relCount = (rels, id, alive) => {
  let n = 0;
  for (const r of rels) if (!r.gone && (r.a === id || r.b === id) && (!alive || (alive(r.a) && alive(r.b)))) n++;
  return n;
};
/** 只在选中其中一端时画关联线；端点不在或已删的一律不画 */
export const shownRels = (rels, focus, alive) => [...rels].filter(r =>
  !r.gone && r.a !== r.b && (focus.has(r.a) || focus.has(r.b)) && alive(r.a) && alive(r.b));
/** 备注命中的一小段：把换行和多余空格收掉，命中处前后各取一段 */
export const noteSnippet = (q, note, width = 14) => {
  const s = String(note ?? '').replace(/\s+/g, ' ').trim(), k = s.toLowerCase().indexOf(String(q ?? '').trim().toLowerCase());
  if (!s) return '';
  if (k < 0) return s.slice(0, width * 2) + (s.length > width * 2 ? '…' : '');
  const a = Math.max(0, k - width), b = Math.min(s.length, k + String(q ?? '').length + width);
  return (a ? '…' : '') + s.slice(a, b) + (b < s.length ? '…' : '');
};
/** 图间跳转的内部地址：xiangdao://map/<图>/<条>（编号里的 / 等字符转义），不用库字段，存在现有「链接」里 */
export const jumpUrl = (mapId, nodeId) => 'xiangdao://map/' + encodeURIComponent(mapId) + (nodeId && nodeId !== mapId ? '/' + encodeURIComponent(nodeId) : '');
export const parseJump = u => {
  const m = /^xiangdao:\/\/map\/([^/\s]+)(?:\/([^/\s]+))?$/.exec(String(u ?? '').trim());
  if (!m) return null;
  try { return { map: decodeURIComponent(m[1]), node: m[2] ? decodeURIComponent(m[2]) : '' }; } catch { return null; }
};
/** 只认网址、本机绝对路径、软件内的跳转地址；不拼命令、不给 shell 任何可执行的字（jump 只在网页里自己处理，服务端不打开） */
export const urlKind = u => {
  const s = String(u ?? '').trim();
  return /^https?:\/\/[^\s<>"']+$/i.test(s) ? 'web' : /^\/[^\r\n\0]+$/.test(s) ? 'local' : parseJump(s) ? 'jump' : '';
};
/** 跳转地址对不对得上：get = 按编号取节点，alive = 还在不在。返回 { ok, why, node, map } */
export const jumpState = (u, get, alive) => {
  const j = parseJump(u); if (!j) return { ok: false, why: '不是软件里的跳转地址' };
  const node = get(j.node || j.map), map = get(j.map);
  if (!node || !alive(node)) return { ok: false, why: j.node ? '那一条已经不在了（可能被删掉或还没读进来）' : '那张图已经不在了' };
  return { ok: true, why: '', node, map: map && alive(map) ? map : null };
};
/** 一条 detail 操作的反操作；需要旧值的由调用方传 prev */
export const inverse = (op, prev) => {
  if (op.act === 'note' || op.act === 'url' || op.act === 'tag')
    return { act: op.act, id: op.id, v: prev === undefined ? null : prev };
  if (op.act === 'rel-add') return { act: 'rel-del', id: op.id };
  if (op.act === 'rel-note') return { act: 'rel-note', id: op.id, v: prev ?? '' };
  if (op.act === 'rel-del' && prev) return { act: 'rel-add', a: prev.a, b: prev.b, kind: prev.kind, note: prev.note ?? '' };
  return null;
};
