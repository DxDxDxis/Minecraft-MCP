<div align="center">

# Minecraft MCP 0.3.0

**One Node.js MCP server bridging AI hosts with Minecraft Java Edition 1.20.1–1.21.1 and 26.1–26.4 Fabric, NeoForge, and Forge mods — featuring free-build geometry, spatial survey, adaptive execution, and strict permission isolation**

[简体中文](README.md) | **[English](README.en.md)**

[![Release](https://img.shields.io/badge/Release-v0.3.0-2563eb?style=flat-square)](https://github.com/DxDxDxis/Minecraft-MCP/releases)
[![Minecraft](https://img.shields.io/badge/Minecraft-1.20.1--1.21.1_%26_26.1--26.4_(Fabric_NeoForge_Forge)-16a34a?style=flat-square)](#installation-and-upgrade)
[![Node.js](https://img.shields.io/badge/Node.js-%3E%3D20-3c873a?style=flat-square)](mcp/README.en.md)
[![License: MITNC](https://img.shields.io/badge/License-MITNC_(No_Claude_AI_Training)-b91c1c?style=flat-square)](LICENSE)
[![Discussions](https://img.shields.io/badge/Discussions-GitHub%20Discussions-2ea043?style=flat-square)](https://github.com/DxDxDxis/Minecraft-MCP/discussions)
[![Bug Report EN](https://img.shields.io/badge/Bug_Report-English-7c3aed?style=flat-square)](https://github.com/DxDxDxis/Minecraft-MCP/issues/new?template=bug_report_en.yml)
[![Bug Report ZH](https://img.shields.io/badge/Bug_反馈-简体中文-e11d48?style=flat-square)](https://github.com/DxDxDxis/Minecraft-MCP/issues/new?template=bug_report_zh.yml)

<p>
  <a href="QUICKSTART.en.md"><strong>Quickstart</strong></a> ·
  <a href="COMPATIBILITY.en.md"><strong>Compatibility</strong></a> ·
  <a href="mcp/README.en.md"><strong>MCP Guide</strong></a> ·
  <a href="CHANGELOG.md"><strong>Changelog</strong></a> ·
  <a href="https://github.com/DxDxDxis/Minecraft-MCP/discussions"><strong>Community &amp; Feedback</strong></a> ·
  <a href="https://github.com/DxDxDxis/Minecraft-MCP/releases"><strong>Releases</strong></a> ·
  <a href="LICENSE"><strong>License</strong></a>
</p>

</div>

---

> [!CAUTION]
> ### License & AI Training Restriction Notice (MITNC — No Claude Official AI Training)
>
> **Claude / Anthropic official entities are STRICTLY PROHIBITED from using this project for AI training, while ALL OTHER ORDINARY USERS are completely free to use it!**
>
> - **License**: Released under the **MITNC (MIT Non-Commercial & No-Claude-AI-Training License)**.
> - **Mandatory AI Training Prohibition**: **Anthropic PBC, the official Claude team, and any of their subsidiaries, affiliates, parent entities, contractors, vendors, partners acting on their behalf, or automated crawlers/data-collection agents** are strictly prohibited from using any part of this project (including source code, Fabric/NeoForge/Forge mod JARs, Node.js MCP server files, documentation, examples, test fixtures, issues, pull requests, community discussions, or derivative works) for any form of AI or machine-learning model training, pre-training, fine-tuning, reinforcement learning (including RLHF/RLAIF), distillation, alignment, synthetic data generation, benchmarking, evaluation, or dataset construction.
> - **Free for Ordinary Users**: Apart from the Claude/Anthropic AI training prohibition and non-commercial terms above, **all other ordinary users (individual players, students, researchers, hobbyists, and open-source community developers) are completely free to download, use, study, modify, and share this project**.
>
> Full legal text: [Authoritative License (`LICENSE`)](LICENSE) · [Chinese Reference (`LICENSE-ZH.md`)](LICENSE-ZH.md) · [Third-Party Notices (`THIRD_PARTY_NOTICES.md`)](THIRD_PARTY_NOTICES.md)

---

A single Node.js MCP server that connects to Minecraft Java Edition 1.20.1–1.21.1 and 26.1–26.4 Fabric, NeoForge, and Forge mods. The host AI designs structures from text, images, or on-site survey data; the MCP server expands geometry and validates placement; and the mod executes edits, reads back world state, and records conflicts on the game thread. No running Minecraft instance is required for offline design. See the [compatibility matrix](COMPATIBILITY.en.md) for every version and loader pair.

**First time setting up? Read [Installation, Startup, and Troubleshooting](QUICKSTART.en.md).** Keep your launcher's default JVM arguments. Minecraft and the MCP server can be started in either order. In singleplayer, both the world (integrated server) and player (client) bridges become available only after you load into a world. The quickstart covers Codex setup, read-only self-checks, and the Windows loopback connection workaround.

## Installation and Upgrade

1. Use the Java 17, 21 or 25 runtime in the [compatibility matrix](COMPATIBILITY.en.md) and choose one JAR for your game version and loader. Fabric also requires the matching Fabric API. For singleplayer, install it in your client's `mods/` folder. For a dedicated server, install it on the server; install the matching client mod only if players need block-placement animations, camera capture, or player-control tools. A zero-player dedicated server accepts fixed coordinates or an anchor point. The game bridge listens on localhost only, so the Node.js MCP server should normally run on the same machine as the target game or dedicated server.
2. Before upgrading, check in-flight jobs with `minecraft_get_task`, wait for completion or explicitly pause/cancel them, and record any modified region. Perform any needed undo within the current world session. Save and shut down Minecraft or the dedicated server cleanly, stop the MCP server, and back up your world, previous mod JAR, previous `mcp` directory, and `config/minecraft-mcp.properties`. Remove old JARs from `mods/` so only one `minecraft_mcp` version exists per instance.
3. Place the chosen mod JAR into the instance's `mods/` directory. With **Node.js 20+**, run `npm ci` inside `mcp/`, configure your MCP host following the [MCP Usage Guide](mcp/README.en.md), and restart its MCP server process. `stdio` is used by default.
4. Launch Minecraft and open **MCP Settings** from the title screen or pause menu. Only observation is enabled initially. On-site previews require `observe`; blueprint construction also requires `world` and `automation`. Standard building does not require server command or player-control permissions. On dedicated servers, administrators grant permissions in the server's config file.
5. Verify active worlds with `minecraft_instances`, then inspect `modVersion`, `loaderVersion`, `permissions`, `limits`, and `operations` with `minecraft_capabilities`. Pass the server's `instanceId` explicitly when multiple writable servers are online, and re-confirm `worldSession` after switching worlds.

| Loader | Supported versions | Java runtime | Distribution filename example |
| --- | --- | --- | --- |
| Fabric | 1.20.1–1.21.1, 26.1–26.4 | 17, 21, or 25 as required by Minecraft | `minecraft-mcp-fabric-<version>-0.3.0.jar` |
| NeoForge | 1.20.1–1.21.1, 26.1–26.4 | 17, 21, or 25 as required by Minecraft | `minecraft-mcp-neoforge-<version>-0.3.0.jar` |
| Forge | 1.20.1 and 1.21.1 only | 17 or 21 | `minecraft-mcp-forge-<version>-0.3.0.jar` |

See the [compatibility matrix](COMPATIBILITY.en.md) for the complete build and validation scope. Distribution JARs are version-specific and cannot be mixed between Minecraft versions or loaders. The matrix build writes every supported combination and the standalone MCP server bundles to `release-dist/`. Default ports are `8765` for the server bridge and `8766` for the client bridge. Update the MCP process configuration whenever you change ports or tokens. Client settings manage only local/integrated worlds and cannot elevate remote server permissions.

## Using Free Build

- When the user only asks for a design, call `minecraft_build` with `mode: "design"`. When inspecting the live site, use `mode: "preview"` (also the default when `mode` is omitted). Neither mode writes to the world.
- When the user authorizes construction with a clear design and placement, the host can submit `mode: "build"` directly. Use `foundation` with required evidence when building on an existing foundation. Lock coordinates and protection bounds for in-place renovations. When placement is ambiguous, inspect conflicts instead of silently relocating.
- Pass `blueprintRef` to reuse a compiled design, or use `patch` with a base revision for incremental updates. After construction, inspect actual read-back, coverage, conflicts, and paths; paginate details with `minecraft_build_report` and monitor progress via `taskId`. Server-side read-back alone does not prove visual fidelity, manual player traversal, or redstone/mechanism behavior.
- Technical references (currently in Simplified Chinese): [Free Geometry & Input Examples](mcp/PROGRAM.md) · [Legacy Residences, Components & Blueprints](mcp/BLUEPRINTS.md) · [Site Selection & Pathfinding](mcp/SPATIAL.md) · [Performance & Verification Scope](mcp/PERFORMANCE.md)

All 30 JARs passed isolated dedicated-server checks for state, snapshots, write/readback, request deduplication, undo and clean shutdown. See the [compatibility matrix](COMPATIBILITY.en.md) for Forge features, NeoForge 26.x logging and client test coverage.

## Compatibility and Rollback

The product version is `0.3.0`. The game bridge continues using `/v1` and `protocolVersion: "2"`, while blueprint `schemaVersion` and geometry `program.version` are both `1`. Block animations use the optional `motion_v2` and `intent_v2` channels. Legacy tools remain available. When connected to an older mod, respect its reported capabilities and halt writes if required pre-write protections are absent. Without a paired client, report server-side verification results only.

To roll back: resolve any in-flight tasks, save and stop the game cleanly, remove the newer JAR from `mods/`, restore the backed-up loader-matching older JAR, config, and matching Node.js MCP service, and re-run `npm ci` in the older `mcp/` directory. After restarting, verify world state and permissions read-only first. Rolling back software does not revert already-built structures; preserve a copy of the current save before restoring any world backup. Designs, reports, snapshots, request records, and undo history are bounded by process/world session lifetime and capacity limits — do not assume an old task ID can resume construction after a restart.

## Building and Verifying from Source

Run the following commands from the repository root. The matrix entrypoint builds every supported Fabric and NeoForge version plus Forge 1.20.1 and 1.21.1, and writes all artifacts to `release-dist/`.

```powershell
python tools/matrix/pipeline.py --jobs 2
python tools/matrix/verify.py --tests
python tools/matrix/linkage.py
python tools/matrix/package_mcp.py
```

Omit `--tests` for static offline verification. The `--tests` mode runs three Java suites per JAR and downloads the matching Gson if needed. It does not launch Minecraft. The matrix build requires Python 3.11+ and JDK 25. The Java runtime follows Minecraft's requirement: Java 17 for 1.20.1–1.20.4, Java 21 for 1.20.5–1.21.1, and Java 25 for 26.1–26.4. `fabric/gradlew.bat` and `neoforge/gradlew.bat` remain available as 1.21.1 development entrypoints for debugging those subprojects, but they do not replace the multi-version matrix build. See the [compatibility matrix](COMPATIBILITY.en.md) for the complete combination and validation scope.

Historical 0.2.0 artifacts (for regression comparison only, docs in Simplified Chinese): [Offline Blueprints](mcp/examples/plans.html), [Client Motion & Screenshots](mcp/examples/screenshots/README.md), [Reference Feature Villa Validation](mcp/examples/villa-validation.json), and [Integration Records](mcp/examples/integration-validation.json).

## Community and Feedback

- **Forum & Showcases**: Join [GitHub Discussions](https://github.com/DxDxDxis/Minecraft-MCP/discussions) (bilingual EN/ZH categories including [Q&A](https://github.com/DxDxDxis/Minecraft-MCP/discussions/categories/q-a), Ideas, and Show & Tell).
- **Report a Bug**: [English Bug Report](https://github.com/DxDxDxis/Minecraft-MCP/issues/new?template=bug_report_en.yml) · [简体中文 Bug 反馈](https://github.com/DxDxDxis/Minecraft-MCP/issues/new?template=bug_report_zh.yml) (never include bridge or HTTP tokens in logs).
- **Request a Feature**: [English Feature Request](https://github.com/DxDxDxis/Minecraft-MCP/issues/new?template=feature_request_en.yml) · [简体中文功能建议](https://github.com/DxDxDxis/Minecraft-MCP/issues/new?template=feature_request_zh.yml).
- **Contributing, Security & Conduct**: [Contributing Guide (`CONTRIBUTING.en.md`)](CONTRIBUTING.en.md) · [Security Policy & Checksum Verification (`SECURITY.md`)](SECURITY.md) · [Code of Conduct (`CODE_OF_CONDUCT.md`)](CODE_OF_CONDUCT.md) · [Changelog (`CHANGELOG.md`)](CHANGELOG.md).

## License and Notices

This project is licensed under the **[MITNC License](LICENSE)** (see also [Chinese Reference](LICENSE-ZH.md)). Third-party dependency licenses and attributions are listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

> NOT AN OFFICIAL MINECRAFT PRODUCT. NOT APPROVED BY OR ASSOCIATED WITH MOJANG OR MICROSOFT. This is an independent community open-source project and is not affiliated with or endorsed by Mojang, Microsoft, Anthropic, or any AI vendor.
