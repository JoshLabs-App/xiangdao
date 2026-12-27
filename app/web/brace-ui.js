// 概要的界面：把同一父下相邻的几条括起来，旁边一个括号和一句话。数据层见 ARCHITECTURE 第 71 节，画法在 index.html 的 paintBraces。
// 加、改字、删都走 /detail（一批一条），本机用 hist 记反操作，服务端那边也是各自一批、可在历史里撤到这里。
import { icon } from './icons.js';

export default function (S) {
  const el = S.el;
  /** 选中的几条要同一父下、连着排的兄弟；返回 {a, b} 或错误说明 */
  const range = ns => {
    const list = [...new Set(ns)].filter(n => n && n !== S.root && S.alive(n)); if (!list.length) return { bad: '先选中要括起来的条' };
    const p = list[0].p; if (!p || list.some(n => n.p !== p)) return { bad: '概要只能括同一个上级下面的几条' };
    const at = list.map(n => p.c.indexOf(n)).sort((x, y) => x - y);
    if (at.some(i => i < 0) || at[at.length - 1] - at[0] + 1 !== at.length) return { bad: '要选中挨着的几条，中间不能隔着没选的' };
    return { a: p.c[at[0]], b: p.c[at[at.length - 1]], p };
  };
  const send = (op, back) => S.post('detail', op).then(d => { if (d.bad) { S.say(d.bad); return d } S.reload(); return d }, () => { S.say('没存上，软件没连上'); return { bad: 'x' } });
  /** 手动加概要：先问那一句话（可以空着），点了才加——括起来和写字是同一批，⌘Z 一次撤回、⌘⇧Z 一次重做；AI 来的、带字的直接加 */
  async function add(ns, text = '', by, ai) {
    const r = range(ns); if (r.bad) return S.say(r.bad);
    if (text || by) return put(r, text, by, ai);
    S.centerMenu('概要（括着 ' + ([...new Set(ns)].filter(n => n && n !== S.root && S.alive(n)).length) + ' 条）', m => {
      const input = el('input'); input.className = 'ai-in'; input.placeholder = '一句话概括这几条（可以空着）'; input.autocomplete = 'off'; input.maxLength = 500;
      const go = () => { const v = input.value.trim(); S.shut(); S.cv.focus(); put(r, v) };
      input.onkeydown = e => { if (e.isComposing || e.keyCode === 229) return; if (e.key === 'Escape') { e.stopPropagation(); S.shut(); S.cv.focus(); } else if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); go(); } };
      const btn = (ic, t, f) => { const x = el('button', 'mi'); x.insertAdjacentHTML('beforeend', icon(ic, 16)); x.append(el('span', '', t)); x.onclick = f; return x };
      m.append(input, btn('check', '括起来', go), btn('x', '算了', () => { S.shut(); S.cv.focus() })); setTimeout(() => input.focus(), 0);
    });
  }
  async function put(r, text, by, ai) {
    const d = await send({ act: 'brace-add', a: r.a.id, b: r.b.id, parent: r.p.id, note: text, ...(by ? { by, ai } : {}) }); if (d.bad || !d.id) return;
    let cur = d.id; // 本机撤销：删掉；重新加回来换一个编号
    S.hist(() => { send({ act: 'brace-del', id: cur }) });
    S.say(text ? '加了概要，可撤销' : '括起来了。双击括号可以写一句话');
  }
  /** 双击括号、右键括号、大纲里的概要行：一个小浮层，改字或删除 */
  function edit(id) {
    const b = S.get(id); if (!b) return;
    S.centerMenu('概要' + (b.ids.length > 1 ? '（括着 ' + b.ids.length + ' 条）' : '（括着 1 条）'), m => {
      const input = el('input'); input.className = 'ai-in'; input.placeholder = '一句话概括这几条（可以空着）'; input.autocomplete = 'off'; input.value = b.text || ''; input.maxLength = 500;
      const save = () => {
        const v = input.value.trim(), old = b.text || ''; S.shut(); S.cv.focus(); if (v === old) return;
        send({ act: 'brace-text', id, v }); S.hist(() => { send({ act: 'brace-text', id, v: old }) });
      };
      const kill = () => {
        S.shut(); S.cv.focus(); const was = { a: b.a, b: b.b, parent: b.parent, text: b.text || '' };
        send({ act: 'brace-del', id }).then(() => S.hist(() => { send({ act: 'brace-add', a: was.a, b: was.b, parent: was.parent, note: was.text }) })); S.say('删掉了概要，括着的条目没动，可撤销');
      };
      input.onkeydown = e => { if (e.isComposing || e.keyCode === 229) return; if (e.key === 'Escape') { e.stopPropagation(); S.shut(); S.cv.focus(); } else if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); save(); } };
      const btn = (ic, t, f) => { const x = el('button', 'mi'); x.insertAdjacentHTML('beforeend', icon(ic, 16)); x.append(el('span', '', t)); x.onclick = f; return x };
      m.append(input, btn('check', '保存', save), btn('trash-2', '删除概要', kill)); setTimeout(() => input.focus(), 0);
    });
  }
  /** AI 总结一枝，可选「作为概要」：先给你看那句话（可改），点了才加；整批可撤销，不会静默改任何原文 */
  function fromAi(r, ai) {
    const n = S.byId.get(r.node); if (!n || !n.c.length) return S.say('这一枝已经变了，再试一次');
    S.centerMenu('AI 的总结，作为这一枝下级的概要' + (ai ? '（' + ai + '）' : ''), m => {
      const input = el('input'); input.className = 'ai-in'; input.value = r.text || ''; input.maxLength = 500; input.autocomplete = 'off';
      const go = () => { const v = input.value.trim(); S.shut(); S.cv.focus(); add(n.c, v, 'AI', ai) };
      input.onkeydown = e => { if (e.isComposing || e.keyCode === 229) return; if (e.key === 'Escape') { e.stopPropagation(); S.shut(); S.cv.focus(); } else if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); go(); } };
      const btn = (ic, t, f) => { const x = el('button', 'mi'); x.insertAdjacentHTML('beforeend', icon(ic, 16)); x.append(el('span', '', t)); x.onclick = f; return x };
      m.append(input, btn('check', '作为概要', go), btn('x', '放弃', () => { S.shut(); S.cv.focus() })); setTimeout(() => input.focus(), 0);
    });
  }
  return { add, edit, fromAi, range };
}
