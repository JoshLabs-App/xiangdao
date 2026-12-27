// 大纲视图：同一棵树的线性排布，不存第二份数据。
// 行 = 缩进线 + 折叠三角 + 状态图标 + 文字 + 小标记 + 右端 AI 星标按钮；只渲染看得见的几十行（vlist）。
// 所有改动都走图上同一套动作（撤销、写回原文档、AI 都一致）：这里只管排布、选中、键位。
import { icon } from './icons.js';
import { vlist } from './vlist.js';

/** 拍平：只列展开的条目；top 是当前看的那一枝（只列它的下级，没有下级就列它自己） */
export function flatten(top, isOpen) {
  const nodes = [], depths = [], st = [];
  const first = top.c.length ? top.c : [top];
  for (let i = first.length - 1; i >= 0; i--) st.push(first[i], 0);
  while (st.length) {
    const d = st.pop(), n = st.pop();
    if (n.ghost) continue;
    nodes.push(n); depths.push(d);
    if (n !== top && n.c.length && isOpen(n)) for (let i = n.c.length - 1; i >= 0; i--) st.push(n.c[i], d + 1);
  }
  return { nodes, depths };
}
/** 缩进：变成上一个兄弟的最后一个下级 */
export const indentPlan = n => { const p = n.p; if (!p) return null; const prev = p.c[p.c.indexOf(n) - 1]; return prev ? { p: prev, i: prev.c.length } : null; };
/** 去掉一层：变成上级的下一个兄弟；已经在最上面一层（上级就是正在看的这一枝）不动 */
export const outdentPlan = (n, home) => { const p = n.p; return !p || p === home || !p.p ? null : { p: p.p, i: p.p.c.indexOf(p) + 1 }; };
/** 在兄弟间挪一格：i 是插在它前面的那一条的位置（沿用图上换位的约定，i 等于长度就是排到最后） */
export const siblingPlan = (n, d) => { const p = n.p; if (!p) return null; const i = p.c.indexOf(n), j = i + d; return j < 0 || j >= p.c.length ? null : { p, i: d < 0 ? j : j + 1 }; };
/** 照 plan 在普通对象树上挪一下（测试和预演用；页面里真正落笔走图上的 put） */
export function applyPlan(n, plan) {
  const ref = plan.p.c.slice(plan.i).find(k => k !== n);
  n.p.c.splice(n.p.c.indexOf(n), 1);
  const at = ref ? plan.p.c.indexOf(ref) : plan.p.c.length;
  plan.p.c.splice(at, 0, n); n.p = plan.p;
}
/**
 * 拖动落点（纯逻辑）：行内按高度分三段，上 1/4 = 放到这行前面，下 1/4 = 放到这行后面（这行展开着有下级就成它的第一个下级），中间 = 放进这行里面（排最后）。
 * 返回 { p, i, row, kind: 'before'|'after'|'into'|'first' }，i = null 表示排最后；没有合法落点返回 null。
 * ns 是被拖的（已去掉被包含的），不许落在它们自己里面，也不许落在原地。
 */
export function dropPlan(rows, idx, frac, ns, { open, home, under }) {
  if (!rows.length) return null;
  if (idx >= rows.length) { idx = rows.length - 1; frac = 1; } if (idx < 0) { idx = 0; frac = 0; }
  const n = rows[idx]; if (n.brace) return null; let p, i, kind;
  if (ns.includes(n) || ns.some(x => under(n, x))) return null;
  if (frac < .25) { p = n.p; i = n.p ? n.p.c.indexOf(n) : 0; kind = 'before'; }
  else if (frac > .75) { if (n.c.length && open(n)) { p = n; i = 0; kind = 'first'; } else { p = n.p; i = n.p ? n.p.c.indexOf(n) + 1 : 0; kind = 'after'; } }
  else { p = n; i = null; kind = 'into'; }
  if (!p || ns.some(x => x === p || under(p, x))) return null;
  if (ns.length === 1 && p === ns[0].p) { const k = p.c.indexOf(ns[0]); if (i === k || i === k + 1 || (i == null && k === p.c.length - 1)) return null; }
  return { p, i, row: idx, kind };
}
/** 在拍平的行里取 a 到 b 的闭区间 */
export const rangeRows = (rows, a, b) => { const i = rows.indexOf(a), j = rows.indexOf(b); return i < 0 || j < 0 ? [b] : rows.slice(Math.min(i, j), Math.max(i, j) + 1).filter(x => !x.brace); };
/** 概要在大纲里是括着那几条之后的一行假行（不是节点）：挨着最后一条被括的条（连同它展开的下级）后面，和它同一缩进。 */
export function withBraces(nodes, depths, braces) {
  if (!braces?.length) return { nodes, depths };
  const idx = new Map(nodes.map((n, i) => [n.id, i])), put = new Map();
  for (const b of braces) {
    const last = idx.get(b.ids.at(-1)); if (last == null) continue;
    let j = last + 1; while (j < nodes.length && depths[j] > depths[last]) j++;
    (put.get(j) || put.set(j, []).get(j)).push({ brace: b, id: b.id, t: b.text || '', c: [], p: null, d: depths[last] });
  }
  if (!put.size) return { nodes, depths };
  const N = [], D = [];
  for (let i = 0; i <= nodes.length; i++) { for (const x of put.get(i) || []) { N.push(x); D.push(x.d); } if (i < nodes.length) { N.push(nodes[i]); D.push(depths[i]); } }
  return { nodes: N, depths: D };
}
const STATE = { ok: ['circle-check', 'yes'], q: ['circle-help', 'ask'], why: ['book-open', 'soft'], no: ['circle-x', 'soft'] };

export default function (S) {
  const host = S.host, el = (t, c, x) => { const e = document.createElement(t); if (c) e.className = c; if (x != null) e.textContent = x; return e; };
  let rows = [], depths = [], at = new Map(), V = null, rowH = 36, anchor = null, lastSel = null, editEl = null, touchT = 0, lpT = 0;
  const coarse = () => matchMedia('(pointer:coarse)').matches;
  const IND = 20;
  host.setAttribute('role', 'tree'); host.setAttribute('aria-label', '大纲'); host.setAttribute('aria-multiselectable', 'true');
  const curIdx = () => at.get(S.sel()) ?? -1;
  const open = n => n.c.length > 0 && S.isOpen(n);

  function rebuild() {
    const r = withBraces(...Object.values(flatten(S.home(), S.isOpen)), S.braces?.()); rows = r.nodes; depths = r.depths;
    at = new Map(); for (let i = 0; i < rows.length; i++) at.set(rows[i], i);
    V.set(rows.length, rowH); fixTab();
  }
  /** 只有一个行能用 Tab 走到（roving tabindex）；这一行没渲染出来时由容器顶上 */
  function fixTab() { host.tabIndex = V && curIdx() >= 0 && V.at(curIdx()) ? -1 : 0; }
  function paintRow(e, i) {
    const n = rows[i], d = depths[i];
    if (n.brace) {
      e.className = 'orow obr'; e.dataset.i = i; e.setAttribute('role', 'treeitem'); e.setAttribute('aria-level', d + 1); e.removeAttribute('aria-expanded'); e.removeAttribute('aria-selected'); e.tabIndex = -1;
      e.style.paddingLeft = (d * IND + 8) + 'px'; e.style.setProperty('--d', d); e.replaceChildren();
      const sp = el('span', 'ogr'); sp.setAttribute('aria-hidden', 'true'); const tw0 = el('button', 'otw empty'); tw0.tabIndex = -1; tw0.disabled = true; tw0.setAttribute('aria-hidden', 'true'); e.append(sp, tw0);
      const ic = el('span', 'ost'); ic.innerHTML = icon('braces', 15); ic.dataset.tip = '概要（括着 ' + n.brace.ids.length + ' 条），双击改字'; e.append(ic, el('span', 'otx', '概要：' + (n.t || '（没写字）'))); return;
    }
    const sel = n === S.sel() || S.many.has(n), cur = n === S.sel();
    e.className = 'orow' + (sel ? ' on' : '') + (n.pend ? ' pend' : '') + (n.s === 'no' ? ' no' : '');
    e.dataset.i = i; e.setAttribute('role', 'treeitem'); e.setAttribute('aria-level', d + 1); e.setAttribute('aria-selected', sel);
    if (n.c.length) e.setAttribute('aria-expanded', open(n)); else e.removeAttribute('aria-expanded');
    e.tabIndex = cur ? 0 : -1; e.style.paddingLeft = (d * IND + 8) + 'px'; e.style.setProperty('--d', d);
    e.replaceChildren();
    const gr = el('span', 'ogr'); gr.dataset.act = 'grip'; gr.innerHTML = icon('grip-vertical', 16); gr.setAttribute('aria-hidden', 'true'); e.append(gr);
    const tw = el('button', 'otw'); tw.tabIndex = -1; tw.dataset.act = 'fold'; tw.setAttribute('aria-hidden', 'true');
    if (n.c.length) { tw.innerHTML = icon(open(n) ? 'chevron-down' : 'chevron-right', 16); tw.dataset.tip = open(n) ? '收起' : '展开'; } else tw.disabled = true, tw.classList.add('empty');
    e.append(tw);
    const st = STATE[n.s]; if (st) { const s = el('span', 'ost'); s.innerHTML = icon(st[0], 15); s.style.color = 'var(--' + st[1] + ')'; e.append(s); }
    if (n.pend) { const s = el('span', 'ost pd'); s.innerHTML = icon('circle-dashed', 15); e.append(s); }
    e.append(el('span', 'otx', n.t));
    for (const [ic, tip, col, txt] of S.marks(n)) { const s = el('span', 'omk'); s.innerHTML = icon(ic, 14) + (txt ? '<i>' + txt + '</i>' : ''); s.dataset.tip = tip; if (col) s.style.color = 'var(' + col + ')'; e.append(s); }
    if (n.pend) for (const [act, ic, tip] of [['keep', 'check', '留下'], ['drop', 'x', '不要']]) { const b = el('button', 'obt'); b.tabIndex = -1; b.dataset.act = act; b.dataset.tip = tip; b.setAttribute('aria-label', tip); b.innerHTML = icon(ic, 15); e.append(b); }
    const ai = el('button', 'obt oai'); ai.tabIndex = -1; ai.dataset.act = 'ai'; ai.dataset.tip = 'AI 帮想下一级'; ai.setAttribute('aria-label', 'AI 帮想下一级'); ai.innerHTML = icon('sparkles', 15); e.append(ai);
  }
  const focusRow = i => { const r = V.at(i); if (r) r.focus({ preventScroll: true }); };
  function select(i, o = {}) {
    const n = rows[i]; if (!n || n.brace) return;
    if (o.range) { const from = anchor && at.has(anchor) ? anchor : S.sel(); S.setMany(rangeRows(rows, from, n), n, from); }
    else if (o.toggle) { S.toggle(n); anchor = n; }
    else { S.pick(n); anchor = n; }
    lastSel = S.sel(); V.reveal(i); V.refresh(); fixTab(); if (o.focus !== false) focusRow(i);
  }
  /** 外面（图上、命令）改了东西后重新排；同一帧里多次只排一次 */
  function touch() { if (touchT) return; touchT = requestAnimationFrame(() => { touchT = 0; if (host.hidden || editEl) return; const had = host.contains(document.activeElement) && !editEl; rebuild(); if (had) focusRow(curIdx()); }); }
  function show() {
    host.hidden = false; if (!V) { V = vlist(host, { rowH, count: 0, render: paintRow }); host.addEventListener('scroll', fixTab, { passive: true }); }
    rowH = coarse() ? 44 : 36; rebuild();
    const i = curIdx(); if (i >= 0 && S.sel() !== lastSel) V.reveal(i); lastSel = S.sel();
  }
  function hide() { host.hidden = true; }
  async function toggleFold(n, want) {
    if (!n.c.length) return; const was = open(n); if (want != null && was === want) return;
    S.fold(n); rebuild();
  }
  function startEdit(n, fresh) {
    for (let p = n.p; p && p !== S.home(); p = p.p) if (!S.isOpen(p)) S.fold(p);
    rebuild(); const i = at.get(n); if (i == null) return; V.reveal(i); S.pick(n); V.refresh();
    const row = V.at(i); if (!row) return;
    const tx = row.querySelector('.otx'), inp = el('input', 'oedit'); inp.value = n.t; inp.setAttribute('aria-label', '改字'); inp.setAttribute('enterkeyhint', 'next');
    tx.replaceWith(inp); editEl = inp; inp.focus(); inp.select();
    let done = false;
    const end = (ok, then) => {
      if (done) return; done = true; editEl = null; const v = inp.value.trim();
      if (ok && v) { if (v !== n.t) S.setText(n, v, fresh); } else if (fresh) S.dropFresh(n);
      rebuild(); const k = at.get(n) ?? at.get(S.sel()) ?? 0;
      if (then) then(); else { V.reveal(k); focusRow(k); }
    };
    inp.onblur = () => end(true, () => {});
    inp.onkeydown = e => {
      if (e.isComposing || e.keyCode === 229) return; e.stopPropagation();
      if (e.key === 'Enter') { e.preventDefault(); end(true, () => { if (v0(n)) S.grow('next'); }); }
      else if (e.key === 'Escape') { e.preventDefault(); end(false); }
      else if (e.key === 'Tab') { e.preventDefault(); end(true, () => { if (!v0(n)) return; e.shiftKey ? S.outdent([n]) : S.indent([n]); touch(); setTimeout(() => startEdit(n, false), 0); }); }
      else if (e.key === 'Backspace' && !inp.value) { e.preventDefault(); const prev = rows.slice(0, at.get(n) ?? 0).reverse().find(x => !x.brace); end(false, () => { if (!fresh) S.del(n); if (prev) S.pick(prev); rebuild(); const k = at.get(S.sel()); if (k != null) { V.reveal(k); focusRow(k); } }); }
    };
    inp.onpaste = e => {
      const t = e.clipboardData?.getData('text') || ''; if (!/\n/.test(t.trim())) return;
      e.preventDefault(); const list = S.parse(t); if (!list.length) return;
      done = true; editEl = null; const first = list[0];
      if (fresh && !inp.value.trim()) { S.dropFresh(n); }
      S.addTo(n.p && !n.gone ? n.p : S.home(), list, n.p ? n.p.c.indexOf(n) + (fresh && !inp.value.trim() ? 0 : 1) : null);
      rebuild(); S.pick(first); const k = at.get(first); if (k != null) { V.reveal(k); focusRow(k); }
    };
  }
  const v0 = n => !!n && !n.gone && (n.t || '').trim().length > 0;
  /** 键位 */
  host.addEventListener('keydown', e => {
    if (e.target.closest?.('input,textarea') || e.isComposing) return;
    const k = e.key, m = e.metaKey || e.ctrlKey, i = curIdx(), n = S.sel();
    const go = j => { const dir = j >= i ? 1 : -1; j = Math.max(0, Math.min(rows.length - 1, j)); while (rows[j]?.brace && j + dir >= 0 && j + dir < rows.length) j += dir; if (rows[j]?.brace) { j = i; if (j < 0) return; } select(j, { range: e.shiftKey }); };
    let hit = true;
    if (m && !e.altKey) hit = false;
    else if (k === 'ArrowDown') go(i < 0 ? 0 : i + 1);
    else if (k === 'ArrowUp') go(i < 0 ? 0 : i - 1);
    else if (k === 'Home') go(0); else if (k === 'End') go(rows.length - 1);
    else if (k === 'PageDown') go(i + Math.max(1, Math.floor(host.clientHeight / rowH) - 1));
    else if (k === 'PageUp') go(i - Math.max(1, Math.floor(host.clientHeight / rowH) - 1));
    else if (k === 'ArrowRight') { if (i < 0) go(0); else if (n.c.length && !open(n)) { toggleFold(n, true); focusRow(at.get(n)); } else if (n.c.length && !n.ghost) go(i + 1); }
    else if (k === 'ArrowLeft') { if (n.c.length && open(n)) { toggleFold(n, false); focusRow(at.get(n)); } else if (n.p && n.p !== S.home() && at.has(n.p)) go(at.get(n.p)); }
    else if (k === 'Enter' && !e.shiftKey) S.grow('next');
    else if (k === 'Tab') { const ns = S.many.size > 1 ? [...S.many] : [n]; e.shiftKey ? S.outdent(ns) : S.indent(ns); }
    else if (k === 'Backspace' || k === 'Delete') { if (n && n !== S.home()) S.del(n); }
    else hit = false;
    if (hit) { e.preventDefault(); touch(); return; }
    // 其余键（⌘Z、⌘C/V/D/A、⌘上下、F2、空格、/ 等）交给图上同一套键位
    S.delegate(e); touch();
  });
  host.addEventListener('focusin', e => { if (e.target === host && curIdx() >= 0) { V.reveal(curIdx()); focusRow(curIdx()); } });
  const DBL = 320; let tap = null, editT = 0;
  /** 点选、点三角、点星标、点留下 / 不要 */
  host.addEventListener('click', e => {
    const r = e.target.closest('.orow'); if (!r || e.target.closest('input')) return;
    const i = +r.dataset.i, n = rows[i], act = e.target.closest('[data-act]')?.dataset.act;
    if (n?.brace) return;
    if (act === 'fold') { S.pick(n); toggleFold(n); touch(); return; }
    if (act === 'ai') { S.pick(n); S.aiNext(n); touch(); return; }
    if (act === 'keep') { S.keep([n]); touch(); return; }
    if (act === 'drop') { S.del(n); touch(); return; }
    const plain = !e.shiftKey && !e.metaKey && !e.ctrlKey, again = plain && n === S.sel() && S.many.size < 2 && !n.ghost, t = performance.now();
    select(i, { range: e.shiftKey, toggle: e.metaKey || e.ctrlKey });
    if (!plain) { tap = null; return; }
    // 点击手势同画布：双击展开 / 收起；已选中的再点一下、等过 DBL 没有第二下才改字
    clearTimeout(editT);
    const near = tap && tap.n === n && t - tap.t < DBL;
    if (near && tap.dbl) { tap = null; return; }
    if (near) { tap = { n, t, dbl: true }; if (n.c.length && !n.ghost) toggleFold(n); return; }
    tap = { n, t };
    if (again) editT = setTimeout(() => { if (S.sel() === n && S.many.size < 2) S.edit(n); }, DBL);
  });
  host.addEventListener('dblclick', e => { const r = e.target.closest('.orow'); if (!r || e.target.closest('[data-act]')) return; const n = rows[+r.dataset.i]; if (n.brace) return S.braceEdit?.(n.id); });
  host.addEventListener('contextmenu', e => { const r = e.target.closest('.orow'); e.preventDefault(); if (!r) return; menuAt(+r.dataset.i, e.clientX, e.clientY); });
  const menuAt = (i, x, y) => { const n = rows[i]; if (!n) return; if (n.brace) return S.braceEdit?.(n.id); if (S.many.size < 2 || !S.many.has(n)) { S.pick(n); anchor = n; } V.refresh(); S.menu(n, x, y); };
  // 手机上长按 = 右键
  host.addEventListener('pointerdown', e => { if (e.pointerType !== 'touch') return; const r = e.target.closest('.orow'); if (!r || e.target.closest('[data-act]')) return; const x = e.clientX, y = e.clientY, i = +r.dataset.i; clearTimeout(lpT); lpT = setTimeout(() => { lpT = 0; host.dataset.lp = '1'; menuAt(i, x, y); }, 520); });
  for (const t of ['pointerup', 'pointercancel', 'pointermove']) host.addEventListener(t, e => { if (t === 'pointermove' && Math.hypot(e.movementX, e.movementY) < 3) return; clearTimeout(lpT); });
  host.addEventListener('click', e => { if (host.dataset.lp) { delete host.dataset.lp; e.stopPropagation(); } }, true);
  /* ---------- 拖动行改顺序和上下级：拖时有落点线和一行字「落在谁下面」，放手才改，Esc 取消；一批写库，一次撤销 ---------- */
  let dr = null, drLine = null, drLabel = null, drTimer = 0, noClick = 0;
  const nameOf = n => '「' + (n.t || '').slice(0, 14) + '」';
  host.addEventListener('pointerdown', e => {
    if (e.button !== 0 || editEl || e.isComposing) return;
    const r = e.target.closest('.orow'); if (!r || e.target.closest('input')) return;
    const act = e.target.closest('[data-act]')?.dataset.act; if (act && act !== 'grip') return;
    if (e.pointerType === 'touch' && act !== 'grip') return;
    const n = rows[+r.dataset.i]; if (!n || n.brace || n === S.home() || n.ghost) return;
    dr = { n, x0: e.clientX, y0: e.clientY, on: false, id: e.pointerId, ns: null, plan: null, y: e.clientY };
  });
  const dragPoint = e => { const rc = host.getBoundingClientRect(), y = e.clientY - rc.top + host.scrollTop, idx = Math.floor(y / rowH); return [idx, (y - idx * rowH) / rowH]; };
  function dragStart() {
    const many = S.many.size > 1 && S.many.has(dr.n);
    const ns = S.top1(many ? [...S.many] : [dr.n]).filter(x => x.p && x !== S.home());
    if (!ns.length || S.fixed(ns)) { dr = null; return false; }
    dr.on = true; dr.ns = ns; host.setPointerCapture?.(dr.id); host.classList.add('odragging');
    if (!many) { S.pick(dr.n); V.refresh(); }
    drLine = el('div', 'odline'); drLine.hidden = true; host.firstChild.append(drLine);
    drLabel = el('div', 'odlabel float'); drLabel.hidden = true; document.body.append(drLabel);
    return true;
  }
  function dragShow(e) {
    const [idx, frac] = dragPoint(e), pl = dropPlan(rows, idx, frac, dr.ns, { open, home: S.home(), under: S.under });
    dr.plan = pl; host.querySelectorAll('.odrop').forEach(x => x.classList.remove('odrop'));
    if (!pl) { drLine.hidden = true; drLabel.textContent = '这里放不了'; drLabel.hidden = false; }
    else {
      const rowEl = V.at(pl.row), d = depths[pl.row];
      if (pl.kind === 'into') { drLine.hidden = true; rowEl?.classList.add('odrop'); }
      else { const dd = pl.kind === 'first' ? d + 1 : d; drLine.hidden = false; drLine.style.top = (pl.row * rowH + (pl.kind === 'before' ? 0 : rowH) - 1.5) + 'px'; drLine.style.left = (dd * IND + 8) + 'px'; }
      const what = dr.ns.length > 1 ? dr.ns.length + ' 条' : nameOf(dr.ns[0]), to = pl.p === S.home() ? '最上一层' : nameOf(pl.p) + ' 下面';
      drLabel.textContent = '把' + what + '放到' + (pl.kind === 'into' ? nameOf(pl.p) + ' 里面（排最后）' : pl.p === S.home() ? '最上一层' : to + (pl.i === 0 ? '（排第一个）' : ''));
      drLabel.hidden = false;
    }
    drLabel.style.left = Math.min(innerWidth - drLabel.offsetWidth - 8, e.clientX + 14) + 'px'; drLabel.style.top = Math.min(innerHeight - 40, e.clientY + 18) + 'px';
  }
  function dragEnd(cancel) {
    clearInterval(drTimer); drTimer = 0;
    if (!dr) return; const d = dr; dr = null;
    host.classList.remove('odragging'); host.querySelectorAll('.odrop').forEach(x => x.classList.remove('odrop')); drLine?.remove(); drLabel?.remove(); drLine = drLabel = null;
    if (!d.on) return; noClick = performance.now();
    if (cancel || !d.plan) { if (!cancel) S.say('这里放不了，原样没动'); return; }
    const p = d.plan.p; if (p.c.length && !open(p)) S.fold(p);
    S.move(d.ns, p, d.plan.i); touch();
    setTimeout(() => { const i = at.get(d.ns[0]); if (i != null) { V.reveal(i); } }, 0);
  }
  addEventListener('pointermove', e => {
    if (!dr || e.pointerId !== dr.id) return;
    if (!dr.on) { if (Math.hypot(e.clientX - dr.x0, e.clientY - dr.y0) < 6) return; if (!dragStart()) return; }
    dr.y = e.clientY; dragShow(e);
    if (!drTimer) drTimer = setInterval(() => { // 靠近上下边缘自动滚
      if (!dr) return; const rc = host.getBoundingClientRect(), z = 36;
      const v = dr.y < rc.top + z ? -(rc.top + z - dr.y) / 3 : dr.y > rc.bottom - z ? (dr.y - (rc.bottom - z)) / 3 : 0;
      if (v) { host.scrollTop += Math.max(-24, Math.min(24, v)); dragShow({ clientX: parseFloat(drLabel.style.left) - 14 || 0, clientY: dr.y }); }
    }, 30);
  });
  addEventListener('pointerup', e => { if (dr && e.pointerId === dr.id) dragEnd(false); });
  addEventListener('pointercancel', e => { if (dr && e.pointerId === dr.id) dragEnd(true); });
  addEventListener('keydown', e => { if (dr?.on && e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); dragEnd(true); } }, true);
  host.addEventListener('click', e => { if (performance.now() - noClick < 300) { e.stopPropagation(); e.preventDefault(); } }, true);
  let stamp = -1, selT = 0;
  /** 图上每动一下都会来问一声：树变了就重排，只是选中变了就重画看得见的几行 */
  function sync(st) {
    if (host.hidden || editEl) return;
    if (st !== stamp) { stamp = st; touch(); return; }
    if (selT) return; selT = requestAnimationFrame(() => { selT = 0; if (host.hidden || editEl) return; V.refresh(); fixTab(); });
  }
  const focusCur = () => { const i = curIdx(); if (i >= 0) { V.reveal(i); focusRow(i); } else host.focus(); };
  return { sync, focusCur, show, hide, touch, edit: startEdit, select, menuAt, get rows() { return rows; }, get depths() { return depths; }, get view() { return V; }, rebuild, get editing() { return !!editEl; } };
}
