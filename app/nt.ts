// 还没接上 MCP 时用的命令：几行字从标准输入进来。用法 node app/nt.ts < 几行字；node app/nt.ts read 图名 [节点]
import fs from 'node:fs';
const [cmd, map, node] = process.argv.slice(2), name = cmd === 'read' ? 'read' : 'record';
const args = name === 'read' ? { map, node } : { text: fs.readFileSync(0, 'utf8') };
const r = await fetch(`http://localhost:${process.env.PORT ?? 4917}/mcp`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }) });
const d = await r.json() as { result?: { content: { text: string }[] }; error?: { message: string } };
console.log(d.result?.content[0]?.text ?? d.error?.message);
