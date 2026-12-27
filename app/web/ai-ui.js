// 第三批 C：新建三入口、一句话生成整张图（保留/重试/丢弃）、右键 AI 一键动作与提案卡片
// 浮层复用 #menu，改动列表复用右栏的 <dl><del>was</del> / now 那套（changeList），颜色只用现有令牌。
import { icon } from './icons.js';

const CSS = `
#ai-bar{position:fixed;left:50%;top:12px;transform:translateX(-50%);z-index:3;padding:5px 8px;display:flex;align-items:center;gap:6px;max-width:calc(100% - 24px)}
#ai-bar span{font-size:13px;color:var(--ink);white-space:nowrap;padding:0 4px}
#ai-bar .icon-btn{color:var(--ai)}#ai-bar .icon-btn:hover{color:var(--ink)}
#menu:has(.ai-in),#menu:has(.ai-card){width:min(460px,calc(100% - 24px));max-width:min(480px,calc(100% - 24px));padding:10px}
#menu .ai-in{display:block;width:100%;height:44px;padding:0 10px;font:inherit;font-size:16px;border:1px solid var(--line);border-radius:8px;outline:0;background:var(--paper);color:var(--ink)}
#menu .ai-in:focus{border-color:var(--ai)}
#menu .ai-ops{display:flex;flex-wrap:wrap;gap:4px;margin-top:6px}
#menu .ai-ops button.mi{width:auto;flex:1 1 30%;min-height:44px;justify-content:center;color:var(--ai)}
#menu .ai-ops button.mi svg{color:var(--ai)}
#menu .ai-card{width:100%;max-height:min(52vh,440px);overflow:auto}
#menu .ai-card dl{margin:6px 0;border:1px solid var(--line);border-radius:10px;padding:8px 11px}
#menu .ai-card dd{margin:4px 0 0;white-space:pre-wrap;overflow-wrap:anywhere;font-size:14px}
#menu .ai-card del{color:var(--soft)}#menu .ai-card hr{border:0;border-top:1px solid var(--hair);margin:8px 0}
#menu .ai-card .ai-row{display:flex;align-items:center;gap:4px;margin-top:6px}
#menu .ai-card .ai-row button{min-height:36px;padding:4px 9px;color:var(--ai)}#menu .ai-card .ai-row button:last-child{color:var(--soft)}
#menu .ai-long{height:min(40vh,300px);padding:10px;resize:none;line-height:1.5}
#menu .ai-hint{display:block;color:var(--soft);margin:4px 2px}
#menu .ai-card .ai-dash{border:1.5px dashed var(--ai);border-radius:10px;padding:8px 11px;margin:6px 0;white-space:pre-wrap;overflow-wrap:anywhere;font-size:14px;background:var(--ai-bg)}
#menu .ai-card small{display:block;color:var(--soft);margin:4px 0}
@media(pointer:coarse){#ai-bar .icon-btn{width:44px;height:44px}#menu .ai-card .ai-row button{min-height:44px}}
`;
/** 右栏改动列表与提案卡片共用的那一个组件：was 与 now 对照，可附每行动作按钮 */
export function changeList(changes, actions) {
  const d = document.createElement('dl');
  changes.forEach((c, i) => {
    if (i) d.append(document.createElement('hr'));
    if (c.was) { const a = document.createElement('dd'), del = document.createElement('del'); del.textContent = c.was; a.append(del); d.append(a); }
    if (c.now) { const b = document.createElement('dd'); b.textContent = c.now; d.append(b); }
    if (c.sub) { const s = document.createElement('small'); s.textContent = c.sub; d.append(s); }
    const acts = actions?.[i]; if (acts?.length) {
      const row = document.createElement('div'); row.className = 'ai-row';
      for (const x of acts) { const b = document.createElement('button'); b.textContent = x.name; b.onclick = x.run; row.append(b); }
      d.append(row);
    }
  });
  return d;
}

export default function (S) {
  document.head.append(Object.assign(document.createElement('style'), { textContent: CSS }));
  const el = S.el, bar = el('div'); bar.id = 'ai-bar'; bar.className = 'float'; bar.hidden = true; document.body.append(bar);
  const btn = (ic, name, run) => { const b = el('button'); b.className = 'icon-btn'; b.innerHTML = icon(ic, 17); b.dataset.tip = name; b.setAttribute('aria-label', name); b.onclick = run; return b; };
  const close = () => { S.shut(); if (S.cv) S.cv.focus(); };
  let draft = null, job = '', proposal = null, rels = null, progress = null;

  function centerMenu(note, build) {
    const M = S.$('#menu'); M.className = 'float'; M.replaceChildren(); if (note) M.append(el('p', '', note));
    build(M); M.hidden = false; M.style.left = '50%'; M.style.top = '50%'; M.style.transform = 'translate(-50%,-50%)';
    M.focus(); return M;
  }
  function setBar(kind) {
    bar.replaceChildren();
    if (!kind) { bar.hidden = true; return; }
    bar.hidden = false;
    if (kind === 'busy') {
      bar.append(el('span', '', progress ? 'AI 正在读长文：第 ' + Math.min(progress.done + 1, progress.total) + ' / ' + progress.total + ' 段' : 'AI 正在想…'), btn('x', '停下', () => S.post('ai-cancel', { job }).catch(() => undefined)));
    } else if (kind === 'rels' && rels) {
      bar.append(el('span', '', '关联建议 ' + rels.items.length + ' 条'),
        btn('list-checks', '逐条看', () => showRels()),
        btn('check-check', '全部采纳', () => void adoptRels(rels.items.map(x => x.id))),
        btn('x', '放弃', dropRels));
    } else if (kind === 'draft' && draft) {
      const n = liveIds().length;
      if (!n) { draft = null; return setBar(null); }
      if (draft.kind === 'review') bar.append(el('span', '', '批注 ' + n + ' 条'),
        btn('check-check', '全部留作待决定', keepAll),
        btn('sticky-note', '全部转成备注', () => void reviewNote(liveIds().map(id => S.getNode(id)))),
        btn('trash-2', '丢弃', discard));
      else bar.append(el('span', '', '草稿 ' + n + ' 条'),
        btn('check-check', '全部留下', keepAll),
        btn('rotate-ccw', '重新生成', retry),
        btn('trash-2', '丢弃', discard));
    }
  }
  const barKind = () => draft ? 'draft' : rels ? 'rels' : job ? 'busy' : null;
  const liveIds = () => draft ? draft.ids.filter(id => { const n = S.getNode(id); return n && !n.gone && n.pend; }) : [];
  function refreshDraft() { if (draft && !liveIds().length) draft = null; setBar(job ? 'busy' : barKind()); }

  function handWrite(text, parent) {
    const p = parent && S.alive(parent) ? parent : S.root;
    const n = S.mk(text.slice(0, 80) || '新的图'); S.weigh(n); S.addTo(p, [n], null); S.edit(n, true);
  }
  async function runGen(text, mode, parent, newMap, title) {
    const p = parent && S.alive(parent) ? parent : S.root;
    if (!(await S.seeAi())) return S.say('没连上想到的服务，稍等几秒');
    if (!S.ais().list.length) return S.say('没连上 AI，到右栏选一家');
    job = 'g' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    setBar('busy');
    let r;
    try { r = await S.post('ai-generate', { input: text, title, mode, parent: p.id, newMap, job }); }
    catch { r = { bad: '没连上想到的服务，稍等几秒' }; }
    job = ''; progress = null;
    if (r.cut) S.say('超过 6 万字，只取前 6 万字');
    if (r.bad) { setBar(draft ? 'draft' : null); return S.say(r.bad); }
    draft = { batch: r.batch, ids: r.ids || [], mapId: r.mapId, input: text, title, mode, parent: p.id, newMap, ai: r.ai };
    refreshDraft();
  }
  function newDialog(parent, mode = 'logic') {
    const M = centerMenu('', m => {
      const input = el('input'); input.className = 'ai-in'; input.id = 'ai-in'; input.autocomplete = 'off';
      input.placeholder = '这张图想想什么？一句话，或粘贴一段文字';
      const ops = el('div'); ops.className = 'ai-ops';
      const opt = (ic, name, run) => { const b = el('button'); b.className = 'mi'; b.innerHTML = icon(ic, 16); b.append(el('span', '', name)); b.onclick = () => { close(); run(); }; return b; };
      const go = (how) => { const t = input.value.trim(); if (!t) return input.focus(); close(); if (how === 'hand') handWrite(t, parent); else if (how === 'import') S.importTo(parent || S.root); else void runGen(t, mode, parent, true); };
      input.onkeydown = e => {
        if (e.isComposing || e.keyCode === 229) return;
        if (e.key === 'Escape') { e.stopPropagation(); close(); }
        else if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); go((e.metaKey || e.ctrlKey) ? 'ai' : 'hand'); }
      };
      ops.append(opt('square-pen', '手写', () => go('hand')), opt('sparkles', 'AI 生成', () => go('ai')), opt('clipboard-paste', '粘贴长文', () => longDialog(parent, mode)), opt('file-text', '选文件', () => pickFile(parent, mode)), opt('layout-template', '从模板', () => S.templates?.pick(parent || S.root)), opt('upload', '导入', () => go('import')));
      m.append(input, ops); setTimeout(() => input.focus(), 0);
    });
    return M;
  }
  /** 粘贴长文：一个大文本框，AI 先切块再逐段提炼 */
  function longDialog(parent, mode = 'logic') {
    setTimeout(() => centerMenu('', m => {
      const box = el('textarea'); box.className = 'ai-in ai-long'; box.id = 'ai-long'; box.placeholder = '把长文粘贴到这里（上限 6 万字，AI 先切块再逐段提炼，每条记着出自第几段）';
      const hint = el('small', '', '还没有字'); hint.className = 'ai-hint';
      box.oninput = () => { const n = box.value.trim().length; hint.textContent = n ? n + ' 字' + (n > 3000 ? '，约 ' + Math.ceil(n / 3000) + ' 段' : '') + (n > 60000 ? '（超出的部分不要）' : '') : '还没有字'; };
      const ops = el('div'); ops.className = 'ai-ops';
      const opt = (ic, name, run) => { const b = el('button'); b.className = 'mi'; b.innerHTML = icon(ic, 16); b.append(el('span', '', name)); b.onclick = run; return b; };
      const go = () => { const t = box.value.trim(); if (!t) return box.focus(); close(); void runGen(t, mode, parent, true, t.split('\n')[0].replace(/^[#>*\-\s]+/, '').slice(0, 30)); };
      box.onkeydown = e => { if (e.isComposing || e.keyCode === 229) return; if (e.key === 'Escape') { e.stopPropagation(); close(); } else if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); go(); } };
      ops.append(opt('sparkles', 'AI 生成', go), opt('x', '取消', close));
      m.append(box, hint, ops); setTimeout(() => box.focus(), 0);
    }), 0);
  }
  const b64 = buf => { let s = ''; const u = new Uint8Array(buf); for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(s); };
  /** 选文件：txt、md 直接读，docx 等交本机转换；PDF 由服务端用 macOS 自带的 PDFKit 抽字（图片版、加密的会说明） */
  function pickFile(parent, mode = 'logic') {
    const i = document.createElement('input'); i.type = 'file'; i.accept = '.txt,.md,.markdown,.docx,.doc,.rtf,.odt,.pdf';
    i.onchange = async () => {
      const f = i.files?.[0]; if (!f) return;
      const name = f.name.replace(/\.[^.]+$/, '');
      let text = '';
      if (/\.(txt|md|markdown)$/i.test(f.name)) text = await f.text();
      else {
        if (f.size > 12e6) return S.say('文件太大了（上限 12 MB）');
        S.say('正在读「' + f.name + '」…');
        const r = await S.post('extract-text', { name: f.name, data: b64(await f.arrayBuffer()) }).catch(() => ({ bad: '没连上想到的服务，稍等几秒' }));
        if (r.bad) return S.say(r.bad);
        text = r.text;
      }
      if (!text.trim()) return S.say('文件里没有字');
      void runGen(text, mode, parent, true, name.slice(0, 30));
    };
    i.click();
  }
  function pasteDialog(text, target) {
    const M = centerMenu('这段字没有缩进，怎么贴？', m => {
      const ops = el('div'); ops.className = 'ai-ops';
      const opt = (ic, name, run) => { const b = el('button'); b.className = 'mi'; b.innerHTML = icon(ic, 16); b.append(el('span', '', name)); b.onclick = () => { close(); run(); }; return b; };
      ops.append(opt('clipboard-paste', '按行贴成一枝', () => {
        const ns = S.K.parse(text); if (ns.length) S.addTo(target || S.sel, ns);
      }), opt('sparkles', '让 AI 提炼成图', () => void runGen(text, 'logic', target || S.sel, false)));
      m.append(ops);
    });
    return M;
  }
  const noIndent = t => !t.split('\n').some(l => /^[ \t]+/.test(l));
  function onPasteLong(text, target) {
    const t = String(text ?? '').trim();
    if (!t || !noIndent(t)) return false;
    const lines = t.split('\n').filter(l => l.trim());
    if (t.length <= 400 && lines.length <= 3) return false;
    pasteDialog(t.slice(0, 60000), target); return true;
  }
  async function dropText(file, target) {
    if (!/\.(txt|md|markdown)$/i.test(file?.name ?? '')) return false;
    let t = await file.text(); if (t.length > 60000) { t = t.slice(0, 60000); S.say('超过 6 万字，只取前 6 万字'); }
    if (noIndent(t)) pasteDialog(t.trim(), target || S.root);
    else { const ns = S.K.parse(t); if (ns.length) S.addTo(target || S.root, ns); }
    return true;
  }
  function showProposal(p) {
    proposal = p;
    const render = () => {
      if (!proposal) return;
      const M = centerMenu('建议（不改原文，采纳才算数）', m => {
        const card = el('div'); card.className = 'ai-card';
        card.append(changeList(proposal.items.map(x => ({ was: x.was, now: x.now })), proposal.items.map(x => [
          { name: '采纳', run: () => void adopt([x.id]) }, { name: '忽略', run: () => { proposal.items = proposal.items.filter(y => y.id !== x.id); render(); } }
        ])));
        const ops = el('div'); ops.className = 'ai-ops'; const all = el('button'); all.className = 'mi';
        all.innerHTML = icon('check-check', 16); all.append(el('span', '', '全部采纳'));
        all.onclick = () => void adopt(proposal.items.map(x => x.id)); ops.append(all);
        m.append(card, ops);
      });
      M.style.top = '46%';
    };
    render();
  }
  async function adopt(ids) {
    if (!proposal || !ids.length) return;
    const r = await S.post('ai-action-apply', { key: proposal.key, adopt: ids }).catch(() => ({ bad: '没连上，软件没反应' }));
    if (r.bad) return S.say(r.bad);
    proposal.items = proposal.items.filter(x => !ids.includes(x.id));
    if (!proposal.items.length) { proposal = null; close(); }
    else showProposal(proposal);
    if (r.n) S.say('采纳了 ' + r.n + ' 处，可撤销', null, ['撤销', () => S.post('undo-ai', { batch: r.batch })]);
  }
  function showNote(note, node) {
    const had = !!node.note;
    centerMenu('建议备注（写入才算数）', m => {
      const card = el('div'); card.className = 'ai-card';
      card.append(el('b', '', node.t), el('div', 'ai-dash', note.text));
      if (had) card.append(el('small', '', '这条已有备注，写入会接在原备注后面，不覆盖'));
      const ops = el('div'); ops.className = 'ai-ops';
      const opt = (ic, name, run) => { const b = el('button'); b.className = 'mi'; b.innerHTML = icon(ic, 16); b.append(el('span', '', name)); b.onclick = run; return b; };
      ops.append(opt('check', '写入备注', async () => {
        const r = await S.post('ai-action-apply', { key: note.key }).catch(() => ({ bad: '没连上，软件没反应' }));
        close(); if (r.bad) return S.say(r.bad);
        S.say('备注写入了，可撤销', null, ['撤销', () => S.post('undo-ai', { batch: r.batch })]);
      }), opt('x', '放弃', close));
      m.append(card, ops);
    }).style.top = '46%';
  }
  function setRels(p, node) {
    rels = { key: p.key, node: node.id, items: p.items.map(x => ({ ...x })) };
    S.sug?.(rels.items); refreshDraft(); showRels();
  }
  function dropRels() { rels = null; S.sug?.([]); refreshDraft(); }
  function showRels() {
    if (!rels) return;
    const label = x => { const n = S.getNode(x.b); return n ? n.t : ''; };
    centerMenu('建议关联（虚线；采纳才画成真的关联线）', m => {
      const card = el('div'); card.className = 'ai-card';
      card.append(changeList(rels.items.map(x => ({ now: x.now })), rels.items.map(x => [
        { name: '采纳', run: () => void adoptRels([x.id]) },
        { name: '忽略', run: () => { rels.items = rels.items.filter(y => y.id !== x.id); S.sug?.(rels.items); if (!rels.items.length) { dropRels(); close(); } else { refreshDraft(); showRels(); } } }
      ])));
      const ops = el('div'); ops.className = 'ai-ops'; const all = el('button'); all.className = 'mi';
      all.innerHTML = icon('check-check', 16); all.append(el('span', '', '全部采纳')); all.onclick = () => void adoptRels(rels.items.map(x => x.id)); ops.append(all);
      m.append(card, ops);
    }).style.top = '46%';
  }
  async function adoptRels(ids) {
    if (!rels || !ids.length) return;
    const r = await S.post('ai-action-apply', { key: rels.key, adopt: ids }).catch(() => ({ bad: '没连上，软件没反应' }));
    if (r.bad) return S.say(r.bad);
    rels.items = rels.items.filter(x => !ids.includes(x.id)); S.sug?.(rels.items);
    if (!rels.items.length) { dropRels(); close(); } else { refreshDraft(); showRels(); }
    if (r.n) S.say('加了 ' + r.n + ' 条关联线，可撤销', null, ['撤销', () => S.post('undo-ai', { batch: r.batch })]);
  }
  async function reviewNote(nodes) {
    const ids = nodes.filter(Boolean).map(n => n.id); if (!ids.length) return;
    const r = await S.post('ai-review-note', { ids }).catch(() => ({ bad: '没连上，软件没反应' }));
    if (r.bad) return S.say(r.bad);
    S.say('转成备注了 ' + r.n + ' 条，可撤销', null, ['撤销', () => S.post('undo-ai', { batch: r.batch })]);
  }
  async function aiAction(act, node) {
    if (!node || !S.alive(node)) return;
    if (!(await S.seeAi())) return S.say('没连上想到的服务，稍等几秒');
    if (!S.ais().list.length) return S.say('没连上 AI，到右栏选一家');
    job = 'a' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); setBar('busy');
    let r; try { r = await S.post('ai-action', { act, node: node.id, job }); } catch { r = { bad: '没连上想到的服务，稍等几秒' }; }
    job = ''; progress = null; setBar(barKind());
    if (r.bad) return S.say(r.bad);
    if (r.note) return showNote(r.note, node);
    if (r.brace) return S.onBrace?.(r.brace, r.ai);
    if (act === 'rels' && r.proposal) return setRels(r.proposal, node);
    if (r.proposal) return showProposal(r.proposal);
    if (act === 'review' || act === 'review-all') {
      if (!r.ids?.length) return S.say('AI 没挑出问题');
      draft = { kind: 'review', batch: r.batch, ids: r.ids }; refreshDraft();
      return S.say('挑出 ' + r.ids.length + ' 处，虚线批注长在条目旁：可转成备注、留作待决定或不要');
    }
    S.say((act === 'gaps' ? '补了 ' : '加了 ') + (r.n ?? 0) + ' 条虚线建议，右键「留下 / 不要」');
  }
  function onAiGen(d) {
    progress = d.busy && d.total ? { done: d.done || 0, total: d.total } : null;
    if (d.busy && !job) { job = d.job; setBar('busy'); }
    else if (d.busy && job === d.job) setBar('busy');
    else if (!d.busy && job === d.job) { job = ''; progress = null; setBar(draft ? 'draft' : null); }
  }
  async function keepAll() {
    const ids = liveIds(); if (!ids.length) return;
    const r = await S.post('ai-gen-keep', { ids }).catch(() => ({ bad: '没连上' }));
    if (r.bad) S.say(r.bad); else { draft = null; setBar(null); S.say('留下了 ' + r.n + ' 条，可撤销'); }
  }
  async function retry() {
    const d = draft; if (!d) return;
    draft = null; setBar(null);
    await S.post('undo-ai', { batch: d.batch }).catch(() => undefined);
    void runGen(d.input, d.mode, S.getNode(d.parent) || S.root, d.newMap, d.title);
  }
  async function discard() {
    const d = draft; if (!d) return;
    draft = null; setBar(null);
    const r = await S.post('ai-gen-discard', { batch: d.batch, mapId: d.mapId }).catch(() => ({ bad: '没连上' }));
    if (r.bad) S.say(r.bad); else S.say('撤掉了这批草稿');
  }
  return {
    newDialog, genMode: mode => newDialog(S.home, mode), pasteDialog, onPasteLong, dropText,
    aiAction, aiAsk: n => { S.side?.openFor(n.id); setTimeout(() => S.$('#sideT')?.focus(), 80); },
    centerMenu, refreshDraft, onAiGen, reviewNote, get rels() { return rels; }, get draft() { return draft; }, get job() { return job; }, get proposal() { return proposal; }
  };
}
