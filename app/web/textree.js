// 缩进文字 / Markdown 列表 与 树 互转（纯逻辑，粘贴、模板、门禁共用）。
// 认：空格或 Tab 缩进、- * + • 与 1. 1) 1、 序号、# 标题（标题比同行列表更上级）、- [ ] / - [x] 复选框（x = 已定）。
const BUL = /^(?:[-*+•·]\s+|\d{1,3}[.)）]\s+|\d{1,3}、\s*)/;
/** 把一段文字解析成 [{ t, s, c: [] }]；s 为状态（'' 或 'ok'），不带 id，调用方自己建节点 */
export function parseOutline(text) {
  const top = [], stack = [];
  let fence = false;
  for (const raw of String(text ?? '').replace(/\r/g, '').split('\n')) {
    if (/^\s*(```|~~~)/.test(raw)) { fence = !fence; continue; }
    if (fence || !raw.trim() || /^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(raw)) continue;
    const lead = raw.match(/^[ \t]*/)[0];
    let s = raw.trim(), key = 0, st = '';
    const h = /^(#{1,6})\s+(.*)$/.exec(s);
    if (h) { key = h[1].length - 7; s = h[2].replace(/\s*#+\s*$/, ''); }
    else {
      key = lead.replace(/\t/g, '    ').length;
      for (let i = 0; i < 4; i++) { const m = BUL.exec(s); if (!m) break; s = s.slice(m[0].length); }
      const ck = /^\[([ xX])\]\s+/.exec(s);
      if (ck) { st = ck[1] === ' ' ? '' : 'ok'; s = s.slice(ck[0].length); }
    }
    s = s.trim(); if (!s) continue;
    const n = { t: s, s: st, c: [] };
    while (stack.length && stack.at(-1)[0] >= key) stack.pop();
    (stack.length ? stack.at(-1)[1].c : top).push(n);
    stack.push([key, n]);
  }
  return top;
}
/** 树 -> 缩进文字（2 空格一层），list=true 时每行前加「- 」，成 Markdown 列表 */
export function toOutline(ns, list = false) {
  const out = [], w = (n, d) => { out.push('  '.repeat(d) + (list ? '- ' : '') + String(n.t).replace(/\s*\n\s*/g, ' ')); n.c.forEach(k => w(k, d + 1)); };
  ns.forEach(n => w(n, 0));
  return out.join('\n');
}
