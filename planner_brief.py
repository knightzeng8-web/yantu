"""每日学习简报：生成 → 存档 → 可选发到邮箱 → 可选装成计划任务。

    python planner_brief.py                 # 生成、存档，若已配对就发信
    python planner_brief.py --no-email      # 只生成
    python planner_brief.py --install-task  # 装成每天 23:00 的计划任务
    python planner_brief.py --remove-task
    python planner_brief.py --task-status

发信复用「学习秘书」的 Google 端接口（study-secretary/pair.local.json），
不需要在本机再存一份 Gmail 凭据。日志写 planner-data/brief.log。
"""

import argparse
import json
import subprocess
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT))

from planner_store import Planner  # noqa: E402

ARCHIVE = ROOT / "planner-data" / "briefs"
PAIR = ROOT / "study-secretary" / "pair.local.json"
LOG = ROOT / "planner-data" / "brief.log"
TASK = "研途手记简报"

try:
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
except (AttributeError, OSError):
    pass


def log(message):
    line = time.strftime("%Y-%m-%d %H:%M:%S ") + message
    try:
        LOG.parent.mkdir(parents=True, exist_ok=True)
        with LOG.open("a", encoding="utf-8") as handle:
            handle.write(line + "\n")
    except OSError:
        pass
    print(line, flush=True)


def archive(day, body):
    ARCHIVE.mkdir(parents=True, exist_ok=True)
    path = ARCHIVE / f"{day}.md"
    path.write_text(body + "\n", encoding="utf-8")
    return path


def send(subject, body, brief_id):
    if not PAIR.is_file():
        return {"ok": False, "error": "没有 study-secretary/pair.local.json，跳过发信"}
    config = json.loads(PAIR.read_text(encoding="utf-8"))
    payload = {"token": config["token"], "action": "mail", "id": brief_id,
               "subject": subject, "body": body}
    request = urllib.request.Request(config["url"], json.dumps(payload).encode("utf-8"),
                                     {"Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(request, timeout=90) as response:
            result = json.load(response)
    except urllib.error.HTTPError as error:
        return {"ok": False, "error": f"HTTP {error.code}"}
    except urllib.error.URLError as error:
        return {"ok": False, "error": f"连不上 Google（{error.reason}）"}
    except json.JSONDecodeError:
        return {"ok": False, "error": "接口返回的不是 JSON（部署可能没更新）"}
    if "error" in result:
        return {"ok": False, "error": str(result["error"])}
    return {"ok": True}


def install_task(at="23:00"):
    python = Path(sys.executable).with_name("pythonw.exe")
    if not python.is_file():
        python = Path(sys.executable)
    command = (f'schtasks /Create /F /SC DAILY /ST {at} /TN "{TASK}" '
               f'/TR "\\"{python}\\" \\"{Path(__file__).resolve()}\\""')
    result = subprocess.run(command, capture_output=True, text=True,
                            encoding="utf-8", errors="replace")
    if result.returncode != 0:
        log("安装计划任务失败：" + (result.stderr or result.stdout).strip()[:300])
        return False
    log(f"已安装计划任务「{TASK}」：每天 {at} 生成简报")
    return True


def remove_task():
    result = subprocess.run(f'schtasks /Delete /F /TN "{TASK}"', capture_output=True,
                            text=True, encoding="utf-8", errors="replace")
    if result.returncode != 0:
        log("删除计划任务失败：" + (result.stderr or result.stdout).strip()[:300])
        return False
    log("已删除计划任务「" + TASK + "」")
    return True


def task_status():
    result = subprocess.run(f'schtasks /Query /TN "{TASK}" /FO LIST', capture_output=True,
                            text=True, encoding="utf-8", errors="replace")
    print((result.stdout or result.stderr).strip())
    return result.returncode == 0


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--no-email", action="store_true")
    parser.add_argument("--install-task", action="store_true")
    parser.add_argument("--remove-task", action="store_true")
    parser.add_argument("--task-status", action="store_true")
    parser.add_argument("--at", default="23:00")
    args = parser.parse_args()

    if args.install_task:
        return 0 if install_task(args.at) else 1
    if args.remove_task:
        return 0 if remove_task() else 1
    if args.task_status:
        return 0 if task_status() else 1

    brief = Planner().brief(save=True)
    day = brief["facts"]["day"]
    path = archive(day, brief["body"])
    log(f"简报已生成：{path}")
    print(brief["body"])

    if not args.no_email:
        result = send(day + " 学习简报", brief["body"], brief.get("id", day))
        log("发信：" + ("成功" if result.get("ok") else "失败 - " + result.get("error", "")))
        # 发信失败只记日志：简报本身已经生成并归档，不该让计划任务显示成红灯
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
