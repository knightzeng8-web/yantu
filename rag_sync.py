"""把研途手记投递箱里的文件镜像进 rag-lab 语料，并按需重建索引。

由 desktop-index-local.pyw 在文件落库后拉起（也可以手动跑）：

    python rag_sync.py            # 镜像 + 有变化就重建
    python rag_sync.py --status   # 只看状态
    python rag_sync.py --force    # 强制重建

只有在镜像内容指纹变化时才重建索引；重建走 rag-lab 的 `rag.cli ingest`，
索引落盘在 rag-lab/.index。日志写 planner-data/rag-sync.log。
"""

import argparse
import hashlib
import json
import os
import sqlite3
import subprocess
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent
RAG = Path(os.environ.get("RAG_ROOT", ROOT.parent / "rag-lab"))
DB = Path(os.environ.get("PLANNER_DB", ROOT / "planner-data" / "tasks.sqlite3"))
CORPUS = Path(os.environ.get("PLANNER_RAG_CORPUS", RAG / "data" / "corpus" / "研途手记"))
STAMP = ROOT / "planner-data" / "rag-sync.json"
LOCK = ROOT / "planner-data" / "rag-sync.lock"
LOG = ROOT / "planner-data" / "rag-sync.log"

BAD = '\\/:*?"<>|\r\n\t'

try:
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    sys.stderr.reconfigure(encoding="utf-8", errors="replace")
except (AttributeError, OSError):
    pass


def rag_python():
    for candidate in (RAG / ".venv" / "Scripts" / "python.exe",):
        if candidate.is_file():
            return candidate
    return Path(sys.executable)


def log(message):
    line = time.strftime("%Y-%m-%d %H:%M:%S ") + message
    try:
        LOG.parent.mkdir(parents=True, exist_ok=True)
        with LOG.open("a", encoding="utf-8") as handle:
            handle.write(line + "\n")
    except OSError:
        pass
    print(line, flush=True)


def acquire():
    try:
        handle = os.open(LOCK, os.O_CREAT | os.O_EXCL | os.O_RDWR)
    except FileExistsError:
        try:
            if time.time() - LOCK.stat().st_mtime > 600:
                LOCK.unlink()
                return acquire()
        except OSError:
            pass
        return None
    os.write(handle, str(os.getpid()).encode())
    return handle


def release(handle):
    try:
        os.close(handle)
    except OSError:
        pass
    try:
        LOCK.unlink()
    except OSError:
        pass


def mirrored_text(row):
    title = row["name"].rsplit(".", 1)[0][:80]
    subject = row["subject"] or "未分类"
    day = time.strftime("%Y-%m-%d", time.localtime(row["added_at"]))
    return f"# {title}\n\n> 来源：研途手记投递箱 · {subject} · {day} · {row['name']}\n\n{row['text']}\n"


def mirror():
    """把 files 表里已抽取文本的条目写成 corpus 下的 markdown，删掉已消失的镜像。"""
    if not DB.is_file():
        return []
    CORPUS.mkdir(parents=True, exist_ok=True)
    connection = sqlite3.connect(f"file:{DB}?mode=ro", uri=True)
    connection.row_factory = sqlite3.Row
    rows = [row for row in connection.execute(
        "SELECT name,sha256,text,subject,added_at FROM files WHERE length(text)>0 ORDER BY added_at")]
    connection.close()

    written = []
    wanted = set()
    for row in rows:
        stem = row["sha256"][:8] + "_" + "".join("_" if ch in BAD else ch for ch in row["name"])
        target = CORPUS / (stem if stem.endswith(".md") else stem + ".md")
        wanted.add(target.name)
        body = mirrored_text(row)
        if not target.is_file() or target.read_text(encoding="utf-8", errors="ignore") != body:
            target.write_text(body, encoding="utf-8")
            written.append(target.name)
    for path in CORPUS.glob("*.md"):
        if path.name not in wanted:
            path.unlink()
    return written


def fingerprint():
    parts = []
    for path in sorted(CORPUS.glob("*.md")):
        stat = path.stat()
        parts.append(f"{path.name}:{stat.st_size}:{int(stat.st_mtime)}")
    return hashlib.sha256("\n".join(parts).encode("utf-8")).hexdigest()


def ingest():
    python = rag_python()
    environment = os.environ.copy()
    environment.update({
        "PYTHONUTF8": "1",
        "PYTHONIOENCODING": "utf-8",
        "HF_HOME": str(RAG / ".hf-cache"),
        "HF_HUB_OFFLINE": "1",
        "PYTHONPATH": str(RAG),
    })
    command = [str(python), "-m", "rag.cli", "ingest", "data/corpus"]
    started = time.time()
    log("重建索引：" + " ".join(command))
    result = subprocess.run(command, cwd=str(RAG), env=environment, capture_output=True,
                            text=True, encoding="utf-8", errors="replace")
    tail = (result.stdout or "").strip().splitlines()[-4:]
    for line in tail:
        log("  " + line)
    if result.returncode != 0:
        log("重建失败：\n" + (result.stderr or "")[-1200:])
        return False
    log("重建完成，耗时 %.1fs" % (time.time() - started))
    return True


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--status", action="store_true")
    parser.add_argument("--force", action="store_true")
    parser.add_argument("--no-ingest", action="store_true")
    args = parser.parse_args()

    state = {}
    try:
        state = json.loads(STAMP.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        pass

    if args.status:
        print(json.dumps({"stamp": state,
                          "corpus": str(CORPUS),
                          "mirrors": len(list(CORPUS.glob("*.md"))) if CORPUS.is_dir() else 0,
                          "fingerprint": fingerprint() if CORPUS.is_dir() else "",
                          "rag_python": str(rag_python())}, ensure_ascii=False, indent=2))
        return 0

    handle = acquire()
    if handle is None:
        print("已有同步在跑，跳过。")
        return 0
    try:
        written = mirror()
        current = fingerprint()
        if args.force or current != state.get("fingerprint"):
            log(f"镜像 {len(list(CORPUS.glob('*.md')))} 篇（本次写入 {len(written)} 篇）")
            if args.no_ingest:
                # 只镜像不重建时不要盖时间戳，否则下次会误判成"语料已同步"
                print("--no-ingest：跳过重建，指纹未更新。")
                return 0
            if not ingest():
                return 1
            STAMP.write_text(json.dumps({"fingerprint": current, "at": int(time.time()),
                                         "mirrors": len(list(CORPUS.glob("*.md")))},
                                        ensure_ascii=False), encoding="utf-8")
        else:
            print("语料无变化，跳过重建。")
        return 0
    finally:
        release(handle)


if __name__ == "__main__":
    raise SystemExit(main())
