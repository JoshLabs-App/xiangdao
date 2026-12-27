// 快捷键一览（从命令表自动生成）和版本历史（按批次列出，沿用现有改动记录）。
import { icon } from './icons.js';
import { vlist } from './vlist.js';
import { GROUPS, EXTRA } from './commands.js';
const pad = n => String(n).padStart(2, '0');
/** 今天 14:02 / 昨天 14:02 / 12月20日 14:02 */
export const when = (iso, now = new Date()) => {
  const d = new Date(iso), t = pad(d.getHours()) + ':' + pad(d.getMinutes()), day = a => a.getFullYear() * 372 + a.getMonth() * 31 + a.getDate(), df = day(now) - day(d);
  return df === 0 ? '今天 ' + t : df === 1 ? '昨天 ' + t : (d.getMonth() + 1) + '月' + d.getDate() + '日 ' + t;
};
/** 一句话摘要：说清动了什么——加 3 条 · 改了 2 条的字 · 设了 1 个截止日期 · 加了 1 个概要；AI 的写「加了 5 条建议」；超长截断；整批太大（big）只写总数 */
const MAXS = 64;
const DESC = [['add', n => '加 ' + n + ' 条'], ['addPend', n => '加了 ' + n + ' 条建议'], ['text', n => '改了 ' + n + ' 条的字'], ['state', n => '改了 ' + n + ' 条的状态'], ['edit', n => '改 ' + n + ' 条'], ['move', n => '移动 ' + n + ' 条'], ['del', n => '删 ' + n + ' 条'],
  ['note', n => '写了 ' + n + ' 条备注'], ['url', n => '设了 ' + n + ' 个链接'], ['tag', n => '改了 ' + n + ' 条的颜色'], ['due', n => '设了 ' + n + ' 个截止日期'], ['prog', n => '改了 ' + n + ' 条的进度'], ['pri', n => '改了 ' + n + ' 条的优先级'],
  ['brace-add', n => '加了 ' + n + ' 个概要'], ['brace-text', n => '改了 ' + n + ' 个概要的字'], ['brace-del', n => '删了 ' + n + ' 个概要'], ['rel-add', n => '加了 ' + n + ' 条关联线'], ['rel-note', n => '改了 ' + n + ' 条关联线的说明'], ['rel-del', n => '删了 ' + n + ' 条关联线']];
const KIND = { add: '加条目', addPend: '加建议', text: '改字', state: '改状态', edit: '改条目', move: '移动', del: '删除', note: '写备注', url: '设链接', tag: '改颜色', due: '设截止日期', prog: '改进度', pri: '改优先级', 'brace-add': '加概要', 'brace-text': '改概要', 'brace-del': '删概要', 'rel-add': '加关联线', 'rel-note': '改关联线', 'rel-del': '删关联线' };
export const summary = h => {
  const cut = t => t.length > MAXS ? t.slice(0, MAXS - 1) + '…' : t;
  if (h.big) { // 一批上万条：只数了一部分，写总数和多半是什么
    const top = Object.entries(h.d || {}).sort((a, b) => b[1] - a[1])[0];
    return '一批共 ' + h.total + ' 条改动' + (top && KIND[top[0]] ? '（多半是' + KIND[top[0]] + '）' : '');
  }
  const parts = h.d && Object.keys(h.d).length ? DESC.filter(([k]) => h.d[k]).map(([k, f]) => f(h.d[k])) : [h.add && '加 ' + h.add + ' 条', h.edit && '改 ' + h.edit + ' 条', h.move && '移动 ' + h.move + ' 条', h.del && '删 ' + h.del + ' 条', h.meta && '备注、标签、任务标记、概要 ' + h.meta + ' 处', h.rel && '关联线 ' + h.rel + ' 处'].filter(Boolean);
  return cut(parts.join(' · ')) || '没有变化';
};
/** 历史每一行记哪家：你 / 文档 / AI（有名字就带上） */
const AINAME = { claude: 'Claude', codex: 'Codex', workbuddy: 'WorkBuddy', opencode: 'OpenCode' };
export const whoOf = h => h.by === 'AI' ? (h.ai ? 'AI · ' + (AINAME[h.ai] || h.ai) : 'AI') : h.by;
/** 回到存档点会撤回的批次数：存档点之后还生效的批次 */
export const afterSnap = (list, snap) => list.filter(h => !h.undone && h.rev > snap.log).length;
/** 其后还生效的批次数（撤到这里会撤回的）；已撤回的批次返回 0 */
export const laterLive = (list, i) => list[i].undone ? 0 : list.slice(0, i).filter(h => !h.undone).length;
/** 重做到这里会重做的批次数 */
export const redoCount = (list, i) => list[i].undone && list[i].redoable ? list.filter(h => h.undone && h.redoable && h.rev <= list[i].rev).length : 0;
/** 快捷键一览：按命令表分组，只列有键位的 */
export function keyGroups(all, nameOf) {
  const label = c => { if (c.label) return c.label; try { const s = nameOf(c, { n: { t: '', n: 0, c: [] }, many: new Set(), kind: 'node' }); if (s) return s } catch {} return c.alias?.[0] || c.id };
  const out = [];
  for (const g of GROUPS) {
    const rows = all.filter(c => c.group === g && c.key).map(c => [label(c), c.key]);
    if (rows.length) out.push([g, rows]);
  }
  out.push(['其他', EXTRA]);
  return out;
}
export default function (S) {
  const el = (t, c, x) => { const e = document.createElement(t); if (c) e.className = c; if (x != null) e.textContent = x; return e; };
  function keys() {
    const body = el('div', 'keys');
    for (const [g, rows] of keyGroups(S.cmd.all, S.cmd.nameOf)) {
      const sec = el('section'); sec.append(el('h3', '', g));
      for (const [name, key] of rows) { const r = el('div', 'krow'); r.append(el('span', '', name), el('kbd', '', key)); sec.append(r); }
      body.append(sec);
    }
    S.sheet.open('快捷键一览', body, { focus: body });
    body.tabIndex = 0; body.focus();
  }
  async function history() {
    await S.flush();
    let d, snaps; try { [d, snaps] = await Promise.all([fetch('history').then(r => r.json()), fetch('snaps').then(r => r.json()).catch(() => ({ list: [] }))]); } catch { return S.say('没取到历史，软件没连上'); }
    const list = d.list; let cur = 0, armed = -1, armedSnap = null, sn = snaps.list || [];
    const wrap = el('div', 'histw'), bar = el('div', 'snapbar'), snapList = el('div', 'snaps');
    const host = el('div', 'hist'); host.tabIndex = 0; host.setAttribute('role', 'listbox'); host.setAttribute('aria-label', '最近的改动批次');
    const foot = S.sheet.foot;
    const tell = () => {
      foot.replaceChildren();
      if (armedSnap) {
        const n = afterSnap(list, armedSnap);
        foot.append(el('span', '', '回到存档「' + armedSnap.name + '」：将撤回其后 ' + n + ' 批，可重做'));
        const ok = el('button', 'ai', '确认'); ok.onclick = () => go(); const no = el('button', '', '取消'); no.onclick = () => { armedSnap = null; tell(); host.focus(); };
        foot.append(el('kbd', '', '回车'), ok, no); return;
      }
      if (armed < 0) { foot.append(el('span', '', list.length ? '点「撤到这里」，或用上下键选一批、回车选定' : '还没有改动记录')); return; }
      const h = list[armed], undo = !h.undone, n = undo ? laterLive(list, armed) : redoCount(list, armed);
      foot.append(el('span', '', undo ? '将撤回其后 ' + n + ' 批，可重做' : '将重做到这一批，共 ' + n + ' 批'));
      const ok = el('button', 'ai', '确认'); ok.onclick = () => go(); const no = el('button', '', '取消'); no.onclick = () => { armed = -1; V.refresh(); tell(); host.focus(); };
      foot.append(el('kbd', '', '回车'), ok, no);
    };
    const mark = i => { S.hilite(list[i]?.ids || null); };
    const rowH = matchMedia('(pointer:coarse)').matches ? 64 : 56;
    const V = vlist(host, {
      rowH, count: list.length, render: (e, i) => {
        const h = list[i]; e.className = 'hrow' + (h.undone ? ' off' : '') + (i === cur ? ' cur' : '') + (i === armed ? ' arm' : ''); e.setAttribute('role', 'option'); e.setAttribute('aria-selected', i === cur);
        const t = el('div', 'ht'), top = el('div', 'hw'); top.append(el('b', h.by === 'AI' ? 'ai' : '', whoOf(h)), el('span', '', when(h.at)));
        t.append(top, el('div', 'hs', summary(h) + (h.undone ? ' · 已撤回' : '')));
        if (h.by === 'AI' && h.q) t.append(el('small', '', '「' + h.q.replace(/\s+/g, ' ').slice(0, 40) + '」'));
        e.append(t);
        const n = h.undone ? redoCount(list, i) : laterLive(list, i);
        if (n) { const b = el('button', 'hb'); b.innerHTML = icon(h.undone ? 'redo-2' : 'undo-2', 15); b.append(el('span', '', h.undone ? '重做到这里' : '撤到这里')); b.onclick = ev => { ev.stopPropagation(); cur = i; arm(i); }; e.append(b); }
        e.onpointerenter = () => mark(i); e.onpointerleave = () => mark(cur);
        e.onclick = () => { cur = i; armed = -1; V.refresh(); mark(i); tell(); };
      }
    });
    async function go() {
      const h = armedSnap ? { batch: '', undone: false } : list[armed]; if (!h) return;
      const undo = !h.undone, snapId = armedSnap?.id; S.sheet.close();
      const r = await S.post(undo ? 'undo-to' : 'redo', snapId ? { snap: snapId } : { batch: h.batch }).catch(() => null);
      if (!r) return S.say('没成，软件没连上');
      S.afterServerUndo();
      if (r.bad) return S.say(r.bad);
      if (undo) S.say('已撤回其后 ' + r.n + ' 批', null, ['重做', () => S.post('redo', { batch: r.batches?.[0] || '' }).then(() => { S.afterServerUndo(); S.say('已重做') })]);
      else S.say('已重做 ' + r.n + ' 批');
    }
    // 存档点：给此刻起个名字（空着就用日期时间）；点「撤到这里」走和历史一样的确认和撤回；删存档点只删标记
    const nameIn = el('input'); nameIn.className = 'ai-in'; nameIn.placeholder = '存档名字（空着用日期时间）'; nameIn.maxLength = 60; nameIn.autocomplete = 'off'; nameIn.setAttribute('aria-label', '存档名字');
    const saveBtn = el('button', 'ai'); saveBtn.innerHTML = icon('bookmark', 15); saveBtn.append(el('span', '', '存档'));
    const paintSnaps = () => {
      snapList.replaceChildren(); snapList.hidden = !sn.length;
      for (const x of sn) {
        const r = el('div', 'srow'), t = el('div', 'st'); t.append(el('b', '', x.name), el('span', '', when(x.ts)));
        r.append(t); const n = afterSnap(list, x);
        if (n) { const b = el('button', 'hb'); b.innerHTML = icon('undo-2', 15); b.append(el('span', '', '撤到这里')); b.onclick = () => { armed = -1; armedSnap = x; V.refresh(); tell(); host.focus(); }; r.append(b); } else r.append(el('small', '', '就是现在'));
        const del = el('button', 'hb'); del.innerHTML = icon('trash-2', 15); del.dataset.tip = '删除存档点（只删标记，改动都还在）'; del.setAttribute('aria-label', '删除存档点'); del.onclick = async () => { const ok = await S.post('snap-del', { id: x.id }).catch(() => null); if (!ok) return S.say('没成，软件没连上'); sn = sn.filter(q => q.id !== x.id); if (armedSnap?.id === x.id) armedSnap = null; paintSnaps(); tell(); S.say('删掉了存档点，改动记录没动'); }; r.append(del);
        snapList.append(r);
      }
    };
    saveBtn.onclick = async () => { await S.flush(); const r = await S.post('snap-add', { name: nameIn.value }).catch(() => null); if (!r?.snap) return S.say('没存上，软件没连上'); sn = [r.snap, ...sn]; nameIn.value = ''; paintSnaps(); S.say('存档了：' + r.snap.name); };
    nameIn.onkeydown = e => { if (e.isComposing || e.keyCode === 229) return; if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); saveBtn.onclick(); } else if (e.key === 'Escape') { e.stopPropagation(); host.focus(); } else e.stopPropagation(); };
    bar.append(nameIn, saveBtn); wrap.append(bar, snapList, host);
    function arm(i) { const n = list[i].undone ? redoCount(list, i) : laterLive(list, i); if (!n) return; armed = i; armedSnap = null; V.refresh(); tell(); host.focus(); }
    S.sheet.open('历史', wrap, {
      wide: true, focus: host, onClose: () => S.hilite(null),
      onKey: (e, esc) => {
        if (esc) { if (armed >= 0) { armed = -1; V.refresh(); tell(); return true; } return false; }
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); cur = Math.max(0, Math.min(list.length - 1, cur + (e.key === 'ArrowDown' ? 1 : -1))); armed = -1; V.reveal(cur); V.refresh(); mark(cur); tell(); }
        else if (e.key === 'Enter') { if (e.target === nameIn) return; e.preventDefault(); if (armed >= 0 || armedSnap) go(); else arm(cur); }
      }
    });
    paintSnaps(); V.paint(); mark(cur); tell();
    host.setAttribute('aria-activedescendant', '');
  }
  return { keys, history };
}
