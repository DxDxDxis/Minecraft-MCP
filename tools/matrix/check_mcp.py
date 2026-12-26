"""Independently install and smoke-test both MCP archives. No game is needed."""
from __future__ import annotations

import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import tarfile
import tempfile
import threading
import zipfile

ROOT = Path(__file__).resolve().parents[2]
CACHE = ROOT / ".matrix"
MCP = ROOT / "mcp"
VERSION = json.loads((MCP / "package.json").read_text("utf-8"))["version"]
PREFIX = f"minecraft-mcp-server-{VERSION}"
EXAMPLES = {"free-bridge.json": (56, 6, 72), "free-cabin.json": (162, 47, 27)}


def require(condition, message):
    if not condition:
        raise ValueError(message)


def unpack(path: Path, directory: Path) -> dict[str, str]:
    """Allow only the release manifest and verify source files before executing."""
    sources = {p.relative_to(MCP).as_posix(): p for p in (MCP / "src").rglob("*.mjs")}
    for name in ["package.json", "package-lock.json", *("examples/" + x for x in EXAMPLES)]:
        sources[name] = MCP / name
    sources["LICENSE"] = ROOT / "LICENSE"
    expected = set(sources) | {
        "COMPATIBILITY.md", "README.md", "README.en.md", "PROGRAM.md", "BLUEPRINTS.md",
        "PERFORMANCE.md", "SPATIAL.md", "LICENSE-ZH.md", "THIRD_PARTY_NOTICES.md",
    }
    if (ROOT / "COMPATIBILITY.en.md").is_file():
        expected.add("COMPATIBILITY.en.md")
    hashes = {}

    def extract(name, data):
        relative = name.removeprefix(PREFIX + "/")
        require(name == PREFIX + "/" + relative and relative in expected and relative not in hashes,
                f"Unexpected or duplicate archive entry: {name}")
        if relative in sources:
            require(data == sources[relative].read_bytes(), f"Source mismatch: {name}")
        file = directory / relative
        file.parent.mkdir(parents=True, exist_ok=True)
        file.write_bytes(data)
        hashes[relative] = hashlib.sha256(data).hexdigest()

    if path.suffix == ".zip":
        with zipfile.ZipFile(path) as archive:
            for item in archive.infolist():
                extract(item.filename, archive.read(item))
    else:
        with tarfile.open(path, "r:gz") as archive:
            for item in archive:
                require(item.isfile(), f"Unexpected TAR entry: {item.name}")
                extract(item.name, archive.extractfile(item).read())
    require(set(hashes) == expected, f"Missing files: {expected - set(hashes)}")
    for doc in directory.glob("*.md"):
        links = re.findall(r"\]\((?![a-zA-Z]+:|/)([^)#\s]+)", doc.read_text("utf-8"))
        require(set(links) <= expected, f"Broken links in {doc.name}: {set(links) - expected}")
    return hashes


def smoke(directory: Path, entry: dict) -> None:
    env = {k: v for k, v in os.environ.items() if not k.startswith("MINECRAFT_MCP_")}
    env.update(MCP_TRANSPORT="stdio", MINECRAFT_MCP_BRIDGE_URLS=",")
    npm = "npm.cmd" if os.name == "nt" else "npm"
    subprocess.run([npm, "ci", "--no-audit", "--no-fund"], cwd=directory,
                   env=env, check=True, timeout=180)
    entry["npmCi"] = "PASS"
    with subprocess.Popen(["node", "src/index.mjs"], cwd=directory, env=env,
                          stdin=subprocess.PIPE, stdout=subprocess.PIPE) as proc:
        def rpc(method, params, request_id=None):
            body = {"jsonrpc": "2.0", "method": method, "params": params}
            if request_id is not None:
                body["id"] = request_id
            proc.stdin.write(json.dumps(body).encode() + b"\n")
            proc.stdin.flush()
            if request_id is not None:
                for line in proc.stdout:
                    reply = json.loads(line)
                    if reply.get("id") == request_id:
                        require("result" in reply, f"{method}: {reply.get('error')}")
                        return reply["result"]
                raise RuntimeError(f"stdio timed out or exited during {method}")

        timer = threading.Timer(45, proc.kill)
        timer.start()
        try:
            init = rpc("initialize", {"protocolVersion": "2025-06-18", "capabilities": {},
                                      "clientInfo": {"name": "archive-check", "version": "1"}}, 1)
            entry["serverInfo"] = init["serverInfo"]
            require(init["serverInfo"] == {"name": "minecraft-mcp", "version": VERSION},
                    "Unexpected MCP identity")
            rpc("notifications/initialized", {})
            tools = rpc("tools/list", {}, 2)["tools"]
            names = {tool["name"] for tool in tools}
            entry["toolCount"] = len(tools)
            require(len(names) == len(tools) == 36, "Incorrect or duplicate tools")
            for doc in ("README.md", "README.en.md"):
                listed = set(re.findall(r"`(minecraft_\w+)`", (directory / doc).read_text("utf-8")))
                require(listed == names, f"{doc} tool list mismatch: {listed ^ names}")
            entry["designs"] = {}
            for request_id, (name, expected) in enumerate(EXAMPLES.items(), 3):
                args = json.loads((directory / "examples" / name).read_text("utf-8"))
                args["mode"] = "design"
                reply = rpc("tools/call", {"name": "minecraft_build", "arguments": args}, request_id)
                design = reply["structuredContent"]
                actual = (design["counts"]["requested"], design["supportCount"], design["clearanceCells"])
                require(not reply.get("isError") and design["ok"] and design["status"] == "designed"
                        and design["writePerformed"] is False and design["checks"]["design"] == "passed"
                        and actual == expected, f"{name} failed offline design checks: {actual}")
                entry["designs"][name] = dict(result="PASS", requested=actual[0], supportCount=actual[1],
                                              clearanceCells=actual[2], writePerformed=False)
        finally:
            timer.cancel()
            timer.join()
            proc.stdin.close()
            try:
                proc.wait(timeout=5)
            except subprocess.TimeoutExpired:
                proc.kill()
                proc.wait()


def main() -> int:
    CACHE.mkdir(exist_ok=True)
    report = {"result": "FAIL", "sameContents": False, "archives": []}
    hashes = []
    try:
        for extension in (".zip", ".tar.gz"):
            path = ROOT / "release-dist" / (PREFIX + extension)
            entry = {"file": path.name, "sha256": hashlib.sha256(path.read_bytes()).hexdigest()}
            report["archives"].append(entry)
            with tempfile.TemporaryDirectory(dir=CACHE, prefix="mcp-smoke-") as temp:
                directory = Path(temp) / PREFIX
                hashes.append(unpack(path, directory))
                entry["fileCount"] = len(hashes[-1])
                smoke(directory, entry)
        require(hashes[0] == hashes[1], "Archive members or contents differ")
        report["sameContents"] = True
        for entry in report["archives"]:
            path = ROOT / "release-dist" / entry["file"]
            require(hashlib.sha256(path.read_bytes()).hexdigest() == entry["sha256"], "Archive changed during test")
        report["result"] = "PASS"
    except Exception as error:
        report["error"] = str(error)
    text = json.dumps(report, indent=2, ensure_ascii=False)
    (CACHE / "mcp-final.json").write_text(text + "\n", encoding="utf-8")
    print(text)
    return int(report["result"] != "PASS")


if __name__ == "__main__":
    raise SystemExit(main())
