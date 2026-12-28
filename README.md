# Xiangdao 想到

> **Main development repository / 开发主仓（2026-12-27 迁移定版）** — formerly `xiangdao-oss`, now `JoshLabs-App/xiangdao`. The private archive is `xiangdao-old` (frozen backup, full history + content data). This repo is code + empty structure only: B-class content (lesson/scripture text, BGM/music tracks, art packs) is never committed here — the Gate workflow (gitleaks + content check) enforces it.
>
> 本仓为开发主仓（原 `xiangdao-oss`）；私有仓 `xiangdao-old` 为冻结备份。本仓只含代码与空结构，B 类内容（讲义/经文/BGM/美术）绝不入仓，Gate 门禁自动拦截。


[English](#english) · [中文](#中文)

## English

A local-first thinking canvas: your project notes become a living graph of conclusions, open questions and next steps, served by a small Node server on your own machine with an MCP endpoint so AI assistants can record decisions into the same graph. Optional macOS shell app.

### Run / build

Requires Node.js >= 24 (runs TypeScript directly).

```bash
cd app && npm start   # node server.ts  ->  http://localhost:4917
node app/test.ts      # test suite (from repo root)
```

Optional local config: copy `app/agents.example.json` / `app/sources.example.json` to `agents.json` / `sources.json` and edit; without them the server starts with empty config. Data stays on your machine (see `XIANGDAO_DB` / `PORT` environment variables
in the source). `.mcp.json` points MCP clients at `http://localhost:4917/mcp`.
On macOS, `sh mac/build.sh <output-dir>` packages the shell app.



### License & trademark

Code is open source under the [MIT License](LICENSE) © 2026 JoshLabs.
The names “Xiangdao 想到” and “JoshLabs”, and the app icons / store artwork,
are trademarks / brand assets of JoshLabs and are **not** licensed under MIT —
forks must use their own name and artwork. Content/data you process with this
software remains its owners'.

## 中文

本地优先的思考画布：项目笔记变成一张活的图——结论、未决问题、下一步都在图上；本机一个小 Node 服务提供页面与 MCP 接口，AI 助手也能把决定记进同一张图。可选 macOS 壳应用。

### 运行 / 构建

需要 Node.js >= 24（直接运行 TypeScript）。

```bash
cd app && npm start   # node server.ts  ->  http://localhost:4917
node app/test.ts      # test suite (from repo root)
```

可选本机配置：把 `app/agents.example.json` / `app/sources.example.json` 复制为 `agents.json` / `sources.json` 再改；没有也能以空配置启动。数据只存在本机（见源码里的 `XIANGDAO_DB` / `PORT` 环境变量）。
`.mcp.json` 把 MCP 客户端指向 `http://localhost:4917/mcp`。
macOS 上 `sh mac/build.sh <输出目录>` 打包壳应用。



### 许可证与商标

代码以 [MIT 许可证](LICENSE) 开源 © 2026 JoshLabs。
“Xiangdao 想到”与“JoshLabs”名称、应用图标与商店素材是 JoshLabs 的商标/品牌资产，
**不在** MIT 授权范围内——fork 请使用自己的名称与素材。
你用本软件处理的内容/数据版权仍归其权利人。

---

See also: [SECURITY.md](SECURITY.md) · [CONTRIBUTING.md](CONTRIBUTING.md)

---

**JoshLabs 官网 / Official site: [https://joshlabs.app](https://joshlabs.app)** · Built by [JoshLabs](https://joshlabs.app)
