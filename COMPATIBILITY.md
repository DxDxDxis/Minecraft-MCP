**简体中文** | [English](COMPATIBILITY.en.md) · [项目主页](README.md) · [快速开始](QUICKSTART.md)

# Minecraft MCP 0.3.0 兼容矩阵与 Forge 功能说明

同一套 Node.js 20+ 服务提供 36 个 MCP 工具。游戏端按 **游戏版本和加载器** 选择一个 JAR，文件名是 `minecraft-mcp-<加载器小写>-<游戏版本>-0.3.0.jar`。例如 Forge 1.21.1 使用 `minecraft-mcp-forge-1.21.1-0.3.0.jar`。同一实例的 `mods/` 里只放一份 Minecraft MCP。Fabric 还要安装表中对应的 Fabric API。

## 已构建并通过独立服测试的组合

表内填写的是本次使用的确切依赖版本。Fabric Loader 统一使用 **0.20.1**。`—` 表示没有为该组合发行 JAR。适用范围只包含表中列出的正式版，跳过 1.21.2 至 1.21.11，不含快照、预发布版和 26.4.1。游戏 Java 运行时需包含 `jdk.httpserver`。

| Minecraft Java 版 | Java | Fabric API | NeoForge | Forge |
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

Fabric 和 NeoForge 各有 14 个 JAR，最低 1.20.1，最高 26.4。Forge 仅有 1.20.1 和 1.21.1 两个 JAR。NeoForge 的 1.20.3、1.20.5、26.1、26.1.1、26.4 使用带 beta 标记的加载器。其他加载器补丁版本即使符合包内声明，也未逐一测试。

## Forge 功能差异

**本次没有发现 Forge 必须删减的 MCP 功能。** 两个 Forge 版本都注册了服务端和客户端入口。实测的服务端能力列表与同版本 Fabric、NeoForge 相同。下面区分已验证的行为和仍需客户端确认的部分。

| 能力 | Forge 1.20.1 和 1.21.1 的实现及验证 |
| --- | --- |
| 世界状态、快照、写入、去重、撤销 | 两版均已在空白独立服实际写入金块，读回、重放相同请求并撤销，确认恢复为空气。 |
| 蓝图、地形、批量施工、暂停与恢复、命令和事件 | 共用 `ServerBridge`、`WorldSurvey`、`BuildQueue` 和权限检查。两版均返回完整的 16 项服务端能力。没有在每版逐项执行全部操作。 |
| 任务预算、设置迁移、分片与回执 | 直接针对两个分发 JAR 执行 Java 回归测试，通过。 |
| 玩家动作、背包、截图、多视角、菜单和施工动效 | 客户端入口、公共实现和 Mixin 随包提供。已检查类和符号，未逐版进入图形客户端验证画面、操作和实际双端配对。 |
| 版本与联机限制 | Forge 47 与 52 分别对接相应的网络和事件接口。Forge 使用可选的 `minecraft_mcp:bridge_v2` 通道承载动效与意图消息。双端应使用相同游戏版本和加载器的对应包，未验证混合加载器联机。 |

只有服务端安装模组时，可用授权的世界工具。需要玩家视角、玩家代操作或可视动效时，还需要对应客户端模组和权限。单人游戏需进入世界。远程服的权限由服主管理。旧游戏版本本身没有的方块或方块状态，任何加载器都不能直接放置。

例如，使用 `examples/free-cabin.json` 时，如果要允许在写入位置替换短草，1.20.1 和 1.20.2 的 `replaceAtWrites` 应填写 `minecraft:grass`，后续版本填写 `minecraft:short_grass`。预检按方块 ID 精确匹配授权，两个名称不会互相授权。`minecraft:grass_block` 是草方块，不属于这两种短草。

## 验收依据

- 30 份成品分别校验 ZIP CRC、重复条目、类文件 Java 目标、加载器及游戏版本、入口、Mixin 注册、52 组中英文词条和公共类。每份 JAR 的 SHA-256 均不同。
- 对照各游戏版本和加载器的类路径，检查发布命名空间中的类型、成员、Mixin 目标、注入方法与 Shadow。NeoForge 1.21 和 1.21.1 的 `SectionCompiler` 额外重载依据加载器补丁声明核对。静态检查不能证明实际渲染效果。
- 30 份成品分别在 Java 17、21 或 25 的独立测试服启动。每次使用新世界、回环地址、独立端口和临时令牌。核验游戏版本、加载器、模组版本、16 项能力列表、状态、快照、写入回读、同一请求去重、撤销回读与正常关服。测试未修改玩家存档。每份成品另跑 `MotionChecks`、`BudgetChecks`、`LedgerChecks`，共 90 次。
- Forge 1.21.1 已消除匿名 Gson `TypeToken` 子类导致的事件总线加载报错，两版 Forge 最终复测均无 ERROR 或 FATAL。NeoForge 1.20.1 沿用早期分支的 `forge` 元数据和 SRG 名称，桥接会正确报告 `neoforge`。两个 1.20.1 包仍须分开安装。
- 在本次 Windows 环境上，6 个 NeoForge 26.x 测试服启动时，Log4j `DebugFile` 在 Netty 探测 `kqueue` 和 `epoll` 时各报一条错误。移除 MCP 模组的 NeoForge 26.4 对照服也复现相同两条错误。上述服务器仍完成启动、读写、撤销与保存退出。其他操作系统和第三方模组整合包未测试。
- `release-dist/verification.json` 保存每包的检查结果和 SHA-256。`release-dist/SHA256SUMS.txt` 可校验全部 JAR、两种 MCP 归档及验收报告。MCP 归档直接在解压后的包根目录执行 `npm ci`，再将宿主入口指向 `src/index.mjs`。

## 从源码复查

使用 Python 3.11+ 和完整 JDK 25，保证 `java`、`javac` 都来自 JDK 25。矩阵构建按目标分别指定 `--release 17`、`21` 或 `25`。首次构建会下载相应游戏、映射和加载器依赖到 `.matrix/`。以下命令在源码仓库根目录运行。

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

只重建单个组合可用 `python tools/matrix/pipeline.py --loader forge --mc 1.21.1`。只对已有 JAR 做离线结构检查可用 `python -B tools/matrix/verify.py`。核对本次成品与校验清单可加 `--checksums`。单测和符号检查都不会启动游戏。复跑独立服请使用已接受的测试服 `eula.txt` 和相应 Java，在 `tools/matrix/smoke_fabric.py` 或 `tools/matrix/smoke_fml.py` 后加 `--help` 查看参数。后者从官方安装器生成的独立服目录复制运行库，使用全新的世界。重新构建后，原有报告不会自动覆盖新包，必须按新哈希重新验收。

## English summary

For the full English version of this page, see **[COMPATIBILITY.en.md](COMPATIBILITY.en.md)**. Each populated cell above corresponds to a separate distribution JAR that passed dedicated-server startup, snapshot, write/readback, request replay, undo and shutdown checks. Install one matching mod and, for Fabric, the listed API with Loader 0.20.1. Only Forge 1.20.1 and 1.21.1 are included. Both exposed the same 16 server operations as the other loaders. No Forge-specific feature omission was identified. Client rendering, input and multiplayer pairing have not been verified in-game across the matrix. The Windows NeoForge 26.x `DebugFile` errors during Netty native transport probing also occurred in a 26.4 control run without the mod. See `verification.json` for per-JAR evidence.
