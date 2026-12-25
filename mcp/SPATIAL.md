# 0.3.0 空间勘察与通行检查

## 自由设计如何落位

`minecraft_build` 接收实际设计，能分别检查目标、净空、支撑和保护范围。普通附近新建使用 `placement.kind: "near_player"`，没有玩家时指定 `near_anchor` 或 `fixed`。明确指定坐标用 `fixed`，复用已有地基用 `foundation` 并提供命中点或材料证据。多个候选同样符合、边缘未知、地基不完整或已有结构遮挡时，需要补充证据，不能另选空地代替。镜像、可选朝向和补撑应按设计授权。

地形粗筛用于缩小范围。文件 [free-cabin.json](examples/free-cabin.json) 只允许在实际写入格替换 `minecraft:short_grass`。验证这个策略时，在 7 × 8 的检查区放置 19 格短草，其中主体 14 格，外伸入口 2 格，其余 3 格不在写入范围。先只读预览，施工后应复核 16 处替换、保留的 3 格和下方未挖动的草方块。`vegetationY` 或 `topReplaceable` 单独一项都不能授权清除花、庄稼、容器、流体或未知模组方块。

0.3.0 端可通过 `surveyFeatures` 声明地表信息。`topBlock`、`topReplaceable`、`topBlockEntity`、`topFluid`、`shortGrass` 描述表层，`supportReason` 说明支撑或未知原因。旧端字段缺失时需要读取实际方块快照。`sectionRevision` 和 `sparseWindows` 应以能力回执为准，当前服务端没有提供可信的区段变更代次。历史快照及事件均不能代替写前检查和施工后回读。

## 单独使用空间工具

这组六个工具只读世界，需要服务端桥接的 `observe` 权限和 `snapshot` 或 `terrain` 能力。多实例环境先调 `minecraft_instances`，后续传入对应服务端的 `instanceId`。旧版桥接仍可使用 `minecraft_scan_blocks`，遇到缺少碰撞信息的新功能会返回 `unsupported_capability`。

## 从地形到住宅

| 工具 | 使用方式 |
| --- | --- |
| `minecraft_scan_terrain` | 传入含端点的 `from` 和 `to`，每个点使用 `{x,y,z}`。`step` 在 1 到 16 之间，默认沿用服务端配置。`details:true` 返回第一页列数据。 |
| `minecraft_find_build_site` | 传入 `anchor` 或单个在线玩家的 `player` 名称或 UUID，再提供 `width`、`depth`、`height` 和搜索半径 `radius`。只有一个在线玩家时可省略锚点。 |
| `minecraft_detect_foundation` | 通过 `materials`、`hit` 和附近同高连通面缩小范围。`hit` 是已知命中方块，坐标格式与 `anchor` 一致。 |
| `minecraft_scan_snapshot` | 传入 `from`、`to` 获取方块、状态属性、流体、可替换性、上表面支撑、碰撞盒及缺失区块。 |
| `minecraft_read_snapshot` | 传入 `snapshotId`，使用 `cursor`、`limit` 翻页。把返回的 `nextCursor` 原样传给下次请求，直到它为 `null`。 |
| `minecraft_analyze_structure` | 传入方块 `snapshotId` 或重新指定 `from`、`to`。可传入各层脚点高度 `levels`、剖面位置 `sectionX`、功能区 `rooms` 和路径起终点 `entry`、`targets`。 |

在独立服没有玩家时，可以用以下参数寻找 15 × 15 木屋的地块。示例锚点适用于地表高度为 −61 的超平坦测试世界。

```json
{
  "anchor": {"x": 1, "y": -60, "z": 1},
  "width": 15, "depth": 15, "height": 17,
  "radius": 20,
  "dimension": "minecraft:overworld"
}
```

单独调用 `minecraft_find_build_site` 时只有矩形尺寸，默认按连续平地保守选址，跳过未加载区块、流体、树冠、植被和不明建筑材料。需要按实际写入位置处理短草或留白时，使用带设计的 `minecraft_build`。`origin` 是旋转后包围盒的最小角，Y 位于地表上方一格。原始正面朝南，`rotation` 按顺时针角度取 0、90、180、270。偏心入口可传蓝图局部脚点 `approach`，镜像使用 `mirror`。`allowSupports:true` 可给出高差不超过 `maxRise` 的垂直支撑柱方案，默认最多补两格，最低处到最高处均按含端点区间计数。该工具本身不会填土。

指定复用地基时，向选址、预览或施工工具传入 `requireFoundation:true`。选址时提供 `hit` 或非空 `materials` 也会启用地基识别。若候选不唯一、采样边缘不完整、顶部有遮挡或只找到空心轮廓，会返回候选和原因并停止自动施工。默认识别常见人造材料，也可以明确指定 `materials`。地基识别以锚点或命中格所在高度附近 7 层为范围。自动匹配要求尺寸相符且表面完整，放置基准在已确认的地基上方。缺乏依据时应缩小范围、补扫边缘或补充命中点。

## 未知区域与快照

地形列中 `topY` 是表层最高方块，`surfaceY` 是向下探测到的实心天然支撑，`fluidY`、`canopyY`、`vegetationY` 和 `obstructionY` 分别标记流体、树冠或原木、植被和其他遮挡。每列最多向下检查 32 格，无法确定支撑时列为未知。`slope` 是相邻已知采样点的最大高差除以水平距离。一个地形请求最多整合 65,536 列，一个方块请求最多整合 524,288 格。Node 按区块拆分，并根据服务端 `maxScanBlocks` 和实际的 `limit_exceeded` 继续缩小范围。扫描缺口保留为 `unknown`，不会强制加载区块。

方块详情采用 `xyz-rle-v1`。从最小角开始，Z 最快递增，再递增 Y，最后递增 X。每项 `runs` 是 `[本页调色板索引, 连续数量]`，`-1` 表示未知。已知空气有自己的调色板项。`cursor` 是这一页在整片区域内的线性起始偏移。每页调色板独立，`pageCount` 是本页解码格数。服务端世界可能在扫描过程中变化，`sampledTicks` 记录最早和最晚采样刻。

快照在当前 MCP 进程中最多保留 5 分钟，最多 32 份、合计 100 万个采样点，超限后较早的记录会过期。读取历史页会重新检查会话和观察权限。增量模式对同范围执行完整重扫，再计算变化，因此能发现玩家操作和环境变化。向扫描工具传 `compareTo` 指定旧快照，或开启设置中的增量刷新。读取变化后续页时同时传新 `snapshotId`、旧 `compareTo` 与变化游标。变化中 `null` 表示该次没有观测值。世界会话、维度、范围、类型和采样步长必须一致。

## 通路证据

例如，在刚扫描的房屋区域运行 `minecraft_analyze_structure`，传入如下参数。坐标均为世界坐标，`entry` 和 `targets[].at` 指玩家脚部所在格。

```json
{
  "from": {"x": -7, "y": -61, "z": -15},
  "to": {"x": 7, "y": -42, "z": 0},
  "levels": [-59, -55], "sectionX": 3,
  "entry": [0, -60, 0],
  "targets": [{"name": "二层卧室", "at": [0, -55, -5], "kind": "room"}],
  "rooms": [{"name": "二层卧室", "from": [-5, -55, -13], "to": [5, -53, -4]}]
}
```

`roomCandidates` 根据同层实心地板和两格净空寻找连通区域，门作为区域边界，列出相邻门、可站立格数、观测到的最低净空和边缘缺口。`extends_beyond_scan` 表示区域延伸到了扫描边缘，`partial` 表示存在未知邻格。开放式空间可以通过 `rooms` 标注用途。`candidateCount` 为总数，最多列出 128 个候选。玻璃位置和门的坐标各列出前 100 个样本，总数见 `windowCount` 和 `doorCount`。

服务端返回实际碰撞盒和可手动开门后的碰撞盒。路径计算按 0.6 格宽、1.8 格高、最大 0.6 格台阶建模，在半格水平网格上寻找可逆路径，检查上下行净空。`openDoors` 列出需手动打开的门。`minecraft_verify_build` 会重新扫描，还会检查蓝图标注的地基支撑、预留净空、房间和家具使用点。没有目标元数据时会明确返回 `pathsChecked:false`。

计算结果用于定位问题。实际玩家操作、开箱内容、动态实体、按实体变化的特殊模组碰撞、材质与视觉还原需要另行验证。遇到 `unknown` 应先补扫。若路径中断，应先核对 `issues` 中的坐标、原因和受影响目标，再决定是否修复。运行 `node --test test/spatial.test.mjs` 可以在不连接游戏的情况下复核负坐标、分片、歧义、通路和缓存行为。

[0.2.0 隔离服实测记录](examples/survey-validation.json) 保存了 Fabric 1.21.1 的部分 T04 和 T05 用例。服务器每次允许扫描 3,000 格，旧扫描拒绝 4,096 格请求，分片读取后能无损还原。另一条跨区块扫描记录了 208 个已知格和 49 个未知格。两块相同的标记地基触发歧义错误，指定命中格后唯一定位。楼梯低梁和地基缺口分别在 `[8,-57,8]` 与 `[8,-59,6]` 被检出，恢复后验证通过。测试结束时逐格回读 2,145 个测试位置，与施工前相同。
