// 导出图片（PNG）、PDF、SVG：自己的一套横向树排版，颜色只用页面令牌。
// 画图只走 draw(ctx, L, ...) 一处：真画布画 PNG，记录型上下文（svgCtx）把同样的调用记成 SVG，PDF 把 JPEG 图嵌进最小的 PDF 里。
export const MAX_SIDE = 16384;      // 单边像素上限
export const MAX_AREA = 2.5e8;      // 总像素上限（再大的画布浏览器会画不出来）
export const MARGIN = 48;           // 边缘留白（css 像素）
const FS = 14, LH = 18.2, PX = 10, PY = 4, COL = 44, GAP = 6, MAXW = 380,// 屏幕 100% 的尺寸：字 14（上两层 16）、行高 1.3 倍、内边距 10 / 4、行距 32px（第 59 节）
   MAXN = 30000, DOT = 14;

/** 按宽度折行（逐字），标点不放行首 */
export function wrap(text, maxW, measure) {
  const out = []; let l = '';
  for (const c of String(text)) {
    if (l && measure(l + c) > maxW && !'，。、；：？！）」》,.?!)'.includes(c)) { out.push(l); l = c; } else l += c;
    if (out.length >= 6) break;
  }
  if (l && out.length < 6) out.push(l);
  return out.length ? out : [''];
}
/**
 * 排版：top 是要导出的那一枝，kids(n) 给出看得见的下级（收起的不展开）。
 * 返回 { boxes, wires, w, h, cut }：boxes 里每条是 { x, y, w, h, lines, t, s, pend, has, d }，wires 是 [x0, y0, x1, y1]。
 */
export function layout(top, kids, measure, o = {}) {
  const maxN = o.maxN || MAXN, rows = [], cols = [];
  let cut = false, count = 0;
  const node = (n, d) => {
    const k = d === 0 ? n.c : kids(n), lines = wrap(n.t, MAXW - 2 * PX, measure), tw = Math.max(...lines.map(measure)), dot = n.s && n.s !== 'no' ? DOT : 0;
    const fs = d < 2 ? 16 : 14, lh = fs * 1.3, k16 = fs / FS, b = { n, d, kids: [], lines, t: n.t, s: n.s, pend: !!n.pend, has: n.c.length > 0, w: Math.min(MAXW, tw * k16 + 2 * PX) + dot, h: lines.length * lh + 2 * PY, dot, fs, lh, x: 0, y: 0, sh: 0 };
    cols[d] = Math.max(cols[d] || 0, b.w); rows.push(b); count++;
    return { b, k };
  };
  // 先序走一遍建立节点（不用递归调用栈，十万级也稳）
  const first = node(top, 0), stack = [first], order = [];
  while (stack.length) {
    const it = stack.pop(); order.push(it.b);
    const ks = it.k || [];
    for (let i = ks.length - 1; i >= 0; i--) {
      if (count >= maxN) { cut = true; break; }
      const c = node(ks[i], it.b.d + 1); c.b.up = it.b; it.b.kids.unshift(c.b); stack.push(c);
    }
  }
  // 子树高度由后往前算；再由前往后摆位置
  for (let i = order.length - 1; i >= 0; i--) { const b = order[i]; b.sh = b.kids.length ? Math.max(b.h, b.kids.reduce((a, k) => a + k.sh, 0) + GAP * (b.kids.length - 1)) : b.h; }
  const xs = []; let x = 0; for (let d = 0; d < cols.length; d++) { xs[d] = x; x += cols[d] + COL; }
  order[0].y = 0;
  const wires = [], boxes = [];
  for (const b of order) {
    b.x = xs[b.d];
    let y = b.y;
    const block = b.kids.reduce((a, k) => a + k.sh, 0) + GAP * Math.max(0, b.kids.length - 1);
    y += (b.sh - block) / 2;
    for (const k of b.kids) { k.y = y; y += k.sh + GAP; }
    boxes.push(b);
  }
  // y 是子树块的顶，节点自己居中
  let minY = 1e18, maxY = -1e18, maxX = 0;
  for (const b of boxes) { b.cy = b.y + b.sh / 2; b.y = b.cy - b.h / 2; }
  // 拖出来摆过的位置（画布同一份位置表，o.spots(n) = [离上级左边的 x 差, 离上级中线的 y 差]）：连同下级整枝挪到「上级的位置 + 偏移」，原来那一格留着；先序走，上级先定
  if (o.spots) for (const b of order) {
    const p = b.up; let sx = p ? p.sx : 0, sy = p ? p.sy : 0; const sp = p && o.spots(b.n);
    if (sp) { sx = p.x + sp[0] - b.x; sy = p.cy + sp[1] - b.cy; }
    b.x += sx; b.cy += sy; b.y += sy; b.sx = sx; b.sy = sy;
  }
  for (const b of boxes) {
    minY = Math.min(minY, b.y); maxY = Math.max(maxY, b.y + b.h); maxX = Math.max(maxX, b.x + b.w);
  }
  for (const b of boxes) { b.y -= minY; b.cy -= minY; }
  for (const b of boxes) for (const k of b.kids) wires.push(k.x + k.w < b.x - 6 && k.x < b.x ? [b.x, b.cy, k.x + k.w, k.cy] : [b.x + b.w, b.cy, k.x, k.cy]); // 摆在上级左边的：从上级左边连到它右边（和画布一样）
  // 概要：括着那几条（连同它们已画出的下级）的右边一个括号和一句话；导出图里也跟着
  const braces = [], byId = new Map(boxes.map(b => [b.n.id, b]));
  for (const br of o.braces || []) {
    let x1 = -1, y0 = 1e18, y1 = -1e18; const walk = b => { x1 = Math.max(x1, b.x + b.w); y0 = Math.min(y0, b.y); y1 = Math.max(y1, b.y + b.h); b.kids.forEach(walk); };
    for (const id of br.ids) { const b = byId.get(id); if (b) walk(b); }
    if (x1 < 0) continue;
    const lines = br.text ? wrap(br.text, 220, measure).slice(0, 3) : [], tw = lines.length ? Math.max(...lines.map(measure)) : 0;
    braces.push({ x: x1 + 10, y0, y1, lines }); maxX = Math.max(maxX, x1 + 10 + BRW + (tw ? 8 + tw : 0));
  }
  return { braces, boxes: boxes.map(({ x, y, w, h, lines, t, s, pend, has, d, dot, fs, lh }) => ({ x, y, w, h, lines, t, s, pend, has, d, dot, fs, lh })), wires, w: maxX, h: maxY - minY, cut, count };
}
/** 图片尺寸：2 倍清晰、四周留白；长边不超过 16384、总像素不超过上限，超了就按比例缩 */
export function plan(w, h, o = {}) {
  const m = o.margin ?? MARGIN, max = o.max ?? MAX_SIDE, area = o.area ?? MAX_AREA, cw = Math.max(1, Math.ceil(w + 2 * m)), ch = Math.max(1, Math.ceil(h + 2 * m));
  let s = o.scale ?? 2;
  s = Math.min(s, max / Math.max(cw, ch), Math.sqrt(area / (cw * ch)));
  return { scale: s, cw, ch, pw: Math.max(1, Math.floor(cw * s)), ph: Math.max(1, Math.floor(ch * s)), margin: m, shrunk: s < (o.scale ?? 2) };
}
/** 同一份画法：ctx 可以是真画布，也可以是 svgCtx */
const BRW = 14;
export function draw(g, L, P, C, FF) {
  g.fillStyle = C.paper; g.fillRect(0, 0, P.cw, P.ch);
  g.save(); g.translate(P.margin, P.margin);
  g.strokeStyle = C.ink; g.lineWidth = 1.8; g.setLineDash([]); // 连线：和屏幕上同一套深色粗线
  for (const [x0, y0, x1, y1] of L.wires) { const m = Math.max(24, Math.abs(x1 - x0) / 2) * (x1 < x0 ? -1 : 1); g.beginPath(); g.moveTo(x0, y0); g.bezierCurveTo(x0 + m, y0, x1 - m, y1, x1, y1); g.stroke(); }
  g.textBaseline = 'middle';
  for (const b of L.boxes) {
    const boxed = true, bold = b.has || b.d === 0; // 每条都有框（和屏幕一致）
    if (boxed) {
      g.beginPath(); g.roundRect(b.x, b.y, b.w, b.h, 8); g.fillStyle = b.pend ? C['ai-bg'] : C.paper; g.fill();
      g.strokeStyle = b.pend ? C.ai : C.ink; g.lineWidth = b.d === 0 ? 3 : b.d < 2 ? 2.4 : 1.8; g.setLineDash(b.pend ? [4, 4] : []); g.stroke(); g.setLineDash([]);
    }
    const tx = b.x + (boxed ? PX : 0) + b.dot;
    if (b.dot) { g.fillStyle = { ok: C.yes, q: C.ask, go: C.ai, why: C.line }[b.s] || C.line; g.beginPath(); g.arc(tx - 7, b.y + b.h / 2, 4, 0, 7); g.fill(); }
    g.font = (bold ? '600 ' : '') + (b.fs || FS) + 'px ' + FF; g.fillStyle = b.s === 'no' ? C.soft : C.ink;
    const LHb = b.lh || LH, y0 = b.y + b.h / 2 - (b.lines.length - 1) * LHb / 2;
    b.lines.forEach((l, i) => g.fillText(l, tx, y0 + i * LHb + 1));
  }
  for (const q of L.braces || []) {
    const { x, y0, y1 } = q, m = (y0 + y1) / 2, r = Math.min(8, (y1 - y0) / 4), w = BRW * .6;
    g.strokeStyle = C.ink; g.lineWidth = 2.4; g.setLineDash([]); g.beginPath(); g.moveTo(x, y0); g.bezierCurveTo(x + w, y0, x + w, y0 + r, x + w, y0 + r * 1.6); g.lineTo(x + w, m - r * 1.6); g.bezierCurveTo(x + w, m - r, x + w * 1.4, m, x + BRW, m); g.bezierCurveTo(x + w * 1.4, m, x + w, m + r, x + w, m + r * 1.6); g.lineTo(x + w, y1 - r * 1.6); g.bezierCurveTo(x + w, y1 - r, x + w, y1, x, y1); g.stroke();
    g.font = '600 ' + FS + 'px ' + FF; g.fillStyle = C.ink; q.lines.forEach((l, i) => g.fillText(l, x + BRW + 8, m + (i - (q.lines.length - 1) / 2) * LH + 1));
  }
  g.restore();
}
/** 记录型上下文：把 draw 用到的那几个画法记成 SVG 元素 */
export function svgCtx() {
  const out = []; let d = '', st = [], cur = { fill: '#000', stroke: '#000', lw: 1, font: '14px sans-serif', dash: [], base: 'alphabetic', tx: 0, ty: 0 };
  const num = v => +v.toFixed(2), esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const c = {
    out,
    set fillStyle(v) { cur.fill = v; }, get fillStyle() { return cur.fill; },
    set strokeStyle(v) { cur.stroke = v; }, get strokeStyle() { return cur.stroke; },
    set lineWidth(v) { cur.lw = v; }, get lineWidth() { return cur.lw; },
    set font(v) { cur.font = v; }, get font() { return cur.font; },
    set textBaseline(v) { cur.base = v; }, get textBaseline() { return cur.base; },
    setLineDash(a) { cur.dash = a; },
    save() { st.push({ ...cur }); }, restore() { cur = st.pop() || cur; },
    translate(x, y) { cur.tx += x; cur.ty += y; },
    fillRect(x, y, w, h) { out.push(`<rect x="${num(x + cur.tx)}" y="${num(y + cur.ty)}" width="${num(w)}" height="${num(h)}" fill="${esc(cur.fill)}"/>`); },
    beginPath() { d = ''; },
    moveTo(x, y) { d += `M${num(x + cur.tx)} ${num(y + cur.ty)}`; },
    bezierCurveTo(a, b, e, f, x, y) { d += `C${num(a + cur.tx)} ${num(b + cur.ty)} ${num(e + cur.tx)} ${num(f + cur.ty)} ${num(x + cur.tx)} ${num(y + cur.ty)}`; },
    roundRect(x, y, w, h, r) { x += cur.tx; y += cur.ty; d += `M${num(x + r)} ${num(y)}H${num(x + w - r)}A${r} ${r} 0 0 1 ${num(x + w)} ${num(y + r)}V${num(y + h - r)}A${r} ${r} 0 0 1 ${num(x + w - r)} ${num(y + h)}H${num(x + r)}A${r} ${r} 0 0 1 ${num(x)} ${num(y + h - r)}V${num(y + r)}A${r} ${r} 0 0 1 ${num(x + r)} ${num(y)}Z`; },
    arc(x, y, r) { x += cur.tx; y += cur.ty; d += `M${num(x - r)} ${num(y)}A${r} ${r} 0 1 0 ${num(x + r)} ${num(y)}A${r} ${r} 0 1 0 ${num(x - r)} ${num(y)}Z`; },
    fill() { out.push(`<path d="${d}" fill="${esc(cur.fill)}"/>`); },
    stroke() { out.push(`<path d="${d}" fill="none" stroke="${esc(cur.stroke)}" stroke-width="${cur.lw}"${cur.dash.length ? ` stroke-dasharray="${cur.dash.join(' ')}"` : ''}/>`); },
    fillText(t, x, y) {
      const m = /^(?:(\d+)\s+)?(\d+)px\s+(.*)$/.exec(cur.font) || [];
      out.push(`<text x="${num(x + cur.tx)}" y="${num(y + cur.ty)}" font-size="${m[2] || 14}" font-weight="${m[1] || 400}" font-family="${esc((m[3] || 'sans-serif').replace(/"/g, "'"))}" fill="${esc(cur.fill)}" dominant-baseline="${cur.base === 'middle' ? 'central' : 'alphabetic'}">${esc(t)}</text>`);
    }
  };
  return c;
}
export function toSVG(L, P, C, FF) {
  const g = svgCtx(); draw(g, L, P, C, FF);
  return `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" width="${P.cw}" height="${P.ch}" viewBox="0 0 ${P.cw} ${P.ch}">\n${g.out.join('\n')}\n</svg>\n`;
}
/** 最小的 PDF 写入器：一页、一张 JPEG 图铺满；页面单位按 1 像素 = 1 点，单边不超过 14400 点（PDF 的上限） */
export function makePdf(jpeg, pw, ph, cw, ch) {
  const k = Math.min(1, 14400 / Math.max(cw, ch)), W = +(cw * k).toFixed(2), H = +(ch * k).toFixed(2), enc = new TextEncoder(), parts = [], off = [];
  let len = 0; const put = b => { const u = typeof b === 'string' ? enc.encode(b) : b; parts.push(u); len += u.length; };
  const obj = (n, body, stream) => { off[n] = len; put(`${n} 0 obj\n${body}\n`); if (stream) { put('stream\n'); put(stream); put('\nendstream\n'); } put('endobj\n'); };
  put('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
  obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
  obj(2, '<< /Type /Pages /Kids [3 0 R] /Count 1 >>');
  obj(3, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>`);
  obj(4, `<< /Type /XObject /Subtype /Image /Width ${pw} /Height ${ph} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>`, jpeg);
  const content = `q ${W} 0 0 ${H} 0 0 cm /Im0 Do Q`;
  obj(5, `<< /Length ${content.length} >>`, content);
  const xref = len; put(`xref\n0 6\n0000000000 65535 f \n`);
  for (let i = 1; i <= 5; i++) put(String(off[i]).padStart(10, '0') + ' 00000 n \n');
  put(`trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  const out = new Uint8Array(len); let p = 0; for (const u of parts) { out.set(u, p); p += u.length; }
  return out;
}
/** 画到真画布并取出：太大（或浏览器不肯出）就缩一半再试 */
export async function render(L, C, FF, { type = 'image/png', q, scale = 2 } = {}) {
  let P = plan(L.w, L.h, { scale });
  for (let i = 0; i < 4; i++) {
    const cv = document.createElement('canvas'); cv.width = P.pw; cv.height = P.ph;
    const g = cv.getContext('2d');
    if (g) {
      g.scale(P.pw / P.cw, P.ph / P.ch); draw(g, L, P, C, FF);
      const blob = await new Promise(r => cv.toBlob(r, type, q));
      if (blob && blob.size > 0) return { blob, P };
    }
    P = plan(L.w, L.h, { scale: P.scale / 2 });
  }
  throw new Error('画不出来');
}
export const toB64 = blob => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1] || ''); r.onerror = () => no(r.error); r.readAsDataURL(blob); });
