import argparse
import ctypes
import json
import os
import subprocess
import threading
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.error import URLError
from urllib.request import ProxyHandler, build_opener
from urllib.parse import parse_qs, urlsplit
from planner_store import Planner, schedule_configured


HOST = "127.0.0.1"
PORT = 8767
ORIGIN = f"http://{HOST}:{PORT}"
STATIC = Path(__file__).resolve().parent / "desktop-index" / "dist"
RAG_PYTHON = Path(os.environ.get("RAG_SYNC_PYTHON", ""))
SYNC_SCRIPT = Path(__file__).resolve().parent / "rag_sync.py"
HEALTH_PATH = "/desktop-index-health"
HEALTH_BODY = b"desktop-index-local"
ROUTES = {
    "/": ("index.html", "text/html; charset=utf-8"),
    "/index.html": ("index.html", "text/html; charset=utf-8"),
    "/files.html": ("files.html", "text/html; charset=utf-8"),
    "/study.js": ("study.js", "text/javascript; charset=utf-8"),
    "/study.css": ("study.css", "text/css; charset=utf-8"),
    "/style.css": ("style.css", "text/css; charset=utf-8"),
    "/app.js": ("app.js", "text/javascript; charset=utf-8"),
    "/sw.js": ("sw.js", "text/javascript; charset=utf-8"),
    "/app.webmanifest": ("app.webmanifest", "application/manifest+json; charset=utf-8"),
    "/icon-192.png": ("icon-192.png", "image/png"),
    "/icon-512.png": ("icon-512.png", "image/png"),
    "/planner": ("planner.html", "text/html; charset=utf-8"),
    "/planner.html": ("planner.html", "text/html; charset=utf-8"),
    "/planner.js": ("planner.js", "text/javascript; charset=utf-8"),
    "/planner.css": ("planner.css", "text/css; charset=utf-8"),
    "/upload": ("upload.html", "text/html; charset=utf-8"),
    "/upload.html": ("upload.html", "text/html; charset=utf-8"),
    "/brief": ("brief.html", "text/html; charset=utf-8"),
    "/brief.html": ("brief.html", "text/html; charset=utf-8"),
}

_sync_timer = None
_sync_lock = threading.Lock()


def run_sync():
    """把新投递的文件镜像进 rag-lab 语料并重建索引；失败只写日志，不影响上传。"""
    if not (RAG_PYTHON.is_file() and SYNC_SCRIPT.is_file()):
        return
    try:
        subprocess.Popen([str(RAG_PYTHON), str(SYNC_SCRIPT)], cwd=str(SYNC_SCRIPT.parent),
                         creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
                         stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    except OSError:
        pass


def schedule_sync(delay=20):
    """合并连续的投递，安静 20 秒后再跑一次同步。"""
    global _sync_timer
    with _sync_lock:
        if _sync_timer is not None:
            _sync_timer.cancel()
        _sync_timer = threading.Timer(delay, run_sync)
        _sync_timer.daemon = True
        _sync_timer.start()


class DesktopIndexHandler(BaseHTTPRequestHandler):
    def json_response(self, value, status=200, send_body=True):
        body = json.dumps(value, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.end_headers()
        if send_body:
            self.wfile.write(body)

    def do_POST(self):
        if self.headers.get("Host") != f"{HOST}:{PORT}" or self.headers.get("Origin") != ORIGIN:
            self.send_error(403)
            return
        path = urlsplit(self.path).path
        if path == "/api/files":
            self.store_file()
            return
        if path == "/api/brief":
            try:
                result = self.server.planner.brief(save=True)
            except (OSError, ValueError) as error:
                self.json_response({"error": str(error)}, 400)
                return
            self.json_response({"ok": True, "brief": result})
            return
        if path not in ("/api/planner", "/api/brief-journal"):
            self.send_error(404)
            return
        if self.headers.get_content_type() != "application/json":
            self.send_error(415)
            return
        try:
            length = int(self.headers.get("Content-Length", "0"))
            journal = path == "/api/brief-journal"
            if not 0 < length <= (2_000_000 if journal else 4096):
                self.send_error(413)
                return
            data = json.loads(self.rfile.read(length))
            if journal:
                self.server.planner.snapshot("journal", data)
            else:
                self.server.planner.change(data)
        except (ValueError, UnicodeError) as error:
            self.json_response({"error": str(error)}, 400)
            return
        self.json_response({"ok": True})

    def store_file(self):
        names = parse_qs(urlsplit(self.path).query).get("name") or []
        if not names:
            self.send_error(400)
            return
        try:
            length = int(self.headers.get("Content-Length", "0"))
            if not 0 < length <= 40 * 1024 * 1024:
                self.send_error(413)
                return
            info = self.server.planner.add_file(self.rfile.read(length), names[0])
            self.server.planner.recognize(info)
        except ValueError as error:
            self.json_response({"error": str(error)}, 400)
            return
        schedule_sync()
        self.json_response({"ok": True, "file": info})

    def do_HEAD(self):
        self.respond(send_body=False)

    def do_GET(self):
        self.respond(send_body=True)

    def respond(self, send_body):
        if self.headers.get("Host") != f"{HOST}:{PORT}":
            self.send_error(403)
            return
        path = urlsplit(self.path).path
        if path == HEALTH_PATH:
            body, content_type = HEALTH_BODY, "text/plain; charset=utf-8"
        elif path == "/api/planner":
            self.json_response({"tasks": self.server.planner.tasks(),
                                "gmailConfigured": schedule_configured()}, send_body=send_body)
            return
        elif path.startswith("/api/mail-files/"):
            if self.headers.get("X-Yantu-File") != "1":
                self.send_error(403)
                return
            try:
                body = self.server.planner.mail_file(path.rsplit("/", 1)[-1])
            except OSError:
                self.send_error(404)
                return
            content_type = "application/octet-stream"
        elif path == "/api/files":
            self.json_response({"files": self.server.planner.files()}, send_body=send_body)
            return
        elif path == "/api/briefs":
            self.json_response({"briefs": self.server.planner.briefs()}, send_body=send_body)
            return
        else:
            route = ROUTES.get(path)
            if not route:
                self.send_error(404)
                return
            filename, content_type = route
            try:
                body = (STATIC / filename).read_bytes()
            except OSError:
                self.send_error(404)
                return
        self.send_response(200)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store" if path.startswith("/api/") else "no-cache")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.end_headers()
        if send_body:
            self.wfile.write(body)

    def log_message(self, format, *args):
        pass


def already_running():
    opener = build_opener(ProxyHandler({}))
    try:
        with opener.open(ORIGIN + HEALTH_PATH, timeout=2) as response:
            return response.read(len(HEALTH_BODY) + 1) == HEALTH_BODY
    except (OSError, URLError):
        return False


def open_browser():
    # 可选：把本应用安装成 Chrome PWA 后，用 YANTU_CHROME_APP_ID 指定 app-id 以应用窗口打开
    app_id = os.environ.get("YANTU_CHROME_APP_ID", "").strip()
    if app_id:
        for variable in ("ProgramFiles", "ProgramFiles(x86)", "LocalAppData"):
            directory = os.environ.get(variable)
            if directory:
                chrome = Path(directory) / "Google" / "Chrome" / "Application" / "chrome_proxy.exe"
                if chrome.is_file():
                    subprocess.Popen([str(chrome), "--profile-directory=Default", "--app-id=" + app_id])
                    return
    webbrowser.open(ORIGIN + "/")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--serve-only", action="store_true")
    args = parser.parse_args()
    if not all((STATIC / filename).is_file() for filename, _ in ROUTES.values()):
        raise RuntimeError("找不到研途手记的网页文件。")
    try:
        server = ThreadingHTTPServer((HOST, PORT), DesktopIndexHandler)
    except OSError as error:
        if not already_running():
            raise RuntimeError("本地端口 8767 无法使用。") from error
        if not args.serve_only:
            open_browser()
        return

    server.planner = Planner()
    if not args.serve_only:
        threading.Thread(target=open_browser, daemon=True).start()
    with server:
        server.serve_forever()


if __name__ == "__main__":
    try:
        main()
    except (OSError, RuntimeError) as error:
        import sys

        if sys.stderr is not None:
            raise
        ctypes.windll.user32.MessageBoxW(None, str(error), "研途手记", 0x10)
