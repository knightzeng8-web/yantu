英文说明（English README）：[../README.md](../README.md)

# 研途手记（Yantu）
考研时间规划
本地优先的学习规划系统：**一个 SQLite 库 + 一个本地网页 + 一份每日简报**。
可选接上 Gmail 助手（「学习秘书」）把任务、笔记、附件从邮件里收进来，
再可选接上本地 RAG（[rag-lab](https://github.com/knightzeng8-web/rag-lab)）把资料内容检索出来喂给简报。

数据只有一份，放在本机 `planner-data/`；不依赖任何云服务也能用（可选的 Gmail 通道除外）。

## 优势

- **本地优先、数据私有**：任务、文件、简报、日志都在本机 `planner-data/`，不依赖账号和云服务，离线可用。
- **一个库、一个网页、一份简报**：同一个 SQLite 文件是唯一数据源，网页与简报都从它读取，不用在多个工具之间同步。
- **几乎零依赖**：核心只用 Python 标准库（Windows + Python 3.10+），不用装 Node.js、Web 框架或数据库服务。
- **投递箱真的会处理文件**：拖入 md / txt / pdf / docx 后自动抽文字、按内容 SHA-256 去重并入库。
- **每日简报结合 SQL 统计与本地模型**：没有 Ollama 也能出统计部分，有 Ollama 时生成「薄弱点 + 下一步」。
- **可选 Gmail 学习秘书**：给自己发 `学习秘书` 命令，Apps Script + 本机 worker 处理；配对密钥只存本机且不进仓库。
- **可选 rag-lab 检索**：投递资料镜像进 rag-lab 并重建索引，简报可引用原文。
- **内置自动化**：登录自启与 23:00 定时简报各一条命令搞定。
- **数据可携带**：备份/迁移只需复制 `planner-data/`。

## 它能做什么

- **时间管理**：任务（标题 / 时间 / 状态 / 进度），提醒投递状态可追踪
- **投递箱** `/upload.html`：拖文件进网页 → 存盘、抽文字（md/txt/pdf/docx）、按内容 sha256 去重
- **每日简报** `/brief.html`：SQL 视图算出待办 / 逾期 / 完成 / 延迟，本地模型写「薄弱点 + 下一步」；23:00 可由计划任务自动生成
- **知识检索**：投递的资料镜像进 rag-lab 语料并重建索引，简报引用原文片段
- **邮件助手** `study-secretary/`：Gmail 发 `学习秘书` 命令 → Apps Script 处理固定口令 → 本机 worker 用 Ollama 解析自由文本 → 回执
- **自启**：`Enable-Login.ps1` 建登录自启，`planner_brief.py --install-task` 建 23:00 计划任务

## 快速开始（本地模式，不需要 Google 账号）

需要 Windows + Python 3.10+（核心只用标准库）。首次运行会在 `planner-data/` 建好 SQLite。

```powershell
python desktop-index-local.pyw      # 启动 http://127.0.0.1:8767/
```

打开后左侧是各个页面：`/` 学习手记 · `/files.html` 文件库 · `/upload.html` 投递箱 · `/brief.html` 简报 · `/planner` 时间管理。

命令行：

```powershell
python planner_store.py files                    # 列出已投递文件
python planner_store.py brief --save             # 生成简报并入库
python planner_brief.py --no-email               # 生成 + 存档到 planner-data/briefs/YYYY-MM-DD.md
python planner_brief.py --install-task --at 23:00 # 装成每日计划任务
```

简报里的「薄弱点 / 下一步」调用本机 Ollama（默认 `gemma4:12b`，可用环境变量 `STUDY_MODEL` 换模型）；
没有 Ollama 时只输出 SQL 统计部分。

## 可选：接 Gmail 助手（学习秘书）

见 [study-secretary/README.md](../study-secretary/README.md)。要点：

1. 新建一个 Google 表格，把表格 ID 填进 `study-secretary/Code.gs` 第一行的 `BOOK`
2. 把 `Code.gs` 粘进 Apps Script，添加 **Gmail API v1** 服务，运行 `install`
3. 部署为网页应用（执行身份：我；访问权限：任何人），**复制以 `/exec` 结尾的地址**
4. 本机运行 `study-secretary/Start.cmd` 配对（地址 + 64 位密钥）
5. 之后用同一 Gmail 账号给自己发信：主题 `学习秘书`，正文 `新增 任务名` 之类

配对密钥只存在本机 `study-secretary/pair.local.json`，**不要提交到仓库**（已在 `.gitignore`）。

## 可选：接 rag-lab 检索

投递的文件抽出的文字会镜像到 rag-lab 语料，并触发全量重建索引（BGE 向量 + BM25）。
需要本机已有 [rag-lab](https://github.com/knightzeng8-web/rag-lab) 及其虚拟环境：

```powershell
$env:RAG_ROOT      = "C:\path\to\rag-lab"
$env:RAG_SYNC_PYTHON = "C:\path\to\rag-lab\.venv\Scripts\python.exe"
python rag_sync.py            # 镜像 + 有变化就重建索引
python rag_sync.py --status
```

没有配置时投递箱照常工作，只是不做检索同步。

## 目录结构

```
planner_store.py           SQLite 表 / 视图 / 文件库 / 快照 / 简报数据
desktop-index-local.pyw    本地 HTTP 服务（8767）
planner_brief.py           简报生成、存档、发信、计划任务
brief_analysis.py          用 rag-lab BM25 + 本机模型生成薄弱点 / 下一步
rag_sync.py                投递箱 → rag-lab 语料 → 重建索引
desktop-index/dist/        网页前端（学习手记 / 文件库 / 投递箱 / 简报 / 时间管理）
study-secretary/           Gmail 助手：Apps Script + 本机 worker
open-desktop-index.cmd     无窗口启动本地服务的快捷方式
```

## 环境变量

| 变量 | 作用 | 默认 |
|---|---|---|
| `PLANNER_DB` | SQLite 路径 | `planner-data/tasks.sqlite3` |
| `STUDY_MODEL` | 解析 / 简报用的 Ollama 模型 | `gemma4:12b` |
| `STUDY_OLLAMA` | Ollama 地址 | `http://127.0.0.1:11434` |
| `RAG_ROOT` | rag-lab 目录 | 仓库同级的 `rag-lab` |
| `RAG_SYNC_PYTHON` | rag-lab venv 的 python | 未设置则不启用同步 |
| `YANTU_CHROME_APP_ID` | 把本应用装成 Chrome PWA 后用应用窗口打开 | 未设置则用默认浏览器 |

## 隐私

`planner-data/`（任务、文件、简报、日志）、`pair.local.json`（部署地址 + 密钥）都在 `.gitignore` 里，
不会进入仓库。投递的资料只保存在本机；如果接了邮件助手，附件会经由你自己的 Google 表格 / Gmail 账号流转。

## License

[MIT](../LICENSE) © 2026 knightzeng8-web
