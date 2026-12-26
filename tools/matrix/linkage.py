"""Verify packaged Minecraft MCP JARs against the selected game namespace.

The checker is intentionally static. It parses class files with JDK 25's
``java.lang.classfile`` API, resolves referenced classes and members from the
game and loader class paths, and validates Mixin targets, injections and
shadows. It never starts Minecraft.

Run from the repository root after a build:

    py tools/matrix/linkage.py
    py tools/matrix/linkage.py --jar release-dist/minecraft-mcp-fabric-26.4-0.3.0.jar
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
from typing import Iterable

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "tools" / "matrix"))

import fabric  # noqa: E402
import neo  # noqa: E402
import pipeline  # noqa: E402

CHECKER_SOURCE = ROOT / "tools" / "matrix" / "LinkageCheck.java"
CHECKER_CLASSES = ROOT / ".matrix" / "linkage"


def parse_target(path: Path) -> tuple[str, str]:
    """Return loader and Minecraft version from a release JAR name."""
    name = path.stem
    prefix = "minecraft-mcp-"
    if not name.startswith(prefix):
        raise ValueError(f"Unexpected release JAR name: {path.name}")
    tail = name[len(prefix):]
    for loader in pipeline.LOADER:
        marker = loader + "-"
        if not tail.startswith(marker):
            continue
        versions = sorted(
            (version for version in pipeline.VERSIONS if tail.startswith(marker + version + "-")),
            key=len,
            reverse=True,
        )
        if versions:
            return loader, versions[0]
    raise ValueError(f"Cannot determine loader and Minecraft version from {path.name}")


def _ensure_game_namespace(mc: str, loader: str) -> Path:
    """Prepare the exact namespace JAR used for linkage checks."""
    home = pipeline.CACHE / mc
    pipeline.game(mc)
    if mc.startswith("26."):
        return home / "named.jar"
    if loader == "fabric":
        intermediary = home / "linkage-intermediary.jar"
        if not intermediary.is_file():
            pipeline.remap(home / "client.jar", intermediary, mc, "official", "intermediary", [])
        return intermediary
    if mc == "1.20.1":
        srg = home / "srg.jar"
        if not srg.is_file():
            pipeline.named(mc)
            pipeline.remap(home / "named.jar", srg, mc, "named", "srg", [])
        return srg
    pipeline.named(mc)
    return home / "named.jar"


def _classpath(mc: str, loader: str) -> list[Path]:
    home = pipeline.CACHE / mc
    game = _ensure_game_namespace(mc, loader)
    cp_file = home / "cp.txt"
    all_game_libs = [
        Path(item) for item in cp_file.read_text("utf-8").split(os.pathsep) if item
    ] if cp_file.is_file() else []
    if loader == "fabric":
        extras = [
            fabric.api(mc, pipeline.CACHE),
            pipeline.download(
                f"{fabric.MAVEN}fabric-loader/{fabric.LOADER}/fabric-loader-{fabric.LOADER}.jar",
                pipeline.CACHE / "libs" / f"fabric-loader-{fabric.LOADER}.jar",
            ),
            pipeline.download(
                f"{fabric.MAVEN}sponge-mixin/0.17.0+mixin.0.8.7/"
                "sponge-mixin-0.17.0+mixin.0.8.7.jar",
                pipeline.CACHE / "libs" / "mixin.jar",
            ),
        ]
    else:
        extras = [*neo.dependencies(mc, loader, pipeline.CACHE)]
        extras.append(
            pipeline.download(
                f"{fabric.MAVEN}sponge-mixin/0.17.0+mixin.0.8.7/"
                "sponge-mixin-0.17.0+mixin.0.8.7.jar",
                pipeline.CACHE / "libs" / "mixin.jar",
            )
        )
    paths: list[Path] = []
    for item in [game, *all_game_libs[1:], *extras]:
        item = Path(item)
        if item.is_file() and item not in paths:
            paths.append(item)
    return paths


def _patched_members(mc: str, loader: str) -> list[str]:
    if loader == "neoforge" and mc in ("1.21", "1.21.1"):
        return [
            "+net/minecraft/client/renderer/chunk/SectionCompiler.compile("
            "Lnet/minecraft/core/SectionPos;"
            "Lnet/minecraft/client/renderer/chunk/RenderChunkRegion;"
            "Lcom/mojang/blaze3d/vertex/VertexSorting;"
            "Lnet/minecraft/client/renderer/SectionBufferBuilderPack;"
            "Ljava/util/List;)"
            "Lnet/minecraft/client/renderer/chunk/SectionCompiler$Results;"
        ]
    return []


def _ensure_checker() -> None:
    CHECKER_CLASSES.mkdir(parents=True, exist_ok=True)
    output = CHECKER_CLASSES / "LinkageCheck.class"
    if output.is_file() and output.stat().st_mtime >= CHECKER_SOURCE.stat().st_mtime:
        return
    subprocess.run(
        [
            "javac",
            "-encoding",
            "UTF-8",
            "-proc:none",
            "-d",
            str(CHECKER_CLASSES),
            str(CHECKER_SOURCE),
        ],
        cwd=ROOT,
        check=True,
    )


def verify(jar: Path, *, timeout: int = 180) -> dict[str, object]:
    loader, mc = parse_target(jar)
    cp = _classpath(mc, loader)
    cp_file = pipeline.CACHE / mc / f"linkage-{loader}.txt"
    cp_file.parent.mkdir(parents=True, exist_ok=True)
    cp_file.write_text(
        "\n".join([*(str(path) for path in cp), *_patched_members(mc, loader)]) + "\n",
        encoding="utf-8",
    )
    command = [
        "java",
        "-Xmx700m",
        "-cp",
        str(CHECKER_CLASSES),
        "LinkageCheck",
        str(jar),
        str(cp_file),
        "8",
    ]
    try:
        completed = subprocess.run(
            command,
            cwd=ROOT,
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=timeout,
        )
        detail = (completed.stdout + completed.stderr).strip()
        result = "PASS" if completed.returncode == 0 else "FAIL"
    except Exception as error:
        detail = f"{type(error).__name__}: {error}"
        result = "ERROR"
    return {
        "jar": jar.name,
        "loader": loader,
        "minecraft": mc,
        "sha256": hashlib.sha256(jar.read_bytes()).hexdigest(),
        "result": result,
        "detail": detail,
    }


def release_jars(selected: Iterable[str] | None) -> list[Path]:
    dist = ROOT / "release-dist"
    if selected:
        values = [Path(item) for item in selected]
        return [item if item.is_absolute() else ROOT / item for item in values]
    return sorted(
        item for item in dist.glob("minecraft-mcp-*.jar")
        if item.is_file()
    )


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--jar", nargs="*", help="Specific release JAR path(s)")
    parser.add_argument(
        "--output",
        type=Path,
        default=None,
        help="JSON report path",
    )
    args = parser.parse_args()
    jars = release_jars(args.jar)
    if not jars:
        parser.error("No release JARs found")
    _ensure_checker()
    output = args.output
    if output is None:
        output = (
            ROOT / ".matrix" / "linkage-selected.json"
            if args.jar
            else ROOT / ".matrix" / "linkage.json"
        )
    report: list[dict[str, object]] = []
    for jar in jars:
        if not jar.is_file():
            report.append({"jar": str(jar), "result": "ERROR", "detail": "missing file"})
            continue
        item = verify(jar)
        report.append(item)
        print(item["result"], item["jar"], str(item["detail"]).splitlines()[-1], flush=True)
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(
        json.dumps(report, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )
    failures = [item for item in report if item.get("result") != "PASS"]
    print(f"wrote {output} ({len(report)} JARs, {len(failures)} failures)")
    return 1 if failures else 0


if __name__ == "__main__":
    raise SystemExit(main())
