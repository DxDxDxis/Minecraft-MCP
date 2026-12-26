[简体中文](COMPATIBILITY.md) | **English** · [README](README.en.md) · [Quickstart](QUICKSTART.en.md)

# Minecraft MCP 0.3.0 Compatibility Matrix & Forge Feature Notes

One Node.js 20+ MCP server provides all 36 MCP tools across every supported game version and loader. On the Minecraft side, pick a single JAR matching both your **Minecraft version and mod loader**, named `minecraft-mcp-<loader>-<mc-version>-0.3.0.jar` (for example, `minecraft-mcp-forge-1.21.1-0.3.0.jar` for Forge 1.21.1). Keep only one `minecraft_mcp` JAR in an instance's `mods/` directory. Fabric instances also require the matching Fabric API listed below.

## Built and Dedicated-Server Verified Combinations

The table below lists the exact dependency versions used for the 0.3.0 release matrix. Fabric Loader uses **0.20.1** uniformly across all Fabric builds. `—` means no JAR is distributed for that combination. Coverage includes only the stable releases listed below (skipping 1.21.2 through 1.21.11, and excluding snapshots, pre-releases, and 26.4.1). The Minecraft Java runtime must include `jdk.httpserver`.

| Minecraft Java Edition | Java | Fabric API | NeoForge | Forge |
| --- | ---: | --- | --- | --- |
| 1.20.1 | 17 | 0.92.13+1.20.1 | 47.1.106 | 47.4.32 |
| 1.20.2 | 17 | 0.91.6+1.20.2 | 20.2.93 | — |
| 1.20.3 | 17 | 0.91.1+1.20.3 | 20.3.8-beta | — |
| 1.20.4 | 17 | 0.97.3+1.20.4 | 20.4.253 | — |
| 1.20.5 | 21 | 0.97.8+1.20.5 | 20.5.21-beta | — |
| 1.20.6 | 21 | 0.100.8+1.20.6 | 20.6.144 | — |
| 1.21 | 21 | 0.102.0+1.21 | 21.0.167 | — |
| 1.21.1 | 21 | 0.116.1+1.21.1 | 21.1.268 | 52.1.22 |
| 26.1 | 25 | 0.145.1+26.1 | 26.1.0.19-beta | — |
| 26.1.1 | 25 | 0.145.4+26.1.1 | 26.1.1.15-beta | — |
| 26.1.2 | 25 | 0.155.5+26.1.2 | 26.1.2.130 | — |
| 26.2 | 25 | 0.161.2+26.2 | 26.2.0.95 | — |
| 26.3 | 25 | 0.170.0+26.3 | 26.3.0.119 | — |
| 26.4 | 25 | 0.169.4+26.4 | 26.4.0.34-beta | — |

Fabric and NeoForge each ship 14 JARs (from 1.20.1 through 26.4). Forge ships 2 JARs only: 1.20.1 and 1.21.1 (30 mod JARs total). NeoForge 1.20.3, 1.20.5, 26.1, 26.1.1, and 26.4 target beta-tagged loader releases. Other loader patch versions within the declared manifest ranges have not been individually tested.

## Forge Feature Parity and Scope

**No MCP feature had to be omitted for Forge.** Both Forge releases register server and client entrypoints and expose the exact same server capabilities list as Fabric and NeoForge for the same Minecraft version. The table below distinguishes what has been live-tested versus what still requires interactive client verification.

| Capability | Implementation & Verification on Forge 1.20.1 and 1.21.1 |
| --- | --- |
| World state, snapshots, writes, deduplication, and undo | Both JARs were verified on clean isolated dedicated servers: placing gold blocks, reading them back, replaying the identical `requestId`, and undoing cleanly back to air. |
| Blueprints, terrain, batch building, pause/resume, commands, and events | Shares `ServerBridge`, `WorldSurvey`, `BuildQueue`, and permission guards. Both builds report all 16 server capabilities. Not every individual operation was exercised live on each version. |
| Task budgets, config migration, chunking, and request ledger | Passed direct Java regression suites (`MotionChecks`, `BudgetChecks`, `LedgerChecks`) executed against both distribution JARs. |
| Player actions, inventory, screenshots, detached camera, settings UI, and build motion | Client entrypoints, shared implementation, and Mixins are bundled and passed static class/symbol checks, but interactive GUI client rendering, controls, and client-server pairing have not been live-tested per version. |
| Version and multiplayer boundaries | Forge 47 (1.20.1) and Forge 52 (1.21.1) wire into their respective network and event APIs, using an optional `minecraft_mcp:bridge_v2` channel for motion and intent payloads. Use matching game versions and loaders on both sides; mixed-loader multiplayer is untested. |

When installed on a dedicated server alone, all authorized world tools work normally. Player perspective, player control, and visual block-placement animations require the matching client mod and permissions. Singleplayer requires loading into a world save; remote server permissions are managed exclusively by the server administrator. Blocks or block states that do not exist in older Minecraft versions cannot be placed on any loader.

For example, when using `mcp/examples/free-cabin.json` and allowing short grass replacement at write positions, set `replaceAtWrites` to `minecraft:grass` on 1.20.1 and 1.20.2, and `minecraft:short_grass` on 1.20.3 and newer. Pre-write checks match exact block IDs and never authorize one name for the other (`minecraft:grass_block` is a solid grass block, not short grass).

## Verification Evidence

- All 30 JARs passed offline archive verification covering ZIP CRCs, duplicate entries, Java bytecode target versions (`17` / `21` / `25`), loader and Minecraft metadata, entrypoints, Mixin registrations, 52/52 English & Simplified Chinese localization keys, embedded `LICENSE`, and shared classes. Every JAR has a distinct SHA-256 digest.
- Static bytecode linkage checked all types, members, Mixin targets, injection methods, and `@Shadow` fields against each Minecraft version and loader classpath in the release namespace. The extra `SectionCompiler` overload on NeoForge 1.21 and 1.21.1 was verified against the loader patch declaration. Static checks do not prove in-game visual rendering.
- All 30 JARs booted on isolated dedicated test servers under Java 17, 21, or 25 using fresh worlds, loopback bridges, dedicated ports, and temporary tokens—verifying Minecraft version, loader identity, mod version, all 16 server capabilities, state, snapshots, write/readback, request replay deduplication, undo readback, and clean shutdown without touching player saves. Each JAR also passed `MotionChecks`, `BudgetChecks`, and `LedgerChecks` (90 Java suite runs total).
- Forge 1.21.1 eliminated the event-bus load failure caused by anonymous Gson `TypeToken` subclasses; final re-runs of both Forge servers produced zero `ERROR` or `FATAL` logs. NeoForge 1.20.1 retains the early-branch `forge` metadata format and SRG names while reporting `neoforge` over the bridge; the two 1.20.1 JARs remain separate downloads.
- On the Windows test host, all 6 NeoForge 26.x dedicated servers logged two Log4j `DebugFile` errors when Netty probed native `kqueue` and `epoll` transports. A clean NeoForge 26.4 control server without Minecraft MCP reproduced the exact same two errors; all 6 servers still completed startup, read/write, undo, and clean shutdown. Other operating systems and third-party modpacks were not tested.
- `release-dist/verification.json` records per-JAR verification results and SHA-256 digests. `release-dist/SHA256SUMS.txt` covers all 30 JARs, both MCP server archives, and `verification.json`. For the standalone MCP server archives, run `npm ci` inside the extracted package root and point your MCP host to `src/index.mjs`.

## Re-Checking from Source

Use **Python 3.11+** and a full **JDK 25** installation so both `java` and `javac` come from JDK 25. The matrix pipeline targets `--release 17`, `21`, or `25` per build target and caches downloaded game, mapping, and loader artifacts under `.matrix/`. Run the following from the repository root:

```powershell
python tools/matrix/pipeline.py --jobs 2
python tools/matrix/verify.py --tests
python tools/matrix/linkage.py
python tools/matrix/package_mcp.py
python tools/matrix/check_mcp.py
python tools/matrix/check_capture.py
npm --prefix ./mcp ci
npm --prefix ./mcp test
```

To rebuild a single target, pass `--loader` and `--mc` (e.g. `python tools/matrix/pipeline.py --loader forge --mc 1.21.1`). To run static offline checks on existing JARs, use `python -B tools/matrix/verify.py` (append `--checksums` to cross-check `SHA256SUMS.txt` and `verification.json`). Neither unit tests nor static linkage checks launch Minecraft. To re-run dedicated-server smoke checks, supply an accepted test-server `eula.txt` and the matching Java runtime to `tools/matrix/smoke_fabric.py` or `tools/matrix/smoke_fml.py` (run with `--help` for arguments; `smoke_fml.py` copies libraries from an official installer server directory into a fresh disposable world). Existing reports never auto-cover newly rebuilt JARs — always re-verify against the new hashes.
