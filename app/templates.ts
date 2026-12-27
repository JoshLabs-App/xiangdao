// 用户自己存的模板：一条一个小文件，放在数据库旁边的 templates 文件夹里，不进库、不改库结构。
import fs from 'node:fs'; import path from 'node:path'; import { createHash } from 'node:crypto';
export type Tpl = { name: string; text: string; at: string };
const NAME = 40, TEXT = 200_000, MAX = 200;
export class Templates {
  readonly dir: string;
  constructor(dir: string) { this.dir = dir; }
  private file(name: string): string { return path.join(this.dir, createHash('sha1').update(name).digest('hex').slice(0, 20) + '.json'); }
  list(): Tpl[] {
    let names: string[] = []; try { names = fs.readdirSync(this.dir).filter(f => /^[0-9a-f]{20}\.json$/.test(f)); } catch { return []; }
    const out: Tpl[] = [];
    for (const f of names) { try { const v = JSON.parse(fs.readFileSync(path.join(this.dir, f), 'utf8')) as Tpl; if (typeof v.name === 'string' && typeof v.text === 'string') out.push(v); } catch { /* 坏文件跳过 */ } }
    return out.sort((a, b) => (a.at < b.at ? 1 : -1)).slice(0, MAX);
  }
  /** 同名覆盖；名字空、太长、内容空或太大都不收 */
  save(name: unknown, text: unknown): string {
    const n = String(name ?? '').replace(/\s+/g, ' ').trim(), t = String(text ?? '');
    if (!n) return '模板要有名字'; if (n.length > NAME) return '名字太长（最多 ' + NAME + ' 个字）';
    if (!t.trim()) return '这一枝是空的'; if (t.length > TEXT) return '这一枝太大，存不下';
    fs.mkdirSync(this.dir, { recursive: true });
    fs.writeFileSync(this.file(n), JSON.stringify({ name: n, text: t, at: new Date().toISOString() }));
    return '';
  }
  del(name: unknown): string { const n = String(name ?? '').replace(/\s+/g, ' ').trim(); try { fs.unlinkSync(this.file(n)); return ''; } catch { return '没有这个模板'; } }
}
