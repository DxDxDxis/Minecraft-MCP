**简体中文** | [English](QUICKSTART.en.md) · [项目主页](README.md) · [兼容矩阵](COMPATIBILITY.md) · [MCP 使用说明](mcp/README.md)

# Minecraft MCP 0.3.0 安装与启动指南

**第一次安装先保留启动器默认参数。** 本项目没有必填的 `-Dminecraft_mcp.*` 参数。游戏和 MCP 可以任意先启动。单人模式要进入存档才能连接世界，停在标题画面时可以先配置权限。

**单人模式推荐顺序**　安装对应模组 → 安装 Node.js 依赖并配置 Codex → 启动游戏并进入存档 → 让 Codex 只读检查连接 → 按需授权建造。以后只需打开 Codex 和游戏，进入存档后重新检查连接。

## 1. 选对安装位置

| 我要做什么 | 游戏端装在哪里 | Node.js MCP 在哪里运行 |
| --- | --- | --- |
| 单人存档里看地形、建房、操作玩家 | 在所玩实例的 `mods/` 装一次，内置服务器共用这份模组 | 游戏所在电脑 |
| 独立服上读写世界 | 在独立服的 `mods/` 安装。仅使用世界工具时，玩家端可不装本模组 | 默认在独立服所在机器 |
| 多人游戏中看本机玩家状态、截图或操作角色 | 在本机客户端安装。只装客户端无法获得远程服务器的世界写入权限 | 玩家所在电脑 |
| 只生成离线设计 | 无须启动 Minecraft 或安装模组 | 任意能运行本项目的 MCP 宿主环境，使用 `minecraft_build` 的 `design` 模式 |

游戏桥接只绑定 `127.0.0.1`。如果 Codex 与游戏分处两台电脑、容器或虚拟机，先确认 **Node.js 进程** 能访问目标桥接。单纯把默认地址改成另一台电脑的局域网 IP 无法连接。跨机器部署时，可以在游戏侧运行 MCP，再通过受保护的连接让宿主访问它。不要把游戏桥接直接暴露到公网。

## 2. 安装游戏端

支持 Minecraft Java 版 **1.20.1–1.21.1 与 26.1–26.4**。使用完整的 64 位 Java，按游戏版本选择 Java 17、21 或 25，并确保包含 `jdk.httpserver`。使用现成模组无需编译器或 Gradle。按当前加载器选择对应行，完整组合见 [兼容矩阵](COMPATIBILITY.md)。

| 加载器 | 支持版本 | Java | 放入同一实例 `mods/` 的文件 |
| --- | --- | --- | --- |
| Fabric | 1.20.1–1.21.1、26.1–26.4 | 17、21、25，按游戏版本 | `minecraft-mcp-fabric-<版本>-0.3.0.jar`，另加对应版本 Fabric API |
| NeoForge | 1.20.1–1.21.1、26.1–26.4 | 17、21、25，按游戏版本 | `minecraft-mcp-neoforge-<版本>-0.3.0.jar` |
| Forge | 1.20.1、1.21.1 | 17、21 | `minecraft-mcp-forge-<版本>-0.3.0.jar` |

发行 JAR 按 Minecraft 版本和加载器分别构建，不能跨版本或跨加载器复用。客户端和独立服都使用同一版本对应的模组。未配对客户端时，MCP 只能报告服务端验证结果。

1. 关闭要安装的游戏或独立服。启用了版本隔离时，从启动器打开**该实例的游戏目录**。将上表所需文件放进 `mods/`，移出旧版及另一加载器的同名模组。
2. 如果手里只有源码，按[根目录构建说明](README.md#从源码构建与验包)运行矩阵构建和验包命令。成品 JAR 统一从 `release-dist/` 取用。
3. 用原有加载器启动。单人游戏可在标题画面或暂停菜单打开 **MCP 设置**。先保留默认权限，进入存档并恢复游戏运行。独立服按原有方式启动，等待世界就绪。无需单独运行模组 JAR。

## 3. 连接 Codex

安装 **Node.js 20 或更高版本及 npm**。保留 `mcp/package.json`、`mcp/package-lock.json` 和完整的 `mcp/src/`。以下命令从项目根目录执行，首次安装需要能够下载锁文件中的依赖或已有完整缓存。

```powershell
node --version
npm --version
npm --prefix ./mcp ci
node -p "require('node:path').resolve('mcp/src/index.mjs').replaceAll('\\', '/')"
```

最后一行打印入口的绝对路径。Windows 用户打开 `%USERPROFILE%\.codex\config.toml`，macOS 或 Linux 用户打开 `~/.codex/config.toml`。将下面的示例路径换成刚才打印的路径。如果已有 `[mcp_servers.minecraft]`，更新原段，保留其他配置。

```toml
[mcp_servers.minecraft]
command = "node"
args = ["D:/Minecraft-MCP/mcp/src/index.mjs"]
```

保存后重新加载 MCP 或重启 Codex。默认用 **stdio**，Codex 会启动 Node.js，无需再开终端执行 `npm start`。若 Codex 找不到 `node`，在 PowerShell 执行 `(Get-Command node.exe).Source`，将 `command` 改成对应的完整路径，TOML 双引号内可使用正斜杠。其他宿主的 JSON 示例和可选 HTTP 模式见 [MCP 使用说明](mcp/README.md#连接)。

## 4. 先做一次只读验收

把下面这句话发给 Codex 即可。

> 只检查我的世界连接，不修改世界。调用 minecraft_instances，列出每个端点的 online、side、world 和模组版本。如果只有一个在线的 server，用它的 instanceId 调用 minecraft_capabilities 和 minecraft_state，报告读取结果与建造权限。如果有多个在线服务器，先列出让我选择。

| 看到的结果 | 代表什么 |
| --- | --- |
| 能列出 36 个工具，端点均为 `online: false` | 0.3.0 的 Node.js 服务已工作。检查是否进入世界、端口及令牌。只看顶层 `ok: true` 无法判断游戏在线 |
| 单人存档中 `server` 和 `client` 都在线 | 正常。`server` 操作世界，`client` 操作当前玩家。配对成功时两者的 `worldSession` 相同，`instanceId` 不同 |
| 独立服只有 `server` 在线，玩家数为 0 | 可正常读取世界。建造时需给出已加载区块中的坐标或锚点，无法按“我附近”定位 |
| 只有 `client` 在线 | 可以检查玩家端。要进行世界建造，需让 Node.js 能访问装有模组的服务端 |

默认 `127.0.0.1:8765` 是服务端桥接，`127.0.0.1:8766` 是玩家端桥接。标题画面只初始化客户端适配器，玩家和世界就绪后才监听玩家端口。退出单人存档会关闭该存档的两个桥接。重新进入世界后，再调一次 `minecraft_instances` 刷新实例编号即可。普通调用默认可缓存发现结果 15 秒。

## 5. 需要建造时再授权

全新配置且没有环境变量或 JVM 预设时，默认仅开启 `observe` 和 `player_observe`。后者允许读取当前玩家状态、背包和截图。其他权限默认关闭，令牌默认留空。多人共用电脑时建议配置桥接令牌，并限制能读取配置文件的账户。

单人模式在 **MCP 设置** 保留“读取世界和玩家状态”，再打开 **修改方块和世界**、**运行后台任务**，保存并返回游戏。普通蓝图建造需要 `observe`、`world`、`automation`，不依赖开启作弊、玩家 OP、`command`、`player` 或 `player_command`。玩家代操作和指令权限按需要单独授权。

独立服由服主修改该服 `config/minecraft-mcp.properties` 中对应的四行，保留文件其他内容。

```properties
permissions.observe=true
permissions.world=true
permissions.automation=true
permissions.command=false
```

独立服每 10 个游戏刻检查一次配置。四项需完整且为 `true` 或 `false` 才能热更新权限。端口或令牌更改后重启独立服。客户端连接远程服时无法替服主授权。保存后重新检查 `minecraft_capabilities` 中的 `permissions`。

## 6. 可选设置和排查

### 启动器参数与配置优先级

模组在加载时读取并保存实例的 `config/minecraft-mcp.properties`。已有配置按键优先，缺少的键才从下表补齐。使用菜单保存的配置会保留到下一次启动。

| 配置文件 | 游戏进程环境变量 | 可选 JVM 属性 | 无预设时 |
| --- | --- | --- | --- |
| `permissions.*` | `MINECRAFT_MCP_PERMISSIONS` | `-Dminecraft_mcp.permissions=observe,world,automation` | 观察世界和玩家 |
| `network.serverPort` | `MINECRAFT_MCP_PORT` | 无 | `8765` |
| `network.clientPort` | `MINECRAFT_MCP_CLIENT_PORT` | 无 | `8766` |
| `security.token` | `MINECRAFT_MCP_TOKEN` | 支持 `minecraft_mcp.token` 属性，不建议把令牌写入命令行 | 空 |

对于权限，读取顺序为**已有文件中的对应键 → 非空的游戏环境变量 → JVM 属性 → 默认值**。例如，已经保存 `permissions.world=false` 后，给启动器添加授权参数不会覆盖这一项。`-Dminecraft_mcp.permissions=observe,command` 会在没有其他预设的首次启动时开放服务器命令，仍然缺少建造需要的 `world` 和 `automation`，不建议照抄。请从游戏设置或配置文件修改。不要将权限预设写入系统全局环境变量，避免影响其他新实例。仅在 Codex 的 Node.js 进程中设置游戏权限变量也不能给模组授权。

改过端口时，在 Codex 的 `[mcp_servers.minecraft]` 后增加以下环境配置，并将两个地址改成实际端口。`MINECRAFT_MCP_BRIDGE_URLS` 会替换整个默认列表，只填 HTTP 根地址。只访问独立服时可只填一个服务端地址。修改后重启 MCP 进程。

```toml
[mcp_servers.minecraft.env]
MINECRAFT_MCP_BRIDGE_URLS = "http://127.0.0.1:18765,http://127.0.0.1:18766"
```

模组设了令牌时，给 Node.js 进程传入同值的 `MINECRAFT_MCP_TOKEN`，不要把实际值提交到仓库。每个 Node.js 进程对所列端点共用一个令牌。另有可选的 HTTP 传输，默认入口为 `http://127.0.0.1:8787/mcp`，仅当 `MCP_TRANSPORT=http` 时启用，它的 `MCP_SERVER_TOKEN` 独立于模组令牌。

### 常见现象

| 现象 | 优先检查 |
| --- | --- |
| 游戏里没有 MCP 设置 | 是否启动了正确的 Minecraft 版本和加载器实例，是否漏装 Fabric API、放错 `mods/` 或保留了旧包。看 `logs/latest.log` 是否加载 `minecraft_mcp 0.3.0` |
| Codex 没有 Minecraft 工具 | 核对 Node.js 版本、入口绝对路径、`npm ci` 是否成功。`ERR_MODULE_NOT_FOUND` 常见于只复制了入口脚本或遗漏依赖。默认 stdio 不要设置 `MCP_TRANSPORT=http` |
| `bridge_unreachable` 或 `no_game_instance` | 进入存档或等专服就绪。查看游戏日志或控制台的 `bridge listening on 127.0.0.1`。若出现 `Address already in use`，给不同实例分配不冲突的端口并同步修改 MCP 地址 |
| `unauthorized` 或 HTTP 401 | 检查目标端口和两端桥接令牌是否一致。改完重新启动使用该令牌的进程 |
| `instance_required` 或 `instance_not_found` | 重新列出实例，显式传入对应端的 `instanceId`。同一单人存档也可能有两个在线实例 |
| `permission_denied` | 查看目标端实际权限。普通建造确认三个权限都开了。只改本机菜单不会影响远程服 |
| 能连接但任务不推进 | 退出单人暂停菜单，确认游戏刻在运行。`chunk_not_loaded` 表示目标区块未加载。已有任务先查原 `taskId`，避免重复提交 |
| 缺少 `com.sun.net.httpserver` 或 `jdk.httpserver` | 核对启动器实际选用的 Java。使用与游戏版本对应的完整 Java 17、21 或 25，保留加载器自动生成的模块参数。通常无需额外添加 `--add-modules jdk.httpserver` |

### Windows 报错 `Unable to establish loopback connection`

仅当启动失败并且日志调用栈同时含 `UnixDomainSockets.connect` 与 `Invalid argument: connect` 时，才建议试下面的兼容办法。它与 MCP 权限、桥接端口占用和令牌校验是不同的问题。

在**受影响实例**的 JVM 参数中追加一行。独立服使用其 JVM 参数文件，或在 Java 命令的 `-jar` 或主类之前加入。不要填到 Minecraft 游戏参数或 Codex 的 `args` 中。

```text
-Djdk.net.unixdomain.tmpdir=./.mcp-nio-fallback/socket
```

这里刻意指向一个**不存在的目录**，请勿创建它。测试所用的 Windows JDK 21 在创建内部 Unix 域套接字监听器失败后会回退到本机 TCP。该设置影响整个 Java 进程，仅建议用于对应报错，恢复默认时移除此行。请勿全局设置 `JAVA_TOOL_OPTIONS`。

在一台 Windows 测试机上，单独执行 Java `Selector.open()` 也复现了同一错误。在 1.21.1 双端专服实测中，Fabric 与 NeoForge 两份 0.3.0 隔离专服在默认条件下均于网络初始化阶段失败，加入此参数后均能启动，`/health`、`/v1/capabilities` 和只读世界查询均通过，随后正常保存退出。此结果仅覆盖该测试环境。日常启动正常时无需添加此参数。
