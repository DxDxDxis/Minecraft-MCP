"""Build the standalone MCP server ZIP and TAR.GZ with the same file layout."""
from __future__ import annotations

import argparse
import gzip
import json
from pathlib import Path
import re
import tarfile
import tempfile
import zipfile
from typing import Iterable
from urllib.parse import quote

ROOT = Path(__file__).resolve().parents[2]
MCP = ROOT / "mcp"
DIST = ROOT / "release-dist"

PUBLIC_DOCS = (
    "LICENSE",
    "LICENSE-ZH.md",
    "THIRD_PARTY_NOTICES.md",
)
MCP_DOCS = (
    "README.md",
    "README.en.md",
    "BLUEPRINTS.md",
    "PERFORMANCE.md",
    "PROGRAM.md",
    "SPATIAL.md",
)
MCP_FILES = ("package.json", "package-lock.json")
EXAMPLES = ("free-bridge.json", "free-cabin.json")


def package_metadata() -> dict:
    return json.loads((MCP / "package.json").read_text("utf-8"))


def files_to_package() -> list[tuple[Path, str]]:
    """Return source files and archive-relative paths in deterministic order."""
    selected: list[tuple[Path, str]] = []

    def add(path: Path, archive_path: str) -> None:
        if not path.is_file():
            raise FileNotFoundError(path)
        selected.append((path, archive_path.replace("\\", "/")))

    for name in PUBLIC_DOCS:
        add(ROOT / name, name)
    for name in ("COMPATIBILITY.md", "COMPATIBILITY.en.md"):
        if (ROOT / name).is_file():
            add(ROOT / name, name)
    for name in MCP_FILES + MCP_DOCS:
        add(MCP / name, name)
    for path in (MCP / "src").rglob("*.mjs"):
        if path.is_file():
            add(path, path.relative_to(MCP).as_posix())
    for name in EXAMPLES:
        add(MCP / "examples" / name, f"examples/{name}")
    return sorted(selected, key=lambda item: item[1])


def stage_files(staging: Path, files: list[tuple[Path, str]], repository: str) -> list[Path]:
    # All bundled Markdown lives at the package root. Link to source-only guides,
    # test scripts and historical screenshots in the repository.
    archive_names = {path.resolve(): name for path, name in files}
    output: list[Path] = []
    for source, relative in files:
        destination = staging / relative
        destination.parent.mkdir(parents=True, exist_ok=True)
        data = source.read_bytes()
        if source.suffix == ".md":
            def local_link(match: re.Match) -> str:
                target = (source.parent / match[1]).resolve()
                name = archive_names.get(target)
                if name is None:
                    name = repository + "/blob/main/" + quote(target.relative_to(ROOT).as_posix())
                return "](" + name + (match[2] or "") + ")"

            text = re.sub(r"\]\((?![a-zA-Z]+:|/)([^)#\s]+)(#[^)]*)?\)", local_link, data.decode("utf-8"))
            if source.parent == MCP and source.name.startswith("README"):
                text = text.replace("D:/Minecraft-MCP/mcp/src/index.mjs", f"D:/{staging.name}/src/index.mjs")
            data = text.encode("utf-8")
        destination.write_bytes(data)
        output.append(destination)
    return output


def write_zip(output: Path, root_name: str, staged: Iterable[Path], staging: Path) -> None:
    with zipfile.ZipFile(
        output,
        "w",
        compression=zipfile.ZIP_DEFLATED,
        compresslevel=9,
    ) as archive:
        for path in sorted(staged, key=lambda item: item.relative_to(staging).as_posix()):
            relative = path.relative_to(staging).as_posix()
            info = zipfile.ZipInfo(f"{root_name}/{relative}", date_time=(1980, 1, 1, 0, 0, 0))
            info.create_system = 3
            info.compress_type = zipfile.ZIP_DEFLATED
            info.external_attr = 0o100644 << 16
            archive.writestr(info, path.read_bytes())


def write_tar_gz(output: Path, root_name: str, staged: Iterable[Path], staging: Path) -> None:
    with output.open("wb") as raw:
        with gzip.GzipFile(fileobj=raw, mode="wb", filename="", mtime=0) as compressed:
            with tarfile.open(fileobj=compressed, mode="w") as archive:
                for path in sorted(staged, key=lambda item: item.relative_to(staging).as_posix()):
                    relative = path.relative_to(staging).as_posix()
                    info = archive.gettarinfo(str(path), arcname=f"{root_name}/{relative}")
                    info.uid = 0
                    info.gid = 0
                    info.uname = ""
                    info.gname = ""
                    info.mtime = 0
                    info.mode = 0o644
                    with path.open("rb") as source:
                        archive.addfile(info, source)


def build(output_dir: Path = DIST) -> tuple[Path, Path]:
    output_dir.mkdir(parents=True, exist_ok=True)
    metadata = package_metadata()
    release = metadata["version"]
    repository = metadata["homepage"].split("#")[0].rstrip("/")
    root_name = f"minecraft-mcp-server-{release}"
    files = files_to_package()
    with tempfile.TemporaryDirectory(prefix="package-mcp-", dir=output_dir) as temporary:
        staging = Path(temporary) / root_name
        staged = stage_files(staging, files, repository)
        zip_path = output_dir / f"{root_name}.zip"
        tar_path = output_dir / f"{root_name}.tar.gz"
        write_zip(zip_path, root_name, staged, staging)
        write_tar_gz(tar_path, root_name, staged, staging)
    return zip_path, tar_path


def list_members(path: Path) -> list[str]:
    if path.suffix == ".zip":
        with zipfile.ZipFile(path) as archive:
            return archive.namelist()
    with tarfile.open(path, "r:gz") as archive:
        return archive.getnames()


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output-dir", type=Path, default=DIST)
    parser.add_argument("--list", action="store_true", help="List the generated ZIP members")
    args = parser.parse_args()
    zip_path, tar_path = build(args.output_dir)
    if args.list:
        for path in (zip_path, tar_path):
            print(f"== {path} ==")
            print("\n".join(list_members(path)))
    print(f"wrote {zip_path}")
    print(f"wrote {tar_path}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
