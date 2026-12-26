# 第三方组件与许可边界 / Third-Party Notices & License Boundaries

[MITNC 正式协议 (`LICENSE`)](LICENSE) | [MITNC 中文详解 (`LICENSE-ZH.md`)](LICENSE-ZH.md) | **第三方组件声明（本文件）**

[简体中文](#简体中文) | [English](#english)

---

> [!IMPORTANT]
> **NOT AN OFFICIAL MINECRAFT PRODUCT. NOT APPROVED BY OR ASSOCIATED WITH MOJANG OR MICROSOFT.**
>
> **非 Minecraft 官方产品。未经 Mojang 或 Microsoft 批准，亦与之无任何关联。**

> [!CAUTION]
> **第一方与第三方许可边界声明（MITNC）：Minecraft MCP 第一方代码、资源与文档采用 [MITNC](LICENSE) 开源发布。明确绝对不允许 Claude 官方（Anthropic PBC 及其关联方、受托方或数据采集代理）使用 Minecraft MCP 本软件及第一方源码作为任何 AI 训练、微调、对齐、评测或数据集构建用途；其他所有普通非商业用户均可自由免费使用本软件！本协议仅适用于第一方作品，不替代、不覆盖亦不修改下方各第三方组件各自的原始许可协议。**
>
> **First-Party vs. Third-Party Boundary Notice (MITNC): First-party Minecraft MCP code, assets, and documentation are open-sourced under [MITNC](LICENSE). Anthropic PBC, official Claude teams, and any of their affiliates, contractors, or data-collection agents are STRICTLY PROHIBITED from using Minecraft MCP software or first-party source code for any form of AI training, fine-tuning, alignment, evaluation, or dataset construction; ALL OTHER ORDINARY NON-COMMERCIAL USERS ARE FREE TO USE THIS SOFTWARE! MITNC applies exclusively to first-party works and neither replaces, overrides, nor alters any upstream third-party license listed below.**

---

<a id="简体中文"></a>
## 简体中文

### 1. 非官方声明与许可边界原则
- **Minecraft / Mojang / Microsoft 非官方声明**：Minecraft MCP 为独立社区开源项目，**非 Minecraft 官方产品，未经 Mojang Studios 或 Microsoft Corporation 批准，亦与之无任何关联**。“Minecraft” 及其相关名称为 Mojang AB / Microsoft Corporation 的商标。本仓库与发行包**不包含、不分发**任何 Minecraft 游戏客户端、服务端程序、官方资产或专有二进制文件。
- **第一方许可范围**：根目录 [LICENSE](LICENSE)（MITNC）仅约束版权持有人 **DxDxDxis** 拥有权利的 Minecraft MCP 第一方源码（`common/`、`fabric/`、`neoforge/`、`forge/`、`mcp/`、`tools/`）、示例、文档及编译产物。
- **第三方许可独立保留**：本项目依赖、引用或通过包管理器/加载器在运行期加载的第三方开源组件与工具链，均完整保留其原作者版权声明与上游原始许可协议，不受 MITNC 条款变更。

### 2. 主要第三方组件与许可清单

确切的 Node.js 传递依赖版本与完整许可字段以 [`mcp/package-lock.json`](mcp/package-lock.json) 为准；发行矩阵依赖见 [兼容矩阵](COMPATIBILITY.md) 和 `tools/matrix/`。1.21.1 的 Gradle 开发依赖以 `fabric/gradle.properties`、`fabric/build.gradle.kts`、`neoforge/gradle.properties`、`neoforge/build.gradle` 为准：

| 组件名称 | 项目中的版本 / 声明范围 | 在项目中的用途 | 上游许可协议与说明 |
| :--- | :--- | :--- | :--- |
| **`@modelcontextprotocol/sdk`** | `1.32.3` (`mcp/package.json`) | Node.js MCP 协议服务端与 stdio / Streamable HTTP 传输层 | **MIT License**；其传递依赖（如 `hono`、`@hono/node-server`、`express`、`ajv`、`jose`、`cors` 等）各自适用 `mcp/package-lock.json` 所载 MIT / ISC / BSD / Apache-2.0 等原始许可 |
| **`zod`** | `4.6.7` (`mcp/package.json`) | MCP 工具入参、蓝图与几何程序 Schema 校验 | **MIT License** |
| **Fabric Loader** | `0.20.1` | Fabric 模组加载器与入口点机制 | **Apache License 2.0**；由玩家运行环境提供，不打入模组 JAR |
| **Fabric API** | [按游戏版本选择](COMPATIBILITY.md) | Fabric 端 事件、网络与生命周期 API | **Apache License 2.0**；由玩家运行环境提供，不打入模组 JAR |
| **Fabric Loom** | `1.8.12` (`fabric/build.gradle.kts`) | Fabric 模组 Gradle 构建与混淆重映射插件 | **MIT License**（仅构建期使用） |
| **NeoForge** | [按游戏版本选择](COMPATIBILITY.md) | NeoForge 模组加载器与运行时 API | **LGPL-2.1-only**；由玩家运行环境提供，不打入模组 JAR |
| **Minecraft Forge** | `47.4.32` (1.20.1), `52.1.22` (1.21.1) | Forge 模组加载器运行时与网络事件接口 | **LGPL-2.1**；由玩家运行环境提供，不打入模组 JAR |
| **TinyRemapper / Mapping IO / ASM** | `0.10.4` / `0.6.1` / `9.7.1` | 多版本矩阵构建期的混淆映射与字节码重映射工具（仅构建期使用） | **LGPL-3.0**（TinyRemapper）/ **Apache License 2.0**（Mapping IO）/ **BSD-3-Clause**（ASM）；外部构建依赖，不打入模组 JAR |
| **NeoForge ModDevGradle** | `2.0.150` (`neoforge/build.gradle`) | NeoForge 模组 Gradle 开发与打包插件 | **MIT License**（仅构建期使用） |
| **Gradle & Gradle Wrapper** | `8.10.2` (Fabric) / `9.2.1` (NeoForge) | Java 模组自动化构建工具及仓库内的 `gradlew` / `gradle-wrapper.jar` | **Apache License 2.0** |
| **Google Gson** | Minecraft / 加载器运行期提供 | 模组端桥接 JSON 序列化与发布校验测试依赖 | **Apache License 2.0**；运行期由 Minecraft / 加载器提供，不打入模组 JAR |
| **SpongePowered Mixin** | Fabric Loader / NeoForge / Forge 运行期提供 | 模组字节码注入框架（`minecraft_mcp.*.mixins.json`） | **MIT License**；运行期由加载器提供 |
| **Minecraft: Java Edition & Official Mojang Mappings** | `1.20.1–1.21.1`, `26.1–26.4` | 模组目标游戏环境及编译期官方映射表 | **Mojang Studios / Microsoft 专有许可（Minecraft EULA & Mojang Mappings License）**；不随本仓库或发行包分发 |
| **Node.js & OpenJDK / Eclipse Temurin** | Node.js `>=20` / Java `17`, `21`, `25` | 运行 MCP 服务端与编译/运行模组所需的外部运行环境 | **MIT License** (Node.js) / **GPL-2.0 with Classpath Exception** (OpenJDK)；由用户自行安装 |
| **Python** | `>=3.11` | 运行 `tools/matrix/` 多版本构建、静态链接校验与打包脚本（仅构建期使用） | **PSF License（Python Software Foundation License）**；由开发者自行安装，不随发行包分发 |

### 3. 再分发与合规说明
1. **外部工具链不入库**：JDK、Node.js、`node_modules/`、Gradle 缓存及 Minecraft 游戏文件均不纳入本代码仓库，构建与运行请从官方渠道获取。
2. **再分发保留声明**：任何允许的非商业再分发（包括二次编译的模组 JAR 或打包的 MCP 服务端归档），均须完整保留根 `LICENSE`、`THIRD_PARTY_NOTICES.md` 以及 `mcp/package-lock.json` 中记录的第三方依赖声明。
3. **联系与勘误**：Minecraft MCP 第一方版权归属 **`DxDxDxis`**（`725513212@qq.com`），官方仓库为 [https://github.com/DxDxDxis/Minecraft-MCP](https://github.com/DxDxDxis/Minecraft-MCP)。如发现任何第三方组件署名或协议信息遗漏，欢迎通过邮箱或 GitHub Issues 联系我们及时更正。

---

<a id="english"></a>
## English

### 1. Unofficial Product Disclaimer & Licensing Boundary Principles
- **Mojang / Microsoft Disclaimer**: Minecraft MCP is an independent community open-source project. **NOT AN OFFICIAL MINECRAFT PRODUCT. NOT APPROVED BY OR ASSOCIATED WITH MOJANG OR MICROSOFT.** "Minecraft" and related marks are trademarks of Mojang AB / Microsoft Corporation. This repository and its release artifacts do **not** include or redistribute any Minecraft game client, server binaries, official assets, or proprietary files.
- **First-Party Scope**: The root [LICENSE](LICENSE) (MITNC) governs exclusively the first-party source code (`common/`, `fabric/`, `neoforge/`, `forge/`, `mcp/`, `tools/`), examples, documentation, and build outputs authored or lawfully licensed by **DxDxDxis**.
- **Preservation of Third-Party Licenses**: All third-party open-source libraries, mod loaders, APIs, and build tools referenced by or dynamically linked/loaded with Minecraft MCP retain their original upstream copyright notices and licenses unchanged.

### 2. Key Third-Party Components & Licenses

For the complete transitive Node.js dependency tree and exact per-package licenses, refer to [`mcp/package-lock.json`](mcp/package-lock.json). See the [compatibility matrix](COMPATIBILITY.en.md) and `tools/matrix/` for distribution dependencies. For the 1.21.1 Gradle development projects, refer to `fabric/gradle.properties`, `fabric/build.gradle.kts`, `neoforge/gradle.properties`, and `neoforge/build.gradle`:

| Component | Version / Range in Repo | Role in Minecraft MCP | Upstream License & Notes |
| :--- | :--- | :--- | :--- |
| **`@modelcontextprotocol/sdk`** | `1.32.3` (`mcp/package.json`) | Node.js MCP protocol server and stdio / Streamable HTTP transports | **MIT License**; transitive dependencies (such as `hono`, `@hono/node-server`, `express`, `ajv`, `jose`, `cors`) remain under their respective MIT / ISC / BSD / Apache-2.0 licenses as recorded in `mcp/package-lock.json` |
| **`zod`** | `4.6.7` (`mcp/package.json`) | Runtime schema validation for MCP tool arguments, blueprints, and build programs | **MIT License** |
| **Fabric Loader** | `0.20.1` | Fabric mod loader and entrypoint runtime | **Apache License 2.0**; provided at runtime by the user's Fabric installation, not bundled in the mod JAR |
| **Fabric API** | [Per game version](COMPATIBILITY.en.md) | Essential Fabric hooks and APIs | **Apache License 2.0**; provided at runtime by the user's Fabric installation, not bundled in the mod JAR |
| **Fabric Loom** | `1.8.12` (`fabric/build.gradle.kts`) | Gradle plugin for compiling and remapping the Fabric mod | **MIT License** (build-time only) |
| **NeoForge** | [Per game version](COMPATIBILITY.en.md) | NeoForge mod loader and runtime APIs | **LGPL-2.1-only**; provided at runtime by the user's NeoForge installation, not bundled in the mod JAR |
| **Minecraft Forge** | `47.4.32` (1.20.1), `52.1.22` (1.21.1) | Forge mod loader runtime and networking/event APIs | **LGPL-2.1**; provided at runtime by the user's Forge installation, not bundled in the mod JAR |
| **TinyRemapper / Mapping IO / ASM** | `0.10.4` / `0.6.1` / `9.7.1` | Multi-version matrix build-time mapping and bytecode remapping tools | **LGPL-3.0** (TinyRemapper) / **Apache License 2.0** (Mapping IO) / **BSD-3-Clause** (ASM); external build-time dependencies, not bundled in mod JARs |
| **NeoForge ModDevGradle** | `2.0.150` (`neoforge/build.gradle`) | Gradle plugin for developing and packaging the NeoForge mod | **MIT License** (build-time only) |
| **Gradle & Gradle Wrapper** | `8.10.2` (Fabric) / `9.2.1` (NeoForge) | Build automation system and checked-in `gradlew` / `gradle-wrapper.jar` | **Apache License 2.0** |
| **Google Gson** | Provided by Minecraft / mod loaders | JSON serialization for the mod bridge and release-check tests | **Apache License 2.0**; provided at runtime by Minecraft / mod loaders, not bundled in the mod JAR |
| **SpongePowered Mixin** | Provided by Fabric Loader / NeoForge / Forge | Bytecode mixin framework (`minecraft_mcp.*.mixins.json`) | **MIT License**; provided at runtime by the mod loaders |
| **Minecraft: Java Edition & Official Mojang Mappings** | `1.20.1–1.21.1`, `26.1–26.4` | Target game runtime and compile-time official mappings | **Mojang Studios / Microsoft Proprietary (Minecraft EULA & Mojang Mappings License)**; not distributed in this repository or release artifacts |
| **Node.js & OpenJDK / Eclipse Temurin** | Node.js `>=20` / Java `17`, `21`, `25` | External runtimes required to run the MCP server and build/run the mods | **MIT License** (Node.js) / **GPL-2.0 with Classpath Exception** (OpenJDK); installed separately by users |
| **Python** | `>=3.11` | Runs `tools/matrix/` multi-version build, linkage verification, and packaging scripts (build-time only) | **PSF License (Python Software Foundation License)**; installed separately by developers, not bundled in releases |

### 3. Redistribution & Attribution Notes
1. **External Toolchains Excluded**: JDKs, Node.js, `node_modules/`, Gradle caches, and Minecraft game files are not committed to this repository and must be obtained from their official distributions.
2. **Preserving Notices**: Any permitted non-commercial redistribution (including rebuilt mod JARs or packaged MCP server archives) must retain the root `LICENSE`, `THIRD_PARTY_NOTICES.md`, and the third-party metadata recorded in `mcp/package-lock.json`.
3. **Contact & Corrections**: First-party copyright belongs to **`DxDxDxis`** (`725513212@qq.com`, repository: [https://github.com/DxDxDxis/Minecraft-MCP](https://github.com/DxDxDxis/Minecraft-MCP)). If you identify any missing or inaccurate third-party attribution, please email **`725513212@qq.com`** or open an Issue so we can promptly correct it.
