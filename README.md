# NeoCanvas · 本地无限创作画布

**NeoCanvas** 是一款面向 AI 视觉创作与短片制作的开源本地无限画布（React 19 + `@xyflow/react` + Node.js + Electron），集成节点式多模态工作流、分镜制片工作台、内置多轨视频剪辑器、技能库（Skills）、MCP Server 以及 **豆包 / ChatGPT 网页自动化 + OpenAI 兼容 API** 双模式连接。

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

---

## 核心功能

- **无限画布与 DAG 调度 (`src/`, `server/generation.mjs`, `server/domain.mjs`)**
  - 支持 `text`、`image`、`video`、`audio`、`media`、`note`、`group` 七类节点与父子分组。
  - DAG 拓扑依赖调度、批量运行（单次最多 100 节点，最多 4 画布并发）、队列暂停/恢复、节点生成历史回溯与项目打包导入导出。
- **分镜与制片工作台 (`server/production.mjs`, `server/studio-tools.mjs`)**
  - 剧本拆集拆镜、AI 自动生成分镜回写、角色/场景实体库、分镜审计与 **FCP7 XML** 工程导出。
- **内置视频剪辑器 (`server/editor.mjs`, `server/editor-asr.mjs`)**
  - 多轨时间轴剪辑、曲线变速、音频提取、内置音效合成、TTS 配音与本地语音转字幕（ASR）。
- **技能系统与 MCP 协议 (`server/skills.mjs`, `server/mcp.mjs`)**
  - 内置 15 个影视创作技能（`skills/*/SKILL.md`），支持自定义技能导入。
  - 标准 JSON-RPC 2.0 MCP Server（`POST /mcp`），暴露 16 个画布工具供外部 AI 客户端接入。
- **双模式模型接入**
  - **官网网页直连模式（Electron 桌面端）**：通过独立隔离的持久化分区（`persist:neocanvas-*`）驱动 **豆包网页版**（文字 / 生图 / 视频 + 多账号配额自动切换）与 **ChatGPT 网页版**（文字 / 生图），不读取明文密码或私密接口。
  - **API 直连模式**：
    - 文本：OpenAI 兼容 `/v1/chat/completions`（含多模态图片输入）与本地 Ollama (`/api/generate`)。
    - 画布 AI 助手：OpenAI 兼容 Function Calling（Tool Calling）。
    - 语音：OpenAI 兼容 TTS (`/v1/audio/speech`)。
    - 生图：OpenAI 兼容文生图 (`/v1/images/generations`) 与参考图编辑 (`/v1/images/edits` multipart 上传)。
    - 视频：内置 **火山方舟 / 即梦 (`volcengine`)**、**可灵 (`kling`)** 以及自定义 `generic` 异步轮询网关适配器。
    - 内置 `POST /api/settings/test` 无扣费 API 连通性检测接口；所有 API Key 均通过 Electron `safeStorage` 或本地 AES-256-GCM 加密存储，绝不返回前端。

---

## 目录结构

```text
neocanvas-local/
├── src/               # React 19 + @xyflow/react 完整前端源码
├── electron/          # Electron 主进程、豆包 & ChatGPT 网页自动化驱动
├── server/            # 本地 HTTP/SSE/MCP 服务端、DAG 调度、剪辑与制片服务
├── shared/            # 前后端共享的领域模型、时间轴、分镜与风格配置
├── skills/            # 15 个内置 AI 创作技能 (SKILL.md)
├── scripts/           # 开发、端到端测试与打包校验脚本
└── tests/             # 服务端与 API 连通性自动化测试
```

---

## 快速启动

需要 Node.js 22+ 和 npm（桌面版在 Windows x64 上完整验证）：

```bash
npm install
npm run build
npm run desktop    # 启动 Electron 桌面端（支持豆包/ChatGPT 网页登录）
# 或仅启动本地 Web 服务模式：
npm start          # 默认监听 http://127.0.0.1:43127
```

运行自动化测试：

```bash
npm test
```

> **风格示例图包说明**：约 `69.6 MB` 的内置风格示例图与缩略图未直接提交至 Git 仓库，已作为 [GitHub Release v1.0.2](https://github.com/jabouinkalikevaye-ui/neocanvas-local/releases) 附件 `style-pack-v1.0.2.zip` 提供，按需解压至 `dist/` 目录即可。

---

## 已知局限与欢迎共建

- 网页登录模式依赖豆包 / ChatGPT 官网页面结构与账号登录状态，如遇官网改版或安全验证需人工确认或更新 DOM 适配。
- 生图 API 当前仅支持文生图；视频 API 当前对接通用异步网关，欢迎 PR 扩展各厂商原生适配器。

## 开源协议

[MIT License](LICENSE)
