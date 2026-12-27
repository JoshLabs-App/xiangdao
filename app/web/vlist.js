// 窗口化列表：容器里只有看得见的几十行（再加上下各几行余量），十万行也一样快。
// 行高固定；render(el, i) 把第 i 行画进 el。历史浮层和大纲视图共用这一个。
export function vlist(host, { rowH, count = 0, render, over = 8 }) {
  const inner = document.createElement('div');
  inner.style.cssText = 'position:relative;width:100%;min-height:1px';
  host.replaceChildren(inner);
  const rows = new Map();
  let n = count, rh = rowH, raf = 0, drawn = 0;
  const range = () => {
    const top = host.scrollTop, h = host.clientHeight || 600;
    return [Math.max(0, Math.floor(top / rh) - over), Math.min(n, Math.ceil((top + h) / rh) + over)];
  };
  function paint() {
    raf = 0;
    const [a, b] = range();
    for (const [i, e] of rows) if (i < a || i >= b) { e.remove(); rows.delete(i); }
    for (let i = a; i < b; i++) if (!rows.has(i)) {
      const e = document.createElement('div');
      e.style.cssText = 'position:absolute;left:0;right:0;top:' + i * rh + 'px;height:' + rh + 'px';
      render(e, i); inner.append(e); rows.set(i, e); drawn++;
    }
  }
  const sched = () => { if (!raf) raf = requestAnimationFrame(paint); };
  host.addEventListener('scroll', sched, { passive: true });
  const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(sched) : null;
  ro?.observe(host);
  const api = {
    set(c, h) { n = c; if (h) rh = h; inner.style.height = n * rh + 'px'; api.refresh(); },
    refresh() { for (const e of rows.values()) e.remove(); rows.clear(); paint(); },
    paint,
    at: i => rows.get(i),
    /** 让第 i 行刚好看得见（已经看得见就不动） */
    reveal(i) { const t = i * rh, h = host.clientHeight || 600; if (t < host.scrollTop) host.scrollTop = t; else if (t + rh > host.scrollTop + h) host.scrollTop = t + rh - h; paint(); },
    get count() { return n; }, get rowH() { return rh; }, get rendered() { return rows.size; }, get drawn() { return drawn; },
    destroy() { host.removeEventListener('scroll', sched); ro?.disconnect(); rows.clear(); }
  };
  inner.style.height = n * rh + 'px';
  paint();
  return api;
}
/** 窗口化要画哪几行（纯逻辑，测试用） */
export const windowOf = (top, height, rowH, count, over = 8) => [Math.max(0, Math.floor(top / rowH) - over), Math.min(count, Math.ceil((top + height) / rowH) + over)];
