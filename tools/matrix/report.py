"""Publish verification.json and SHA256SUMS.txt after all matrix checks.

Use pipeline.py --check-rebuild, verify.py --tests, linkage.py, check_capture.py
and check_mcp.py first.
Run smoke_fabric.py / smoke_fml.py once per target, keeping each run directory.
For the known Windows DebugFile messages, supply --control with the console.log
of a fresh NeoForge 26.4 server run with an empty mods directory.
"""
from __future__ import annotations

import argparse
import json
from pathlib import Path
import re
import subprocess
import tempfile

import fabric
import neo
from package_mcp import files_to_package
from pipeline import CACHE, DIST, RELEASE, ROOT
from verify import SUITES, audit, digest, require, verify_checksums

OPERATIONS = (
    "state set_block fill_region scan_blocks execute_command tasks events snapshot "
    "terrain build pause resume undo motion_v2 request_status task_detail"
).split()
STEPS = ("worldState", "snapshot", "writeReadback", "deduplication", "undoReadback", "cleanShutdown")


def indexed(filename: str, expected: set[str]) -> dict:
    rows = json.loads((CACHE / filename).read_bytes())
    result = {r["jar"]: r for r in rows}
    require(len(result) == len(rows) and set(result) == expected, f"Incomplete or duplicate results in {filename}")
    return result


def check_console(path: Path, loader_version: str, allow_debug: bool) -> int:
    text = path.read_text("utf-8", errors="replace")
    require(loader_version in text and "Done (" in text and
            re.search(r"Saving worlds|All dimensions are saved|Saving chunks for level", text),
            f"Missing startup, loader or world save in {path}")
    errors = [line for line in text.splitlines() if re.search(r"\b(?:ERROR|FATAL)\b", line)]
    if errors:
        expected = "ERROR An exception occurred processing Appender DebugFile"
        transports = re.findall(r"processing Appender DebugFile\s+[^\n]*io\.netty\.channel\.(\w+)\.Native", text)
        require(allow_debug and len(errors) == 2 and all(line.endswith(expected) for line in errors)
                and sorted(transports) == ["epoll", "kqueue"], f"Unexpected error in {path}")
    return len(errors)


def server_result(row: dict) -> dict:
    mc, loader = row["minecraft"], row["loader"]
    base = CACHE / ("smoke-test" if loader == "fabric" else f"smoke-fml/{loader}") / mc
    reports = sorted(base.glob("run-*/report.json"), key=lambda p: p.stat().st_mtime_ns)
    require(reports, f"No server results for {row['jar']}")
    path = reports[-1]
    run = json.loads(path.read_bytes())
    folder = path.parent
    require(run["sha256"] == row["sha256"] == digest(folder / "mods" / row["jar"]),
            f"Tested JAR differs for {row['jar']}")
    require((run["minecraft"], run["loader"], run["mod"]) == (mc, row["loaderVersion"], RELEASE),
            f"Unexpected server identity in {path}")
    require(sorted(run["operations"]) == sorted(OPERATIONS) and all(run[k] is True for k in STEPS),
            f"Server capabilities or checks failed in {path}")
    mods = {row["jar"]}
    if loader == "fabric":
        row["fabricApi"] = f"{fabric.VERSIONS[mc][0]}+{mc}"
        mods.add(f"fabric-api-{row['fabricApi']}.jar")
    require({p.name for p in (folder / "mods").glob("*.jar")} == mods, f"Unexpected mods in {folder}")
    count = check_console(folder / "console.log", row["loaderVersion"], loader == "neoforge" and mc.startswith("26."))
    return dict(result="PASS", testedSha256=run["sha256"], modVersion=run["mod"],
                advertisedOperations=run["operations"], **{k: run[k] for k in STEPS},
                errorOrFatalLines=count, knownDebugFileMessages=count)


def node_tests() -> dict:
    # TAP output has stable numeric totals, independent of the terminal's locale.
    mcp = ROOT / "mcp"
    files = sorted(p.relative_to(mcp).as_posix() for p in (mcp / "test").glob("*.test.mjs"))
    proc = subprocess.run(["node", "--test", "--test-reporter=tap", *files], cwd=mcp,
                          capture_output=True, timeout=240)
    (CACHE / "node-test.log").write_bytes(proc.stdout + proc.stderr)
    require(proc.returncode == 0, "Node tests failed, see .matrix/node-test.log")
    counts = {k: int(v) for k, v in re.findall(
        r"^# (tests|pass|fail|cancelled|skipped|todo) (\d+)\s*$", proc.stdout.decode("utf-8"), re.MULTILINE)}
    require(len(counts) == 6 and counts["tests"] == counts["pass"] > 0 and
            not any(counts[k] for k in ("fail", "cancelled", "skipped", "todo")), "Incomplete Node tests")
    return counts


def mcp_result() -> dict:
    check = json.loads((CACHE / "mcp-final.json").read_bytes())
    archives = check["archives"]
    expected = {f"minecraft-mcp-server-{RELEASE}.{ext}" for ext in ("zip", "tar.gz")}
    require(check["result"] == "PASS" and check["sameContents"] is True and len(archives) == 2 and
            {a["file"] for a in archives} == expected, "MCP archive checks failed")
    for entry in archives:
        require(entry["sha256"] == digest(DIST / entry["file"]) and entry["fileCount"] == len(files_to_package())
                and entry["npmCi"] == "PASS" and entry["serverInfo"]["version"] == RELEASE
                and entry["toolCount"] == 36, f"MCP package mismatch in {entry['file']}")
        designs = entry["designs"]
        require(set(designs) == {"free-cabin.json", "free-bridge.json"} and
                all(d["result"] == "PASS" and d["writePerformed"] is False for d in designs.values()),
                "Missing offline design checks")
    check["nodeTests"] = node_tests()
    return check


def publish(control: Path | None) -> None:
    rows = audit()
    names = {r["jar"] for r in rows}
    checks = indexed("checks.json", names)
    rebuilt = indexed("rebuild.json", names)
    linkage = indexed("linkage.json", names)
    captures = indexed("capture-final.json", {r["jar"] for r in rows if r["minecraft"].startswith("26.")})
    suites = [s.split(".")[-1] for s in SUITES]
    for row in rows:
        name = row["jar"]
        require(checks[name] == dict(row, suites=suites), f"Java regression results differ for {name}")
        require(rebuilt[name]["result"] == "PASS" and
                all(rebuilt[name][k] == row[k] for k in ("sha256", "minecraft", "loader")),
                f"Rebuild evidence differs for {name}")
        row["byteIdenticalRebuild"] = True
        row["suites"] = suites
        for label, results in (("linkage", linkage), ("offlineCapture", captures)):
            if name not in results:
                continue
            test = results[name]
            require(test["result"] == "PASS" and all(test[k] == row[k] for k in ("sha256", "minecraft", "loader")),
                    f"{label} mismatch for {name}")
            row[label] = {"result": "PASS", "detail": test["detail"]}
        row["dedicatedServer"] = server_result(row)

    affected = sum(bool(r["dedicatedServer"]["errorOrFatalLines"]) for r in rows)
    report = {
        "version": RELEASE,
        "summary": {"jars": len(rows), "uniqueJars": len({r["sha256"] for r in rows}),
                    "byteIdenticalRebuilds": len(rebuilt), "dedicatedServersPassed": len(rows),
                    "javaSuiteRunsPassed": len(rows) * len(suites), "linkageChecksPassed": len(linkage),
                    "offlineCaptureChecksPassed": len(captures), "serversWithDebugFileMessages": affected},
        "scope": {
            "server": "Isolated loopback flat world. Air to gold block, replay same request, undo to air and save.",
            "operations": "The full advertised list was checked. Only the recorded actions were exercised.",
            "client": "Static linkage and Mixin target checks. 26.x also ran headless PNG and request lifecycle tests.",
            "notVerifiedAcrossMatrix": ["graphical client startup and rendering", "GPU frame capture and camera",
                                        "player controls", "client/server pairing", "third-party modpacks"],
        },
        "mcp": mcp_result(),
        "mods": rows,
    }
    if affected:
        require(control is not None and control.is_file(), "Provide --control for the Windows Netty log comparison")
        mods = control.parent / "mods"
        require(mods.is_dir() and not any(mods.iterdir()), "Control run needs an empty mods directory")
        version = neo.VERSIONS["26.4"][0]
        require(check_console(control, version, True) == 2, "Control did not reproduce the same errors")
        report["control"] = {
            "minecraft": "26.4", "loader": "neoforge", "loaderVersion": version, "mods": [],
            "startupAndSave": True, "errorOrFatalLines": 2,
            "observation": "Windows Log4j DebugFile errors during Netty kqueue and epoll probes also occurred without MCP.",
        }
    paths = {r["jar"]: r["sha256"] for r in rows}
    paths.update({a["file"]: a["sha256"] for a in report["mcp"]["archives"]})
    require(all(digest(DIST / n) == sha for n, sha in paths.items()), "Release changed during verification")
    with tempfile.TemporaryDirectory(dir=DIST) as temp:
        out = Path(temp) / "verification.json"
        out.write_bytes((json.dumps(report, indent=2, ensure_ascii=False) + "\n").encode("utf-8"))
        paths[out.name] = digest(out)
        sums = Path(temp) / "SHA256SUMS.txt"
        sums.write_bytes("".join(f"{paths[n]}  {n}\n" for n in sorted(paths)).encode("ascii"))
        out.replace(DIST / out.name)
        sums.replace(DIST / sums.name)
    verify_checksums()
    print(report["summary"], report["mcp"]["nodeTests"])


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--control", type=Path, help="NeoForge 26.4 console.log from a test without mods")
    publish(parser.parse_args().control)
