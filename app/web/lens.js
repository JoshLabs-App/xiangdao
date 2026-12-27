// 镜头（第 59 节）：整张图只有一个倍数 z，世界坐标 到 屏幕 = 世界乘 z − 偏移。字号、条目、间距、线宽、图标都 乘 z，没有封顶，也没有「缩小了换一种画法」的分级。
// 这里只放纯数学，画布（index.html）和门禁（test.ts）共用同一份。
// 放大上限 4000%（第 61 节）：整齐布局和自由布局共用这一个数；100% = 改前整齐布局放到最大的样子
export const ZMAX = 40, ZLOW = .25, STEP = 1.25, FILL = .9;
export const clampZ = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
/** 世界点 到 屏幕点。view = { z, ox, oy } */
export const project = (w, v) => ({ x: w.x * v.z - v.ox, y: w.y * v.z - v.oy });
/** 屏幕点 到 世界点 */
export const unproject = (s, v) => ({ x: (s.x + v.ox) / v.z, y: (s.y + v.oy) / v.z });
/** 画出来的字号 = 基准字号 乘 倍数，不夹取 */
export const fontPx = (base, z) => base * z;
/** 以屏幕上 (sx, sy) 为中心缩放 f 倍：这一点下面的世界点不动；倍数夹在 [min, max] 里 */
export function zoomAt(v, f, sx, sy, { min = 0, max = ZMAX } = {}) {
  const z = clampZ(v.z * f, min, max), w = unproject({ x: sx, y: sy }, v);
  return { z, ox: w.x * z - sx, oy: w.y * z - sy };
}
/** 把世界里的一个方框放进屏幕：倍数不超过 cap（小图不硬撑满），方框居中。view = 屏幕可用区 { x, y, w, h } */
export function fitView(box, scr, { cap = 1, min = 0, max = ZMAX, pad = .92, margin = 20, fill = 0 } = {}) {
  const bw = Math.max(1e-9, box.x1 - box.x0), bh = Math.max(1e-9, box.y1 - box.y0);
  // fill：铺满屏幕（四边各留约 5%，合起来留白 10%）；不给就是老的 92% 高、两边各 20px
  const z = clampZ(Math.min(cap, scr.h * (fill || pad) / bh, (fill ? scr.w * fill : scr.w - 2 * margin) / bw), min, max);
  return { z, ox: (box.x0 + box.x1) / 2 * z - (scr.x + scr.w / 2), oy: (box.y0 + box.y1) / 2 * z - (scr.y + scr.h / 2) };
}
/** 放大 / 缩小一档（乘1.25），经过 100% 时停在 100% */
export function stepZ(z, dir, { min = 0, max = ZMAX } = {}) {
  const n = dir > 0 ? z * STEP : z / STEP;
  const hit = (z < 1 && n > 1) || (z > 1 && n < 1);
  return clampZ(Math.abs(z - 1) < 1e-6 ? n : hit ? 1 : n, min, max);
}
export const pct = z => Math.round(z * 100);
