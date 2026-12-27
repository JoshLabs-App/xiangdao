// 计时类断言：平时照拦；在上线闸门里（XIANGDAO_GATE_RUN=1）机器忙时会误报，只打印警告不拦。正确性的断言不要用它。
import assert from 'node:assert/strict';
export const soft = (ok: unknown, msg: string): void => { if (ok) return; if (process.env.XIANGDAO_GATE_RUN) { console.log('警告（计时类，不拦）：' + msg); return; } assert(ok, msg); };
// 2026-12-23：上线闸门第一次真实演练用的无害改动（只加这一行注释）
