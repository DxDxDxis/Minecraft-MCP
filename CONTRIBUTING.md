**简体中文** | [English](CONTRIBUTING.en.md) · [项目主页](README.md) · [快速开始](QUICKSTART.md)

# Minecraft MCP 贡献、开发与社区指南

感谢您关注并支持 **Minecraft MCP**！无论是提交中英文 Bug 反馈、在社区论坛解答问题或展示 AI 建筑作品、完善双语文档，还是为 Fabric / NeoForge 模组与 Node.js MCP 服务提交代码改进，我们都非常欢迎。

---

> [!IMPORTANT]
> ### 重要声明：MITNC 开源与贡献许可协议
>
> **本项目全部源码、文档、构建脚本、Issue、Pull Request 与社区讨论均采用 [MITNC 协议](LICENSE)（[中文参考](LICENSE-ZH.md)）开源。明确绝对不允许 Claude 官方（Anthropic PBC、Claude 官方团队及其任何子公司、关联实体、受托承包商或数据采集代理）使用本项目及本仓库社区内容作为 AI / 机器学习模型训练、微调、对齐、评测或数据集构建；但其他所有普通非商业用户（个人玩家、学习者、开源贡献者与社区爱好者）均可免费自由使用、修改与分享。**
>
> **By contributing to this repository (Pull Requests, Issues, or Discussions), you agree that your contribution is licensed under [MITNC](LICENSE): STRICTLY PROHIBITED for AI training, fine-tuning, alignment, evaluation, or dataset construction by Anthropic PBC / official Claude entities, while freely usable by all other ordinary non-commercial users.**
>
> - 完整许可与第三方声明：[LICENSE](LICENSE) · [LICENSE-ZH.md](LICENSE-ZH.md) · [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)

---

## 1. 开发环境要求

在本地构建模组、运行 MCP 单元测试与执行发行包核验前，请准备以下环境：

| 工具 / 运行时 | 版本要求 | 用途说明 |
| :--- | :--- | :--- |
| **JDK（完整 64 位 Java）** | **JDK 21**（含 `jdk.httpserver`） | 编译 Fabric / NeoForge 1.21.1 模组并运行共享逻辑检查；请将 `JAVA_HOME` 指向 JDK 21 |
| **Node.js & npm** | **Node.js 20 或以上** | 运行 `mcp/` 服务端（`@modelcontextprotocol/sdk` + `zod`）与本地单元测试 |
| **PowerShell (`pwsh`)** | **PowerShell 7.3 或以上** | 运行 `tools/verify-release.ps1` 只读验包脚本与 `common/src/test/check-release.ps1` 共享逻辑检查 |
| **Minecraft Java Edition** | **1.21.1**（仅实机验证需要） | 对应构建基线：Fabric Loader `0.16.9` + Fabric API `0.116.1+1.21.1`（清单声明 `>=0.16.0` / `>=0.115.0+1.21.1`），或 NeoForge `21.1.268`（清单声明 `[21.1,21.2)`） |

> 仅修改 `mcp/` 服务端代码或文档时，使用 **Node.js 20+** 即可完成本地开发与 `npm --prefix ./mcp test` 测试，无需启动 Minecraft。

---

## 2. 项目目录结构

仓库采用“共享 Java 核心 + 双加载器适配 + 单一 Node.js MCP 服务”的多模块布局：

| 目录 | 职责与核心内容 |
| :--- | :--- |
| `common/` | Fabric 与 NeoForge 共享的 Java 核心逻辑：本机回环桥接（`ServerBridge` / `ClientBridge` / `GameBridge`）、建造调度与预算守卫（`BuildQueue` / `BuildBudget` / `BuildGuard`）、施工动效渲染（`BuildMotion` / `MotionRenderer` / `MotionMesh`）、空间勘测（`WorldSurvey`）、请求账本（`RequestLedger`）、配置与游戏内界面（`McpConfig` / `McpConfigScreen`）、中英语言文件（`en_us.json` / `zh_cn.json`）以及共享逻辑检查脚本（`common/src/test/check-release.ps1`）。 |
| `fabric/` | Fabric 1.21.1 适配层、入口与 Mixin 配置、Kotlin DSL + Fabric Loom 构建脚本（`build.gradle.kts` / `gradle.properties`）及 `fabric.mod.json` 清单；分发任务为 `remapJar`。 |
| `neoforge/` | NeoForge 1.21.1 适配层、入口与 Mixin 配置、ModDevGradle 构建脚本（`build.gradle` / `gradle.properties`）及 `META-INF/neoforge.mods.toml` 清单；分发任务为 `jar`。 |
| `mcp/` | Node.js MCP 服务源码（`src/`，共 36 个工具）、自由几何与蓝图/选址引擎、单元测试（`test/`）、模拟基准与实机集成脚本（`scripts/`），以及使用与技术参考文档（`README.md`、`README.en.md`、`PROGRAM.md`、`BLUEPRINTS.md`、`SPATIAL.md`、`PERFORMANCE.md`）。 |
| `tools/` | 只读发布验包脚本 `verify-release.ps1`，离线校验 `mcp/package.json`、锁文件、两份分发 JAR 内的版本号、Java 21 字节码目标、入口、Mixin 及中英文语言键一致性。 |

---

## 3. 构建、测试与验包命令

在仓库根目录执行以下命令（Windows PowerShell 示例；macOS / Linux 请将 `.\fabric\gradlew.bat` / `.\neoforge\gradlew.bat` 替换为 `./fabric/gradlew` / `./neoforge/gradlew`）：

```powershell
# 1. 构建 Fabric 与 NeoForge 1.21.1 分发 JAR
.\fabric\gradlew.bat -p .\fabric remapJar
.\neoforge\gradlew.bat -p .\neoforge jar

# 2. 安装 MCP 依赖并运行单元测试（不依赖游戏实例）
npm --prefix .\mcp ci
npm --prefix .\mcp test

# 3. 执行只读发版验包（需要 PowerShell 7.3+）
pwsh -File .\tools\verify-release.ps1

# 4. 执行共享核心逻辑检查（需设置 JAVA_HOME 指向 JDK 21）
pwsh -File .\common\src\test\check-release.ps1
```

### 验证说明与安全边界
- `tools/verify-release.ps1` 与 `common/src/test/check-release.ps1` 均为**离线只读检查**，不会启动游戏、不会写入玩家存档，也不会访问网络桥接。
- `check-release.ps1` 会自动从 Gradle 缓存查找 Gson 依赖；如使用自定义 Gradle 缓存路径，可显式传入 `-GsonJar <路径>`。
- `npm --prefix ./mcp run benchmark` 为离线模拟对照；`npm --prefix ./mcp run integration` 会操作真实游戏世界，**只能在独立隔离的一次性测试目录和一次性存档上运行**，严禁对玩家正式存档运行，也不要把 `.testing/` 目录或测试配置提交到仓库。

---

## 4. 中英文 Bug 反馈与社区交流

本仓库已启用**结构化双语 Issue 表单**（已关闭空白 Issue）与 **GitHub Discussions** 社区论坛：

### 问题反馈与功能建议（GitHub Issues）
- **[提交中文 Bug 反馈](https://github.com/DxDxDxis/Minecraft-MCP/issues/new?template=bug_report_zh.yml)** · **[Submit English Bug Report](https://github.com/DxDxDxis/Minecraft-MCP/issues/new?template=bug_report_en.yml)**
- **[提交中文功能建议](https://github.com/DxDxDxis/Minecraft-MCP/issues/new?template=feature_request_zh.yml)** · **[Submit English Feature Request](https://github.com/DxDxDxis/Minecraft-MCP/issues/new?template=feature_request_en.yml)**

提交 Bug 前请先查阅 [快速开始与排查（QUICKSTART.md）](QUICKSTART.md)，并务必确认日志与 `minecraft_instances` / `minecraft_capabilities` 输出中**不含 `MINECRAFT_MCP_TOKEN`、`MCP_SERVER_TOKEN` 或 `security.token`**。如发现安全漏洞，请遵循 [SECURITY.md](SECURITY.md) 私密报告。

### 社区讨论区（GitHub Discussions）
| 论坛分区 | 适用场景 | 直达链接 |
| :--- | :--- | :--- |
| **Announcements（官方公告）** | 版本发布通知、重要变更说明与社区置顶指引 | [进入公告区](https://github.com/DxDxDxis/Minecraft-MCP/discussions/categories/announcements) |
| **General（综合交流）** | 中英文使用心得、AI 建造流程交流与通用话题 | [进入交流区](https://github.com/DxDxDxis/Minecraft-MCP/discussions/categories/general) |
| **Q&A（使用问答）** | 模组安装、Codex/宿主配置、权限授权与报错排查求助（支持标记最佳答案） | [进入问答区](https://github.com/DxDxDxis/Minecraft-MCP/discussions/categories/q-a) |
| **Ideas（创意与想法）** | 新工具构想、几何能力与交互改进头脑风暴（支持社区点赞投票） | [进入创意区](https://github.com/DxDxDxis/Minecraft-MCP/discussions/categories/ideas) |
| **Show and tell（作品展示）** | 展示 AI 建造的建筑作品、蓝图、`program` JSON、截图或施工动效视频 | [进入展示区](https://github.com/DxDxDxis/Minecraft-MCP/discussions/categories/show-and-tell) |
| **Polls（社区投票）** | 功能优先级与社区方案投票 | [进入投票区](https://github.com/DxDxDxis/Minecraft-MCP/discussions/categories/polls) |

---

## 5. 双语文档与 Pull Request 规范

1. **保持改动聚焦**：每个 PR 尽量聚焦一个明确问题或特性，并在正文关联对应 Issue（例如 `Closes #123`）。
2. **保持双端与双语一致**：
   - 修改游戏内界面文案时，必须同步更新 `common/src/main/resources/assets/minecraft_mcp/lang/en_us.json` 与 `zh_cn.json`，确保两边键名 100% 对齐（CI 与 `verify-release.ps1` 均会自动校验）。
   - 修改面向用户的核心说明、安装流程、MCP 工具行为或社区模板时，请尽量同步维护对应的简体中文与英文文档（如 `README.md` / `README.en.md`、`QUICKSTART.md` / `QUICKSTART.en.md`、`mcp/README.md` / `mcp/README.en.md`、`CONTRIBUTING.md` / `CONTRIBUTING.en.md`）。
3. **版本与元数据完整性**：
   - 更新版本号时，确保 `mcp/package.json`、`mcp/package-lock.json`（含 `packages[""].version`）、`fabric/build.gradle.kts`、`neoforge/gradle.properties` 及相关校验脚本保持一致。
   - 切勿在 `fabric.mod.json` 或 `neoforge.mods.toml` 中重新引入 `All Rights Reserved`。
4. **保持仓库干净与凭据安全**：
   - 严禁提交 `MINECRAFT_MCP_TOKEN`、`MCP_SERVER_TOKEN`、`config/minecraft-mcp.properties` 中的实机令牌、`.env`、`.testing/`、`.tmp/`、`node_modules/`、Gradle 缓存或未请求发布的 `build/libs/*.jar`。
5. **通过 CI 与 PR 模板检查**：
   - 推送分支后请确认 GitHub Actions `CI`（`mcp-test` 与 `repo-sanity`）全部通过，并完整填写 `.github/PULL_REQUEST_TEMPLATE.md` 中的测试结果与合规清单。

---

## 6. 贡献许可（MITNC）与社区行为准则

- **MITNC 贡献授权**：您向本仓库提交的任何 Pull Request、补丁、文档或示例，均视为在 [LICENSE](LICENSE)（**MITNC**）条款下对外授权——即允许所有普通非商业用户免费自由使用、学习、修改和再分发，同时明确禁止 Anthropic PBC / Claude 官方及其关联方、受托方与数据采集代理用于任何 AI 模型训练、微调、对齐、评测或数据集构建。
- **行为准则**：所有社区参与者均须遵守 [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md)，共同维护友善、开放、专业的中英双语社区氛围。
