# 更新日志 / Changelog

[简体中文](#简体中文) | [English](#english)

---

<a id="简体中文"></a>
## 简体中文

### [0.3.0 — 多版本与多加载器矩阵] — 2026-12-26

- **全版本矩阵适配**：Fabric 与 NeoForge 各覆盖 14 个正式版（`1.20.1–1.21.1` 与 `26.1–26.4`，跳过 `1.21.2–1.21.11` 与 `26.4.1`），新增 **Forge** 支持（覆盖 `1.20.1` 与 `1.21.1`），共计 **30 份版本专用模组 JAR**，按游戏版本对应 Java 17 / 21 / 25。依赖版本、加载器下限与 Forge 功能说明见 [兼容矩阵](COMPATIBILITY.md)。
- **30 包独立服全量验收与独立归档**：全部 30 份成品均通过离线结构/字节码/静态链接检查、90 次 Java 回归测试（`MotionChecks`、`BudgetChecks`、`LedgerChecks`）、12 次 26.x 截图测试以及 30 次隔离独立服启动/读写/请求去重/撤销/关服验收；逐包验收记录 `verification.json`、两份独立 MCP 服务端归档与完整 `SHA256SUMS.txt` 随发行提供。下方首发记录描述原有的两份 1.21.1 Gradle 构建，单人世界实测结果仅适用于当时的构建。

### [0.3.0] — 2026-12-25（正式开源首发 · MITNC）

#### 核心新能力
- **自由建造与工程报告**：新增 `minecraft_build` 与 `minecraft_build_report`（全量共 **36 个 MCP 工具**），支持几何程序（`program.version: 1`）、组件与逐格编辑混合输入，覆盖 `design`（离线编译）、`preview`（现场只读预检）、`build`（授权施工）与 `patch`（基于修订的局部增量更新）。
- **大工程分区、接口与流式能力**：支持多区域 `project` 工程管理、`dependsOn` 依赖校验、跨区命名接口 `interfaces` 连通性复核、`minecraft_upload_blueprint` 分片上传（SHA-256 校验）以及独立规则几何的大体积索引求值。
- **自适应调度与写前保护**：共享游戏逻辑新增 `BuildBudget`（自适应每刻耗时预算）与 `BuildGuard`（逐格写前保护、授权替换及基于真实写入历史的逆序选择性撤销），保留 `RequestLedger` 请求幂等与防重账本。
- **客户端自适应动效与只读诊断**：支持可选 `motion_v2` / `intent_v2` 通道；游戏内 **MCP 设置** 界面新增按帧耗时和积压自动调节动效数量（`motion.adaptive`）与客户端动效只读诊断面板，完整提供 52/52 组简体中文与英文界面词条。
- **可选重启对账**：支持通过 `MINECRAFT_MCP_PROJECT_DIR` 持久化任务清单与请求索引，供 MCP 重启后只读核对在途与未确认子任务（不存凭据或完整蓝图）。

#### 平台、验证与开源发布
- **双加载器支持（Minecraft Java 1.21.1 / Java 21）**：提供 `minecraft-mcp-fabric-1.21.1-0.3.0.jar`（构建依赖 Fabric Loader 0.16.9 + Fabric API 0.116.1+1.21.1）与 `minecraft-mcp-neoforge-1.21.1-0.3.0.jar`（构建依赖 NeoForge 21.1.268），共享 `common` 逻辑模块，协议沿用 `/v1` 与 `protocolVersion: "2"`。
- **独立验证与质量保障**：Node.js MCP 本地单测 51/51 通过；双端 JAR 通过 `verify-release.ps1` 与 `check-release.ps1`（`MotionChecks`、`BudgetChecks`、`LedgerChecks`）；双端隔离单人小屋实测均达成 162/162 逐格匹配、47 处支撑、27 格净空、5/5 往返路径及撤销后 567/567 完整复扫。
- **开源许可与双语社区建设**：采用 **MITNC**（MIT 非商业与禁止 Claude / Anthropic 官方 AI 训练许可协议，普通非商业用户完全自由免费使用），内嵌 `LICENSE` 至双端 JAR 与 MCP 发行包，补齐中英双语文档（`README`、`QUICKSTART`、`mcp/README`）、GitHub Issues/Discussions/PR 模板、`CONTRIBUTING`、`SECURITY`、`CODE_OF_CONDUCT`、`THIRD_PARTY_NOTICES` 与 `SHA256SUMS.txt` 校验发布。

### [0.2.0] — 2026-12-24

- **空间感知与路径核验**：新增地形扫描、方块快照（`xyz-rle-v1` 分页）、自动选址、地基识别、结构与碰撞往返通路分析（`minecraft_scan_terrain`、`minecraft_scan_snapshot`、`minecraft_find_build_site`、`minecraft_detect_foundation`、`minecraft_analyze_structure`、`minecraft_verify_build`）。
- **住宅与组件蓝图体系**：新增结构化蓝图（`schemaVersion: 1`）、组件生成器、参考特征记录、差异对比、修补与撤销工具。
- **客户端弹簧动效与机位取景**：桥接协议升级至 `protocolVersion: "2"`，新增方块放置/替换/移除弹簧动画与独立机位截图（`minecraft_capture_views`）。

### [0.1.0] — 2026-12-20

- **双加载器 MCP 桥接基线**：建立本机 `127.0.0.1` 服务端（`8765`）与客户端（`8766`）HTTP 桥接、最小权限控制模型、Fabric 与 NeoForge 1.21.1 适配器，以及基础世界读写、后台任务队列与玩家操作工具。

---

<a id="english"></a>
## English

### [0.3.0 — Multi-Version & Multi-Loader Matrix] — 2026-12-26

- **Full Version Matrix**: Fabric and NeoForge each cover 14 stable releases (`1.20.1–1.21.1` and `26.1–26.4`, skipping `1.21.2–1.21.11` and `26.4.1`), plus new **Forge** support for `1.20.1` and `1.21.1` — **30 version-specific mod JARs total** targeting Java 17, 21, and 25 as required by Minecraft. See the [compatibility matrix](COMPATIBILITY.en.md) for exact dependencies and Forge feature parity.
- **30-JAR Dedicated-Server Verification & Bundles**: All 30 JARs passed offline archive/bytecode/static linkage checks, 90 Java regression runs (`MotionChecks`, `BudgetChecks`, `LedgerChecks`), 12 modern capture tests, and 30 isolated dedicated-server startup, read/write, replay, undo, and shutdown checks. Per-JAR evidence (`verification.json`), standalone MCP server archives, and `SHA256SUMS.txt` ship with the release. The original singleplayer results below apply only to the two initial 1.21.1 Gradle builds.

### [0.3.0] — 2026-12-25 (Initial Open-Source Release · MITNC)

#### Highlights
- **Free-Build Engine & Paginated Reports**: Added `minecraft_build` and `minecraft_build_report` (bringing the server to **36 MCP tools** across stdio and optional Streamable HTTP), supporting composable geometry programs (`program.version: 1`), legacy components, and per-block edits across `design` (offline), `preview` (read-only on-site), `build`, and `patch` (revision-checked incremental updates).
- **Regional Partitioning, Cross-Region Interfaces & Streaming**: Added `project` region ownership, `dependsOn` verification, named cross-region `interfaces` reachability checks, chunked SHA-256 verified blueprint uploads (`minecraft_upload_blueprint`), and indexed evaluation for large regular geometry.
- **Adaptive Scheduling & Pre-Write Protection**: Added shared `BuildBudget` (adaptive per-tick time budgeting) and `BuildGuard` (per-cell pre-write protection, allow-listed replacement, and history-backed selective undo) alongside `RequestLedger` idempotency tracking.
- **Adaptive Client Block Motion & Diagnostics UI**: Added optional `motion_v2` / `intent_v2` channels, frame-time adaptive effect throttling (`motion.adaptive`), read-only client motion diagnostics inside **MCP Settings**, and full 52/52 English & Simplified Chinese UI translations.
- **Optional Post-Restart Reconciliation**: Added `MINECRAFT_MCP_PROJECT_DIR` to persist sanitized task manifests and request indices for read-only reconciliation after an MCP server restart (without storing credentials or full blueprints).

#### Platforms, Verification & Open-Source Release
- **Dual-Loader Minecraft Java 1.21.1 (Java 21)**: Ships `minecraft-mcp-fabric-1.21.1-0.3.0.jar` (built against Fabric Loader 0.16.9 + Fabric API 0.116.1+1.21.1) and `minecraft-mcp-neoforge-1.21.1-0.3.0.jar` (built against NeoForge 21.1.268), sharing `common` game logic over `/v1` and `protocolVersion: "2"`.
- **Verification**: 51/51 Node.js MCP tests passing; both mod JARs verified via `verify-release.ps1` and `check-release.ps1` (`MotionChecks`, `BudgetChecks`, `LedgerChecks`); isolated singleplayer cabin runs verified 162/162 matched blocks, 47 supports, 27 clearance cells, 5/5 round-trip paths, and 567/567 clean post-undo scans on both loaders.
- **Licensing & Bilingual Community**: Released under **MITNC** (MIT Non-Commercial & No-Claude-AI-Training License — free for all ordinary non-commercial users), embedding `LICENSE` into both mod JARs and standalone MCP server bundles, with full bilingual ZH/EN documentation (`README`, `QUICKSTART`, `mcp/README`), GitHub Issue/Discussion/PR templates, `CONTRIBUTING`, `SECURITY`, `CODE_OF_CONDUCT`, `THIRD_PARTY_NOTICES`, and `SHA256SUMS.txt`.

### [0.2.0] — 2026-12-24

- **Spatial Survey & Pathfinding**: Added terrain/block scanning (`xyz-rle-v1` pagination), automated site selection, foundation detection, structure analysis, and collision-based round-trip path verification.
- **Blueprint & Residence Workflow**: Added `schemaVersion: 1` blueprints, structured residence/component generators, diff/repair, and undo tooling.
- **Client Block Motion & Detached Camera**: Upgraded bridge to `protocolVersion: "2"` with spring block animations and detached camera capture (`minecraft_capture_views`).

### [0.1.0] — 2026-12-20

- **Initial Dual-Loader MCP Bridge**: Established localhost `127.0.0.1` server (`8765`) and client (`8766`) HTTP bridges, least-privilege permission controls, Fabric & NeoForge 1.21.1 adapters, and core world/task/player tools.
