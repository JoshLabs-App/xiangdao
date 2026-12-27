// 假 AI 适配器：只给测试用（XIANGDAO_FAKE_AI=1），返回写死的大纲和建议，不依赖真 AI
import { Ais } from './ai.ts';
export const FAKE_OUTLINE = `手写与 AI 并重的思路
  产品定位
    手写为主
    AI 帮忙
  核心场景
    随手记
    整理复盘
  关键取舍
    不替人决定
    整批可撤`;
export const FAKE_ANSWERS: [RegExp, string][] = [
  [/要你给它写一段备注/, '这一条的前提是先把人群定清楚，再看做法；目前还缺少可以核对的数据，建议先找三位真实用户聊一聊，再决定投入多少。'],
  [/给出关联线建议/, '关联 [2] support | 这条能为它提供依据\n关联 [3] contra | 这条的做法和它冲突\n关联 [4] rel | 两条讲的是同一个场景'],
  [/要你挑错/, '批 [2] 含糊 | 没说清到底怎么做\n批 [3] 缺依据 | 只有结论，没有理由'],
  [/要你精简去重/, '并 [2] + [3] 为 合并后的一条\n改 [4] 为 更短的一条'],
  [/建议把这些条目分成几类/, '类：要做的\n归 [2] 到 要做的\n归 [3] 到 要做的\n类：先放的\n归 [4] 到 先放的'],
  [/要你补漏/, '加 [1] 数据丢了怎么办？\n加 [1] 离线能用吗？\n加 [1] 别人能一起改吗？'],
  [/要你总结这一枝/, '加 [1] 总结：手写为主，AI 只提建议，人来定。']
];
export function fakeAnswer(ask: string): string {
  for (const [rx, text] of FAKE_ANSWERS) if (rx.test(ask)) return text;
  return FAKE_OUTLINE;
}
export function fakeAis(): Ais {
  return new Ais([{ id: 'fake', name: '假AI', cmd: 'true', run: async (_bin, j) => ({ ok: true, text: fakeAnswer(j.ask), sid: '', err: '' }) }]);
}
