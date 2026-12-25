# 0.3.0 单人世界实测

两端使用 Minecraft Java 版 1.21.1、JDK 21、854 × 480 窗口、GUI 缩放 2 和单独的超平坦存档。每个存档各有一名本地测试玩家。服务端和客户端共享 `worldSession`，均上报模组版本 `0.3.0` 和桥接协议 `2`。测试关闭生物生成和随机刻，未启用服务器命令、玩家代操作或玩家命令。没有修改个人游戏实例或存档。

| 项目 | Fabric | NeoForge |
| --- | --- | --- |
| 实际加载器版本 | 0.19.3，Fabric API 0.116.1+1.21.1 | 21.1.252 |
| 独立存档及玩家 | `testFab030`，`MotionFabric` | `testNeo030`，`MotionNeo` |
| 回执、版本及包摘要 | [Fabric 记录](fabric-validation.json) | [NeoForge 记录](neoforge-validation.json) |
| 自动落位与旋转 | `[-8,-60,5]`，90° | `[9,-60,-12]`，90° |
| 逐格匹配，支撑，净空 | 162 / 162，47 处，27 格 | 162 / 162，47 处，27 格 |
| 可往返目标 | 5 / 5 | 5 / 5 |
| 未写入位置保持原状 | 405 / 405 | 405 / 405 |
| 撤销后独立复扫 | 567 / 567 与施工前相同 | 567 / 567 与施工前相同 |
| 成品画面 | [外观](fabric-front.png) · [室内](fabric-interior.png) | [外观](neoforge-front.png) · [室内](neoforge-interior.png) |
| 暂停菜单与诊断 | [入口](fabric-pause.png) · [只读诊断](fabric-diagnostic-readout.png) | [入口](neoforge-pause.png) · [只读诊断](neoforge-diagnostic-readout.png) |
| 设置保存与恢复 | [开启](fabric-motion-options.png) · [关闭后重开](fabric-adaptive-off.png) · [核对](fabric-settings.json) | [开启](neoforge-motion-options.png) · [关闭后重开](neoforge-adaptive-off.png) · [核对](neoforge-settings.json) |

## 建造与画面

[单人验证脚本](../../scripts/verify-solo030.mjs) 用 SDK 内存传输连接真实游戏桥接。它读取 [固定小屋](../free-cabin.json)，先只读预览，复用 `blueprintRef` 和 `previewId` 施工。门外起点通往入口、床边、工作台、熔炉和箱子，五个目标都有双向通路。独立检查使用 `minecraft_scan_blocks`，核对目标方块及设计所指定的状态属性，并对其它 405 格和撤销后的全部 567 格比较完整状态。两次施工和两次撤销均为 162 格，冲突、失败与待处理数量均为零。

每个客户端施工时收到 162 条真实变化，撤销后累计 324 条。单次施工 4 条变化因 `unsupported_state` 由原版显示，撤销后累计 8 条。两端的上传、区段编译、区域和版本标记钩子均为真，取景与撤销后活跃数均为 0。两个机位由 `minecraft_capture_views` 拍摄。检查截图可见屋顶灯、正面门窗、门廊台阶和灯笼，室内可见床、工作台、熔炉与箱子。取景前后玩家所在格相同。画面确认只覆盖这两个机位，没有测试真实行走、使用家具或参考图还原度。

暂停菜单内下滚到诊断和动效设置，关闭按帧耗时调整动效数量，保存后核对文件并重开页面，随后恢复为开启并再次保存。服务端与客户端实例标识及世界会话不变，`validation.fixture` 扩展键保留。两端结束后均记录 `All dimensions are saved`，四个测试端口已释放。本轮未覆盖标题界面的重新连接、远程服管理锁定、第三方渲染器、多人压力和摄像中断。

## 复测条件

测试夹具只使用 `.testing/v030-client/fabric` 和 `.testing/v030-client/neoforge`。目录必须包括 `.isolated-v030` 文本标记（内容为上述存档名）、对应 `mods` 分发包、`config/minecraft-mcp.properties` 和 `saves/<存档名>/level.dat`。超平坦地面为 Y = −61，`randomTickSpeed` 为 0，`doMobSpawning` 为 false。设置 `validation.fixture=v030` 和 `motion.adaptive=true`。允许 `observe`、`player_observe`、`world`、`automation`。Fabric 服务端与客户端桥接使用 19886、19866，NeoForge 使用 19887、19867。只在这些测试目录启动对应的本地单人游戏，等待玩家加入。脚本从磁盘核对安装包与当前分发包摘要，写前还检查桥接、版本、世界、维度、玩家和 9 × 7 × 9 测试区域。

从 `mcp` 目录运行 `node scripts/verify-solo030.mjs fabric` 或 `node scripts/verify-solo030.mjs neoforge` 默认只读预览。显式增加 `--build` 会施工、取景、撤销、复扫并更新本目录的建造记录和两张成品图。保留历史样本时先备份输出。设置页操作、截图与核对另行执行。脚本不负责安装或启动游戏。

## 随机刻对照

在首次 Fabric 试跑中，默认随机刻为 3，额外检查在 `[8,-61,5]` 发现草方块变成泥土。继续复扫时地面共 28 格泥土。该任务的 162 条方块事件中，Y = −61 的写入为零，原任务撤销 162 格，冲突为零。详见 [原始观察记录](fabric-random-tick-observation.json)。这符合地面被遮挡后随机刻改变草方块的现象。对照使用早期 0.3.0 测试包，最终两份分发包改用随机刻为 0 的隔离测试世界来核对任务范围。正常游戏中的自然变化不属于任务撤销历史，不能将上述 567 格完全还原推广到任意世界。
