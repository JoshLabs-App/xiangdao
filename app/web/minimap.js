// 小地图（第 68 节）：右下角一块可收起的缩略图，画整张图的疏密和当前视口框；点或拖才动镜头。
// 数据只取「现在画着的」那一份树，按网格计数后画成深浅小块（不逐条画字）；十万条也只走不到一屏格子的步数。
// 世界坐标由画布（index.html）给：{ w, h, x0, y0, view:[x0,y0,x1,y1], walk(add), sig }；这里不碰镜头，只调 go(wx, wy)。
export const CELL = 4;
/** 一条一条往网格里记；x、y 在世界范围内，越界就夹进边上。 */
export function tally(grid, gw, gh, world, add) {
  const fx = gw / Math.max(1e-9, world.w), fy = gh / Math.max(1e-9, world.h);
  add((x, y, wide = 0, weight = 1) => {
    const a = Math.max(0, Math.min(gw - 1, Math.floor((x - world.x0) * fx))), b = Math.max(0, Math.min(gw - 1, Math.floor((x + wide - world.x0) * fx))), r = Math.max(0, Math.min(gh - 1, Math.floor((y - world.y0) * fy)));
    for (let c = a; c <= b; c++) grid[r * gw + c] += weight;
  });
}
/** 小地图上的一点 到 世界点（反过来的是 toMap） */
export const fromMap = (mx, my, mw, mh, world) => [world.x0 + Math.max(0, Math.min(1, mx / mw)) * world.w, world.y0 + Math.max(0, Math.min(1, my / mh)) * world.h];
export const toMap = (x, y, mw, mh, world) => [(x - world.x0) / world.w * mw, (y - world.y0) / world.h * mh];
/** 抽样的步长：这一层孩子太多、挤不进一格时，隔几个记一个（记的分量乘回去） */
export const stride = (count, heightCells) => Math.max(1, Math.ceil(count / Math.max(1, heightCells * 2.5)));

export default function (S) {
  const { C, el } = S;
  const box = el('div'); box.id = 'mini'; box.className = 'float'; box.hidden = true; box.setAttribute('role', 'img'); box.setAttribute('aria-label', '小地图：点一下或拖动，看那一块');
  const cv = el('canvas'); box.append(cv); document.body.append(box);
  const g = cv.getContext('2d'), off = document.createElement('canvas'), og = off.getContext('2d');
  let on = false, sigKey = '', world = null, mw = 0, mh = 0, dpr = 1, dragging = false;
  try { on = localStorage.minimap === '1' } catch {}
  const size = () => { const w = innerWidth < 560 ? 132 : 188, h = innerWidth < 560 ? 92 : 128; if (w === mw && h === mh) return false; mw = w; mh = h; dpr = Math.min(2, devicePixelRatio || 1); cv.width = w * dpr; cv.height = h * dpr; cv.style.width = w + 'px'; cv.style.height = h + 'px'; off.width = Math.ceil(w / CELL); off.height = Math.ceil(h / CELL); sigKey = ''; return true };
  function rebuild(wd) {
    const gw = off.width, gh = off.height, grid = new Float32Array(gw * gh);
    tally(grid, gw, gh, wd, wd.walk(gh));
    let mx = 1; for (const v of grid) if (v > mx) mx = v;
    og.clearRect(0, 0, gw, gh); og.fillStyle = C.ink;
    for (let r = 0; r < gh; r++) for (let c = 0; c < gw; c++) { const v = grid[r * gw + c]; if (!v) continue; og.globalAlpha = .22 + .6 * Math.min(1, Math.log1p(v) / Math.log1p(mx)); og.fillRect(c, r, 1, 1) }
    og.globalAlpha = 1;
  }
  function sync() {
    if (!on) return;
    const wd = S.world(); if (!wd) { box.hidden = true; return }
    box.hidden = false; size(); box.style.right = (S.sideW() + 12) + 'px';
    const key = wd.sig + '|' + mw; if (key !== sigKey) { sigKey = key; rebuild(wd) } world = wd;
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, mw, mh); g.imageSmoothingEnabled = false; g.drawImage(off, 0, 0, off.width, off.height, 0, 0, off.width * CELL, off.height * CELL);
    const [a, b] = toMap(wd.view[0], wd.view[1], mw, mh, wd), [c, d] = toMap(wd.view[2], wd.view[3], mw, mh, wd);
    const x = Math.max(0, a), y = Math.max(0, b), x2 = Math.min(mw, c), y2 = Math.min(mh, d);
    if (x2 > x && y2 > y) { g.fillStyle = C['ai-bg']; g.globalAlpha = .55; g.fillRect(x, y, x2 - x, y2 - y); g.globalAlpha = 1; g.strokeStyle = C.ai; g.lineWidth = 2; g.strokeRect(x + 1, y + 1, Math.max(1, x2 - x - 2), Math.max(1, y2 - y - 2)) }
    else { g.fillStyle = C.ai; g.fillRect(Math.max(0, Math.min(mw - 6, a - 3)), Math.max(0, Math.min(mh - 6, b - 3)), 6, 6) }
  }
  const at = e => { const r = cv.getBoundingClientRect(), [x, y] = fromMap(e.clientX - r.left, e.clientY - r.top, mw, mh, world); S.go(x, y) };
  cv.addEventListener('pointerdown', e => { if (!world) return; e.preventDefault(); e.stopPropagation(); dragging = true; cv.setPointerCapture(e.pointerId); at(e) });
  cv.addEventListener('pointermove', e => { if (dragging && world) { e.preventDefault(); at(e) } });
  const up = e => { dragging = false; try { cv.releasePointerCapture(e.pointerId) } catch {} };
  cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
  cv.style.touchAction = 'none';
  return {
    get on() { return on }, sync, redraw() { sigKey = ''; sync() }, get box() { return box },
    set(v) { on = !!v; try { localStorage.minimap = on ? '1' : '0' } catch {} if (!on) box.hidden = true; else { sigKey = ''; sync() } },
  };
}
