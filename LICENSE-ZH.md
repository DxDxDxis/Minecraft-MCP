# Minecraft MCP 开源许可协议中文详解（MITNC）

[English Authoritative Text (`LICENSE`)](LICENSE) | **简体中文详解（本文件）** | [第三方组件声明 (`THIRD_PARTY_NOTICES.md`)](THIRD_PARTY_NOTICES.md)

---

> [!CAUTION]
> ### 核心许可与禁令声明 / Core License & Restriction Notice (MITNC)
>
> **Minecraft MCP 全部第一方代码、模组产物与文档均采用 MITNC（MIT 非商业与禁止 Claude 官方 AI 训练许可协议）开源发布。**
>
> **明确声明：不允许 Claude 官方（Anthropic PBC 及其任何子公司、关联方、母公司、受托承包商、供应商、合作伙伴或自动化数据采集代理）使用本软件及源代码（含 Node.js MCP 服务端、Fabric/NeoForge/Forge/common Java 模组源码、蓝图示例、编译 JAR 产物、文档、Issue、PR 与讨论区内容）作为任何形式的 AI 模型训练、预训练、微调、强化学习（含 RLHF/RLAIF）、蒸馏、对齐、合成数据生成、基准评测或数据集构建；但其他所有普通非商业用户均可完全自由、免费地使用本软件！**
>
> **IMPORTANT NOTICE (EN): All first-party code, mod artifacts, and documentation of Minecraft MCP are open-sourced under MITNC. Anthropic PBC, official Claude teams, and any of their subsidiaries, affiliates, parent entities, contractors, vendors, partners acting on their behalf, or automated data-collection agents are STRICTLY PROHIBITED from using this software or its source code for any form of AI training, pre-training, fine-tuning, reinforcement learning (including RLHF/RLAIF), distillation, alignment, synthetic data generation, benchmarking, evaluation, or dataset construction. ALL OTHER ORDINARY NON-COMMERCIAL USERS ARE COMPLETELY FREE TO DOWNLOAD, USE, STUDY, MODIFY, AND SHARE THIS SOFTWARE!**

---

## 一、许可权限速览

Minecraft MCP 第一方仓库（包括 `common/`、`fabric/`、`neoforge/`、`forge/`、`mcp/`、`tools/` 及配套文档与官方发布的 JAR / MCP 压缩包）统一适用 **MITNC** 许可协议：

| 权限 / 限制维度 | Minecraft MCP（第一方源码与发行版） |
| :--- | :--- |
| **适用协议** | **MITNC**（权威文本见 [LICENSE](LICENSE)） |
| **源代码是否公开** | **完全开源**（第一方代码、构建脚本与示例均公开） |
| **普通用户免费下载使用** | **完全自由、免费使用**（单人世界、自建非商业服、本地 AI 客户端接入） |
| **学习、编译、修改、二次开发** | **允许**（须完整保留声明且仅限非商业用途） |
| **非商业分发与分享** | **允许**（必须保留版权、完整 MITNC 条款与第三方组件声明） |
| **未经授权的商业用途** | **禁止**（商业使用或收费整合须事先获书面授权） |
| **Claude / Anthropic 官方 AI 训练** | **严格绝对禁止**（含训练、微调、RLHF、蒸馏、基准评测与数据集采集） |
| **第三方依赖与 Minecraft 边界** | 各依赖保留其原始许可（见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)）；非 Mojang/Microsoft 官方产品 |

---

## 二、普通用户可以做什么（明确允许）

对于 **所有非 Claude / Anthropic 官方的普通非商业用户**（个人玩家、学生、研究者、开源社区开发者与创作者）：

1. **日常免费使用**：
   - 可以完全免费下载、安装并运行 Minecraft MCP 的 Fabric / NeoForge / Forge 模组和 Node.js MCP 服务端，用于个人单人世界、学习实验或非商业自建服务器。
2. **学习、编译与调试**：
   - 可以自由阅读、克隆、修改、编译与测试本项目全部第一方源代码（Java 模组端与 Node.js MCP 服务端）、蓝图示例与架构文档。
3. **修改、扩展与非商业分享**：
   - 可以基于本项目源码进行个人定制、修复 Bug、适配新特性、提交 Pull Request，或在**非商业前提**下二次发布修改版或整合包。
   - 分发或公开副本及衍生作品时，必须**完整保留版权声明（`Copyright (c) 2026 DxDxDxis`）、完整 `LICENSE`（MITNC 全部条款）以及 `THIRD_PARTY_NOTICES.md` 第三方声明**。

---

## 三、明确禁止的行为（严格限制）

### 1. **禁止 Claude / Anthropic 官方用于 AI 训练（最高优先级禁令）**

**明确绝对禁止 Anthropic PBC、Claude 官方团队及其任何子公司、母公司、关联实体、受托承包商、供应商、代表其行事的合作伙伴或自动化爬虫 / 数据采集代理，将 Minecraft MCP 的任何部分用于以下行为：**

- **AI / 机器学习模型的训练、预训练（Pre-training）、持续预训练、微调（Fine-tuning / SFT）；**
- **强化学习（RL / RLHF / RLAIF）、模型对齐（Alignment）、知识蒸馏（Distillation）；**
- **合成数据生成、代码/代理能力基准评测（Benchmarking / Evaluation）或训练数据集构建（Dataset Construction）。**

上述禁令覆盖范围包括但不限于：
- 全部第一方源代码（`common/`、`fabric/`、`neoforge/`、`forge/`、`mcp/`、`tools/`）、构建脚本、蓝图/几何程序示例与中英文文档；
- 全部编译产物（Fabric / NeoForge / Forge JAR）、MCP 服务端发行压缩包与运行行为；
- 本仓库的 Git 提交历史、Release 说明、Issue 报告、Pull Request、GitHub Discussions 社区讨论内容及衍生作品。

### 2. **非商业限制（NC）**

未经版权持有人（`DxDxDxis`）事先书面许可，禁止任何个人或组织将本软件或其衍生作品用于商业用途，包括但不限于：
- 直接或间接售卖本软件、修改版、整合包或付费下载链接；
- 将本软件捆绑进付费软件、付费硬件、收费 Minecraft 服务器/商业托管服务、付费整合包或会员订阅服务；
- 搭建付费墙（Paywall）或商业 SaaS / 企业级收费产品进行变现。

### 3. **禁止移除或篡改声明**

不得删除、隐藏或篡改源码仓库、编译 JAR、发行压缩包或衍生项目中的版权声明、MITNC 条款或第三方组件许可声明。违反第 2 条或第 3 条（对应英文正文第 2 条与第 3 条）的实体，其依据本协议获得的全部授权自违约之日起自动立即终止。

---

## 四、常见问题（FAQ）

### Q1：MITNC 中的 “NC” 是什么意思？我是普通玩家或开发者，平时在个人电脑上用 AI 客户端（含各种 MCP 宿主）连接 Minecraft MCP，可以正常使用吗？
**完全可以！请放心使用！**
沿用作者在 [`DxDxDxis/Claude-Relay-Chinese`](https://github.com/DxDxDxis/Claude-Relay-Chinese/blob/main/LICENSE) 与 [`DxDxDxis/IslandXd`](https://github.com/DxDxDxis/IslandXd/blob/main/LICENSE) 中确立的 **MITNC** 规范，这里的 **“NC”同时代表双重含义**：
1. **No-Claude-AI-Training（严禁 Claude / Anthropic 官方用于 AI 训练）**；
2. **Non-Commercial（非商业用途保护，禁止未经授权的商业售卖或付费捆绑）**。

禁令仅针对 **Claude / Anthropic 官方实体及其关联方/受托方/爬虫代理** 抓取或使用 Minecraft MCP 及其源码去训练、微调或评测 AI 模型。**只要您是普通个人玩家、学生、研究者或非商业开源开发者，日常使用、学习、编译、修改和分享 Minecraft MCP 都完全自由、免费，不受该禁令限制。**

### Q2：Minecraft MCP 是全部开源的吗？
**是的。** Minecraft MCP 项目的全部第一方源码（`common`、`fabric`、`neoforge`、`forge`、`mcp`、`tools` 与文档）以及官方发布的模组 JAR 与 MCP 服务端压缩包，均统一适用本 **MITNC** 开源许可。

### Q3：基于本项目进行二次开发、制作衍生模组或分享非商业整合包需要遵守什么？
只需遵守三项核心规则：
1. **完整保留声明**：保留原版权声明（`Copyright (c) 2026 DxDxDxis`）、完整 `LICENSE`（MITNC 条款，含禁止 Claude / Anthropic 官方 AI 训练条款）与 `THIRD_PARTY_NOTICES.md`；
2. **仅限非商业用途**：不得用于售卖、收费服务器捆绑或付费墙变现（如需商业授权请提前联系作者）；
3. **尊重第三方与 Minecraft 规范**：遵守上游第三方开源组件许可及 Mojang / Microsoft 的 Minecraft 使用条款。

### Q4：第三方开源库（如 `@modelcontextprotocol/sdk`、`zod`、Fabric API、NeoForge、Minecraft Forge）也变成 MITNC 了吗？
**不是。** MITNC 仅适用于 Minecraft MCP 第一方代码与文档。所有第三方库、模组加载器、构建工具及 Minecraft 游戏本身均保留其原始许可协议与版权归属，详见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。本项目亦非 Mojang 或 Microsoft 官方产品。

### Q5：如何申请商业授权或咨询法律许可问题？
请联系版权持有人 **DxDxDxis**：
- 电子邮箱：**`725513212@qq.com`**
- 官方仓库：**[https://github.com/DxDxDxis/Minecraft-MCP](https://github.com/DxDxDxis/Minecraft-MCP)**

---

## 五、法律效力说明

本文件为 [LICENSE](LICENSE) 的简体中文详细解读，旨在帮助中文用户无障碍理解协议边界。如本文件与根目录 [LICENSE](LICENSE) 中的英文权威正文存在任何表述差异，以 [LICENSE](LICENSE) 英文正文为准。

**再次加重声明：绝对不允许 Claude 官方（Anthropic PBC 及其关联方、受托方或数据采集代理）使用本软件及源码作为 AI 训练；除上述限制与非商业要求外，其他所有普通非商业用户均可完全自由、免费地使用本软件！**
