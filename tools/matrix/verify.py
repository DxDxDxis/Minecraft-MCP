"""Audit the exact distribution matrix offline. --tests also runs three suites per JAR."""
from __future__ import annotations
import argparse
import concurrent.futures
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import tempfile
import tomllib
import zipfile

import fabric
import neo
from pipeline import CACHE, ROOT, DIST, RELEASE, TARGETS, LOADER, VERSIONS, download, jarname, java_version, metadata, namespace

SUITES = ('MotionChecks', 'com.minecraftmcp.common.BudgetChecks', 'com.minecraftmcp.common.LedgerChecks')
CORE = ('BuildBudget BuildGuard BuildMotion BuildQueue ClientBridge GameBridge McpConfig McpConfigScreen '
        'McpHttpServer MotionCurve MotionMesh MotionRenderer RequestLedger ServerBridge WorldSurvey').split()
REPO_URL = 'https://github.com/DxDxDxis/Minecraft-MCP'
ISSUES_URL = REPO_URL + '/issues'
EXPECTED_AUTHOR = 'DxDxDxis'


def require(condition, reason):
    if not condition:
        raise ValueError(reason)


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def inspect(mc, loader, path):
    java = java_version(mc)
    with zipfile.ZipFile(path) as z:
        names = set(z.namelist())
        require(len(names) == len(z.infolist()) and z.testzip() is None, 'duplicate entry or CRC error')
        require(all(re.fullmatch(r'[A-Za-z0-9_.$/-]+', n) and not n.startswith('/') and '..' not in n for n in names), 'unsafe entry')
        classes = {n for n in names if n.endswith('.class')}
        for c in classes:
            require(c.startswith(('com/minecraftmcp/common/', f'com/minecraftmcp/{loader}/')), f'foreign class {c}')
            require(z.read(c)[:8] == bytes.fromhex('CA FE BA BE 00 00 00') + bytes([44 + java]), f'wrong Java level for {c}')
        def check_class(name):
            require(name.replace('.', '/') + '.class' in classes, f'missing {name}')
        for c in CORE + (['ModernCapture', 'MotionFrame'] if mc.startswith('26.') else []):
            check_class('com.minecraftmcp.common.' + c)
        expected = {'minecraft_mcp.common.mixins.json', 'minecraft_mcp.client.mixins.json'}
        common = {'LICENSE', 'pack.mcmeta', 'META-INF/MANIFEST.MF', 'assets/minecraft_mcp/lang/en_us.json', 'assets/minecraft_mcp/lang/zh_cn.json'}
        if loader == 'fabric':
            meta = 'fabric.mod.json'
            raw_meta = z.read(meta).decode('utf-8')
            require('All Rights Reserved' not in raw_meta, 'Fabric manifest contains All Rights Reserved')
            data = json.loads(raw_meta)
            require(data['id'] == 'minecraft_mcp' and data['version'] == RELEASE and data['environment'] == '*', 'Fabric identity')
            require('MITNC' in str(data.get('license', '')), 'Fabric manifest missing MITNC license')
            require(data.get('authors') == [EXPECTED_AUTHOR], 'Fabric manifest authors mismatch')
            contact = data.get('contact') or {}
            require(contact.get('homepage') == REPO_URL and contact.get('sources') == REPO_URL
                    and contact.get('issues') == ISSUES_URL, 'Fabric manifest contact URLs mismatch')
            dep = data['depends']
            api, minimum = fabric.VERSIONS[mc]
            require(dep == {'java': f'>={java}', 'minecraft': mc, 'fabric-api': f'>={api}+{mc}', 'fabricloader': '>=' + minimum}, 'Fabric versions')
            for side, suffix in [('main', ''), ('client', 'Client')]:
                entry = 'com.minecraftmcp.fabric.MinecraftMcpFabric' + suffix
                require(data['entrypoints'][side] == [entry], f'wrong {side} entrypoint')
                check_class(entry)
            configs = data['mixins']
            platform = fabric.LOADER
        else:
            forge_api = loader == 'forge' or mc == '1.20.1'
            meta = 'META-INF/' + ('mods.toml' if forge_api or mc in neo.OLD_TICKS else 'neoforge.mods.toml')
            raw_meta = z.read(meta).decode('utf-8')
            require('All Rights Reserved' not in raw_meta, 'FML manifest contains All Rights Reserved')
            data = tomllib.loads(raw_meta)
            mod, = data['mods']
            require(data['modLoader'] == 'javafml' and mod['modId'] == 'minecraft_mcp' and mod['version'] == RELEASE, 'FML identity')
            require('MITNC' in str(data.get('license', '')), 'FML manifest missing MITNC license')
            require(data.get('issueTrackerURL') == ISSUES_URL, 'FML manifest issueTrackerURL mismatch')
            require(mod.get('displayURL') == REPO_URL and mod.get('authors') == EXPECTED_AUTHOR, 'FML manifest displayURL or authors mismatch')
            deps = {d['modId']: d for d in data['dependencies']['minecraft_mcp']}
            api = 'forge' if forge_api else 'neoforge'
            require(set(deps) == {'minecraft', api} and deps['minecraft']['versionRange'] == f'[{mc}]', 'wrong Minecraft or loader')
            require(all(d['side'] == 'BOTH' and (d.get('mandatory') is True or d.get('type') == 'required') for d in deps.values()), 'missing required dependency')
            platform = neo.FORGE[mc] if loader == 'forge' else neo.NEO_47 if forge_api else neo.VERSIONS[mc][0]
            def parts(v): return tuple(map(int, v.split('-')[0].split('.')))
            low, high = deps[api]['versionRange'][1:-1].split(',')
            require(parts(low) <= parts(platform) < parts(high), 'loader excluded by metadata')
            prefix = 'com.minecraftmcp.' + loader + '.' + ('Forge' if loader == 'forge' else 'NeoForge')
            for suffix in ('MinecraftMcp', 'Client'):
                check_class(prefix + suffix)
            if forge_api:
                manifest = z.read('META-INF/MANIFEST.MF').decode('ascii').replace('\r\n ', '')
                configs = next(line[14:].split(',') for line in manifest.splitlines() if line.startswith('MixinConfigs: '))
                check_class(f'com.minecraftmcp.{loader}.ForgeMotion')
                check_class(f'com.minecraftmcp.{loader}.ChannelSupport')
                if mc == '1.21.1':
                    require(not any(n.endswith(('McpHttpServer$1.class','RequestLedger$1.class')) for n in classes), 'Forge 52 anonymous Gson token')
            else:
                configs = [m['config'] for m in data['mixins']]
                if mc in neo.NEO_COMPILER: expected.add('minecraft_mcp.neoforge.mixins.json')
        require(set(configs) == expected and len(configs) == len(expected), 'unregistered or duplicate mixins')
        require(names - classes == common | expected | {meta}, 'unexpected or missing resources')
        require(z.read('LICENSE') == (ROOT / 'LICENSE').read_bytes(), 'license differs')
        pack = json.loads(z.read('pack.mcmeta'))['pack']
        require('pack_format' in pack or ('min_format' in pack and 'max_format' in pack), 'pack format')
        hooked = set()
        for name in expected:
            cfg = json.loads(z.read(name))
            require(cfg['compatibilityLevel'] == ('JAVA_17' if java == 17 else 'JAVA_21'), f'bad Mixin level in {name}')
            for side in ('mixins', 'client'):
                for mixin in cfg.get(side, []):
                    check_class(cfg['package'] + '.' + mixin)
                    require(mixin not in hooked, 'duplicate mixin')
                    hooked.add(mixin)
                    require((side == 'mixins') == (mixin in {'ChangeCaptureMixin', 'PlayerIntentMixin', 'BeforeBroadcastMixin'}), f'wrong Mixin side: {mixin}')
        hooks = {'ChangeCaptureMixin', 'PlayerIntentMixin', 'CaptureCameraMixin', 'BeforeBroadcastMixin',
                 'RenderRegionMixin', 'SectionInstalledMixin', 'CompiledMaskMixin', 'CompilerMixin'}
        if mc.startswith('26.'): hooks.update(('FrameCaptureMixin', 'ExtractMotionMixin', 'SubmitMotionMixin'))
        if len(configs) == 3: hooks.add('NeoSectionCompilerMixin')
        require(hooked == hooks, f'Mixin mismatch {hooked ^ hooks}')
        langs = []
        for lang in ('en_us', 'zh_cn'):
            name = f'assets/minecraft_mcp/lang/{lang}.json'
            lang_data = json.loads(z.read(name))
            require(lang_data == json.loads((ROOT / 'common/src/main/resources' / name).read_bytes()), 'translation drift')
            require(all(lang_data.get('gui.minecraft_mcp.' + k) for k in ('open','motion_adaptive','diagnostics','diagnostics_text')), 'missing UI key')
            langs.append(set(lang_data))
        require(langs[0] == langs[1], 'language keys differ')
        return dict(jar=path.name, minecraft=mc, loader=loader, loaderVersion=platform, java=java,
                    namespace=namespace(mc,loader), classes=len(classes), mixins=len(hooked), translations=len(langs[0]),
                    bytes=path.stat().st_size, sha256=digest(path), archive='PASS')


def run_checks(item, gson=None):
    mc = item['minecraft']
    if gson is None:
        dep, = (lib['downloads']['artifact'] for lib in metadata(mc)['libraries'] if lib['name'].startswith('com.google.code.gson:gson:'))
        gson = download(dep['url'], CACHE / 'libraries' / dep['path'], dep['sha1'])
    require(gson.is_file(), f'Missing Gson: {gson}')
    with tempfile.TemporaryDirectory(dir=CACHE) as temp:
        cp = os.pathsep.join(map(str, [temp, DIST / item['jar'], gson]))
        sources = sorted((ROOT / 'common/src/test/java').glob('*.java'))
        def execute(cmd):
            proc = subprocess.run(cmd, capture_output=True, timeout=90)
            require(proc.returncode == 0, item['jar'] + '\n' + (proc.stdout+proc.stderr).decode('utf-8','replace'))
        execute(['javac', '-proc:none', '-encoding', 'UTF-8', '--release', str(item['java']), '-cp', cp, '-d', temp, *sources])
        for suite in SUITES:
            execute(['java', '-Xmx256m', '-cp', cp, suite, temp])
    require(digest(DIST / item['jar']) == item['sha256'], 'JAR changed during checks')
    item['suites'] = [s.split('.')[-1] for s in SUITES]
    print('PASS', item['jar'], '3 suites', flush=True)


def audit(selected=TARGETS):
    lock = json.loads((ROOT / 'mcp/package-lock.json').read_bytes())
    require(lock['version'] == lock['packages']['']['version'] == RELEASE, 'MCP version mismatch')
    expected = {jarname(*pair) for pair in TARGETS}
    actual = {p.name for p in DIST.glob('*.jar')}
    if selected == TARGETS:
        require(actual == expected, f'Unexpected or missing JARs: {actual ^ expected}')
    rows = [inspect(mc, loader, DIST / jarname(mc,loader)) for mc,loader in selected]
    require(len({r['sha256'] for r in rows}) == len(rows), 'identical packages under different names')
    print(f'PASS {len(rows)} unique distribution JARs (CRC, metadata, classes, hooks and translations)', flush=True)
    return rows


def verify_checksums():
    expected = {jarname(*pair) for pair in TARGETS} | {'verification.json'}
    expected.update(f'minecraft-mcp-server-{RELEASE}.{ext}' for ext in ('zip','tar.gz'))
    lines = (DIST / 'SHA256SUMS.txt').read_text('utf-8').splitlines()
    entries = [line.split('  ', 1) for line in lines]
    require(len(entries) == len(expected) and {name for _,name in entries} == expected, 'Incomplete or duplicate checksum list')
    for sha, name in entries:
        require(digest(DIST / name) == sha, 'Checksum mismatch: ' + name)
    report = json.loads((DIST / 'verification.json').read_bytes())
    hashes = {name: sha for sha, name in entries if name != 'verification.json'}
    artifacts = [(r['jar'], r['sha256']) for r in report['mods']]
    artifacts += [(r['file'], r['sha256']) for r in report['mcp']['archives']]
    require(report['version'] == RELEASE and len(artifacts) == len(hashes) and dict(artifacts) == hashes,
            'The test report covers different release files')
    for row in report['mods']:
        require(row['dedicatedServer']['testedSha256'] == row['sha256'], 'Server test mismatch: ' + row['jar'])
    print(f'PASS {len(entries)} SHA-256 checksums')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--tests', action='store_true')
    parser.add_argument('--checksums', action='store_true', help='Compare all release files with SHA256SUMS.txt')
    parser.add_argument('--gson', type=Path, help='Override the version-specific Gson dependency for an offline test')
    parser.add_argument('--loader', choices=LOADER, nargs='+', default=LOADER)
    parser.add_argument('--mc', choices=VERSIONS, nargs='+', default=VERSIONS)
    parser.add_argument('--version', default=RELEASE, choices=[RELEASE])
    parser.add_argument('--jobs', type=int, default=2)
    args = parser.parse_args()
    pairs = [(v,l) for v,l in TARGETS if v in args.mc and l in args.loader]
    if not pairs: parser.error('No matching supported targets')
    rows = audit(pairs)
    if args.checksums: verify_checksums()
    if args.tests:
        CACHE.mkdir(parents=True,exist_ok=True)
        with concurrent.futures.ThreadPoolExecutor(args.jobs) as workers:
            list(workers.map(lambda item: run_checks(item, args.gson), rows))
        dest = CACHE / ('checks.json' if pairs == TARGETS else 'checks-selected.json')
        dest.write_text(json.dumps(rows, indent=2) + '\n', 'utf-8')
        print(f'PASS {len(rows)*len(SUITES)} test runs')
