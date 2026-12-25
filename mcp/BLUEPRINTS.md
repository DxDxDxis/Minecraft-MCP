# 0.3.0 自由设计、住宅蓝图与组件

## 选择入口

一般原创结构使用 `minecraft_build`。宿主可以只凭文字创作，也可以先看图、地形或原有建筑，再提交 [自由几何程序](PROGRAM.md)。可同时使用几何操作、现有组件和精确编辑。旧版的 `style`、楼层和住宅尺寸范围只适用于下面的住宅生成器。雕塑、桥、悬空装置或单独一面墙无需指定住宅类型、房间或屋顶。

| 设计样本 | 复核重点 |
| --- | --- |
| [自由小屋](examples/free-cabin.json) | 7 × 6 主体、外伸入口、162 个唯一目标、47 个底面支撑点、27 格净空。门与床各成一对。门外起点通往室内入口以及床边、工作台、熔炉、箱子四处脚点。 |
| [折线桥](examples/free-bridge.json) | `sweep` 展开折线桥面，两端各三格桥墩落点，`keepClear` 标记桥洞，不添加默认地板或家具。固定坐标仅为示例，使用前要核对实际河床和净空。 |

小屋样本包含 `mode: "build"`，会写入世界。离线复核时先改为 `design`，现场只读时改为 `preview`。实际施工使用当前实例和本次操作的唯一 `requestId`。上述数字是固定输入的验收要求，后续原创设计没有这些尺寸或数量限制。

[0.3.0 小屋单人实测](examples/v030-client/README.md) 包含两种加载器的任务、路径、独立复扫、设置和机位截图。实际游戏中，地板下的草方块可能随随机刻变成泥土。任务撤销仅恢复可确认归属的写入。

程序允许负局部坐标。编译器记录原始最小角 `offset`，将写入点、锚点和空间标记一起归一化。局部变换后整图先镜像，再顺时针旋转，最后平移到世界原点。以 `blueprintRef` 重放固定修订可复用已选材料。保留版本、种子和实际位置以便复核。`replacePlan` 只覆盖设计中的重叠格，`subtract` 只从计划中移除目标。清理现场须显式声明并通过世界权限、保护和写前检查。

提交局部修订要基于当前修订和既有落位。旧版本、玩家后改或未知状态应先复核，不能通过重新自动选址或对所有格子强制覆盖来消除差异。取消停止后续施工，恢复已完成方块另用 `minecraft_undo_build`。使用报告的冲突位置和实际回读确认未能撤销的内容。

## 兼容旧版工作流

先用 `minecraft_create_blueprint` 创建蓝图，再用 `minecraft_preview_blueprint` 查看设计。两步都可离线执行。向预览传入 `origin` 或 `autoSite: true` 时才会读取游戏现场。检查返回的 `conflictCount`、`missingChunks` 和 `placement`。需要复用既有地基时传 `requireFoundation: true`，多处匹配时保留只读状态。

## 从一句话到一栋房子

```json
{"prompt":"在我旁边建一栋温馨的两层木屋，其他你自己发挥。"}
```

设计返回 `blueprintId`、`revision`、外包尺寸 `size`、预计目标数 `estimatedEdits`、门外起点 `approach`、门廊 `entry` 和每个交互位置 `targets`。确认允许施工后，向 `minecraft_build_blueprint` 传入同一组 ID、修订号和前一步的 `previewId`。也可以把上述输入直接交给 `minecraft_build_house` 完成自动选址、施工与回读。仅做设计时使用前两个只读步骤。零玩家服务器要提供选址中心 `anchor` 或已经确认的 `origin`。

```json
{"blueprintId":"T01-cabin","revision":1,"autoSite":true,"instanceId":"从 minecraft_instances 选择的服务器 ID"}
```

本地住宅生成器识别中英文的楼层数、木屋、日式屋、别墅、双坡顶、平顶、书房及 `宽×深`。复杂风格和图片由宿主模型提取为下列字段或组件。生成器不会加载图片、访问第三方模型或自行测量参考图。

| 字段 | 含义 |
| --- | --- |
| `prompt` | 原始文字要求。输入 `二楼改成书房` 会保留参考住宅的总层数。 |
| `reference.sources` | 参考图片的标识或来源，最多 128 个。 |
| `reference.observed`、`reference.inferred` | 分开记录看到的特征和推算的尺寸、背面、内装等。记录本身不会改变方块。 |
| `reference.design` | 提取的结构化设计，作为缺省值。 |
| `design` | 宿主确认的设计。单项选择依次优先使用这里的明确值、可识别的文字要求、参考设计和模板默认值。 |
| `blueprintId` | 可省略。重复使用同一编号时保留旧修订，并追加新修订。 |

`design.style` 可选 `cabin`、`japanese` 或 `villa`。`floors` 为 1–8，`storyHeight` 为 4–8 格，`width` 和 `depth` 上限均为 96 格，`roof` 可选 `flat` 或 `gable`，`studyFloor` 为从 1 开始的书房楼层。默认木屋占地 15 × 15 格，默认别墅 25 × 21 格。改变层高后要为楼梯增加进深，空间不足会返回 `house_does_not_fit` 和最小尺寸。`materials` 可按 `wall`、`floor`、`frame`、`stair`、`roof`、`glass`、`door`、`rail`、`base` 覆盖方块 ID。楼梯和双坡屋面需要带朝向的楼梯类方块，门需要原版门类状态。游戏注册表负责验证材料与属性。

```json
{
  "prompt":"保留外观，二楼改成书房，增加室内楼梯。",
  "reference":{
    "sources":["步骤 1–13"],
    "observed":["较低的西翼","玻璃长窗","临水的外楼梯","屋顶花园"],
    "inferred":["层间高差为四格","补充室内直梯"],
    "design":{"style":"villa","floors":3,"roof":"flat","width":25,"depth":21}
  },
  "design":{"studyFloor":2,"materials":{"frame":"minecraft:stripped_dark_oak_log"}}
}
```

## 自定义组件与导入

用 `size` 和 `components` 描述自定义建筑时，可附加 `entry`、`targets`、`rooms`、`supports` 和 `keepClear`。也可用 `blueprint` 单独导入完整的 `schemaVersion: 1` 文件。每个编辑项的 `paletteIndex` 从 0 起，`at` 是局部坐标。未列位置保持原状，清除需要显式写 `minecraft:air`。`opening` 只在组件中预留净空。现场有阻挡时，预检会报告冲突。

```json
{
  "size":[11,10,12],
  "components":[
    {"type":"foundation","from":[0,0,0],"to":[10,0,11]},
    {"type":"floor","from":[0,4,0],"to":[10,4,11]},
    {"type":"wall","from":[0,1,0],"to":[10,3,0]},
    {"type":"window","from":[5,2,0],"to":[8,3,0]},
    {"type":"door","from":[3,1,0],"facing":"south"},
    {"type":"stairs","from":[2,1,9],"rise":4,"width":2,"facing":"north","turn":"right","turnAfter":2}
  ]
}
```

- 点位统一用 `[x,y,z]`，两端均包含。X 向东，Y 向上，Z 向南。默认住宅朝南，`origin` 是变换后包围盒的最小角，宜放在支撑面上方一格。`mirror` 为 `none`、`x` 或 `z`，先镜像再按 `rotation` 顺时针转 0、90、180 或 270 度。放置变换保留原蓝图，任务记录实际朝向和位置。
- `line` 绘制两点之间的格线。`plane`、`wall`、`column`、`floor`、`foundation`、`box`、`platform` 和 `rail` 按给定边界铺设，`block` 与 `state` 可覆盖材料和状态。`foundation` 额外记录最低一层的支撑检查位置。
- `stairs` 的 `from` 为首级方块，`rise` 为级数，`width` 从面朝上行方向时的左侧向右展开。`turn` 可选 `left` 或 `right`，`turnAfter` 指定转折级数。转角处自动生成平台。若带 `to`，该点必须与末级基准点一致。`headroom` 默认为 3 格。楼梯、门窗与天窗先占位，楼板和墙体在对应位置留洞。
- `flat`、`gable`、`skylight`、`balcony`、`planter` 和 `pool` 分别生成平顶、双坡屋面、天窗、阳台、花箱和带底及围边的水池。双坡屋面沿 X 抬升，水池从给定最低高度向上建一格池壁。请为这些上延部分留足高度。
- `entry` 是门外站立脚点，`approach` 是更外侧的天然地表脚点，可落在建筑包围盒外。`targets` 使用 `{name,at,kind}`，`rooms` 使用 `{name,from,to,at,floor}`。`supports` 记录地基格，服务端会检查其下方。`keepClear` 使用 `{from,to,reason}`，不应覆盖门、床、台阶实体。

本地预检会检查坐标、材料表、占用冲突、成对门床、预留净空，以及生成住宅在假设空地上的楼层连通性。自定义组件可以只描述局部构件，缺少路径元数据时返回 `no_route_specified`。实际建成后请以 `minecraft_verify_build` 的最新世界回读和碰撞检测为准。建筑正面和室内的相似度需要另看实际画面。

## 复现设计与测试

在 `mcp` 目录运行 `node examples/generate.mjs` 生成三套设计输入、完整蓝图和平面图。运行 `node --test test/blueprints.test.mjs` 检查预留、成对结构、变换和不可变修订。设计仅保存在当前 Node 进程中，重启后可将 `*.blueprint.json` 内容放入 `blueprint` 字段重新导入。查看三份案例的 [离线图纸](examples/plans.html)、[文字木屋](examples/T01-cabin.md)、[参考特征别墅](examples/T02-villa.md) 与 [混合输入改书房](examples/T03-study.md)。后两份基于 13 张参考分步图的文字特征摘录构建，尚未对照原始图片逐帧核验。

## 0.2.0 历史隔离服回读证据

[实测结果与路径坐标](examples/villa-validation.json) 记录了在两个 Minecraft 1.21.1 空白测试世界中的单次运行。每个世界均为零玩家，主世界放置原点为 `[-30,-60,4]`。预检均读到 7,820 / 7,820 个已知格，冲突为零。耗时从服务端创建任务开始计算，不含文字理解、模型往返或前置扫描。

| 案例 | 加载器 | 实际变更 | 首次写入 | 写入结束 | 任务回读结束 | 支撑 | 可往返目标（含入口） |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| T02 参考特征别墅 | Fabric 0.16.9 | 1,682 | 128 ms | 535 ms | 729 ms | 344 / 344 | 20 / 20 |
| T03 二层书房 | NeoForge 21.1.268 | 1,682 | 140 ms | 789 ms | 947 ms | 344 / 344 | 20 / 20 |

两个案例均在施工结束后额外等待 1.2 秒，再调用 `minecraft_verify_build` 回读。两次检查的方块差异数均为零。路径由服务端碰撞快照计算，床侧、工作台、露台、屋顶花园等目标均可到达。以上数据不能代替真实玩家行走、客户端画面、原图还原度和多次性能对照。

复测脚本 `node examples/verify-villas.mjs` 默认只执行创建和现场预览。仅在本机 `18765`、`18767` 的独立测试服均为 `validation` 世界、无人且已确认指定地块可用时，才可加 `--build` 执行施工及回读。`--load` 在区块缺失时会请求加载这块测试地。`--build` 会写入 `villa-validation.json`，在已建世界复测只会得到跳过统计。如需保留首轮数据，请改用全新的测试目录。
