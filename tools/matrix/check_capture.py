"""Test the packaged 26.x encoder and pending requests offline with JDK 25.

Run `python tools/matrix/check_capture.py` after the matrix build. This does
not start a game, capture a GPU frame, or test the actual camera or renderer.
"""
from __future__ import annotations

import concurrent.futures
import hashlib
import json
import os
from pathlib import Path
import subprocess
import tempfile

from pipeline import CACHE, DIST, ROOT, TARGETS, jarname

TEST = Path(__file__).with_name("CaptureTest.java")
REPORT = CACHE / "capture-final.json"


def check(target: tuple[str, str]) -> dict:
    mc, loader = target
    jar = DIST / jarname(mc, loader)
    row = {"jar": jar.name, "loader": loader, "minecraft": mc, "sha256": None, "result": "FAIL"}
    try:
        row["sha256"] = hashlib.sha256(jar.read_bytes()).hexdigest()
        with tempfile.TemporaryDirectory(prefix="capture-", dir=CACHE) as classes:
            # Each test uses just its own JAR and a fresh test class directory.
            commands = [
                ["javac", "-proc:none", "--release", "25", "-encoding", "UTF-8",
                 "-cp", str(jar), "-d", classes, str(TEST)],
                ["java", "-Djava.awt.headless=true", "-Xmx128m", "-cp", os.pathsep.join((classes, str(jar))),
                 "com.minecraftmcp.common.CaptureTest", str(jar)],
            ]
            for command in commands:
                process = subprocess.run(command, capture_output=True, text=True, timeout=60,
                                         cwd=ROOT, encoding="utf-8", errors="replace")
                if process.returncode:
                    raise RuntimeError((process.stdout + process.stderr).strip())
            if not process.stdout.startswith("PASS "):
                raise RuntimeError("Capture test did not report success")
            if hashlib.sha256(jar.read_bytes()).hexdigest() != row["sha256"]:
                raise RuntimeError("JAR changed while the test was running")
            row.update(result="PASS", detail=process.stdout.strip())
    except (OSError, RuntimeError, subprocess.TimeoutExpired) as error:
        row["detail"] = str(error)
    print(row["result"], jar.name, row["detail"], flush=True)
    return row


def main() -> int:
    targets = [(mc, loader) for mc, loader in TARGETS if mc.startswith("26.") and loader in ("fabric", "neoforge")]
    if not targets:
        raise RuntimeError("No 26.x release targets in the build matrix")
    CACHE.mkdir(parents=True, exist_ok=True)
    with concurrent.futures.ThreadPoolExecutor(max_workers=2) as workers:
        results = list(workers.map(check, targets))
    REPORT.write_text(json.dumps(results, indent=2) + "\n", encoding="utf-8")
    passed = sum(row["result"] == "PASS" for row in results)
    print(f"{passed}/{len(results)} passed, report at {REPORT}")
    return int(passed != len(results))


if __name__ == "__main__":
    raise SystemExit(main())
