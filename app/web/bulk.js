// 线二 块二：格式刷、多选批量（状态 / 颜色 / 备注前缀）。全部走 S.bulkSet：一批写库，一次撤销。
import { MARKS, COLORS } from './commands.js';
import { TAGS } from './detail.js';
import { scan, planOne, STATE_OPTS, TAG_OPTS, NOTE_OPTS } from './find.js';
import { icon } from './icons.js';

const CSS = `
#menu.fr{padding:10px}
#menu.fr .ai-in{margin-bottom:6px}
#menu.fr .fr-sum{margin:8px 2px 2px;font-size:13px;color:var(--soft)}
#menu.fr .ai-ops button.mi{flex:1 1 auto;min-height:36px;justify-content:center;color:var(--ink)}
#menu.fr .ai-ops button.mi.cyc{color:var(--soft)}
#menu.fr .ai-ops button.mi:disabled{opacity:.4}
#menu.fr .ai-ops button.mi.arm,#menu.fr .ai-ops button.mi.arm svg{color:var(--ask)}
@media(pointer:coarse){#menu.fr .ai-ops button.mi{min-height:44px}}
`;
export default function (S) {
  document.head.append(Object.assign(document.createElement('style'), { textContent: CSS }));
  let brush = null; // { tag, s }
  const stateName = s => (MARKS.find(m => m[1] === s)?.[0] || '').replace(/[标「」]/g, '') || '不标';
  const label = b => (b.tag ? TAGS[b.tag] + '色' : '无色') + '、' + (b.s ? stateName(b.s) : '不标状态');
  /** 能改的：不是根、还活着、不是文档来的、不是虚线建议 */
  const ok = n => n && n !== S.root && S.alive(n) && n.who !== '文档' && !n.pend && !S.readonly(n);
  const take = n => {
    if (!n || n === S.root) return;
    brush = { tag: n.tag || 0, s: n.s || '' };
    S.say('格式刷拿到了：' + label(brush) + '。选好要刷的条，右键「格式刷：刷上」');
  };
  const apply = ns => {
    if (!brush) return S.say('先在一条上「格式刷：取样」');
    const list = ns.filter(ok), n = S.bulkSet(list.map(x => ({ n: x, s: brush.s, tag: brush.tag })), list[0]);
    S.say(n ? '刷上 ' + label(brush) + '，共 ' + list.length + ' 条，可撤销' : '这些条本来就是这个样子');
  };
  const mark = (ns, s) => {
    const list = ns.filter(ok), n = S.bulkSet(list.map(x => ({ n: x, s })), list[0]);
    S.say(n ? '标成「' + stateName(s) + '」，共 ' + list.length + ' 条，可撤销' : '没有要改的');
  };
  /** 多选批量加备注前缀：小浮层，一行输入，先写明会改几条 */
  function notePrefix(ns) {
    const list = ns.filter(ok);
    if (!list.length) return S.say('这些条不能加备注');
    const el = S.el;
    S.centerMenu('给 ' + list.length + ' 条的备注最前面加一段字', m => {
      const input = el('input'); input.className = 'ai-in'; input.placeholder = '例如：待确认：'; input.autocomplete = 'off';
      const go = () => {
        const p = input.value; if (!p.trim()) return input.focus();
        S.shut(); S.cv.focus();
        const n = S.bulkSet(list.map(x => ({ n: x, note: (p + (x.note || '')).slice(0, 20000) })), list[0]);
        S.say(n ? '加好了，共 ' + n + ' 条，可撤销' : '没有要改的');
      };
      input.onkeydown = e => {
        if (e.isComposing || e.keyCode === 229) return;
        if (e.key === 'Escape') { e.stopPropagation(); S.shut(); S.cv.focus(); }
        else if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); go(); }
      };
      m.append(input); setTimeout(() => input.focus(), 0);
    });
  }

  /** 查找替换面板：一个小浮层。命中数和「将改几条」随输入实时算；全部替换要点两下（第二下才执行）；整批一次撤销 */
  const opt = { q: '', r: '', inNote: false, state: '', tag: '', note: '', scope: 'all' };
  function findPanel() {
    const el = S.el, many = S.many, sels = () => (many.size > 1 ? [...many] : S.sel && S.sel !== S.root && S.sel !== S.home ? [S.sel] : []);
    let hits = [], at = -1, armed = false, timer = 0;
    S.centerMenu('', m => {
      m.classList.add('fr');
      const mkIn = (ph, key) => { const i = el('input'); i.className = 'ai-in'; i.placeholder = ph; i.autocomplete = 'off'; i.value = opt[key]; i.oninput = () => { opt[key] = i.value; armed = false; later(); }; return i; };
      const qi = mkIn('查找的字', 'q'), ri = mkIn('替换成（留空 = 删掉这些字）', 'r');
      const cyc = (name, list, key) => {
        const b = el('button'); b.className = 'mi cyc';
        const show = () => { b.replaceChildren(el('span', '', name + '：' + (list.find(x => x[0] === opt[key])?.[1] || '')));  };
        b.onclick = () => { const i = list.findIndex(x => x[0] === opt[key]); opt[key] = list[(i + 1) % list.length][0]; armed = false; show(); run(); };
        show(); return b;
      };
      const scopeB = el('button'); scopeB.className = 'mi cyc';
      const showScope = () => { scopeB.replaceChildren(el('span', '', '范围：' + (opt.scope === 'sel' ? '选中的枝' : '当前这张图'))); };
      scopeB.onclick = () => { opt.scope = opt.scope === 'sel' ? 'all' : 'sel'; armed = false; showScope(); run(); }; showScope();
      const noteB = el('button'); noteB.className = 'mi cyc';
      const showNote = () => { noteB.replaceChildren(el('span', '', '备注里也找：' + (opt.inNote ? '是' : '否'))); };
      noteB.onclick = () => { opt.inNote = !opt.inNote; armed = false; showNote(); run(); }; showNote();
      const sum = el('p', 'fr-sum'); sum.setAttribute('aria-live', 'polite');
      const row = (...bs) => { const d = el('div'); d.className = 'ai-ops'; d.append(...bs); return d; };
      const act = (ic, name, fn) => { const b = el('button'); b.className = 'mi'; b.innerHTML = icon(ic, 16); b.append(el('span', '', name)); b.onmousedown = e => e.preventDefault(); b.onclick = fn; b.dataset.act = name; return b; };
      const prev = act('chevron-up', '上一条', () => step(-1)), next = act('chevron-down', '下一条', () => step(1));
      const one = act('arrow-left-right', '替换这条', () => doOne()), all = act('check-check', '全部替换', () => doAll()), pickAll = act('list-checks', '选中命中的', () => selectHits());
      const stateOf = () => {
        const q = opt.q.trim(), tot = hits.reduce((a, h) => a + h.t + h.b, 0);
        const plan = q ? hits.map(h => planOne(h, opt, opt.r)).filter(Boolean) : [];
        return { q, tot, plan, places: hits.reduce((a, h) => a + h.t + h.b, 0) };
      };
      function run() {
        const scope = opt.scope === 'sel' ? sels() : null;
        hits = scan(S.home, opt, { alive: S.alive, scope });
        if (at >= hits.length) at = hits.length - 1;
        const { q, plan, tot } = stateOf();
        const filt = [opt.state && '状态', opt.tag && '颜色', opt.note && '备注'].filter(Boolean).join('、');
        sum.textContent = !q && !filt ? '输入要找的字，或用下面的筛选' :
          !hits.length ? '没有找到' + (opt.scope === 'sel' && !scope?.length ? '（还没选中任何枝）' : '') :
          '找到 ' + hits.length + ' 条' + (q ? '（共 ' + tot + ' 处）' : '') + (at >= 0 ? '，现在第 ' + (at + 1) + ' 条' : '') + (q ? '；全部替换将改 ' + plan.length + ' 条' : '');
        all.querySelector('span').textContent = armed ? '确认改 ' + plan.length + ' 条' : '全部替换';
        all.disabled = !q || !plan.length; one.disabled = !q || at < 0 || !planOne(hits[at], opt, opt.r); prev.disabled = next.disabled = !hits.length; pickAll.disabled = !hits.length;
        all.classList.toggle('arm', armed);
      }
      function later() { clearTimeout(timer); timer = setTimeout(run, 120); }
      function step(d) { if (!hits.length) return; at = (at + d + hits.length) % hits.length; const n = hits[at].n; S.pick(n); S.goto(n); run(); }
      function doOne() {
        const h = hits[at]; if (!h) return; const it = planOne(h, opt, opt.r); if (!it) return;
        const was = at; S.bulkSet([it], h.n); S.say('替换了 1 条，可撤销'); run();
        const i = hits.findIndex(x => x.n === h.n); at = i >= 0 ? i : was - 1; if (hits.length) step(1);
      }
      function doAll() {
        const { plan } = stateOf(); if (!plan.length) return;
        if (!armed) { armed = true; return run(); }
        armed = false; const n = S.bulkSet(plan.filter(it => ok(it.n)), plan[0].n);
        S.say(n ? '替换了 ' + n + ' 条，可撤销' : '没有可以替换的'); at = -1; run();
      }
      function selectHits() { many.clear(); const ns = hits.map(h => h.n); ns.forEach(n => many.add(n)); S.pick(ns[0]); ns.forEach(n => many.add(n)); S.say('选中了 ' + ns.length + ' 条'); S.shut(); S.cv.focus(); }
      const keys = e => {
        if (e.isComposing || e.keyCode === 229) return;
        if (e.key === 'Escape') { e.stopPropagation(); S.shut(); S.cv.focus(); }
        else if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); if (e.target === ri) doOne(); else step(e.shiftKey ? -1 : 1); }
      };
      qi.onkeydown = ri.onkeydown = keys;
      m.append(qi, ri, row(cyc('状态', STATE_OPTS, 'state'), cyc('颜色', TAG_OPTS, 'tag'), cyc('备注', NOTE_OPTS, 'note'), noteB, scopeB), sum, row(prev, next, one, all, pickAll));
      setTimeout(() => { qi.focus(); qi.select(); run(); }, 0);
    });
  }
  return { findPanel, take, apply, mark, notePrefix, ok, get brush() { return brush; }, get label() { return brush ? label(brush) : ''; } };
}
