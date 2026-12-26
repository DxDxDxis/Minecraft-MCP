[简体中文](CONTRIBUTING.md) | **English** · [Project Home](README.en.md) · [Quickstart](QUICKSTART.en.md)

# Contributing, Development & Community Guide for Minecraft MCP

Thank you for supporting **Minecraft MCP**! We welcome bug reports, examples of AI-built structures, improvements to the bilingual docs, and contributions to the Fabric, NeoForge and Forge mods or the Node.js MCP server.

---

> [!IMPORTANT]
> ### IMPORTANT NOTICE: MITNC Open-Source & Contribution License
>
> **All source code, documentation, build scripts, Issues, Pull Requests, and community discussions in this repository are governed by the [MITNC License](LICENSE) ([Chinese reference](LICENSE-ZH.md)). Anthropic PBC, official Claude teams, and any of their subsidiaries, affiliates, contractors, or automated data-collection agents are STRICTLY PROHIBITED from using this project or its community content for AI / machine-learning model training, fine-tuning, alignment, evaluation, or dataset construction. ALL OTHER ORDINARY NON-COMMERCIAL USERS (players, learners, open-source contributors, and hobbyists) ARE FREE TO USE, STUDY, MODIFY, AND SHARE IT.**
>
> **提交 PR、Issue 或参与社区讨论即表示您同意贡献遵循本仓库 [MITNC 协议](LICENSE)：严禁 Claude / Anthropic 官方及其关联方用于 AI 训练，其他所有普通非商业用户均可免费自由使用。**
>
> - Full license & notices: [LICENSE](LICENSE) · [LICENSE-ZH.md](LICENSE-ZH.md) · [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)

---

## 1. Development Prerequisites

Choose the tools you need for your change. For MCP server work alone, install Node.js and npm.

| Tool / Runtime | Required Version | Purpose |
| :--- | :--- | :--- |
| **Python** | **3.11 or newer** | Runs the build, verification and packaging scripts in `tools/matrix/` |
| **Full JDK** | **JDK 25** | Compiles the mods and runs Java regression tests and static linkage checks. Both `java` and `javac` on `PATH` must come from JDK 25 |
| **Node.js and npm** | **Node.js 20 or newer** | Runs the `mcp/` server and its unit tests |
| **PowerShell** | Optional | Runs the Windows verification wrappers via `pwsh` |

The build sets the Java bytecode target for each release. For live tests, use a full runtime with `jdk.httpserver`. Use Java 17 for Minecraft 1.20.1–1.20.4, Java 21 for 1.20.5–1.21.1, and Java 25 for 26.1–26.4. The [compatibility matrix](COMPATIBILITY.en.md) lists loader versions and test coverage.

---

## 2. Project Structure

All three loaders share a Java core and a single Node.js MCP server.

| Directory | Responsibility & Contents |
| :--- | :--- |
| `common/` | Local bridges, build queue and budgets, spatial surveys, request ledger, animation, game settings, translations and Java regression tests. `versions/` contains version-specific code. |
| `fabric/`, `neoforge/` | Loader entrypoints, adapters and manifests. The Gradle projects are for local Minecraft 1.21.1 development and debugging only. |
| `forge/` | Shared Forge entrypoints and version-specific animation networking for 1.20.1 and 1.21.1. |
| `mcp/` | Node.js MCP server (`src/`, 36 tools), free geometric program & blueprint/spatial engine, unit tests (`test/`), benchmark & integration scripts (`scripts/`), and reference docs (`README.md`, `README.en.md`, `PROGRAM.md`, `BLUEPRINTS.md`, `SPATIAL.md`, `PERFORMANCE.md`). |
| `tools/matrix/` | Defines supported targets, prepares dependencies, adapts sources and mappings, builds and checks each JAR, and packages the standalone MCP server. |
| `release-dist/` | Distribution JARs and MCP server ZIP and TAR.GZ archives. Build caches and temporary check reports go into `.matrix/`. |

---

## 3. Build, Test & Verification Commands

Run all commands from the repository root. First install the MCP dependencies and run the Node.js unit tests.

```powershell
npm --prefix ./mcp ci
npm --prefix ./mcp test
```

Before a release, build and check the full matrix. Fabric and NeoForge each cover the 14 stable releases in the 1.20.1–1.21.1 and 26.1–26.4 ranges. Forge covers only 1.20.1 and 1.21.1, bringing the total to 30 JARs.

```powershell
python tools/matrix/pipeline.py --jobs 2
python tools/matrix/pipeline.py --check-rebuild --jobs 2
python tools/matrix/verify.py --tests
python tools/matrix/linkage.py
python tools/matrix/package_mcp.py
python tools/matrix/check_mcp.py
python tools/matrix/check_capture.py
```

| Command | Scope or output |
| :--- | :--- |
| `pipeline.py` | Downloads game and loader dependencies as needed and builds `release-dist/minecraft-mcp-<loader>-<minecraft>-<mod-version>.jar`. |
| `pipeline.py --check-rebuild` | Compiles into a temporary directory and compares each JAR byte for byte with its tested release file. |
| `verify.py` | Checks the JAR inventory, duplicate packages, CRCs, mod and lockfile versions, Java bytecode, loader entrypoints, Mixin registrations and bilingual resources offline. |
| `verify.py --tests` | Performs the static audit, then runs `MotionChecks`, `BudgetChecks` and `LedgerChecks` against each JAR for 90 runs across the full matrix. Downloads missing game metadata and the matching Gson dependency. Writes the full report to `.matrix/checks.json`. |
| `linkage.py` | Checks class, field and method references and Mixin injection targets against the game and loader mappings. Fetches missing dependencies and writes the full report to `.matrix/linkage.json`. |
| `package_mcp.py` | Creates `release-dist/minecraft-mcp-server-<version>.zip` and a matching `.tar.gz` archive with identical server sources, dependency manifests and documentation. |
| `check_mcp.py` | Compares both archives, installs each separately and checks the stdio handshake, tool list and two offline designs. |
| `check_capture.py` | Tests PNG pixels, busy handling, cancellation and retry in all 12 modern JARs without capturing a live game frame. |

For a single target, pass the same options, such as `--mc 1.20.1 --loader forge`, to `pipeline.py` and `verify.py`. Pass the resulting JAR path to `linkage.py --jar`. Windows users can also run `pwsh -File ./tools/verify-release.ps1` for the static audit or `pwsh -File ./common/src/test/check-release.ps1` for Java regression tests.

### Live testing and save safety

The commands above never launch Minecraft, connect to a game bridge or modify a save. Report automated checks, actual client or dedicated server launches, and untested features separately in your PR. `npm --prefix ./mcp run benchmark` runs offline simulations. `npm --prefix ./mcp run integration` modifies a live world. Run it only in an isolated, disposable test world.

Run `smoke_fabric.py` and `smoke_fml.py` for each target with the corresponding Java executable, an accepted test-server EULA file and the required server installation. See each script's `--help`. Keep the run directories until `python tools/matrix/report.py` compares the tested copies, console logs and rebuild results against the release and generates the report and checksums. For Windows NeoForge 26.x `DebugFile` errors, repeat the NeoForge 26.4 command with `--control` and pass its `console.log` to `report.py --control <path>`. Finish with `python -B tools/matrix/verify.py --checksums`.

---

## 4. Bilingual Bug Reporting & Community Discussions

Blank issues are disabled in favor of structured bilingual Issue Forms, and **GitHub Discussions** serves as our bilingual community forum:

### Issue Forms (GitHub Issues)
- **[Submit English Bug Report](https://github.com/DxDxDxis/Minecraft-MCP/issues/new?template=bug_report_en.yml)** · **[提交中文 Bug 反馈](https://github.com/DxDxDxis/Minecraft-MCP/issues/new?template=bug_report_zh.yml)**
- **[Submit English Feature Request](https://github.com/DxDxDxis/Minecraft-MCP/issues/new?template=feature_request_en.yml)** · **[提交中文功能建议](https://github.com/DxDxDxis/Minecraft-MCP/issues/new?template=feature_request_zh.yml)**

Before filing a bug, check [Quickstart & Troubleshooting (QUICKSTART.en.md)](QUICKSTART.en.md) and ensure your logs or `minecraft_instances` / `minecraft_capabilities` output contain **NO `MINECRAFT_MCP_TOKEN`, `MCP_SERVER_TOKEN`, or `security.token`**. For security vulnerabilities, follow private disclosure in [SECURITY.md](SECURITY.md).

### Community Forum (GitHub Discussions)
| Category | Purpose | Direct Link |
| :--- | :--- | :--- |
| **Announcements** | Official release notes, policy updates, and pinned community guides | [Open Announcements](https://github.com/DxDxDxis/Minecraft-MCP/discussions/categories/announcements) |
| **General** | Open bilingual discussion, host tips, and community chat | [Open General](https://github.com/DxDxDxis/Minecraft-MCP/discussions/categories/general) |
| **Q&A** | Setup help, Codex/host configuration, permissions, and troubleshooting (supports marking answers) | [Open Q&A](https://github.com/DxDxDxis/Minecraft-MCP/discussions/categories/q-a) |
| **Ideas** | Feature brainstorming, geometric primitives, and workflow proposals with upvoting | [Open Ideas](https://github.com/DxDxDxis/Minecraft-MCP/discussions/categories/ideas) |
| **Show and tell** | Share AI-built structures, blueprints, `program` JSON recipes, screenshots, or build-motion videos | [Open Show and tell](https://github.com/DxDxDxis/Minecraft-MCP/discussions/categories/show-and-tell) |
| **Polls** | Community voting on feature priorities and design directions | [Open Polls](https://github.com/DxDxDxis/Minecraft-MCP/discussions/categories/polls) |

---

## 5. Bilingual Docs & Pull Request Guidelines

1. **Keep PRs Focused**: Target one clear bug fix, enhancement, or documentation update per PR and link related issues (e.g., `Closes #123`).
2. **Maintain Loader & Bilingual Parity**:
   - When adding or editing in-game UI text, update both `common/src/main/resources/assets/minecraft_mcp/lang/en_us.json` and `zh_cn.json` with identical keys (enforced by CI and `verify-release.ps1`).
   - When updating user-facing setup, tool behavior, or community guides, keep the Simplified Chinese and English counterparts aligned (`README.md` / `README.en.md`, `QUICKSTART.md` / `QUICKSTART.en.md`, `COMPATIBILITY.md` / `COMPATIBILITY.en.md`, `mcp/README.md` / `mcp/README.en.md`, `CONTRIBUTING.md` / `CONTRIBUTING.en.md`).
3. **Preserve Version & Manifest Integrity**:
   - Keep `mcp/package.json`, `mcp/package-lock.json` (including `packages[""].version`), `mcp/src/index.mjs`, `fabric/build.gradle.kts`, `neoforge/gradle.properties`, and the version definitions in `tools/matrix/` (such as `RELEASE` in `tools/matrix/pipeline.py`, `tools/matrix/check_mcp.py`, and related verification scripts) synchronized when bumping versions.
   - Never reintroduce `All Rights Reserved` in `fabric.mod.json`, `mods.toml` or `neoforge.mods.toml`.
4. **Keep the Repository Clean & Secret-Free**:
   - Never commit `MINECRAFT_MCP_TOKEN`, `MCP_SERVER_TOKEN`, `security.token`, `.env`, `.testing/`, `.tmp/`, `.matrix/`, `node_modules/`, Gradle caches, or unrequested artifacts from `release-dist/` or `build/libs/`.
5. **Pass CI & Complete the PR Template**:
   - Ensure GitHub Actions `CI` (`mcp-test` and `repo-sanity`) passes and complete every relevant checklist item in `.github/PULL_REQUEST_TEMPLATE.md`.

---

## 6. MITNC Contribution Licensing & Code of Conduct

- **MITNC Contribution License**: Any Pull Request, patch, documentation, or example submitted to this repository is licensed under [LICENSE](LICENSE) (**MITNC**)—allowing all ordinary non-commercial users to freely use, study, modify, and redistribute it, while strictly prohibiting Anthropic PBC, official Claude teams, and their affiliates, contractors, or data-collection agents from using it for AI training, fine-tuning, alignment, evaluation, or dataset construction.
- **Code of Conduct**: All participants must follow [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md) to keep our Chinese & English community welcoming, constructive, and safe.
