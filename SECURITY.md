# Minecraft MCP 安全策略与校验指南 / Security Policy & Artifact Verification

[简体中文](#简体中文) | [English](#english)

---

> [!CAUTION]
> **安全与许可声明（MITNC）：请仅从官方 GitHub Releases 下载 Minecraft MCP 模组 JAR（Fabric / NeoForge / Forge）与 MCP 服务端发行包，并核对 `SHA256SUMS.txt`。切勿将游戏桥接端口直接暴露到公网，亦严禁在公开 Issue、Discussion、PR 或日志中泄露 `MINECRAFT_MCP_TOKEN` 与 `MCP_SERVER_TOKEN`。明确绝对不允许 Claude 官方（Anthropic PBC 及其子公司、关联方、受托方或数据采集代理）使用或抓取本项目源码、构建产物及安全报告作为任何 AI 模型训练、微调、对齐、评测或数据集构建用途；其他所有普通非商业用户均可免费自由使用并欢迎负责任地报告安全漏洞！**
>
> **Security & License Notice (MITNC): Download Minecraft MCP mod JARs (Fabric / NeoForge / Forge) and MCP server archives ONLY from official GitHub Releases and verify `SHA256SUMS.txt`. Never expose the game bridge to the public internet, and NEVER leak `MINECRAFT_MCP_TOKEN` or `MCP_SERVER_TOKEN` in public Issues, Discussions, PRs, or logs. Anthropic PBC, official Claude teams, and any of their subsidiaries, affiliates, contractors, or data-collection agents are STRICTLY PROHIBITED from using or scraping this project, its artifacts, or security advisories for AI training, fine-tuning, alignment, evaluation, or dataset construction. ALL OTHER ORDINARY NON-COMMERCIAL USERS ARE FREE TO USE THIS SOFTWARE AND ENCOURAGED TO REPORT SECURITY ISSUES RESPONSIBLY!**

---

<a id="简体中文"></a>
## 简体中文

### 1. 受支持版本范围

| 版本系列 | 许可协议 | 安全更新支持状态 |
| :--- | :--- | :--- |
| **Minecraft MCP 0.3.x（当前主线）** | MITNC 开源 | ✅ **积极维护**（通过官方 Releases 与代码更新发布安全修复） |
| **Minecraft MCP 0.1.x – 0.2.x（历史版本）** | MITNC 开源 | ❌ **不再维护**（请升级至 `0.3.x` 最新版本） |

### 2. 威胁模型与本机 `127.0.0.1` 桥接安全边界

Minecraft MCP 采用**本机回环 + 最小权限显式授权**的安全模型，核心设计边界如下：

- **仅绑定 `127.0.0.1` 的本地游戏桥接**：服务端桥接（默认 `http://127.0.0.1:8765`）与客户端桥接（默认 `http://127.0.0.1:8766`）只监听本机回环接口，默认拒绝来自局域网或公网的直连。**请勿**使用无鉴权的端口映射将游戏桥接直接暴露到外部网络。
- **默认只读与权限分级**：全新配置且无外部预设时，仅开启 `observe` 与 `player_observe`（只读观察）；写入世界（`world`）、后台施工（`automation`）、服务器命令（`command`）、玩家操作（`player`）与玩家指令（`player_command`）均默认关闭。
- **单人 vs 独立服信任边界**：游戏内 **MCP 设置** 界面仅管理本机客户端与单人内置服，无法提升或绕过远程独立服的权限设置；独立服授权仅由服主通过服务端 `config/minecraft-mcp.properties` 管理。
- **可选 HTTP MCP 传输与请求体上限**：默认推荐 `stdio` 传输（不额外开监听端口）。仅当设置 `MCP_TRANSPORT=http` 时才启用 HTTP 入口（默认 `http://127.0.0.1:8787/mcp`）；绑定非回环地址时**强制要求**配置 `MCP_SERVER_TOKEN`（通过 `Authorization: Bearer ...` 鉴权）。HTTP 入口与游戏桥接均强制限制单次请求体不超过 `1,000,000` 字节。
- **跨机器部署建议**：如果 AI 宿主与 Minecraft 分处两台机器，应在游戏所在机器运行 Node.js MCP，并通过加密隧道（如 SSH 端口转发或受保护内网 + 强 `MCP_SERVER_TOKEN`）接入，不要把游戏桥接直接暴露至公网。

### 3. 令牌隔离与凭据卫生（`MINECRAFT_MCP_TOKEN` vs `MCP_SERVER_TOKEN`）

项目中存在两类用途完全独立的令牌，请务必严格区分并妥善保管：

| 令牌环境变量 | 作用范围 | 对应配置与安全建议 |
| :--- | :--- | :--- |
| **`MINECRAFT_MCP_TOKEN`** | 保护 **Node.js MCP 进程 ↔ 本地 Minecraft 模组桥接**（`8765` / `8766`） | 对应模组 `config/minecraft-mcp.properties` 中的 `security.token`。多人共用主机或运行独立服时，强烈建议设置高熵随机令牌并收紧配置文件的操作系统读权限。**不建议**使用 JVM 命令行参数 `-Dminecraft_mcp.token=...` 传入，以免在系统进程列表中暴露。修改端口或令牌后需重启独立服与 MCP 进程。 |
| **`MCP_SERVER_TOKEN`** | 仅在 `MCP_TRANSPORT=http` 模式下，保护 **MCP 宿主 ↔ Node.js HTTP 入口**（`Authorization: Bearer`） | **独立于 `MINECRAFT_MCP_TOKEN`，请勿复用同一密钥。** 绑定非回环地址时必须设置。 |

**凭据卫生红线：**
1. **严禁**将 `MINECRAFT_MCP_TOKEN`、`MCP_SERVER_TOKEN` 或 `security.token` 写入蓝图/设计 JSON、`brief` 文本、日志、验收报告、Git 提交、Issue、Discussion 或 Pull Request。
2. 如不慎在日志、截图或聊天中暴露令牌，请**立即轮换新令牌**并重启对应的游戏/独立服与 MCP 进程。
3. 若启用 `MINECRAFT_MCP_PROJECT_DIR` 做重启后只读对账，请指向仅当前用户可读写访问的私有本地目录。
4. 切勿将 `MINECRAFT_MCP_PERMISSIONS` 设为系统全局环境变量，避免无意放开其他新游戏实例的写入或命令权限。

### 4. 如何私密报告安全漏洞

如果您在 Minecraft MCP 模组（Fabric / NeoForge / Forge / `common/`）、本地桥接鉴权、权限校验、HTTP 传输或构建/矩阵脚本（`tools/matrix/`）中发现潜在安全漏洞，**请勿在公开 Issue 或 GitHub Discussions 中披露漏洞细节或利用方式（PoC）**。请通过以下任一私密渠道联系维护者：

1. **GitHub 私有安全公告 / Private Vulnerability Reporting（推荐）**：
   [`https://github.com/DxDxDxis/Minecraft-MCP/security/advisories/new`](https://github.com/DxDxDxis/Minecraft-MCP/security/advisories/new)
2. **安全联系邮箱**：
   发送邮件至 **`725513212@qq.com`**，邮件标题请注明 **`[Minecraft-MCP Security]`**。

请在报告中尽量包含：
- 受影响模块、加载器与版本（例如 `Fabric 26.4 v0.3.0`、`NeoForge 1.21.1 v0.3.0`、`Forge 1.20.1 v0.3.0` 或 `mcp v0.3.0`）；
- 运行环境（部署模式、Minecraft 精确版本、Java 17/21/25 与 Node.js 版本、操作系统）；
- 漏洞原理、影响边界与最小可复现步骤；
- 您希望在修复公告中展示的致谢署名（如需匿名请注明）。

我们通常会在 **3–7 个工作日** 内确认收到报告，并与您协同推进修复与披露节奏。

### 5. 官方 `v0.3.0` 发行包 SHA-256 完整性校验指南

请**仅从官方发布页 [`https://github.com/DxDxDxis/Minecraft-MCP/releases`](https://github.com/DxDxDxis/Minecraft-MCP/releases)** 下载官方产物与 `SHA256SUMS.txt`。`v0.3.0` 的 `SHA256SUMS.txt` 共包含 **33 条校验记录**：
- **30 个版本专用模组 JAR**（`minecraft-mcp-<loader>-<mc>-0.3.0.jar`，覆盖 Fabric ×14、NeoForge ×14 [`1.20.1–1.21.1` 与 `26.1–26.4`] 及 Forge ×2 [`1.20.1` 与 `1.21.1`]，对应关系见[兼容矩阵](COMPATIBILITY.md)）；
- **2 个独立 MCP 服务端归档**（`minecraft-mcp-server-0.3.0.zip` 与 `minecraft-mcp-server-0.3.0.tar.gz`）；
- **1 份构建与测试验收报告**（`verification.json`）。

> [!TIP]
> 大多数用户只需下载自己所用游戏版本与加载器对应的 **1 个模组 JAR** 及对应的 MCP 归档。校验时请**仅核对已下载文件**（如 Linux 加 `--ignore-missing`，macOS/PowerShell 按文件名过滤），避免因其余 29 个未下载的模组 JAR 不在当前目录而出现“文件不存在”的误报。

以下示例以 `minecraft-mcp-fabric-1.21.1-0.3.0.jar` 为例，请替换为实际下载的 `<loader>`（`fabric` / `neoforge` / `forge`）与 `<mc>` 版本文件名：

#### Windows（PowerShell，推荐）
```powershell
# 方式 1：只核验当前目录中已下载的官方文件（自动跳过未下载的其余 JAR）
Get-Content ".\SHA256SUMS.txt" | ForEach-Object {
  $expected, $name = $_ -split '\s+', 2
  if (Test-Path -LiteralPath ".\$name") {
    $actual = (Get-FileHash -LiteralPath ".\$name" -Algorithm SHA256).Hash.ToLowerInvariant()
    $status = if ($actual -eq $expected.ToLowerInvariant()) { 'OK' } else { 'MISMATCH' }
    "{0}: {1}" -f $status, $name
  }
}

# 方式 2：对单个已下载文件计算哈希并在 SHA256SUMS.txt 中检索比对
Get-FileHash -Path ".\minecraft-mcp-fabric-1.21.1-0.3.0.jar", ".\minecraft-mcp-server-0.3.0.zip" -Algorithm SHA256
Select-String -Path ".\SHA256SUMS.txt" -Pattern "minecraft-mcp-fabric-1\.21\.1-0\.3\.0\.jar|minecraft-mcp-server-0\.3\.0\.zip|verification\.json"
```

#### Linux（Shell）
```bash
# 使用 --ignore-missing 仅核对当前目录中已下载的文件（不会对其余未下载的 29 个 JAR 报错）
sha256sum -c --ignore-missing SHA256SUMS.txt

# 或单独核对指定文件（将文件名替换为实际下载的版本，如 forge-1.20.1 / neoforge-26.4 等）
sha256sum minecraft-mcp-fabric-1.21.1-0.3.0.jar minecraft-mcp-server-0.3.0.tar.gz
grep -E ' (minecraft-mcp-fabric-1\.21\.1-0\.3\.0\.jar|minecraft-mcp-server-0\.3\.0\.tar\.gz|verification\.json)$' SHA256SUMS.txt
```

#### macOS（Terminal）
```bash
# macOS 的 shasum -c 不支持 --ignore-missing，直接校验全量清单会对未下载的 29 个 JAR 报缺失；
# 请先按实际下载的文件名过滤 SHA256SUMS.txt 后再交给 shasum 校验：
grep -E ' (minecraft-mcp-fabric-1\.21\.1-0\.3\.0\.jar|minecraft-mcp-server-0\.3\.0\.tar\.gz|verification\.json)$' SHA256SUMS.txt | shasum -a 256 -c -

# 或单独计算并人工核对
shasum -a 256 minecraft-mcp-fabric-1.21.1-0.3.0.jar minecraft-mcp-server-0.3.0.tar.gz
```

> [!IMPORTANT]
> 如果任何已下载文件的 SHA-256 与官方 `SHA256SUMS.txt` **不完全一致**，请立即删除该文件且不要放进 `mods/` 或解压运行，并重新从官方 GitHub Releases 下载或联系维护者核实。

---

<a id="english"></a>
## English

### 1. Supported Versions

| Version Series | License | Security Support Status |
| :--- | :--- | :--- |
| **Minecraft MCP 0.3.x (Current Mainline)** | MITNC Open Source | ✅ **Actively Supported** (security patches via official Releases & `main`) |
| **Minecraft MCP 0.1.x – 0.2.x (Historical)** | MITNC Open Source | ❌ **Unsupported / End-of-Life** (please upgrade to `0.3.x`) |

### 2. Threat Model & Local-Only `127.0.0.1` Bridge Design

Minecraft MCP is built around a **loopback-only bridge + explicit least-privilege authorization** model:

- **Loopback-Only Game Bridges (`127.0.0.1`)**: Both the server bridge (default `http://127.0.0.1:8765`) and client bridge (default `http://127.0.0.1:8766`) bind strictly to `127.0.0.1`. **Never** expose game bridge ports directly to a LAN or the public internet via unauthenticated port forwarding.
- **Read-Only by Default**: On a fresh configuration without presets, only `observe` and `player_observe` (read-only) are enabled. `world`, `automation`, `command`, `player`, and `player_command` are all disabled by default.
- **Singleplayer vs. Dedicated Server Trust Boundary**: The in-game **MCP Settings** screen only controls the local client and integrated singleplayer server—it cannot escalate permissions on a remote dedicated server. Dedicated server permissions are controlled strictly by the server administrator via `config/minecraft-mcp.properties`.
- **Optional HTTP MCP Transport & Payload Limits**: `stdio` is the default and recommended transport (no extra network listener). The optional HTTP endpoint (`MCP_TRANSPORT=http`, default `http://127.0.0.1:8787/mcp`) **enforces** `MCP_SERVER_TOKEN` (`Authorization: Bearer ...`) whenever bound to a non-loopback address. Both the HTTP endpoint and game bridges enforce a `1,000,000`-byte maximum request body size.
- **Cross-Machine Deployments**: When the AI host and Minecraft run on separate machines, run Node.js MCP alongside the game/server and connect over an encrypted tunnel (e.g., SSH port forwarding or private VPN + strong `MCP_SERVER_TOKEN`) rather than exposing the game bridge directly.

### 3. Token Hygiene (`MINECRAFT_MCP_TOKEN` vs. `MCP_SERVER_TOKEN`)

Two distinct tokens protect separate hops—keep them completely separate:

| Token Variable | Scope | Storage & Operational Guidance |
| :--- | :--- | :--- |
| **`MINECRAFT_MCP_TOKEN`** | Authenticates **Node.js MCP ↔ Local Minecraft Mod Bridges** (`8765` / `8766`) | Matches `security.token` in `config/minecraft-mcp.properties`. Strongly recommended on shared hosts and dedicated servers; restrict OS file permissions on the config file. Avoid passing `-Dminecraft_mcp.token=...` on the JVM command line where local process listings may expose it. Restart affected servers and MCP processes after changing ports or tokens. |
| **`MCP_SERVER_TOKEN`** | Authenticates **MCP Host ↔ Node.js HTTP Endpoint** (`Authorization: Bearer`) when `MCP_TRANSPORT=http` | **Independent from `MINECRAFT_MCP_TOKEN`—never reuse the same secret.** Mandatory when binding to non-loopback interfaces. |

**Credential Hygiene Rules:**
1. **Never** include `MINECRAFT_MCP_TOKEN`, `MCP_SERVER_TOKEN`, or `security.token` in blueprint/program JSON, `brief` fields, logs, verification reports, Git commits, Issues, Discussions, or Pull Requests.
2. If a token is accidentally pasted or exposed, **rotate it immediately** and restart both the Minecraft instance/server and MCP server.
3. If enabling `MINECRAFT_MCP_PROJECT_DIR` for restart reconciliation, point it to a private local directory writable/readable only by your user account.
4. Never set `MINECRAFT_MCP_PERMISSIONS` as a global OS environment variable, as it could inadvertently grant write/command permissions to newly created Minecraft instances.

### 4. Reporting a Vulnerability (Private Disclosure)

If you discover a security vulnerability in the Minecraft MCP mods (Fabric / NeoForge / Forge / `common/`), bridge authentication, permission guards, HTTP transport, or build/matrix tooling (`tools/matrix/`), **please DO NOT disclose exploit details in public Issues or Discussions**. Report it privately via:

1. **GitHub Private Vulnerability Reporting (Preferred)**:
   [`https://github.com/DxDxDxis/Minecraft-MCP/security/advisories/new`](https://github.com/DxDxDxis/Minecraft-MCP/security/advisories/new)
2. **Email**:
   **`725513212@qq.com`** with subject prefix **`[Minecraft-MCP Security]`**

Please include:
- Affected component, loader, and version (e.g., `Fabric 26.4 v0.3.0`, `NeoForge 1.21.1 v0.3.0`, `Forge 1.20.1 v0.3.0`, or `mcp v0.3.0`);
- Environment details (deployment mode, exact Minecraft version, Java 17/21/25 and Node.js versions, OS);
- Vulnerability summary, security impact, and minimal reproduction steps (PoC);
- Preferred credit attribution (or note if you wish to remain anonymous).

We aim to acknowledge reports within **3–7 business days** and coordinate remediation before public disclosure.

### 5. Verifying Official `v0.3.0` Release Artifacts (`SHA256SUMS.txt`)

Download official artifacts and `SHA256SUMS.txt` **exclusively from [`https://github.com/DxDxDxis/Minecraft-MCP/releases`](https://github.com/DxDxDxis/Minecraft-MCP/releases)**. For `v0.3.0`, `SHA256SUMS.txt` covers **33 release entries**:
- **30 version-specific mod JARs** (`minecraft-mcp-<loader>-<mc>-0.3.0.jar`: Fabric ×14 and NeoForge ×14 across `1.20.1–1.21.1` & `26.1–26.4`, plus Forge ×2 for `1.20.1` & `1.21.1`; see the [Compatibility Matrix](COMPATIBILITY.en.md));
- **2 standalone MCP server archives** (`minecraft-mcp-server-0.3.0.zip` and `minecraft-mcp-server-0.3.0.tar.gz`);
- **1 verification report** (`verification.json`).

> [!TIP]
> Most users only download the **single mod JAR** matching their Minecraft version and loader plus the MCP server archive. Verify **only the files you downloaded** (using `--ignore-missing` on Linux or filtering by filename on PowerShell/macOS) so the remaining 29 un-downloaded JARs do not trigger false "file not found" errors.

The examples below use `minecraft-mcp-fabric-1.21.1-0.3.0.jar`—replace `<loader>` (`fabric` / `neoforge` / `forge`) and `<mc>` with the exact JAR you downloaded:

#### Windows (PowerShell, Recommended)
```powershell
# Option 1: Verify only the official files present in the current directory (skips un-downloaded JARs)
Get-Content ".\SHA256SUMS.txt" | ForEach-Object {
  $expected, $name = $_ -split '\s+', 2
  if (Test-Path -LiteralPath ".\$name") {
    $actual = (Get-FileHash -LiteralPath ".\$name" -Algorithm SHA256).Hash.ToLowerInvariant()
    $status = if ($actual -eq $expected.ToLowerInvariant()) { 'OK' } else { 'MISMATCH' }
    "{0}: {1}" -f $status, $name
  }
}

# Option 2: Hash specific files and filter matching lines from SHA256SUMS.txt
Get-FileHash -Path ".\minecraft-mcp-fabric-1.21.1-0.3.0.jar", ".\minecraft-mcp-server-0.3.0.zip" -Algorithm SHA256
Select-String -Path ".\SHA256SUMS.txt" -Pattern "minecraft-mcp-fabric-1\.21\.1-0\.3\.0\.jar|minecraft-mcp-server-0\.3\.0\.zip|verification\.json"
```

#### Linux (Shell)
```bash
# Use --ignore-missing to verify only downloaded files present locally (avoids errors for the other 29 JARs)
sha256sum -c --ignore-missing SHA256SUMS.txt

# Or hash individual files directly (replace with your chosen loader/version, e.g., forge-1.20.1 or neoforge-26.4)
sha256sum minecraft-mcp-fabric-1.21.1-0.3.0.jar minecraft-mcp-server-0.3.0.tar.gz
grep -E ' (minecraft-mcp-fabric-1\.21\.1-0\.3\.0\.jar|minecraft-mcp-server-0\.3\.0\.tar\.gz|verification\.json)$' SHA256SUMS.txt
```

#### macOS (Terminal)
```bash
# macOS shasum -c does not support --ignore-missing and will fail on the 29 un-downloaded JARs if run directly.
# Filter SHA256SUMS.txt to your downloaded files first, then pipe into shasum -c:
grep -E ' (minecraft-mcp-fabric-1\.21\.1-0\.3\.0\.jar|minecraft-mcp-server-0\.3\.0\.tar\.gz|verification\.json)$' SHA256SUMS.txt | shasum -a 256 -c -

# Or compute digests directly and compare manually
shasum -a 256 minecraft-mcp-fabric-1.21.1-0.3.0.jar minecraft-mcp-server-0.3.0.tar.gz
```

> [!IMPORTANT]
> If any downloaded file's SHA-256 digest does **NOT** match `SHA256SUMS.txt`, delete the file immediately without installing or extracting it, and re-download from official GitHub Releases.
