"""Exercise a distribution JAR in a new loopback-only Fabric dedicated server.

Pass an existing accepted test-server EULA file. No saved world or launcher profile
is used. Run with the Java executable for the Minecraft release under test.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import secrets
import shutil
import socket
import subprocess
import tempfile
import time
import urllib.request
import uuid
import zipfile

import fabric
from pipeline import CACHE, DIST, FABRIC, RELEASE, VERSIONS, download, metadata

HOME = CACHE / "smoke-test"


def dependencies(mc: str) -> tuple[Path, list[Path], Path]:
    base = HOME / mc
    spec = metadata(mc)["downloads"]["server"]
    server = download(spec["url"], base / "server.jar", spec["sha1"])
    loader_name = f"fabric-loader-{fabric.LOADER}.jar"
    loader = download(f"{fabric.MAVEN}fabric-loader/{fabric.LOADER}/{loader_name}", CACHE / "libs" / loader_name)
    jars = [loader]
    with zipfile.ZipFile(loader) as z:
        libs = json.loads(z.read("fabric-installer.json"))["libraries"]
    for item in libs["common"] + libs["server"]:
        group, artifact, ver = item["name"].split(":")
        name = f"{artifact}-{ver}.jar"
        url = f"{item['url']}{group.replace('.', '/')}/{artifact}/{ver}/{name}"
        jars.append(download(url, HOME / "libs" / name, item["sha1"]))
    if not mc.startswith("26."):
        url = f"{FABRIC}net/fabricmc/intermediary/{mc}/intermediary-{mc}.jar"
        jars.append(download(url, base / "intermediary.jar"))
    version = f"{fabric.VERSIONS[mc][0]}+{mc}"
    name = f"fabric-api-{version}.jar"
    api = download(f"{fabric.MAVEN}fabric-api/fabric-api/{version}/{name}", CACHE / mc / "fabric-libs" / name)
    return server, jars, api


def ports() -> tuple[int, int]:
    with socket.socket() as first, socket.socket() as second:
        first.bind(("127.0.0.1", 0))
        second.bind(("127.0.0.1", 0))
        return first.getsockname()[1], second.getsockname()[1]


def configure(folder: Path, eula: Path, mc: str, api: Path | None, mod: Path | None) -> tuple[int, str]:
    shutil.copyfile(eula, folder / "eula.txt")
    (folder / "mods").mkdir()
    for jar in (mod, api):
        if jar is not None:
            shutil.copyfile(jar, folder / "mods" / jar.name)
    game, port = ports()
    token = secrets.token_hex(24)
    (folder / "config").mkdir()
    (folder / "config/minecraft-mcp.properties").write_text(
        f"network.serverPort={port}\nsecurity.token={token}\npermissions.observe=true\n"
        "permissions.world=true\npermissions.automation=true\npermissions.command=false\n"
        "permissions.player=false\npermissions.player_command=false\npermissions.player_observe=false\n", "utf-8")
    (folder / "server.properties").write_text(
        f"server-ip=127.0.0.1\nserver-port={game}\nlevel-name=smoke-{mc}\n"
        "online-mode=true\nwhite-list=true\nenforce-whitelist=true\nenable-rcon=false\nenable-query=false\n"
        "level-type=minecraft\\:flat\ngenerate-structures=false\nlevel-seed=777\n"
        'generator-settings={"layers":[{"block":"minecraft:bedrock","height":1},'
        '{"block":"minecraft:dirt","height":2},{"block":"minecraft:grass_block","height":1}],'
        '"biome":"minecraft:plains"}\n'
        "view-distance=3\nsimulation-distance=3\nspawn-protection=0\npause-when-empty-seconds=-1\n"
        "max-players=1\ndifficulty=peaceful\n", "utf-8")
    return port, token


def exercise(mc: str, process: subprocess.Popen, port: int, token: str, loader: str = "fabric") -> dict:
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    identity = {}

    def call(path: str, body: dict | None = None) -> dict:
        data = None if body is None else json.dumps({**identity, **body}).encode()
        req = urllib.request.Request(f"http://127.0.0.1:{port}{path}", data=data,
                                     headers={"Content-Type": "application/json", "X-Minecraft-MCP-Token": token})
        with opener.open(req, timeout=12) as response:
            result = json.load(response)
        if not result.get("ok"):
            raise RuntimeError(f"{path} failed: {result}")
        return result

    until = time.monotonic() + 240
    while process.poll() is None and time.monotonic() < until:
        try:
            health = call("/health")
            break
        except OSError:
            time.sleep(1)
    else:
        raise RuntimeError(f"Server did not start, exit code {process.poll()}")
    if not (health["loader"] == loader and health["minecraftVersion"] == mc and
            health["world"] == f"smoke-{mc}" and health["players"] == 0 and health["running"]):
        raise RuntimeError(f"Unexpected server identity {health}")
    identity.update(expectedInstanceId=health["instanceId"], expectedWorldSession=health["worldSession"],
                    dimension="minecraft:overworld", expectedDimension="minecraft:overworld")
    caps = call("/v1/capabilities")
    state = call("/v1/state", {})
    if caps["modVersion"] != RELEASE or not {"build", "undo", "snapshot", "terrain", "motion_v2"} <= set(caps["operations"]):
        raise RuntimeError(f"Missing bridge capabilities {caps}")
    if "minecraft:overworld" not in state["dimensions"] or state["players"]:
        raise RuntimeError(f"Unexpected test world {state}")
    # New releases can unload all spawn chunks. Load one only in the disposable test world.
    process.stdin.write(b"forceload add 0 0\n")
    process.stdin.flush()
    pos = {"x": 8, "y": 32, "z": 8}
    region = {"from": pos, "to": pos}
    for _ in range(90):
        before = call("/v1/world/snapshot", region)
        if before["known"] == 1:
            break
        time.sleep(.5)
    if before["known"] != 1 or before["palette"][0]["block"] != "minecraft:air":
        raise RuntimeError(f"Expected a loaded air block, got {before}")
    block = "minecraft:gold_block"
    edit = {"requestId": str(uuid.uuid4()), "block": block, **pos}
    wrote = call("/v1/world/set_block", edit)
    if not wrote["changed"] or wrote["oldBlock"] != "minecraft:air" or wrote["block"] != block:
        raise RuntimeError(f"Unexpected write {wrote}")
    if call("/v1/world/set_block", edit)["taskId"] != wrote["taskId"]:
        raise RuntimeError("Duplicate request changed task id")
    if call("/v1/world/snapshot", region)["palette"][0]["block"] != block:
        raise RuntimeError("Readback did not match")
    restored = call("/v1/build/undo", {"taskId": wrote["taskId"], "requestId": str(uuid.uuid4())})
    for _ in range(100):
        task = call("/v1/tasks/get", {"taskId": restored["taskId"]})
        if task["status"] == "completed":
            break
        time.sleep(.2)
    if task["status"] != "completed" or call("/v1/world/snapshot", region)["palette"][0]["block"] != "minecraft:air":
        raise RuntimeError(f"Undo failed {task}")
    return {"minecraft": mc, "loader": caps["loaderVersion"], "mod": caps["modVersion"],
            "operations": caps["operations"], "worldState": True, "snapshot": True,
            "writeReadback": True, "deduplication": True, "undoReadback": True}


def run(mc: str, java: str, eula: Path) -> None:
    mod = DIST / f"minecraft-mcp-fabric-{mc}-{RELEASE}.jar"
    if not mod.is_file():
        raise FileNotFoundError(mod)
    server, jars, api = dependencies(mc)
    folder = Path(tempfile.mkdtemp(prefix="run-", dir=HOME / mc))
    print(f"{mc} {folder.name} starting", flush=True)
    port, token = configure(folder, eula, mc, api, mod)
    command = [java, "-Xms256m", "-Xmx1400m", "-XX:ActiveProcessorCount=3",
               f"-Dfabric.gameJarPath={server}", "-cp", os.pathsep.join(map(str, jars)),
               "net.fabricmc.loader.impl.launch.server.FabricServerLauncher", "nogui"]
    with (folder / "console.log").open("wb") as log:
        process = subprocess.Popen(command, cwd=folder, stdin=subprocess.PIPE, stdout=log, stderr=subprocess.STDOUT)
        try:
            report = exercise(mc, process, port, token)
        finally:
            if process.poll() is None:
                try:
                    process.stdin.write(b"stop\n")
                    process.stdin.flush()
                    process.wait(timeout=70)
                except (OSError, subprocess.TimeoutExpired):
                    process.kill()
                    process.wait()
            process.stdin.close()
    text = (folder / "console.log").read_text("utf-8", errors="replace")
    if process.returncode != 0 or "Minecraft MCP Fabric adapter stopped" not in text:
        raise RuntimeError(f"Unclean shutdown; inspect {folder / 'console.log'}")
    report["cleanShutdown"] = True
    report["sha256"] = hashlib.sha256((folder / "mods" / mod.name).read_bytes()).hexdigest()
    report["errors"] = [line for line in text.splitlines() if re.search(r"\b(?:ERROR|FATAL)\b", line)]
    (folder / "report.json").write_text(json.dumps(report, indent=2), "utf-8")
    print(json.dumps(report), flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("minecraft", choices=VERSIONS)
    parser.add_argument("--java", default="java")
    parser.add_argument("--eula", required=True, type=Path, help="Path to an already accepted test-server eula.txt")
    args = parser.parse_args()
    if not any(line.strip().lower() == "eula=true" for line in args.eula.read_text("utf-8-sig").splitlines()):
        parser.error("Provide an existing accepted test-server eula.txt")
    run(args.minecraft, args.java, args.eula)
