"""Run an installed Forge or NeoForge server in a fresh, loopback-only test world."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import tempfile
import time

from pipeline import CACHE, DIST, VERSIONS, TARGETS, jarname
from smoke_fabric import configure, exercise


def run(mc: str, loader: str, java: str, eula: Path, server: Path, control: bool = False):
    if (mc, loader) not in TARGETS or loader == 'fabric':
        raise ValueError(f'Unsupported FML target: {loader} {mc}')
    if not any(line.strip().lower() == 'eula=true' for line in eula.read_text('utf-8-sig').splitlines()):
        raise ValueError('Provide an existing accepted test-server eula.txt')
    mod = None if control else DIST / jarname(mc, loader)
    home = CACHE / 'smoke-fml' / loader / mc
    home.mkdir(parents=True, exist_ok=True)
    folder = Path(tempfile.mkdtemp(prefix='control-' if control else 'run-', dir=home))
    platform = 'win' if os.name == 'nt' else 'unix'
    group = 'neoforged' if loader == 'neoforge' else 'minecraftforge'
    args, = (server / 'libraries' / 'net' / group).glob(f'*/*/{platform}_args.txt')
    shutil.copytree(server / 'libraries', folder / 'libraries')
    # Forge 52's argument file launches a shim in the root of the installation.
    for shim in server.glob('forge-*-shim.jar'):
        shutil.copy2(shim, folder / shim.name)
    port, token = configure(folder, eula, mc, None, mod)
    command = [java, '-Xms256m', '-Xmx1500m', '-XX:ActiveProcessorCount=3',
               '@' + args.relative_to(server).as_posix(), 'nogui']
    print(mc, loader, folder.name, flush=True)
    with (folder / 'console.log').open('wb') as log:
        process = subprocess.Popen(command, cwd=folder, stdin=subprocess.PIPE, stdout=log, stderr=subprocess.STDOUT)
        try:
            if control:
                deadline = time.monotonic() + 240
                while process.poll() is None and time.monotonic() < deadline:
                    if 'Done (' in (folder / 'console.log').read_text('utf-8', errors='replace'):
                        break
                    time.sleep(1)
                else:
                    raise RuntimeError(f'Control server did not start: {folder}')
            else:
                report = exercise(mc, process, port, token, loader)
        finally:
            if process.poll() is None:
                try:
                    process.stdin.write(b'stop\n')
                    process.stdin.flush()
                    process.wait(timeout=80)
                except (OSError, subprocess.TimeoutExpired):
                    process.kill()
                    process.wait()
            process.stdin.close()
    text = (folder / 'console.log').read_text('utf-8', errors='replace')
    if process.returncode or not re.search(r'Saving worlds|All dimensions are saved|Saving chunks for level', text):
        raise RuntimeError(f'Unclean shutdown: {folder}')
    if control:
        print('No-mod control started and shut down cleanly:', folder / 'console.log')
        return
    report['cleanShutdown'] = True
    report['sha256'] = hashlib.sha256((folder / 'mods' / mod.name).read_bytes()).hexdigest()
    report['errors'] = [line for line in text.splitlines() if re.search(r'\b(?:ERROR|FATAL)\b', line)]
    (folder / 'report.json').write_text(json.dumps(report, indent=2), 'utf-8')
    print(json.dumps(report), flush=True)


if __name__ == '__main__':
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument('minecraft', choices=VERSIONS)
    cli.add_argument('loader', choices=['forge', 'neoforge'])
    cli.add_argument('--java', default='java')
    cli.add_argument('--eula', required=True, type=Path)
    cli.add_argument('--server', required=True, type=Path, help='Dedicated server installed with the official installer')
    cli.add_argument('--control', action='store_true', help='Run a clean startup and shutdown without any mod JARs')
    args = cli.parse_args()
    run(args.minecraft, args.loader, args.java, args.eula, args.server, args.control)
