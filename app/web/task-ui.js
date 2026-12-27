// 任务标记的界面：设截止日期、进度、优先级、清除；多选一起设。全部走 S.bulkSet：一批写库，一次撤销。
// 进度 100 与状态「已定」是同一个完成（规则在 task.js 的 linkOf）：同一批里一起改，一并撤销。
import { PROGS, PRI_NAMES, quick, linkOf, addDays, today } from './task.js';
import { icon } from './icons.js';

export default function (S) {
  const el = S.el;
  /** 能设的：不是根、还活着、不是虚线建议；项目文档里的条目也能设（只存想到的库里，不写回原文档） */
  const ok = n => n && n !== S.root && S.alive(n) && !n.pend;
  const apply = (ns, patch, word) => {
    const list = ns.filter(ok); if (!list.length) return S.say('这几条不能设');
    const k = S.bulkSet(list.map(n => ({ n, ...patch, ...linkOf(n, patch) })), list[0]);
    S.say(k ? word + '，共 ' + k + ' 条，可撤销' : '本来就是这样');
  };
  const mi = (ic, text, run, on) => {
    const b = el('button', 'mi'); b.setAttribute('role', on == null ? 'menuitem' : 'menuitemradio'); if (on != null) b.setAttribute('aria-checked', on);
    b.insertAdjacentHTML('beforeend', icon(ic, 16)); b.append(el('span', '', text));
    b.onclick = () => { S.shut(); S.cv.focus(); run(); }; return b;
  };
  const head = (list, what) => what + (list.length > 1 ? '（' + list.length + ' 条）' : '');
  function due(ns) {
    const list = ns.filter(ok); if (!list.length) return S.say('这几条不能设');
    const cur = list.length === 1 ? list[0].due || '' : '', t = today();
    S.centerMenu(head(list, '截止日期'), m => {
      for (const [name, d] of quick(t)) m.append(mi('calendar', name + '　' + d.slice(5).replace('-', '/'), () => apply(list, { due: d }, '截止 ' + d), cur ? cur === d : null));
      const row = el('div', 'dpick'), input = el('input'); input.type = 'date'; input.value = cur || addDays(t, 0); input.className = 'ai-in'; input.setAttribute('aria-label', '选一个日期');
      const go = () => { if (!input.value) return input.focus(); S.shut(); S.cv.focus(); apply(list, { due: input.value }, '截止 ' + input.value); };
      const b = el('button', 'mi'); b.insertAdjacentHTML('beforeend', icon('check', 16)); b.append(el('span', '', '设为这一天')); b.onclick = go;
      input.onkeydown = e => { if (e.isComposing || e.keyCode === 229) return; if (e.key === 'Escape') { e.stopPropagation(); S.shut(); S.cv.focus(); } else if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); go(); } };
      row.append(input, b); m.append(row);
      if (list.some(n => n.due)) m.append(mi('circle-slash', '清除日期', () => apply(list, { due: null }, '清掉了截止日期')));
      setTimeout(() => input.focus(), 0);
    });
  }
  function prog(ns) {
    const list = ns.filter(ok); if (!list.length) return S.say('这几条不能设');
    const cur = list.length === 1 ? list[0].prog : undefined;
    S.centerMenu(head(list, '进度'), m => {
      for (const p of PROGS) m.append(mi('gauge', p + '%' + (p === 100 && list.some(n => n.who !== '文档') ? '　（同时标成已定）' : ''), () => apply(list, { prog: p }, '进度 ' + p + '%'), cur === undefined ? null : cur === p));
      if (list.some(n => n.prog !== undefined)) m.append(mi('circle-slash', '清除进度', () => apply(list, { prog: null }, '清掉了进度')));
      m.querySelector('button')?.focus();
    });
  }
  function pri(ns) {
    const list = ns.filter(ok); if (!list.length) return S.say('这几条不能设');
    const cur = list.length === 1 ? list[0].pri : undefined;
    S.centerMenu(head(list, '优先级'), m => {
      for (let p = 1; p <= 5; p++) m.append(mi('flag', p + '　' + PRI_NAMES[p], () => apply(list, { pri: p }, '优先级 ' + p), cur === undefined ? null : cur === p));
      if (list.some(n => n.pri)) m.append(mi('circle-slash', '清除优先级', () => apply(list, { pri: null }, '清掉了优先级')));
      m.querySelector('button')?.focus();
    });
  }
  /** 清除三样标记；不连带改状态（清标记不等于把已定退回去） */
  function clear(ns) {
    const list = ns.filter(ok), k = S.bulkSet(list.map(n => ({ n, due: null, prog: null, pri: null })), list[0]);
    S.say(k ? '清掉了任务标记，共 ' + k + ' 条，可撤销' : '这些条没有任务标记');
  }
  return { due, prog, pri, clear, apply, ok };
}
