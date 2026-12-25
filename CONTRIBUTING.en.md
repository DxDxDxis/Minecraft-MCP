[简体中文](CONTRIBUTING.md) | **English** · [Project Home](README.en.md) · [Quickstart](QUICKSTART.en.md)

# Contributing, Development & Community Guide for Minecraft MCP

Thank you for supporting **Minecraft MCP**! Whether you are reporting bugs in English or Chinese, helping other players in GitHub Discussions, sharing AI-built structures and blueprints, improving bilingual documentation, or contributing code to the Fabric / NeoForge mods or Node.js MCP server, your contributions are warmly welcome.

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

Before building the mods, running MCP tests, or executing release verification scripts locally, install the following tools:

| Tool / Runtime | Required Version | Purpose |
| :--- | :--- | :--- |
| **JDK (Full 64-bit Java)** | **JDK 21** (including `jdk.httpserver`) | Compiles Fabric / NeoForge 1.21.1 mods and runs shared logic checks; point `JAVA_HOME` to JDK 21 |
| **Node.js & npm** | **Node.js 20 or newer** | Runs the `mcp/` server (`@modelcontextprotocol/sdk` + `zod`) and local unit tests |
| **PowerShell (`pwsh`)** | **PowerShell 7.3 or newer** | Runs read-only package verification (`tools/verify-release.ps1`) and shared logic checks (`common/src/test/check-release.ps1`) |
| **Minecraft Java Edition** | **1.21.1** (live testing only) | Build baseline: Fabric Loader `0.16.9` + Fabric API `0.116.1+1.21.1` (manifest requires `>=0.16.0` / `>=0.115.0+1.21.1`), or NeoForge `21.1.268` (manifest requires `[21.1,21.2)`) |

> For `mcp/` server or documentation-only changes, **Node.js 20+** alone is sufficient to develop and run `npm --prefix ./mcp test` without launching Minecraft.

---

## 2. Project Structure

The repository follows a shared-core multi-loader architecture paired with a single Node.js MCP server:

| Directory | Responsibility & Contents |
| :--- | :--- |
| `common/` | Shared Java core for Fabric & NeoForge: localhost bridges (`ServerBridge`, `ClientBridge`, `GameBridge`), build scheduling & safety guards (`BuildQueue`, `BuildBudget`, `BuildGuard`), build motion rendering (`BuildMotion`, `MotionRenderer`, `MotionMesh`), spatial scanning (`WorldSurvey`), request ledger (`RequestLedger`), config & in-game UI (`McpConfig`, `McpConfigScreen`), bilingual lang resources (`en_us.json`, `zh_cn.json`), and shared verification script (`common/src/test/check-release.ps1`). |
| `fabric/` | Fabric 1.21.1 adapter, entrypoints, Mixin config, Gradle Kotlin DSL + Fabric Loom build (`build.gradle.kts`, `gradle.properties`), and `fabric.mod.json`; distribution task is `remapJar`. |
| `neoforge/` | NeoForge 1.21.1 adapter, entrypoints, Mixin config, ModDevGradle build (`build.gradle`, `gradle.properties`), and `META-INF/neoforge.mods.toml`; distribution task is `jar`. |
| `mcp/` | Node.js MCP server (`src/`, 36 tools), free geometric program & blueprint/spatial engine, unit tests (`test/`), benchmark & integration scripts (`scripts/`), and reference docs (`README.md`, `README.en.md`, `PROGRAM.md`, `BLUEPRINTS.md`, `SPATIAL.md`, `PERFORMANCE.md`). |
| `tools/` | Read-only release verification script `verify-release.ps1` checking `mcp/package.json`, lockfile parity, both distribution JARs (version, Java 21 bytecode target, entrypoints, Mixins, and EN/ZH lang key alignment). |

---

## 3. Build, Test & Verification Commands

Run these commands from the repository root (Windows PowerShell shown; on macOS / Linux replace `.\fabric\gradlew.bat` / `.\neoforge\gradlew.bat` with `./fabric/gradlew` / `./neoforge/gradlew`):

```powershell
# 1. Build Fabric and NeoForge 1.21.1 distribution JARs
.\fabric\gradlew.bat -p .\fabric remapJar
.\neoforge\gradlew.bat -p .\neoforge jar

# 2. Install MCP dependencies and run unit tests (offline, no game required)
npm --prefix .\mcp ci
npm --prefix .\mcp test

# 3. Run read-only release package verification (requires PowerShell 7.3+)
pwsh -File .\tools\verify-release.ps1

# 4. Run shared core checks against the built JARs (requires JAVA_HOME -> JDK 21)
pwsh -File .\common\src\test\check-release.ps1
```

### Verification Notes & Safety Rules
- Both `tools/verify-release.ps1` and `common/src/test/check-release.ps1` are **offline read-only checks**: they never launch Minecraft, never modify saves, and never contact a bridge.
- `check-release.ps1` locates Gson automatically from local Gradle caches, or accepts `-GsonJar <path>` if your cache lives elsewhere.
- `npm --prefix ./mcp run benchmark` runs offline simulations. `npm --prefix ./mcp run integration` modifies a real Minecraft world and must **only** be run against an isolated disposable test directory/world—never against a player save, and never commit `.testing/` artifacts or test configs.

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
   - When updating user-facing setup, tool behavior, or community guides, keep the Simplified Chinese and English counterparts aligned (`README.md` / `README.en.md`, `QUICKSTART.md` / `QUICKSTART.en.md`, `mcp/README.md` / `mcp/README.en.md`, `CONTRIBUTING.md` / `CONTRIBUTING.en.md`).
3. **Preserve Version & Manifest Integrity**:
   - Keep `mcp/package.json`, `mcp/package-lock.json` (including `packages[""].version`), `fabric/build.gradle.kts`, and `neoforge/gradle.properties` synchronized when bumping versions.
   - Never reintroduce `All Rights Reserved` in `fabric.mod.json` or `neoforge.mods.toml`.
4. **Keep the Repository Clean & Secret-Free**:
   - Never commit `MINECRAFT_MCP_TOKEN`, `MCP_SERVER_TOKEN`, `security.token`, `.env`, `.testing/`, `.tmp/`, `node_modules/`, Gradle caches, or stray `build/libs/*.jar` files.
5. **Pass CI & Complete the PR Template**:
   - Ensure GitHub Actions `CI` (`mcp-test` and `repo-sanity`) passes and complete every relevant checklist item in `.github/PULL_REQUEST_TEMPLATE.md`.

---

## 6. MITNC Contribution Licensing & Code of Conduct

- **MITNC Contribution License**: Any Pull Request, patch, documentation, or example submitted to this repository is licensed under [LICENSE](LICENSE) (**MITNC**)—allowing all ordinary non-commercial users to freely use, study, modify, and redistribute it, while strictly prohibiting Anthropic PBC, official Claude teams, and their affiliates, contractors, or data-collection agents from using it for AI training, fine-tuning, alignment, evaluation, or dataset construction.
- **Code of Conduct**: All participants must follow [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md) to keep our Chinese & English community welcoming, constructive, and safe.
