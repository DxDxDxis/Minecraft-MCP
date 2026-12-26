"""Reproducible Minecraft adapter build. Uses the game files identified by Mojang's manifest."""
from __future__ import annotations
from pathlib import Path
import concurrent.futures as futures
import os, sys, urllib.request, urllib.error, ssl, hashlib, json, subprocess, shutil, time, tempfile, zipfile, threading
ROOT = Path(__file__).resolve().parents[2]
CACHE = ROOT / '.matrix'
DIST = ROOT / 'release-dist'
VERSIONS = ('1.20.1','1.20.2','1.20.3','1.20.4','1.20.5','1.20.6','1.21','1.21.1','26.1','26.1.1','26.1.2','26.2','26.3','26.4')
LOADER = ('fabric','neoforge','forge')
TARGETS = [(v,l) for v in VERSIONS for l in LOADER if l!='forge' or v in ('1.20.1','1.21.1')]
RELEASE = json.loads((ROOT/'mcp/package.json').read_text('utf-8'))['version']
FABRIC = 'https://maven.fabricmc.net/'
FORGE = 'https://maven.minecraftforge.net/'
locks = {}

def java_version(mc):
    return 25 if mc.startswith('26.') else 17 if mc in VERSIONS[:4] else 21

def download(url, path, sha1=None):
    path=Path(path)
    with locks.setdefault(path,threading.Lock()):
        def valid(p):
            return p.is_file() and p.stat().st_size and (not sha1 or hashlib.sha1(p.read_bytes()).hexdigest()==sha1) and (path.suffix not in ('.jar','.zip') or zipfile.is_zipfile(p))
        if valid(path): return path
        path.parent.mkdir(parents=True,exist_ok=True)
        for attempt in range(5):
            tmp=path.with_suffix('.part-'+str(os.getpid())+'-'+str(threading.get_ident()))
            try:
                request=urllib.request.Request(url,headers={'User-Agent':'MinecraftMCP-build/0.3'})
                try:
                    with urllib.request.urlopen(request,timeout=180) as r, tmp.open('wb') as f:
                        shutil.copyfileobj(r,f,1024*512)
                except urllib.error.URLError as e:
                    # Windows curl uses the OS certificate store. Keep TLS verification on.
                    if not isinstance(e.reason,ssl.SSLCertVerificationError) or not shutil.which('curl.exe'):
                        raise
                    subprocess.run(['curl.exe','-fsSL','--proto','=https','--max-time','180',
                                    '--output',tmp,url],check=True)
                if not valid(tmp): raise ValueError(f'invalid file or digest {url} {tmp.stat().st_size}')
                tmp.replace(path)
                return path
            except Exception as e:
                tmp.unlink(missing_ok=True)
                if attempt==4: raise
                print('retry',url,repr(e),flush=True)
                time.sleep(1+attempt*2)

def metadata(mc):
    manifest=download('https://piston-meta.mojang.com/mc/game/version_manifest_v2.json', CACHE/'manifest.json')
    entry=next(v for v in json.loads(manifest.read_bytes())['versions'] if v['id']==mc and v['type']=='release')
    return json.loads(download(entry['url'],CACHE/mc/'version.json',entry['sha1']).read_bytes())

def game(mc):
    home=CACHE/mc
    m=metadata(mc)
    assert m['javaVersion']['majorVersion']==java_version(mc), mc
    def artifact(a, p):return download(a['url'],p,a['sha1'])
    client=artifact(m['downloads']['client'],home/('named.jar' if mc.startswith('26.') else 'client.jar'))
    if not mc.startswith('26.'):
        artifact(m['downloads']['client_mappings'],home/'client.txt')
        download(FABRIC+f'net/fabricmc/intermediary/{mc}/intermediary-{mc}-v2.jar',home/'intermediary.jar')
    print(mc,'client downloaded',flush=True)
    # Only class path dependencies. Native libraries, launcher and assets are not distributed.
    prefixes=('com.google.code.gson:gson:', 'com.google.guava:', 'com.mojang:authlib:',
              'com.mojang:brigadier:', 'com.mojang:datafixerupper:', 'com.mojang:logging:',
              'io.netty:netty-buffer:', 'io.netty:netty-common:', 'io.netty:netty-transport:',
              'io.netty:netty-codec:', 'io.netty:netty-codec-base:', 'org.joml:joml:',
              'org.lwjgl:lwjgl-glfw:', 'org.lwjgl:lwjgl-sdl:', 'org.lwjgl:lwjgl:',
              'it.unimi.dsi:fastutil:', 'org.slf4j:slf4j-api:', 'org.jspecify:jspecify:', 'org.apache.commons:commons-lang3:')
    libraries=[a['downloads']['artifact'] for a in m['libraries'] if 'artifact' in a['downloads']
               and 'natives-' not in a['name'] and a['name'].startswith(prefixes)]
    def getlib(a):return artifact(a,CACHE/'libraries'/a['path'])
    with futures.ThreadPoolExecutor(5) as pool:
        jars=list(pool.map(getlib,libraries))
    jars += [download(FABRIC+'net/fabricmc/sponge-mixin/0.17.0+mixin.0.8.7/sponge-mixin-0.17.0+mixin.0.8.7.jar',CACHE/'libs/mixin.jar')]
    (home/'cp.txt').write_text(os.pathsep.join(map(str,[home/'named.jar',*jars])),encoding='utf-8')
    print(mc,'dependencies ready',flush=True)
    return jars

def parallel(fn,items,count=4):
    failures=[]
    with futures.ThreadPoolExecutor(count) as pool:
        jobs={pool.submit(fn,item):item for item in items}
        for job in futures.as_completed(jobs):
            try: job.result()
            except Exception as e:
                import traceback
                traceback.print_exc()
                failures.append(jobs[job])
    if failures: raise RuntimeError(f'Failed targets: {failures}')

def toolchain():
    libs=CACHE/'toolchain'
    tools=[('net/fabricmc/tiny-remapper/0.10.4/tiny-remapper-0.10.4.jar'),('net/fabricmc/mapping-io/0.6.1/mapping-io-0.6.1.jar')]
    tools += [f'org/ow2/asm/{a}/9.7.1/{a}-9.7.1.jar' for a in ('asm','asm-analysis','asm-commons','asm-tree','asm-util')]
    def dep(key):
        dest=libs/Path(key).name
        if not dest.exists():
            group,artifact,version,name=key.rsplit('/',3)
            local=ROOT/'.gradle-home-fabric/caches/modules-2/files-2.1'/group.replace('/','.')/artifact/version
            match=next(local.glob('*/'+name),None)
            if match:
                libs.mkdir(exist_ok=True,parents=True)
                shutil.copyfile(match,dest)
        return download(FABRIC+key,dest)
    with futures.ThreadPoolExecutor(5) as pool:
        jars=list(pool.map(dep,tools))
    cp=os.pathsep.join(map(str,[libs,*jars]))
    with locks.setdefault('toolchain',threading.Lock()):
        src=ROOT/'tools/matrix/Remapper.java'
        if not (libs/'Remapper.class').exists() or src.stat().st_mtime>(libs/'Remapper.class').stat().st_mtime:
            subprocess.run(['javac','-proc:none','-encoding','UTF-8','-cp',cp,'-d',libs,src],check=True)
    return cp

def mcp_config(mc):
    return download(FORGE+f'de/oceanlabs/mcp/mcp_config/{mc}/mcp_config-{mc}.zip',CACHE/mc/'mcp.zip')

def remap(inp,out,mc,source,target,classpath):
    base=CACHE/mc
    if 'srg' in (source,target):mcp_config(mc)
    tmp=Path(out).with_suffix(f'.{os.getpid()}.tmp.jar')
    tmp.unlink(missing_ok=True)
    cp=toolchain()
    cmd=['java','-Xmx1200m','-cp',cp,'Remapper',base,inp,tmp,source,target,*classpath]
    subprocess.run(cmd,check=True)
    tmp.replace(out)

def named(mc):
    home=CACHE/mc
    if not (home/'named.jar').is_file():
        remap(home/'client.jar',home/'named.jar',mc,'official','named',[])
        print(mc,'named game ready',flush=True)

def jarname(mc,loader):
    return f'minecraft-mcp-{loader}-{mc}-{RELEASE}.jar'


def namespace(mc,loader):
    if loader=='fabric' and not mc.startswith('26.'):
        return 'intermediary'
    if loader!='fabric' and mc=='1.20.1':
        return 'srg'
    return 'named'


def emit_jar(target,entries):
    # Stable build timestamps and order, including the classes TinyRemapper emits in parallel.
    with zipfile.ZipFile(target,'w',compression=zipfile.ZIP_DEFLATED) as jar:
        for name,content in sorted(entries.items(),key=lambda item:(item[0]!='META-INF/MANIFEST.MF',item[0])):
            entry=zipfile.ZipInfo(name,(1980,1,1,0,0,0))
            entry.external_attr=0o100644 << 16
            jar.writestr(entry,content,compress_type=zipfile.ZIP_DEFLATED,compresslevel=9)


def files_in(root):
    return {f.relative_to(root).as_posix():f.read_bytes() for f in root.rglob('*') if f.is_file()}


def stage(mc,loader,src,res):
    import fabric,legacy,modern
    base=ROOT/'common/src'
    shutil.copytree(base/'main/java',src)
    shutil.copytree(base/'main/resources',res)
    if mc.startswith('26.'):
        modern.adapt(src,mc)
    shutil.copytree(base/'client/java',src,dirs_exist_ok=True)
    if mc.startswith('26.'):
        fabric.modern_client(src,res,mc,loader,CACHE)
    else:
        legacy.adapt(src,mc,loader)
    if loader=='fabric':
        adapter=fabric
    else:
        import neo as adapter
    extra=adapter.prepare(src,res,mc,loader,CACHE)
    for path in res.glob('*.mixins.json'):
        cfg=json.loads(path.read_bytes())
        # Mixin 0.8.7 does not declare JAVA_25 on every supported loader.
        cfg['compatibilityLevel']='JAVA_17' if java_version(mc)==17 else 'JAVA_21'
        path.write_text(json.dumps(cfg,indent=2)+'\n','utf-8')
    game_jar=CACHE/mc/('named.jar' if mc.startswith('26.') else 'client.jar')
    with zipfile.ZipFile(game_jar) as jar:
        version=json.loads(jar.read('version.json'))
        if version['id']!=mc: raise ValueError(f'Wrong game JAR for {mc}')
        f=version['pack_version']
    pack={'description':'Minecraft MCP'}
    if 'resource_major' in f:
        pack.update(min_format=[f['resource_major'],f['resource_minor']],max_format=[f['resource_major'],f['resource_minor']])
    else:
        pack.update(pack_format=f['resource'])
    (res/'pack.mcmeta').write_text(json.dumps({'pack':pack})+'\n','utf-8')
    shutil.copyfile(ROOT/'LICENSE',res/'LICENSE')
    return extra


def build(pair, output=DIST):
    mc,loader=pair
    home=CACHE/mc
    work=home/loader
    work.mkdir(parents=True,exist_ok=True)
    output.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(dir=work) as d:
        tmp=Path(d)
        src=tmp/'src'; res=tmp/'resources'; classes=tmp/'classes'
        deps=stage(mc,loader,src,res)
        cp=[*map(Path,(home/'cp.txt').read_text('utf-8').split(os.pathsep)),*deps]
        cmd=['javac','-J-Duser.language=en','-J-Xmx650m','--release',str(java_version(mc)),'-proc:none','-encoding','UTF-8','-g:source,lines',
             '-cp',os.pathsep.join(map(str,cp)),'-d',classes,*sorted(src.rglob('*.java'))]
        with (work/'compile.log').open('wb') as log:
            r=subprocess.run(cmd,stdout=log,stderr=log)
        if r.returncode: raise RuntimeError(f'Compilation failed: {work}/compile.log')
        entries=files_in(res)
        entries.setdefault('META-INF/MANIFEST.MF',b'Manifest-Version: 1.0\r\n\r\n')
        ns=namespace(mc,loader)
        if ns!='named':
            before=tmp/'compiled.jar'; after=tmp/'remapped.jar'
            emit_jar(before,files_in(classes))
            remap(before,after,mc,'named',ns,cp)
            with zipfile.ZipFile(after) as z:
                entries.update({k:z.read(k) for k in z.namelist() if k.endswith('.class')})
        else:
            entries.update(files_in(classes))
        target=tmp/jarname(mc,loader)
        emit_jar(target,entries)
        target.replace(output/target.name)
        print('built',mc,loader,ns,flush=True)


def check_rebuild(targets, jobs):
    """Compile separately so a mismatch can never replace a tested release JAR."""
    with tempfile.TemporaryDirectory(prefix='rebuild-', dir=CACHE) as folder:
        output = Path(folder)
        parallel(lambda pair: build(pair, output), targets, jobs)
        rows = []
        for mc, loader in targets:
            name = jarname(mc, loader)
            data = (output / name).read_bytes()
            if data != (DIST / name).read_bytes():
                raise ValueError(f'Rebuild differs from release: {name}')
            rows.append(dict(jar=name, minecraft=mc, loader=loader, result='PASS',
                             sha256=hashlib.sha256(data).hexdigest()))
        report = CACHE / ('rebuild.json' if targets == TARGETS else 'rebuild-selected.json')
        report.write_text(json.dumps(rows, indent=2) + '\n', 'utf-8')
        print(f'PASS {len(rows)} byte-identical rebuilds', flush=True)


def main():
    import argparse
    parser=argparse.ArgumentParser(description='Build exact Minecraft / loader pairs using JDK 25 and Python 3.11+.')
    parser.add_argument('--mc',nargs='+',choices=VERSIONS,default=list(VERSIONS))
    parser.add_argument('--loader',nargs='+',choices=LOADER,default=list(LOADER))
    parser.add_argument('--jobs',type=int,default=2)
    mode=parser.add_mutually_exclusive_group()
    mode.add_argument('--prepare-only',action='store_true')
    mode.add_argument('--check-rebuild', action='store_true',
                      help='Recompile in an isolated folder and compare every byte with release-dist')
    args=parser.parse_args()
    targets=[pair for pair in TARGETS if pair[0] in args.mc and pair[1] in args.loader]
    if not targets: parser.error('No matching supported combinations')
    if len(targets)==1 and (len(args.mc)==len(args.loader)==1) and (args.mc[0],args.loader[0])!=targets[0]:
        parser.error('Unsupported target')
    def setup(mc):
        game(mc)
        named(mc)
    parallel(setup,sorted(set(t[0] for t in targets)),args.jobs)
    if args.check_rebuild: check_rebuild(targets, args.jobs)
    elif not args.prepare_only: parallel(build,targets,args.jobs)


if __name__=='__main__':
    sys.modules['pipeline']=sys.modules[__name__]
    main()

