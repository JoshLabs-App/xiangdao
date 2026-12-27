// 线二 块五：图间跳转。链接字段里存 xiangdao://map/<图>/<条>，点开后切到那张图并选中那条；返回键（⌘[ / 浏览器返回）回到原处。
import { parseJump, jumpUrl, jumpState } from './detail.js';
import { icon } from './icons.js';

const CSS = `
#menu.jp{padding:10px}
#menu.jp .ai-in{margin-bottom:6px}
#menu.jp .jp-list{max-height:min(46vh,340px);overflow:auto;display:flex;flex-direction:column;gap:2px}
#menu.jp .jp-list button.mi{min-height:40px;justify-content:flex-start;text-align:left}
#menu.jp .jp-list button.mi.on{background:var(--hair)}
#menu.jp .jp-list small{margin-left:auto;color:var(--soft);font-size:12px;max-width:50%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
#menu.jp .jp-hint{margin:6px 2px 0;font-size:13px;color:var(--soft)}
@media(pointer:coarse){#menu.jp .jp-list button.mi{min-height:44px}}
`;
export default function (S) {
  document.head.append(Object.assign(document.createElement('style'), { textContent: CSS }));
  const stack = []; let skip = 0;
  const topMap = n => { let q = n; while (q.p && q.p !== S.root) q = q.p; return q; };
  const pathOf = n => { const o = []; for (let q = n.p; q && q !== S.root; q = q.p) o.unshift(q.t); return o.slice(-3).join(' / '); };
  const state = u => jumpState(u, id => S.byId.get(id), S.alive);
  const here = () => ({ home: S.home.id, sel: S.sel?.id });
  function show(n) {
    if (!S.under(n, S.home)) S.lock(topMap(n), n);
    else { S.pick(n); S.goto(n); }
  }
  /** 点开一条内部链接 */
  function open(u) {
    const st = state(u);
    if (!st.ok) return S.say('这条链接对不上：' + st.why);
    stack.push(here()); try { history.pushState({ xdj: stack.length }, ''); } catch { /* 没有历史也照样跳 */ }
    show(st.node);
  }
  function restore() {
    const b = stack.pop(); if (!b) return false;
    const h = S.byId.get(b.home), s = b.sel && S.byId.get(b.sel);
    if (h && S.alive(h)) S.lock(h, s && S.alive(s) ? s : h);
    S.say('回到跳转前的位置'); return true;
  }
  /** 命令「返回跳转前」：先改画面，再让浏览器历史退一格（那一格的 popstate 不再重复处理） */
  function back() {
    if (!stack.length) return S.say('没有可以返回的跳转');
    restore(); skip++; try { history.back(); } catch { skip = 0; }
  }
  addEventListener('popstate', () => { if (skip) { skip--; return; } if (stack.length) restore(); });

  /** 选一条要链接到的地方：整张图里按名字找，点一条就交给 onPick(地址) */
  function picker(from, onPick) {
    S.centerMenu('', m => {
      m.classList.add('jp');
      const el = S.el, input = el('input'); input.className = 'ai-in'; input.placeholder = '链接到哪一条？输入名字找（整张图里都找）'; input.autocomplete = 'off';
      const list = el('div', 'jp-list'), hint = el('p', 'jp-hint'); let rows = [], on = 0;
      const find = q => {
        const k = q.trim().toLowerCase(), out = []; if (!k) return out;
        const st = [S.root];
        while (st.length && out.length < 30) { const n = st.pop(); for (let i = n.c.length - 1; i >= 0; i--) { const c = n.c[i]; if (!c.ghost && S.alive(c)) st.push(c); } if (n !== S.root && n !== from && n.t.toLowerCase().includes(k)) out.push(n); }
        return out;
      };
      const pickIt = n => { S.shut(); S.cv.focus(); onPick(jumpUrl(topMap(n).id, n.id), n); };
      const draw = () => {
        list.replaceChildren(...rows.map((n, i) => { const b = el('button'); b.className = 'mi' + (i === on ? ' on' : ''); b.tabIndex = -1; b.innerHTML = icon(n.p === S.root ? 'folder' : 'network', 16); b.append(el('span', '', n.t.slice(0, 40))); const p = pathOf(n); if (p) b.append(el('small', '', p)); b.onmousedown = e => e.preventDefault(); b.onclick = () => pickIt(n); return b; }));
        hint.textContent = input.value.trim() ? (rows.length ? '' : '没有找到') : '点一条，当前这条就能一点跳过去';
      };
      input.oninput = () => { rows = find(input.value); on = 0; draw(); };
      input.onkeydown = e => {
        if (e.isComposing || e.keyCode === 229) return;
        if (e.key === 'Escape') { e.stopPropagation(); S.shut(); S.cv.focus(); }
        else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (rows.length) { on = (on + (e.key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length; draw(); list.children[on]?.scrollIntoView({ block: 'nearest' }); } }
        else if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); if (rows[on]) pickIt(rows[on]); }
      };
      m.append(input, list, hint); draw(); setTimeout(() => input.focus(), 0);
    });
  }
  /** 给 n 设置一个跳转链接（一批，可撤销） */
  function link(n) {
    if (!n || n === S.root) return;
    picker(n, url => { const k = S.bulkSet([{ n, url }], n); S.say(k ? '链接好了，点链接小图标就跳过去（可撤销）' : '这条已经是这个链接'); });
  }
  return { open, back, picker, link, state, get depth() { return stack.length; } };
}
