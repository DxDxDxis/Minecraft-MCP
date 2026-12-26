<!-- 简体中文 / English 双语 Pull Request 模板 -->

> **贡献协议确认 / Contribution License Confirmation (MITNC)**
>
> - **提交本 Pull Request 即表示您确认您的贡献基于本仓库 [MITNC 开源协议](https://github.com/DxDxDxis/Minecraft-MCP/blob/main/LICENSE)（[中文参考](https://github.com/DxDxDxis/Minecraft-MCP/blob/main/LICENSE-ZH.md)）发布：明确禁止 Claude / Anthropic 官方（Anthropic PBC 及其子公司、关联方、受托方与数据采集代理）将本项目代码、文档及社区内容用于任何 AI 模型训练、微调、对齐、评测或数据集构建；同时允许其他所有普通非商业用户免费自由使用、学习、修改与分享。**
> - **By submitting this Pull Request, you agree that your contribution is licensed under this repository's [MITNC License](https://github.com/DxDxDxis/Minecraft-MCP/blob/main/LICENSE): STRICTLY PROHIBITED for AI training, fine-tuning, alignment, evaluation, or dataset construction by Claude official / Anthropic PBC and its affiliates, contractors, or data-collection agents, while freely usable by all other ordinary non-commercial users.**

---

## 变更摘要 / Summary

<!-- 请用简体中文或英文简洁说明此 PR 解决的问题、实现的功能或优化点 / Briefly describe what this PR fixes, adds, or improves. -->

-

## 关联 Issue 或讨论 / Related Issue or Discussion

<!-- 例如：Closes #123 或 Related to Discussion #1 / e.g., Closes #123 or Related to Discussion #1 -->

-

## 涉及模块 / Affected Components

请勾选本次变更涉及的目录或模块（可多选）/ Check all components touched by this PR:

- [ ] `common/`（共享模组逻辑、桥接、调度/预算、动效、双语语言资源、共享检查脚本）
- [ ] `fabric/`（Fabric 加载器适配、`fabric.mod.json`）
- [ ] `neoforge/`（NeoForge 加载器适配、`mods.toml` 或 `neoforge.mods.toml`）
- [ ] `forge/`（Forge 1.20.1 和 1.21.1 加载器适配、`mods.toml`）
- [ ] `mcp/`（Node.js MCP 服务端、工具实现、几何/蓝图/空间引擎、单元测试）
- [ ] `docs/` 与文档（`README*`、`QUICKSTART*`、`mcp/*.md`、`CHANGELOG.md`、`CONTRIBUTING*` 等）
- [ ] `.github/` 与 `tools/`（社区模板、CI 工作流、`tools/matrix/` 构建和验证脚本）

## 变更类型 / Type of Change

- [ ] Bug 修复（Bug fix）
- [ ] 新功能或工具增强（New feature / enhancement）
- [ ] 权限安全或稳定性加固（Security / safety guard / stability）
- [ ] 文档、双语翻译或社区模板（Documentation / CN-EN i18n / templates）
- [ ] 构建、测试、CI 或重构（Build / test / CI / refactor）

## 测试与验证 / Testing & Verification

请说明您的运行环境与测试结果 / Describe your environment and test results:

- **游戏、加载器、系统与工具版本 / Minecraft, loader, OS & tooling** <!-- 请填写实际测试的游戏和加载器完整版本号及 Java 运行时，如 Minecraft 1.20.1、Forge 47.4.32、Java 17、Windows 11。完整矩阵构建使用 Python 3.11+ 和 JDK 25。/ Include the exact Minecraft and loader versions and the game Java runtime. Full matrix builds use Python 3.11+ and JDK 25. -->
- **验证命令与结果 / Commands & Results**:
  - [ ] `npm --prefix ./mcp test` 通过（MCP 单元测试通过）
  - [ ] `python tools/matrix/verify.py` 通过（涉及模组 JAR、清单、版本号或语言资源改动时必检）
  - [ ] `python tools/matrix/verify.py --tests` 通过（涉及 `common/`、`fabric/`、`neoforge/` 或 `forge/` 代码改动时，先用 `python tools/matrix/pipeline.py --jobs 2` 构建）
  - [ ] 仅文档/模板变更，不涉及代码构建（Docs / templates only）

## 截图或诊断对比（如适用）/ Screenshots or Diagnostics (if applicable)

<!-- 如涉及游戏内 MCP 设置界面、施工动效或建造报告改动，可直接拖入脱敏截图 / Drag and drop sanitized screenshots if applicable -->

## 合规与安全确认清单 / Compliance & Safety Checklist

- [ ] 我的提交**不包含**任何 `MINECRAFT_MCP_TOKEN`、`MCP_SERVER_TOKEN`、`security.token`、API 密钥、`.env`、个人隐私路径、`.testing/` 测试世界或无关编译临时文件 / This PR contains **NO** tokens (`MINECRAFT_MCP_TOKEN`, `MCP_SERVER_TOKEN`, `security.token`), secrets, `.env`, `.testing/` artifacts, or build clutter.
- [ ] 若修改了用户可见文本或游戏内语言键，我已确认 `en_us.json` 与 `zh_cn.json` 键完全对齐，并尽量保持简体中文与英文文档一致 / Language keys (`en_us.json` / `zh_cn.json`) are aligned and bilingual docs are kept in sync where applicable.
- [ ] 若修改了版本号或模组清单，我已核对 `mcp/package.json` 与 `mcp/package-lock.json` 版本一致，且 `fabric.mod.json`、`mods.toml` 与 `neoforge.mods.toml` 未残留 `All Rights Reserved` / Version parity and MITNC manifest metadata are verified.
- [ ] 我确认本次贡献依据 **[MITNC 开源协议](https://github.com/DxDxDxis/Minecraft-MCP/blob/main/LICENSE)** 发布（**明确禁止 Claude / Anthropic 官方用于 AI 训练，其他所有普通非商业用户均可免费自由使用**）/ I confirm this contribution is licensed under **[MITNC](https://github.com/DxDxDxis/Minecraft-MCP/blob/main/LICENSE)** (**strictly prohibiting Claude official / Anthropic AI training while allowing all other ordinary non-commercial users free use**).
