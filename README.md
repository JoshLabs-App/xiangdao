# Xiangdao 想到

本地优先的思维画布，为 AI 使用而设计：用你自己的 AI 订阅、经 MCP 接入，和你一起做思维导图。

A local-first thinking canvas built for AI: bring your own AI subscription, connect it over MCP, and build mind maps together with it.

你的笔记、结论、未决问题和下一步都长在同一张图上。服务只跑在你自己的电脑上，数据只留在本地；AI 经 MCP 把讨论出的结论记进图里，也可以读图、补备注、画关联线。没有你的原话作凭据的节点会标为待确认，不会冒充成定论。

## 安装与启动

需要 Node.js >= 24（直接运行 TypeScript，无需构建）。

```bash
cd app
npm start          # 打开 http://localhost:4917
```

测试（在仓库根目录运行）：

```bash
node app/test.ts
```

可选的本机配置：把 `app/agents.example.json`、`app/sources.example.json` 复制为 `app/agents.json`、`app/sources.json` 再按需修改；不提供这两个文件时，服务以空配置启动，不影响基本使用。

macOS 可选壳应用：`sh mac/build.sh <输出目录>`。

## 接入你的 AI

有两种接法，可以同时使用。

### 一、软件内调用（用你本机已登录的订阅）

「想到」会调用本机已安装并登录好的订阅制 AI 命令行工具，按顺序自动选用可用的一家，一家额度用完或未登录时自动换下一家：

- WorkBuddy（`codebuddy`）
- Claude（`claude`）
- Codex（`codex`）
- OpenCode（`opencode`）

不需要在本软件里填任何接口密钥；用的是这些工具在你电脑上的现有登录状态。

### 二、MCP 接入（让外部 AI 直接画图）

服务在本机提供 MCP 端点 `http://localhost:4917/mcp`，包含三个工具：

- `record`：把一轮讨论的结论记进图里（新增、改名、登记原话与状态）
- `read`：读取一张图（可只读某一枝），带备注、链接、标签与关联线
- `detail`：设备注、链接、颜色标签、截止日期、进度、优先级，画关联线、加概要

把端点登记进你的 AI 客户端（全局生效，任何文件夹打开都能用）：

**Claude Code**（`~/.claude.json` 的全局 `mcpServers`；只想在单个项目里用，也可以把仓库根目录的 `.mcp.json` 放进项目）：

```json
{
  "mcpServers": {
    "xiangdao": { "type": "http", "url": "http://localhost:4917/mcp" }
  }
}
```

**Codex**（`~/.codex/config.toml`）：

```toml
[mcp_servers.xiangdao]
url = "http://localhost:4917/mcp"
```

**OpenCode**：

```bash
opencode mcp add xiangdao --global --url http://localhost:4917/mcp
```

登记后可用各客户端自己的命令核对连接状态（如 `claude mcp list`、`opencode mcp list` 应显示 xiangdao 已连接）。

## 安全边界（请先读完再用）

- 服务只监听本机回环地址（127.0.0.1），**没有账号和口令**，定位是**单人、本机使用**。
- **不要**把端口暴露到局域网或公网，不要做端口转发或反向代理对外发布；同一台电脑上的其他程序可以访问这个端点。
- 软件内调用的 AI 以你本机命令行工具的现有权限运行；请只在你自己掌控的电脑上使用。

## 数据

全部数据保存在本地 SQLite 数据库（默认 `app/data/`，可用环境变量 `XIANGDAO_DB` 改位置；端口可用 `PORT` 修改，默认 4917）。不上传任何服务器。服务内置每日备份（可用 `XIANGDAO_BACKUP_DIR` 改位置）。

## 许可证

代码以 [MIT 许可证](LICENSE) 开源 © 2026 JoshLabs。

「Xiangdao 想到」「JoshLabs」名称与应用图标等品牌资产不属于 MIT 授权范围，二次发行请使用你自己的名称与美术。你用本软件处理的内容与数据，权利仍归其各自所有者。
