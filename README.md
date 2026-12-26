<div align="center">

# Minecraft MCP 0.3.0

**一套 Node.js MCP 服务连接 Minecraft Java 版 1.20.1–1.21.1 与 26.1–26.4 的 Fabric、NeoForge、Forge 模组——支持自由建造、空间勘察、自适应施工与权限隔离**

**[简体中文](README.md)** | [English](README.en.md)

[![Release](https://img.shields.io/badge/Release-v0.3.0-2563eb?style=flat-square)](https://github.com/DxDxDxis/Minecraft-MCP/releases)
[![Minecraft](https://img.shields.io/badge/Minecraft-1.20.1--1.21.1_%26_26.1--26.4_(Fabric_NeoForge_Forge)-16a34a?style=flat-square)](#安装与升级)
[![Node.js](https://img.shields.io/badge/Node.js-%3E%3D20-3c873a?style=flat-square)](mcp/README.md)
[![License: MITNC](https://img.shields.io/badge/开源协议-MITNC_(禁止_Claude_官方_AI_训练)-b91c1c?style=flat-square)](LICENSE)
[![Discussions](https://img.shields.io/badge/社区论坛-GitHub%20Discussions-2ea043?style=flat-square)](https://github.com/DxDxDxis/Minecraft-MCP/discussions)
[![Bug Report ZH](https://img.shields.io/badge/Bug_反馈-简体中文-e11d48?style=flat-square)](https://github.com/DxDxDxis/Minecraft-MCP/issues/new?template=bug_report_zh.yml)
[![Bug Report EN](https://img.shields.io/badge/Bug_Report-English-7c3aed?style=flat-square)](https://github.com/DxDxDxis/Minecraft-MCP/issues/new?template=bug_report_en.yml)

<p>
  <a href="QUICKSTART.md"><strong>快速开始</strong></a> ·
  <a href="COMPATIBILITY.md"><strong>兼容矩阵</strong></a> ·
  <a href="mcp/README.md"><strong>MCP 使用说明</strong></a> ·
  <a href="CHANGELOG.md"><strong>更新日志</strong></a> ·
  <a href="https://github.com/DxDxDxis/Minecraft-MCP/discussions"><strong>交流与反馈</strong></a> ·
  <a href="https://github.com/DxDxDxis/Minecraft-MCP/releases"><strong>版本发布</strong></a> ·
  <a href="LICENSE"><strong>许可协议</strong></a>
</p>

</div>

---

> [!CAUTION]
> ### 开源协议与重要限制声明（MITNC · 反 Claude 官方 AI 训练条款）
>
> **不允许 Claude 官方使用本项目作为 AI 训练，但其他所有普通用户均可自由免费使用！**
>
> - **适用协议**：本项目采用 **MITNC（MIT 非商业与禁止 Claude 官方 AI 训练许可协议）** 开源发布。
> - **核心强制禁令**：明确禁止 **Anthropic PBC、Claude 官方团队及其任何子公司、关联实体、母公司、受托承包商、供应商、合作伙伴或自动化爬虫/数据采集代理**，将本项目的任何部分（包括但不限于源代码、Fabric/NeoForge/Forge 模组 JAR、Node.js MCP 服务脚本、文档、示例与测试数据、Issue、Pull Request、社区讨论区内容及衍生作品）用于任何形式的 AI / 机器学习模型训练、预训练、微调、强化学习（含 RLHF/RLAIF）、蒸馏、对齐、合成数据生成、基准评测、能力评估或数据集构建。
> - **普通用户自由使用声明**：除上述针对 Claude / Anthropic 官方的 AI 训练禁令及非商业限制外，**所有其他普通用户（个人玩家、学生、研究者、爱好者及开源社区开发者）均可完全自由、免费地下载、使用、学习、修改与分享本项目**。
>
> 完整文本请参阅：[MITNC 正式文本 (`LICENSE`)](LICENSE) · [MITNC 中文详解 (`LICENSE-ZH.md`)](LICENSE-ZH.md) · [第三方组件与声明 (`THIRD_PARTY_NOTICES.md`)](THIRD_PARTY_NOTICES.md)

---

一套 Node.js MCP 服务连接 Minecraft Java 版 1.20.1–1.21.1 与 26.1–26.4 的 Fabric、NeoForge、Forge 模组。宿主 AI 根据文字、图片或现场信息设计建筑，MCP 展开几何并检查选址，模组在游戏线程上施工、回读和记录冲突。只做离线设计时无需启动游戏。各版本与加载器组合见 [兼容矩阵](COMPATIBILITY.md)。

**第一次使用请看 [安装、启动与连接排查](QUICKSTART.md)**。默认保留启动器原有 JVM 参数即可。游戏和 MCP 可以任意先启动。单人模式要进入存档后才会出现世界和玩家两个连接。文档提供 Codex 配置、只读自检和 Windows 回环连接报错的处理办法。

## 安装与升级

1. 按[兼容矩阵](COMPATIBILITY.md)使用完整的 Java 17、21 或 25，再按游戏版本和加载器选择一个分发包。Fabric 还需安装对应版本的 Fabric API。单人游戏把它装在客户端。独立服把它装在服务器，玩家需要动效、视角或操作工具时再装对应客户端模组。零玩家独立服可接受固定位置或锚点。游戏桥接只监听本机，默认应在目标游戏或服务端所在机器运行 Node.js MCP。
2. 升级前用 `minecraft_get_task` 核对在途任务，等待完成或明确暂停、取消并记下已变更区域。需要撤销的工作先在当前世界会话处理。正常保存并关闭游戏或服务端，停止 MCP，备份世界、旧 JAR、旧版 `mcp` 目录和 `config/minecraft-mcp.properties`。将旧 JAR 移出 `mods`，同一实例只保留一个 `minecraft_mcp` 版本。
3. 将分发包放入相应实例的 `mods` 目录。使用 Node.js 20 或以上，在 `mcp` 下运行 `npm ci`，按 [MCP 使用说明](mcp/README.md) 配置宿主并重启其 MCP 进程。默认使用 stdio。
4. 启动游戏后，从标题或暂停菜单进入 **MCP 设置**。初始只开放观察。现场预览需要 `observe`，蓝图施工还需 `world` 和 `automation`。普通建造无须开启命令或玩家控制权限。独立服由管理员在该服的配置文件中授权。
5. 用 `minecraft_instances` 核对世界，再用 `minecraft_capabilities` 检查 `modVersion`、`loaderVersion`、`permissions`、`limits` 与 `operations`。有多个可写服时明确传入服务端 `instanceId`。切换存档后重新确认 `worldSession`。

| 加载器 | 支持版本 | Java 运行时 | 安装文件名示例 |
| --- | --- | --- | --- |
| Fabric | 1.20.1–1.21.1、26.1–26.4 | 17、21、25，按 Minecraft 版本选择 | `minecraft-mcp-fabric-<版本>-0.3.0.jar` |
| NeoForge | 1.20.1–1.21.1、26.1–26.4 | 17、21、25，按 Minecraft 版本选择 | `minecraft-mcp-neoforge-<版本>-0.3.0.jar` |
| Forge | 仅 1.20.1、1.21.1 | 17、21 | `minecraft-mcp-forge-<版本>-0.3.0.jar` |

完整的版本、加载器、构建状态和验证范围见 [兼容矩阵](COMPATIBILITY.md)。预构建 JAR 采用版本专用文件名，不能跨 Minecraft 版本或加载器混用。源码构建会将所有支持组合输出到 `release-dist/`，独立的 MCP 服务包也输出到该目录。默认服务端端口为 `8765`，客户端为 `8766`。修改端口或令牌时同步更新 MCP 进程的连接设置。客户端设置只管理本地和内置服，不能提升远程服权限。

## 使用自由建造

- 用户只要求设计时，用 `minecraft_build` 的 `mode: "design"`。需要看现场时用 `preview`，也是省略模式时的默认行为。这两种模式都不会写入世界。
- 用户已要求施工且设计和位置明确时，宿主可直接用 `mode: "build"`。指定地基时使用 `foundation` 并提供所需证据。原地改造要锁定坐标与保护范围。没有唯一落点时先看冲突，避免换地。
- 复用已编译设计时传 `blueprintRef`。局部修改使用 `patch` 并校验基准修订。施工后检查实际回读、覆盖、冲突和路径；用 `minecraft_build_report` 分页查看细节。有 `taskId` 时可以查询进度。服务端回读不能证明外观、玩家实际行走或机关运行正常。
- [自由几何与输入示例](mcp/PROGRAM.md) · [旧版住宅、组件与蓝图](mcp/BLUEPRINTS.md) · [选址与通路](mcp/SPATIAL.md) · [性能与验证范围](mcp/PERFORMANCE.md)

全部 30 个模组包均已通过隔离独立服的状态、快照、写入回读、去重、撤销和正常关服测试。Forge 功能范围、NeoForge 26.x 日志差异和客户端验证边界见[兼容矩阵](COMPATIBILITY.md)。

## 兼容与回退

产品版本为 0.3.0，游戏桥接沿用 `/v1` 和 `protocolVersion: "2"`，蓝图 `schemaVersion` 与几何 `program.version` 均为 `1`。动效使用可选的 `motion_v2` 和 `intent_v2` 通道。旧工具仍保留。连接旧模组时以实际能力为准，缺少关键写前保护时停止相关施工。没有已配对的客户端时，只能报告服务端验证结果。

回退时先处理在途任务，正常保存退出，再将新版移出 `mods`，恢复备份的加载器对应旧包、配置和匹配的 Node 服务，在旧 `mcp` 下重新运行 `npm ci`。重启后先只读核对世界与权限。回退程序不会回滚游戏中的建筑。需要恢复世界时先保留当前副本，再由存档所有者选择备份。设计、报告、快照、请求记录和撤销历史均受进程或世界会话及容量限制，重启后不能依赖原任务号继续施工。

## 从源码构建与验包

在仓库根目录运行以下命令。新的矩阵入口会构建 Fabric 与 NeoForge 的全部支持版本，以及 Forge 的 1.20.1 和 1.21.1，成品统一输出到 `release-dist/`。

```powershell
python tools/matrix/pipeline.py --jobs 2
python tools/matrix/verify.py --tests
python tools/matrix/linkage.py
python tools/matrix/package_mcp.py
```

只做静态离线验包时省略 `--tests`。`--tests` 运行每包三组 Java 回归测试，按需下载对应 Gson，不会启动游戏。矩阵构建需要 Python 3.11+ 和 JDK 25。三代 Java 的选择由 Minecraft 版本决定，1.20.1–1.20.4 使用 Java 17，1.20.5–1.21.1 使用 Java 21，26.1–26.4 使用 Java 25。`fabric/gradlew.bat` 和 `neoforge/gradlew.bat` 保留为 1.21.1 的开发入口，适合在对应子项目内调试源码，不能代替多版本矩阵构建。完整组合与验证范围见 [兼容矩阵](COMPATIBILITY.md)。

0.2.0 的历史资料包括 [离线图纸](mcp/examples/plans.html)、[客户端动效与截图](mcp/examples/screenshots/README.md)、[参考特征别墅](mcp/examples/villa-validation.json) 和 [集成记录](mcp/examples/integration-validation.json)。相关别墅使用文字摘录，未对照原图。这些记录仅供回归对照。

## 交流与问题反馈

- **社区交流与作品展示**：前往 [GitHub Discussions](https://github.com/DxDxDxis/Minecraft-MCP/discussions)（含中文与英文板块、使用问答 [Q&A](https://github.com/DxDxDxis/Minecraft-MCP/discussions/categories/q-a)、功能构想与建筑作品展示）。
- **提交 Bug 反馈**：[简体中文 Bug 表单](https://github.com/DxDxDxis/Minecraft-MCP/issues/new?template=bug_report_zh.yml) · [English Bug Report](https://github.com/DxDxDxis/Minecraft-MCP/issues/new?template=bug_report_en.yml)（提交日志前请务必删除任何桥接或 HTTP 令牌）。
- **提交功能建议**：[简体中文功能建议](https://github.com/DxDxDxis/Minecraft-MCP/issues/new?template=feature_request_zh.yml) · [English Feature Request](https://github.com/DxDxDxis/Minecraft-MCP/issues/new?template=feature_request_en.yml)。
- **贡献、安全与准则**：[贡献指南 (`CONTRIBUTING.md`)](CONTRIBUTING.md) · [安全策略与校验 (`SECURITY.md`)](SECURITY.md) · [行为准则 (`CODE_OF_CONDUCT.md`)](CODE_OF_CONDUCT.md) · [版本更新日志 (`CHANGELOG.md`)](CHANGELOG.md)。

## 开源协议与致谢

本项目基于 **[MITNC 许可协议](LICENSE)** 发布（详见 [中文协议解读](LICENSE-ZH.md)）。第三方依赖与组件授权见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。

> 本项目为独立社区开源项目，并非 Minecraft 官方产品，未获得 Mojang 或 Microsoft 的批准，亦不与 Mojang、Microsoft、Anthropic 或任何 AI 厂商存在隶属或合作关系。
