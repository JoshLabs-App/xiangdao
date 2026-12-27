// 选中节点四周的一圈圆形把手：位置、大小、点得到的区域只在这里算（画布和门禁共用，纯算法）。
// 可见大小 = 基准乘倍数 z，没有封顶；点得到的区域不随图缩小：桌面不小于 26px，手机不小于 44px。
export const R0 = 9, OFF = 3, HIT = { desk: 26, touch: 44 };
/** 命中类型号：2 加下级、3 收起 / 展开、4 AI 帮想、9 加同级、10 拉宽度、11 更多（节点工具栏） */
export const KIND = { plus: 2, fold: 3, ai: 4, sib: 9, wid: 10, more: 11 };
export const KINDS = [3, 2, 9, 10, 11, 4];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
/**
 * b = 节点框 [x, y, w, h]（屏幕坐标）；opt.z 倍数；opt.touch 触屏；opt.mir 镜像（自由布局里长在左边的）；
 * opt.has = { fold, sib, ai }（要不要这几个）；opt.view = { x0, y0, x1, y1 } 可见范围，把手收进去。
 * 返回 [{ kind, id, x, y, R, hit: [x, y, w, h] }]：x、y 圆心，R 可见半径，hit 点得到的方框。
 */
export function ringLayout(b, opt = {}) {
  const { z = 1, touch = false, mir = false, has = {}, view = null } = opt;
  const R = R0 * z, off = R + OFF * z, m = touch ? HIT.touch : HIT.desk, hs = Math.max(m, 2 * R);
  const [bx, by, bw, bh] = b, cy0 = by + bh / 2, bot = by + bh, gap = 2 * R + 3 * z;
  // 上下两排：靠左一个（框宽 15%）、靠右一个（90%）；太窄就以框中线为中心拉开，不叠在一起
  let xl = bx + bw * .15, xr = bx + bw * .9;
  if (xr - xl < gap) { const c = (xl + xr) / 2; xl = c - gap / 2; xr = c + gap / 2 }
  if (mir) { const f = x => bx + bw - (x - bx); [xl, xr] = [f(xr), f(xl)] }
  // 收进可见范围：框比屏幕大、挨着边时，把手跟着留在屏幕里（不越出框，也不钻进框里太深）
  let yMid = cy0, yTop = by - off, yBot = bot + off;
  if (view) {
    const lo = Math.max(view.y0 + R, by + R * .5), hi = Math.min(view.y1 - R, bot - R * .5);
    yMid = lo <= hi ? clamp(cy0, lo, hi) : cy0;
    // 框的上沿（下沿）在屏幕外：把手进到屏幕里最靠边的地方（够得着）；在屏幕里：只在被屏幕边挤住时往框边靠，不钻进框里
    yTop = by < view.y0 ? Math.min(view.y0 + R + 2, bot - R) : Math.min(Math.max(yTop, view.y0 + R + 2), by + Math.min(R, bh / 2));
    yBot = bot > view.y1 ? Math.max(view.y1 - R - 2, by + R) : Math.max(Math.min(yBot, view.y1 - R - 2), bot - Math.min(R, bh / 2));
    const xa = Math.max(view.x0 + R + 2, bx + R * .5), xb = Math.min(view.x1 - R - 2, bx + bw - R * .5);
    if (xa <= xb) { xl = clamp(xl, xa, xb); xr = clamp(xr, xa, xb) }
  }
  const xf = bx - off, xp = bx + bw + off, left = mir ? xp : xf, right = mir ? xf : xp;
  const at = (id, kind, x, y) => ({ id, kind, x, y, R, hit: [x - hs / 2, y - hs / 2, hs, hs] });
  const out = [];
  if (has.fold !== false) out.push(at('fold', KIND.fold, left, yMid));
  out.push(at('plus', KIND.plus, right, yMid));
  // mir 时「靠左」的是离上级近的那一侧；名义位置（15% / 90%）已经镜像过，这里按名义上的左 / 右取
  const nl = mir ? xr : xl, nr = mir ? xl : xr;
  // 别的节点的框（屏幕坐标）：把手圆钮盖到相邻节点的字上就挪开——上排两个挪到左右两侧的外面（和节点同高，碰不到上下邻居），下排两个（悬停才出的）直接不出
  const boxes = opt.boxes || null, sl = mir ? 1 : -1, step = 2 * R + 3 * z;
  const blocked = (x, y) => !!boxes && boxes.some(([a, b, w, h]) => x + R > a && x - R < a + w && y + R > b && y - R < b + h);
  if (has.sib !== false && !blocked(nl, yBot)) out.push(at('sib', KIND.sib, nl, yBot));
  const wx = blocked(nr, yTop) ? right - sl * step : nr, wy = blocked(nr, yTop) ? yMid : yTop;
  if (!(wx !== nr && blocked(wx, wy))) out.push(at('wid', KIND.wid, wx, wy));
  const mx = blocked(nl, yTop) ? (has.fold !== false ? left : left) + sl * (has.fold !== false ? step : 0) : nl, my = blocked(nl, yTop) ? yMid : yTop;
  if (!(mx !== nl && blocked(mx, my))) out.push(at('more', KIND.more, mx, my));
  if (has.ai && !blocked(nr, yBot)) out.push(at('ai', KIND.ai, nr, yBot));
  return out;
}
/** 点在哪个把手上：几个点得到的方框叠在一起时（图缩得很小），取圆心最近的那个 */
export function ringPick(list, x, y) {
  let best = null, bd = 1e18;
  for (const h of list) {
    const [a, b, w, hh] = h.hit;
    if (x < a || x > a + w || y < b - 3 || y > b + hh + 3) continue;
    const d = (x - h.x) ** 2 + (y - h.y) ** 2;
    if (d < bd) { bd = d; best = h }
  }
  return best;
}
