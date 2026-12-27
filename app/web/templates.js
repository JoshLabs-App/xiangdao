// 线二 块六：从模板新建图。内置六个只是预置的节点树（缩进文字），不做模板商店，不加库字段；
// 自己存的模板由服务端放在数据库旁边的小文件里（/templates），和内置的列在同一个入口。
import { parseOutline, toOutline } from './textree.js';
import { icon } from './icons.js';

export const BUILTIN = [
  ['决策矩阵', '选项和标准，打分，得结论', `决策矩阵
  要决定什么
    背景与目标
    必须满足的底线
  选项
    选项 A
    选项 B
    选项 C
  标准
    成本
    效果
    风险
    时间
  打分（每个选项对每条标准）
    选项 A
      成本
      效果
      风险
      时间
    选项 B
      成本
      效果
      风险
      时间
    选项 C
      成本
      效果
      风险
      时间
  结论
    选哪个
    为什么
    谁来做、什么时候`],
  ['方案对比', '各方案的利弊与风险', `方案对比
  要解决的问题
  方案一
    好处
    坏处
    风险
    需要的投入
  方案二
    好处
    坏处
    风险
    需要的投入
  方案三
    好处
    坏处
    风险
    需要的投入
  比下来
    最稳的
    最快的
    最省的
  建议
    选哪个
    没选的为什么放弃`],
  ['会议记录', '议题、结论、待办', `会议记录
  时间与参会的人
    日期
    参会
    缺席
  议程
    议题一
    议题二
    议题三
  讨论要点
    议题一
    议题二
    议题三
  已定下来的
  还没定的（要谁来定）
  待办
    谁
    做什么
    几号前
  下次会议`],
  ['读书笔记', '书的主张、章节、摘录与行动', `读书笔记
  这本书
    书名与作者
    为什么读
    一句话讲了什么
  主要观点
    观点一
    观点二
    观点三
  章节笔记
    第一章
    第二章
    第三章
  摘录
  我的想法
    同意的
    不同意的
    想不通的
  可以做的事`],
  ['项目启动', '目标、范围、人、时间、风险', `项目启动
  为什么做
    要解决的问题
    成功的样子
  范围
    要做
    不做
  谁来做
    负责人
    参与的人
    需要谁支持
  怎么做
    第一阶段
    第二阶段
    第三阶段
  时间
    关键日期
    每周同步
  风险
    可能出的问题
    怎么应对
  下一步`],
  ['周复盘', '这周做了什么、学到什么、下周做什么', `周复盘
  这周做成的
  没做成的
    原因
  学到的
    做得好的
    要改的
  遇到的卡点
  下周
    最重要的三件事
    要避开的
    要请别人帮的
  状态
    精力
    心情
    想对自己说的话`]
];
/** 一枝 -> 能存成模板的缩进文字（只存字，不存备注标签状态） */
export const branchText = n => toOutline([n]);

export default function (S) {
  let mine = [];
  const load = async () => { try { const r = await fetch('templates'); if (r.ok) mine = (await r.json()).list || []; } catch { /* 连不上就只列内置的 */ } };
  /** 用一段文字在 parent 下面长出一张图（整批一次撤销），选中它的根 */
  function make(text, parent) {
    const list = parseOutline(text); if (!list.length) return S.say('这个模板是空的');
    const build = o => { const k = S.mk(o.t, o.c.map(build), o.s || ''); S.weigh(k); return k; };
    const top = list.map(build), p = parent && S.alive(parent) ? parent : S.root;
    S.addTo(p, top, null); S.pick(top[0]); S.goto(top[0]); S.say('按模板建好了：「' + top[0].t.slice(0, 14) + '」，可撤销');
  }
  async function pick(parent) {
    await load();
    S.centerMenu('从模板新建一张图', m => {
      m.classList.add('jp');
      const el = S.el, list = el('div', 'jp-list'), hint = el('p', 'jp-hint', mine.length ? '' : '自己的模板：选中一枝，右键「存为模板…」就会出现在这里');
      const row = (ic, name, sub, run, del) => {
        const b = el('button'); b.className = 'mi'; b.innerHTML = icon(ic, 16); b.append(el('span', '', name)); if (sub) b.append(el('small', '', sub));
        b.onmousedown = e => e.preventDefault(); b.onclick = () => { S.shut(); S.cv.focus(); run(); };
        if (!del) return b;
        const w = el('div'); w.style.cssText = 'display:flex;gap:2px;align-items:center'; b.style.flex = '1'; const x = el('button'); x.className = 'icon-btn'; x.innerHTML = icon('trash-2', 16); x.setAttribute('aria-label', '删除这个模板'); x.dataset.tip = '删除这个模板';
        x.onmousedown = e => e.preventDefault(); x.onclick = async e => { e.stopPropagation(); const d = await S.post('template-del', { name: name }).catch(() => ({ bad: '没连上' })); if (d.bad) return S.say(d.bad); S.say('删掉了模板「' + name + '」'); pick(parent); };
        w.append(b, x); return w;
      };
      list.append(...BUILTIN.map(([name, desc, text]) => row('layout-template', name, desc, () => make(text, parent))));
      if (mine.length) { list.append(el('p', 'jp-hint', '自己存的')); list.append(...mine.map(t => row('file-text', t.name, '', () => make(t.text, parent), true))); }
      m.append(list, hint);
    });
  }
  /** 把选中的一枝存成自己的模板（写到本机文件，不进库） */
  function save(n) {
    if (!n || n === S.root) return;
    S.centerMenu('把这一枝存成模板（只存字和层级）', m => {
      const el = S.el, input = el('input'); input.className = 'ai-in'; input.value = n.t.slice(0, 40); input.autocomplete = 'off'; input.placeholder = '模板名字';
      const go = async () => {
        const name = input.value.trim(); if (!name) return input.focus();
        S.shut(); S.cv.focus();
        const d = await S.post('template-save', { name, text: branchText(n) }).catch(() => ({ bad: '没连上软件' }));
        S.say(d.bad ? '没存成：' + d.bad : '存好了，新建图时选「从模板」就能用');
      };
      input.onkeydown = e => { if (e.isComposing || e.keyCode === 229) return; if (e.key === 'Escape') { e.stopPropagation(); S.shut(); S.cv.focus(); } else if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); go(); } };
      m.append(input); setTimeout(() => { input.focus(); input.select(); }, 0);
    });
  }
  return { pick, save, make, load, get mine() { return mine; } };
}
