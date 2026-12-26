**简体中文** | [English](CONTRIBUTING.en.md) · [项目主页](README.md) · [快速开始](QUICKSTART.md)

# Minecraft MCP 贡献、开发与社区指南

感谢您关注并支持 **Minecraft MCP**！欢迎反馈问题、展示 AI 建筑作品、完善双语文档，或为 Fabric、NeoForge、Forge 模组和 Node.js MCP 服务提交代码。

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

请按开发任务准备工具。仅修改 MCP 服务时，安装 Node.js 和 npm 即可。

| 工具 / 运行时 | 版本要求 | 用途说明 |
| :--- | :--- | :--- |
| **Python** | **3.11 或以上** | 运行 `tools/matrix/` 中的多版本构建、验包和打包脚本 |
| **完整 JDK** | **JDK 25** | 编译各版本模组，执行 Java 回归和静态链接检查。确保 `PATH` 中的 `java` 和 `javac` 都来自 JDK 25 |
| **Node.js 和 npm** | **Node.js 20 或以上** | 运行 `mcp/` 服务与单元测试 |
| **PowerShell** | 可选 | 在 Windows 上通过 `pwsh` 调用验包与回归检查脚本 |

编译脚本会按目标版本设置 Java 字节码级别。实机测试需使用含 `jdk.httpserver` 的完整运行时。Minecraft 1.20.1–1.20.4 使用 Java 17，1.20.5–1.21.1 使用 Java 21，26.1–26.4 使用 Java 25。具体加载器版本与验证范围见[兼容矩阵](COMPATIBILITY.md)。

---

## 2. 项目目录结构

三个加载器共用 Java 核心和同一套 Node.js MCP 服务。

| 目录 | 职责与核心内容 |
| :--- | :--- |
| `common/` | 本地桥接、建造队列与预算、空间勘测、请求账本、施工动效、游戏设置、双语资源及 Java 回归测试。`versions/` 存放版本专用代码。 |
| `fabric/`、`neoforge/` | 两个加载器各自的入口、适配代码和模组清单。Gradle 工程仅用于 Minecraft 1.21.1 的本地开发和调试。 |
| `forge/` | Forge 共用入口及 1.20.1、1.21.1 专用的动效网络适配代码。 |
| `mcp/` | Node.js MCP 服务源码（`src/`，共 36 个工具）、自由几何与蓝图/选址引擎、单元测试（`test/`）、模拟基准与实机集成脚本（`scripts/`），以及使用与技术参考文档（`README.md`、`README.en.md`、`PROGRAM.md`、`BLUEPRINTS.md`、`SPATIAL.md`、`PERFORMANCE.md`）。 |
| `tools/matrix/` | 定义支持的版本组合，准备依赖，适配源码与映射，构建并检查各版本 JAR，打包独立 MCP 服务。 |
| `release-dist/` | 分发用模组 JAR 和 MCP 服务 ZIP、TAR.GZ 包。构建缓存与临时检查报告放在 `.matrix/` 中。 |

---

## 3. 构建、测试与验包命令

以下命令均从仓库根目录执行。先安装 MCP 依赖并运行 Node.js 单元测试。

```powershell
npm --prefix ./mcp ci
npm --prefix ./mcp test
```

发布前运行完整构建与检查。Fabric 和 NeoForge 各覆盖 1.20.1–1.21.1、26.1–26.4 两个范围内的 14 个正式版，Forge 仅覆盖 1.20.1 和 1.21.1，共 30 个 JAR。

```powershell
python tools/matrix/pipeline.py --jobs 2
python tools/matrix/pipeline.py --check-rebuild --jobs 2
python tools/matrix/verify.py --tests
python tools/matrix/linkage.py
python tools/matrix/package_mcp.py
python tools/matrix/check_mcp.py
python tools/matrix/check_capture.py
```

| 命令 | 检查范围或产物 |
| :--- | :--- |
| `pipeline.py` | 按需下载游戏与加载器依赖，编译并生成 `release-dist/minecraft-mcp-<加载器>-<游戏版本>-<模组版本>.jar`。 |
| `pipeline.py --check-rebuild` | 在临时目录再次编译，逐字节比较发行 JAR，不覆盖已测文件。 |
| `verify.py` | 离线核对 JAR 数量与文件名、重复包、CRC、模组与锁文件版本、Java 字节码、加载器入口、Mixin 注册和中英文资源。 |
| `verify.py --tests` | 先执行静态验包，再对每个 JAR 分别运行 `MotionChecks`、`BudgetChecks`、`LedgerChecks`。完整矩阵共 90 次。缓存缺失时会下载游戏版本元数据和对应的 Gson。完整报告写入 `.matrix/checks.json`。 |
| `linkage.py` | 按目标游戏和加载器的映射检查类、字段、方法引用及 Mixin 注入目标。按需补齐依赖，完整报告写入 `.matrix/linkage.json`。 |
| `package_mcp.py` | 单独生成 `release-dist/minecraft-mcp-server-<版本>.zip` 和同名 `.tar.gz`，两者包含相同的服务源码、依赖清单和文档。 |
| `check_mcp.py` | 比较归档内容，分别安装依赖，执行 stdio 握手、工具列表和两份离线设计。 |
| `check_capture.py` | 分别在 12 份 26.x JAR 上验证 PNG 像素、截图忙碌、取消和重试。不会读取真实游戏画面。 |

只调试一个组合时，可在 `pipeline.py` 和 `verify.py` 后添加相同的 `--mc 1.20.1 --loader forge` 参数，并给 `linkage.py --jar` 传入对应的 JAR 路径。Windows 也可通过 `pwsh -File ./tools/verify-release.ps1` 执行静态验包，或通过 `pwsh -File ./common/src/test/check-release.ps1` 运行 Java 回归。

### 游戏实测与安全边界

上述构建和检查都不会启动 Minecraft、连接游戏桥接或修改存档。请在 PR 中分别记录通过的检查、实际启动的客户端或独立服组合，以及尚未验证的功能。`npm --prefix ./mcp run benchmark` 运行离线模拟。`npm --prefix ./mcp run integration` 会修改世界，只能在隔离的一次性测试世界中使用。

逐版本运行 `smoke_fabric.py` 和 `smoke_fml.py` 时，传入各版本的 Java、已接受的测试服 EULA 文件及所需的独立服目录。具体参数见各脚本的 `--help`。保留每次运行目录，直到 `python tools/matrix/report.py` 核对测试副本、控制台日志、重编译记录与发行包并生成报告和清单。若遇到 Windows 下的 NeoForge 26.x `DebugFile` 日志，给 NeoForge 26.4 的测试命令加 `--control` 再运行一次，然后把生成的 `console.log` 通过 `report.py --control <路径>` 传入。交付前用 `python -B tools/matrix/verify.py --checksums` 复查。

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
   - 修改面向用户的核心说明、安装流程、MCP 工具行为或社区模板时，请尽量同步维护对应的简体中文与英文文档（如 `README.md` / `README.en.md`、`QUICKSTART.md` / `QUICKSTART.en.md`、`COMPATIBILITY.md` / `COMPATIBILITY.en.md`、`mcp/README.md` / `mcp/README.en.md`、`CONTRIBUTING.md` / `CONTRIBUTING.en.md`）。
3. **版本与元数据完整性**：
   - 更新版本号时，确保 `mcp/package.json`、`mcp/package-lock.json`（含 `packages[""].version`）、`mcp/src/index.mjs`、`fabric/build.gradle.kts`、`neoforge/gradle.properties` 以及 `tools/matrix/` 中的版本定义（如 `tools/matrix/pipeline.py` 的 `RELEASE`、`tools/matrix/check_mcp.py` 及相关校验脚本）保持一致。
   - 切勿在 `fabric.mod.json`、`mods.toml` 或 `neoforge.mods.toml` 中重新引入 `All Rights Reserved`。
4. **保持仓库干净与凭据安全**：
   - 严禁提交 `MINECRAFT_MCP_TOKEN`、`MCP_SERVER_TOKEN`、`config/minecraft-mcp.properties` 中的实机令牌、`.env`、`.testing/`、`.tmp/`、`.matrix/`、`node_modules/`、Gradle 缓存或未请求发布的 `release-dist/` 和 `build/libs/` 产物。
5. **通过 CI 与 PR 模板检查**：
   - 推送分支后请确认 GitHub Actions `CI`（`mcp-test` 与 `repo-sanity`）全部通过，并完整填写 `.github/PULL_REQUEST_TEMPLATE.md` 中的测试结果与合规清单。

---

## 6. 贡献许可（MITNC）与社区行为准则

- **MITNC 贡献授权**：您向本仓库提交的任何 Pull Request、补丁、文档或示例，均视为在 [LICENSE](LICENSE)（**MITNC**）条款下对外授权——即允许所有普通非商业用户免费自由使用、学习、修改和再分发，同时明确禁止 Anthropic PBC / Claude 官方及其关联方、受托方与数据采集代理用于任何 AI 模型训练、微调、对齐、评测或数据集构建。
- **行为准则**：所有社区参与者均须遵守 [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md)，共同维护友善、开放、专业的中英双语社区氛围。
