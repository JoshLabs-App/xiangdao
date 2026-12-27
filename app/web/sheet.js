// 浮层：快捷键一览、版本历史共用的一个居中面板。Esc 或点别处关闭。
import { icon } from './icons.js';
export default function (S) {
  const $ = id => document.getElementById(id), root = $('sheet'), bg = $('sheetBg'), T = $('sheetT'), B = $('sheetB'), F = $('sheetF'), X = $('sheetX');
  let onKey = null, onClose = null, from = null;
  X.classList.add('icon-btn'); X.innerHTML = icon('x', 17); X.dataset.tip = '关闭'; X.setAttribute('aria-label', '关闭');
  function close() {
    if (root.hidden) return;
    root.hidden = bg.hidden = true; B.replaceChildren(); F.replaceChildren();
    const f = onClose; onClose = onKey = null; f?.();
    (from && from.isConnected ? from : S.cv).focus();
  }
  function open(title, body, o = {}) {
    close(); from = document.activeElement;
    T.textContent = title; B.replaceChildren(body); F.replaceChildren();
    root.dataset.wide = o.wide ? '1' : ''; onKey = o.onKey || null; onClose = o.onClose || null;
    root.hidden = bg.hidden = false; (o.focus || root).focus();
  }
  bg.onpointerdown = close; X.onclick = close;
  root.onkeydown = e => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); if (onKey?.(e, true) !== true) close(); return; }
    if (e.isComposing) return;
    onKey?.(e);
  };
  return { open, close, get on() { return !root.hidden; }, foot: F };
}
