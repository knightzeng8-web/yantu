# Yantu (研途手记) · Local-First Study Planner

中文说明：[docs/zh-CN.md](docs/zh-CN.md)

A local-first study planning system: **one SQLite database + one local web app + one daily brief**.

Optionally connect a Gmail assistant ("Study Secretary") to pull tasks, notes, and attachments from email into the planner, and optionally connect a local RAG ([rag-lab](https://github.com/knightzeng8-web/rag-lab)) to retrieve study-material content for the brief.

There is exactly one copy of your data, kept locally in `planner-data/`; everything works without any cloud service (except the optional Gmail channel).

## Advantages (优势)

- **Local-first and private**: tasks, files, briefs, and logs live in a single local `planner-data/` directory; no account, no server, no vendor lock-in. The inbox and web app work fully offline.
- **One database, one web app, one brief**: a single SQLite file is the source of truth. The web app is served from the same repository and the daily brief is generated from the same SQL views — no synchronization between tools.
- **Near-zero dependencies**: the core runs on the Python standard library alone (Windows + Python 3.10+). No Node.js build step, no web framework, no database server to install.
- **Inbox that actually processes files**: drag files onto `/upload.html`; text is extracted from md / txt / pdf / docx, deduplicated by content SHA-256, and stored in the file library.
- **Daily brief with SQL stats + a local LLM**: `/brief.html` computes todo / overdue / done / delayed from SQL views, then a local Ollama model writes "weak points + next steps". Without Ollama, the SQL statistics still work.
- **Optional Gmail loop, minimal footprint**: email yourself a `学习秘书` command (e.g. `新增 task name`) from the same Gmail account; an Apps Script handles the fixed command set and a local worker parses free text with Ollama. Pairing secrets stay in a local, git-ignored file.
- **Optional RAG search**: uploaded material is mirrored into a [rag-lab](https://github.com/knightzeng8-web/rag-lab) corpus and re-indexed, so the brief can quote source passages.
- **Automation built in**: register login autostart with `Enable-Login.ps1`, and a 23:00 daily brief with `planner_brief.py --install-task` / `--at 23:00`.
- **Portable data**: back up or migrate by copying `planner-data/`; the Chrome PWA window option keeps the UI feeling like a native app.

## What it can do

- **Time management**: tasks (title / time / status / progress), reminder delivery status is trackable
- **Inbox** `/upload.html`: drag files into the page → stored, text extracted (md/txt/pdf/docx), deduplicated by content sha256
- **Daily brief** `/brief.html`: SQL views compute todo / overdue / done / delayed; a local model writes "weak points + next steps"; can be generated automatically at 23:00 by a scheduled task
- **Knowledge retrieval**: uploaded material is mirrored into the rag-lab corpus and re-indexed; the brief cites source passages
- **Email assistant** `study-secretary/`: send a `学习秘书` command from Gmail → Apps Script handles fixed commands → the local worker parses free text with Ollama → reply
- **Autostart**: `Enable-Login.ps1` registers login autostart; `planner_brief.py --install-task` registers the 23:00 scheduled task

## Quick start (local mode, no Google account needed)

Requires Windows + Python 3.10+ (the core uses only the standard library). The first run creates the SQLite database in `planner-data/`.

```powershell
python desktop-index-local.pyw      # starts http://127.0.0.1:8767/
```

The left-hand navigation includes: `/` study notes · `/files.html` file library · `/upload.html` inbox · `/brief.html` brief · `/planner` time management.

Command line:

```powershell
python planner_store.py files                    # list uploaded files
python planner_store.py brief --save             # generate a brief and store it
python planner_brief.py --no-email               # generate + archive to planner-data/briefs/YYYY-MM-DD.md
python planner_brief.py --install-task --at 23:00 # register the daily scheduled task
```

"Weak points / next steps" in the brief call local Ollama (default `gemma4:12b`; override with the `STUDY_MODEL` environment variable). Without Ollama, only the SQL statistics section is produced.

## Optional: connect the Gmail assistant (Study Secretary)

See [study-secretary/README.md](study-secretary/README.md). Summary:

1. Create a Google Sheet and put its ID in `BOOK` on the first line of `study-secretary/Code.gs`
2. Paste `Code.gs` into Apps Script, add the **Gmail API v1** service, run `install`
3. Deploy as a web app (execute as: me; access: anyone), **copy the URL ending in `/exec`**
4. On the local machine run `study-secretary/Start.cmd` to pair (URL + 64-character secret)
5. Then email yourself from the same Gmail account: subject `学习秘书`, body `新增 task name`, etc.

The pairing secret is stored only locally in `study-secretary/pair.local.json` — **never commit it** (it is in `.gitignore`).

## Optional: rag-lab retrieval

Text extracted from uploaded files is mirrored into the rag-lab corpus, which triggers a full index rebuild (BGE embeddings + BM25). Requires a local [rag-lab](https://github.com/knightzeng8-web/rag-lab) checkout and its virtual environment:

```powershell
$env:RAG_ROOT      = "C:\path\to\rag-lab"
$env:RAG_SYNC_PYTHON = "C:\path\to\rag-lab\.venv\Scripts\python.exe"
python rag_sync.py            # mirror + rebuild the index when something changed
python rag_sync.py --status
```

When not configured, the inbox still works; it simply skips retrieval synchronization.

## Repository layout

```
planner_store.py           SQLite tables / views / file library / snapshots / brief queries
desktop-index-local.pyw    local HTTP server (8767)
planner_brief.py           brief generation, archiving, emailing, scheduled task
brief_analysis.py          weak points / next steps via rag-lab BM25 + local model
rag_sync.py                inbox → rag-lab corpus → index rebuild
desktop-index/dist/        web frontend (study notes / files / inbox / brief / planner)
study-secretary/           Gmail assistant: Apps Script + local worker
open-desktop-index.cmd     shortcut to start the local server without a console window
```

## Environment variables

| Variable | Purpose | Default |
|---|---|---|
| `PLANNER_DB` | SQLite path | `planner-data/tasks.sqlite3` |
| `STUDY_MODEL` | Ollama model used for parsing / briefs | `gemma4:12b` |
| `STUDY_OLLAMA` | Ollama endpoint | `http://127.0.0.1:11434` |
| `RAG_ROOT` | rag-lab directory | sibling `rag-lab` next to the repository |
| `RAG_SYNC_PYTHON` | rag-lab venv Python | unset disables synchronization |
| `YANTU_CHROME_APP_ID` | Chrome PWA app ID for opening in an app window | default browser |

## Privacy

`planner-data/` (tasks, files, briefs, logs) and `pair.local.json` (deployment URL + secret) are ignored by git and never enter the repository. Uploaded material stays on your machine; if the email assistant is enabled, attachments travel only through your own Google Sheet / Gmail account.

## License

[MIT](LICENSE) © 2026 knightzeng8-web
