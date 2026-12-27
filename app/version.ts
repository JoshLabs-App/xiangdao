// 版本号：每换上一版新的就加一，V001 起，连同换上的日期时间记在数据旁边（versions.json）。
import fs from 'node:fs'; import path from 'node:path';
export type Version = { n: number; at: number; sum: string };
const KEEP = 500;
export class Versions {
  private file: string; private list: Version[] = [];
  constructor(dir: string) {
    this.file = path.join(dir, 'versions.json');
    if (fs.existsSync(this.file)) {
      try { const l = JSON.parse(fs.readFileSync(this.file, 'utf8')) as unknown; this.list = Array.isArray(l) ? l as Version[] : []; } // 读到坏文件按没有记录处理（原文件改名留着），不让服务起不来
      catch (e) { console.log('versions.json 坏了，按没有记录处理：' + (e as Error).message.slice(0, 60)); try { fs.renameSync(this.file, this.file + '.坏-' + Date.now()); } catch { /* 算了 */ } this.list = []; }
    }
  }
  /** 换上了 sum 这一版。退回旧版（back）不算新的，报它原来的号 */
  use(sum: string, back = false, at = Date.now()): Version {
    const last = this.list.at(-1), was = back ? this.list.findLast(v => v.sum === sum) : last?.sum === sum ? last : undefined;
    if (was) return was;
    const v = { n: (last?.n ?? 0) + 1, at, sum }, list = [...this.list, v].slice(-KEEP);
    fs.writeFileSync(this.file + '.new', JSON.stringify(list)); fs.renameSync(this.file + '.new', this.file); this.list = list; return v; // 先写成功再认：磁盘满写不进去时内存不抢先
  }
  /** 最近几版，新的在前 */
  recent(k: number): { n: number; at: number }[] { return this.list.slice(-k).reverse().map(({ n, at }) => ({ n, at })); }
}
