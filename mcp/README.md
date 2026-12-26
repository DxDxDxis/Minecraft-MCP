**简体中文** | [English](README.en.md) · [根目录说明](../README.md) · [快速开始](../QUICKSTART.md)

# Minecraft MCP 0.3.0 使用说明

本目录提供一套 Fabric、NeoForge 与 Forge 共用的 MCP 服务，使用 Node.js 20+ 与官方 TypeScript SDK。游戏端安装、升级和回退见 [根目录说明](../README.md)。MCP 服务本身跨加载器共用，版本差异由游戏端适配层处理。

## 连接

在本目录运行 `npm ci`。把宿主配置中的 `args` 改为本机 `src/index.mjs` 的绝对路径，重新启动 MCP 进程并刷新工具列表。默认使用 stdio，由宿主拉起 Node.js。使用 Codex 时请看[首次安装、TOML 配置和连接自检](../QUICKSTART.md)。下面的 JSON 示例用于支持 `mcpServers` 的宿主。

```json
{
  "mcpServers": {
    "minecraft": {
      "command": "node",
      "args": ["D:/Minecraft-MCP/mcp/src/index.mjs"]
    }
  }
}
```

默认发现 `http://127.0.0.1:8765` 的服务端桥接和 `http://127.0.0.1:8766` 的客户端桥接。`MINECRAFT_MCP_BRIDGE_URLS` 可指定用逗号分隔的本地端点。配置了游戏桥接令牌时，为 MCP 进程设置匹配的 `MINECRAFT_MCP_TOKEN`。不要把令牌放进设计、日志或验收记录。

可选传输用 `MCP_TRANSPORT=http` 启动，默认入口为 `http://127.0.0.1:8787/mcp`。`MCP_SERVER_HOST`、`MCP_SERVER_PORT` 用于设置监听地址。非回环地址必须设置 `MCP_SERVER_TOKEN`，请求使用 `Authorization: Bearer …`。此令牌保护 MCP 入口，与游戏桥接令牌独立。HTTP 入口及游戏桥接分别限制每个请求体为 1,000,000 字节，计算时包括 UTF-8、JSON 封装及 Base64。大输入可分片交给 `minecraft_upload_blueprint`，合齐后仅创建设计。

## 先试离线设计

以下是 `minecraft_build` 的参数，生成一条九格横梁。无须游戏实例或写入权限。自由设计可混合几何、旧组件和逐格状态。文字、参考图或图文由宿主解释和设计，`brief` 只记录要求和依据。只传意图会收到 `design_required`。

```json
{
  "mode": "design",
  "brief": "保留左侧三格悬挑",
  "program": {
    "version": 1,
    "ops": [
      {"op": "line", "from": [-3, 0, 0], "to": [5, 0, 0], "use": "spruce_log", "state": {"axis": "x"}}
    ]
  }
}
```

完整用法见 [几何操作说明](PROGRAM.md)。每次调用从 `program`、`components` 配合 `size`、完整 `blueprint` 或含 `blueprintId` 和 `revision` 的 `blueprintRef` 中选一项。需要复现材料分布时保留设计及其种子。旧住宅模板仍可用 [住宅与组件工具](BLUEPRINTS.md)。

## 现场施工与验收

1. 普通附近建造可直接提交 `minecraft_build`，宿主按用户意图选择 `mode`。`design` 只编译，`preview` 默认只读现场，`build` 提交施工，`patch` 按基准修订更新局部。需要先了解河岸、旧屋或高差时，结合 [空间工具](SPATIAL.md) 调整设计。
2. 多个服务端时用 `minecraft_instances` 核对目标并明确 `instanceId`。多个玩家时指定 `player`。零玩家独立服提供锚点或原点。明确位置或指定地基时，检查落位依据和未加载区块。预览成功后现场仍可能改变，写前以游戏复核为准。
3. 每次新写入用新的稳定 `requestId`，同一逻辑请求保留原标识。丢失响应时先查原任务或 `minecraft_request_status` 的桥接回执。若回执未知或已过期，先复扫对应区域再决定下一步。修改设计后不要复用旧写入 ID。
4. `waitMs` 仅控制本次等待。收到在途状态后用原 `taskId` 调 `minecraft_get_task`，必要时暂停、恢复或取消。取消不会还原已写入的位置。`minecraft_undo_build` 根据仍可用的历史选择性恢复，玩家后改和不安全的恢复会产生冲突。
5. 新入口默认 `response: "summary"`。需要详细结果时用 `details`，或按 `reportId` 调 `minecraft_build_report`，章节包括 `summary`、`design`、`site`、`changes`、`conflicts`、`paths`、`regions`、`timing`、`motion`。按 `nextCursor` 翻页。报告编号不能用于暂停、撤销等写操作。
6. 分开检查任务状态、实际变更、原本正确的格数、冲突、未知位置和验收覆盖。已完成调度的任务仍可能有冲突。没有配对客户端时无法核验画面，实际交互、机械测试或原图比较也需分别确认。

## 版本与加载器

游戏端分发包覆盖 Minecraft 1.20.1–1.21.1 与 26.1–26.4。Fabric 和 NeoForge 构建全部这些版本，Forge 仅构建 1.20.1 与 1.21.1。Java 17、21、25 分别对应 1.20.1–1.20.4、1.20.5–1.21.1、26.1–26.4。各组合的实际构建、静态验包和实机验证范围见根目录 [兼容矩阵](../COMPATIBILITY.md)。

## 权限与兼容

游戏侧配置保存在 `config/minecraft-mcp.properties`。首次启动可从 `MINECRAFT_MCP_PERMISSIONS`、`MINECRAFT_MCP_PORT`、`MINECRAFT_MCP_CLIENT_PORT`、`MINECRAFT_MCP_TOKEN` 导入初值，后续以文件中已有的键为准。默认仅允许观察。标题界面或暂停菜单的 **MCP 设置** 负责本机和内置服。远程服授权只能由服主管理。

| 用途 | 权限或前提 |
| --- | --- |
| 地形、世界状态、预览和回读 | 服务端 `observe` |
| 蓝图施工、分区及撤销 | 服务端 `observe`、`world`、`automation`，并满足区块、世界边界与保护要求 |
| 服务器命令 | 另需 `command` |
| 客户端观察、普通操作及玩家命令 | 分别由 `player_observe`、`player` 和 `player_command` 控制，受远程服规则约束 |
| 独立机位 | 客户端与服务端世界会话、维度匹配，机位区块已加载。远程服还需旁观模式 |

独立服每 10 个游戏刻检查配置文件，完整的服务端权限项会重新读取，合规的预算和扫描参数也可热更新。预算无效时仍可撤销权限。端口、令牌等网络设置请在独立服重启后核对。客户端界面保存本地设置时，只有对应端口或令牌变动才重开桥接。

`build.adaptive`、`build.tickBudgetMs` 和 `limits.fillBlocksPerTick` 限定服务端调度，`motion.adaptive` 根据客户端帧间隔调整显示数量。下滚到动效诊断可读活动数、累计降级数、帧间隔和显示上限。降级只影响展示。配置写回保留未知扩展键。检查 `minecraft_capabilities` 中的 `operations`、`permissions`、`limits` 及可选的 `buildFeatures`、`surveyFeatures` 和 `motionFeatures`。旧模组缺少某项保障时，使用能够提供等价检查的旧通路，或先升级模组。不要用命令、单格或填充工具绕过保护。

## 工具索引

| 工具组 | 名称 |
| --- | --- |
| 自由建造与报告 | `minecraft_build`、`minecraft_build_report` |
| 服务与发现 | `minecraft_instances`、`minecraft_health`、`minecraft_capabilities`、`minecraft_state`、`minecraft_skills` |
| 世界与命令 | `minecraft_scan_blocks`、`minecraft_set_block`、`minecraft_fill_region`、`minecraft_execute_command`、`minecraft_batch_edit` |
| 空间 | `minecraft_scan_snapshot`、`minecraft_scan_terrain`、`minecraft_read_snapshot`、`minecraft_find_build_site`、`minecraft_detect_foundation`、`minecraft_analyze_structure` |
| 旧蓝图与住宅 | `minecraft_create_blueprint`、`minecraft_upload_blueprint`、`minecraft_preview_blueprint`、`minecraft_build_blueprint`、`minecraft_build_house` |
| 任务与事件 | `minecraft_submit_task`、`minecraft_get_task`、`minecraft_pause_task`、`minecraft_resume_task`、`minecraft_cancel_task`、`minecraft_events`、`minecraft_request_status` |
| 核验与恢复 | `minecraft_verify_build`、`minecraft_diff_blueprint`、`minecraft_repair_blueprint`、`minecraft_undo_build` |
| 客户端 | `minecraft_player_action`、`minecraft_capture_views` |

## 验证与历史范围

`npm test` 运行本地测试。`npm run benchmark` 是模拟对照。`npm run integration` 会操作真实世界，只能在核对脚本中的隔离测试服身份、端口、维度和测试区域后使用。服务器执行数据、客户端画面和宿主总等待时间要分开看，参见 [性能记录](PERFORMANCE.md)。

设计修订、报告、快照、任务和撤销记录有各自的容量与时效。重启 MCP 后原进程的内存记录会丢失，已投递的游戏任务可能继续。重新确认世界会话并查询游戏实际记录，不能假定后续分区已提交或跨存档自动续作。需要长期重放时另存完整设计、种子和实际落位。

如需重启后只读对账，在启动 MCP 前把 `MINECRAFT_MCP_PROJECT_DIR` 设为可写的私有本地目录。使用原请求号或 `project:` 任务号查询清单。清单不包含完整设计、凭据或永久撤销数据，不能从中恢复未投递的工程。详见 [重启对账与容量限制](PROGRAM.md)。
