# Minecraft MCP 0.2.0 客户端实测画面

2026 年 12 月 24 日在隔离环境中测试 Minecraft Java 1.21.1。两个客户端分别接入对应的本机独立测试服，并在各自的单人测试世界做了第二轮验证。使用 854 × 480 窗口、2 倍 GUI 和原版世界渲染。下列 PNG 均为游戏直接输出的原图。

| 环境 | 客户端 | 独立服 |
| --- | --- | --- |
| Fabric | Loader 0.19.3，Fabric API 0.116.1+1.21.1 | Loader 0.16.9，Fabric API 0.116.1+1.21.1 |
| NeoForge | 21.1.252 | 21.1.268 |

## 单人内置服

单人测试复用各自独立测试服的超平坦世界生成设置，仅复制 `level.dat` 并改名。游戏在全新的存档路径中生成区块，未导入玩家、区块或实体文件。客户端及其内置服务端使用上表中的客户端加载器版本。本轮使用已通过联机测试的 0.2.0 测试构建，未复测此后的服务端调整。

| 场景 | Fabric | NeoForge |
| --- | --- | --- |
| 单格写入 | [放大中](fabric-solo-placing.png) | [放大中](neoforge-solo-placing.png) |
| 两层木屋 | [施工完成](fabric-solo-house.png) · [撤销后](fabric-solo-undo.png) | [施工完成](neoforge-solo-house.png) · [撤销后](neoforge-solo-undo.png) |
| 设置和结果 | [设置](fabric-solo-settings.png) · [回读记录](fabric-solo-results.json) | [设置](neoforge-solo-settings.png) · [回读记录](neoforge-solo-results.json) |

两边均成功配对。连续两次写入同一格相同木板，第一次发生变化，第二次跳过，客户端只收到一次变化，活跃动效从 0 到 1 再回到 0。使用 T01 文字输入和指定原点 `(-7,-60,-15)`，预览后施工 1,113 格，实地验证覆盖 4,050 格并通过通行检查。两端再各撤销 1,113 格，任务内的冲突、写入失败和回读错误均为 0。建造与撤销完成后，两边各累计记录 15 次动效回退，最终活跃数均为 0。单人暂停界面将时长从 1,150 ms 恢复至 700 ms 并保存，两端桥接实例标识和世界会话均不变。

撤销覆盖任务记录的位置。地基下方 `Y=-61` 的草方块未列入写入任务，受地面遮挡和随机刻影响，撤销后仍可见泥土。稍后额外扫描此层的 225 格，Fabric 有 5 格泥土，NeoForge 有 3 格。原图与回读时间不同，草方块会继续自然变化。

## 建筑和通行

| 现场画面 | Fabric | NeoForge |
| --- | --- | --- |
| 两层木屋 | [外部](fabric-house-side.png) · [一层](fabric-house-interior.png) · [梯口](fabric-house-stairs.png) · [二层](fabric-house-upstairs.png) | [外部](neoforge-house-side.png) · [一层](neoforge-house-interior.png) · [梯口](neoforge-house-stairs.png) · [二层](neoforge-house-upstairs.png) |
| 步行记录 | [起点](fabric-walk-start.png) · [平台](fabric-walk-landing.png) · [返回](fabric-walk-return.png) | [起点](neoforge-walk-start.png) · [平台](neoforge-walk-landing.png) · [返回](neoforge-walk-return.png) |
| 三层别墅 | [水池和外梯](fabric-villa-left.png) · [屋顶](fabric-villa-garden.png) | [水池和外梯](neoforge-villa-left.png) · [屋顶](neoforge-villa-garden.png) |

建筑图通过旁观模式的独立机位拍摄。各层室内和别墅取景使用了相同坐标及视角，木屋外部机位略有调整。别墅根据参考特征的文字摘录设计，原始 13 张参考图未参与本次比对。

## 方块动效

在同一片空地从 `(17,-60,17)` 到 `(21,-58,17)` 连续进行四轮填充。每轮 15 格，依次为空气变橡木木板、木板换橡木楼梯、楼梯换玻璃、玻璃变空气。为了让截图更容易区分各个阶段，测试时将动效时长设为 1,150 ms，随后在游戏中恢复默认 700 ms。

| 画面 | Fabric | NeoForge |
| --- | --- | --- |
| 放置 | [开始](fabric-step-0-220.png) · [放大](fabric-step-0-440.png) · [落稳](fabric-step-0-1400.png) | [开始](neoforge-step-0-220.png) · [放大](neoforge-step-0-440.png) · [落稳](neoforge-step-0-1400.png) |
| 替换 | [楼梯](fabric-step-1-440.png) · [玻璃](fabric-step-2-440.png) | [楼梯](neoforge-step-1-440.png) · [玻璃](neoforge-step-2-440.png) |
| 删除 | [收缩](fabric-step-3-710.png) · [结束](fabric-step-3-1400.png) | [收缩](neoforge-step-3-710.png) · [结束](neoforge-step-3-1400.png) |
| 采样数据 | [Fabric 明细](fabric-motion.json) | [NeoForge 明细](neoforge-motion.json) |

每个客户端在这四轮中均收到 60 格变化，最终活跃数和降级数均为 0。文件名末尾的数字为从发出该轮请求起的计划采样偏移，单位为毫秒。JSON 的 `ms` 和 `endMs` 是截图调用前后的时间，`renderFrames` 仅累计存在动效队列时的渲染回调次数。两组测试均未测量稳定帧率或极限吞吐。随后单独进行的玩家代操作中，NeoForge 额外收到 2 格变更，其中 1 格计入回退，具体原因未分离。

## 设置

| 操作 | Fabric | NeoForge |
| --- | --- | --- |
| 标题菜单和本地设置 | [入口](fabric-title.png) · [设置](fabric-local-permissions.png) | [入口](neoforge-title.png) · [设置](neoforge-local-permissions.png) |
| 暂停菜单和远程权限 | [入口](fabric-pause.png) · [锁定状态](fabric-permissions.png) | [入口](neoforge-pause.png) · [锁定状态](neoforge-permissions.png) |
| 滚动到动效和预览 | [设置](fabric-settings.png) · [预览](fabric-preview.png) | [设置](neoforge-settings.png) · [预览](neoforge-preview.png) |

两端均可从暂停菜单滚动到动画区并触发预览。恢复默认动效后保存，配置实际变为 700 ms，客户端实例和世界会话标识保持不变。退出联机后从标题页打开设置并切换观察权限，取消后原值仍保留。

流体、含水方块和带方块实体的模型由原版显示。尚未验证第三方区块渲染器、模拟丢包、高负载逐帧表现、同服多客户端独立偏好，以及单人模式下所有验收用例。
