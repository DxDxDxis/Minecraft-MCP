# 自由建造程序与工程工具 · 0.3.0

`minecraft_build` 接收宿主根据文字、参考图或两者组合编排的设计。它不调用住宅关键词生成器。仅有 `brief` 会得到 `design_required`。原有 `minecraft_build_house` 保留旧版住宅功能。

## 从设计到验收

1. 从 `program`、`components` 配合 `size`、完整 `blueprint`、`blueprintRef` 中选一个主输入。`brief` 可为文字，或含 `intent`、`sources`、`observed`、`inferred`、`changes`、`creative` 的对象。图片由宿主查看并区分观察、推断和用户修改。
2. `mode: "design"` 可离线。省略 `mode` 等同 `preview`，只读现场。用户已授权施工时直接传 `build`。预检通过会返回 `previewId`。后续 `blueprintRef` 同时传 `blueprintId`、`revision`、`previewId` 即可按原位置复查，不能借用该预览更换落位、会话、约束或种子。预览保留五分钟。
3. 施工前由宿主生成稳定 `requestId`，重试时保留。服务器按规范化内容查重，允许调整等待时长和详细度。丢失响应先用 `minecraft_request_status`，遇到 `outcome_unknown` 或历史缺失时只读对账。不要换号重发。
4. `waitMs` 只影响当次等待。`taskId` 以 `project:` 开头时，可传给 `minecraft_get_task`、`minecraft_pause_task`、`minecraft_resume_task`、`minecraft_cancel_task` 或 `minecraft_undo_build`。取消保留已经写入的部分。子任务按逆序撤销，游戏端跳过后改、已装物品的容器及有依附物的冲突位置。历史按游戏会话保留，会随容量被淘汰。
5. `minecraft_build_report` 用 `reportId` 或 `taskId` 查询。`section` 可选 `summary`、`design`、`site`、`changes`、`conflicts`、`paths`、`regions`、`timing`、`motion`。`cursor` 从 0 开始，`limit` 为 1–500。沿 `nextCursor` 翻页直至 `null`。现场报告会复核实例、会话和观察权限。终态报告保留 30 分钟，离线设计报告无需游戏。`changes` 的 `evidence` 区分游戏历史与预检计划。`regions` 含游戏子任务号。

### 最小离线示例

```json
{
  "mode": "design",
  "brief": {"intent": "镂空半球门廊", "creative": ["北向开口"]},
  "program": {
    "version": 1,
    "seed": "arbor-7",
    "palette": {"skin": {"weighted": [{"use": "quartz_block", "weight": 8}, {"use": "light_gray_concrete"}]}},
    "ops": [
      {"id": "orb", "op": "ellipsoid", "center": [0,0,0], "radii": [8,6,8], "thickness": 1, "use": "skin", "emit": false},
      {"id": "dome", "op": "clip", "source": "orb", "from": [-8,0,-8], "to": [8,6,8], "emit": false},
      {"id": "gate", "op": "box", "from": [-2,0,-8], "to": [2,3,-4], "use": "stone", "emit": false},
      {"op": "subtract", "refs": ["dome", "gate"]}
    ]
  }
}
```

[木屋完整输入](examples/free-cabin.json) 是自由小屋参考样本，声明了 162 处目标、47 处支撑、27 格净空和 4 个室内目标。示例自带 `mode: "build"`，在验证环境复用时换一个新的请求号。仅看设计时改成 `mode: "design"`。[折线桥完整输入](examples/free-bridge.json) 是折线桥参考样本，包含 56 处目标、6 处支撑、72 格净空。桥只检查两端桥面间的路线。运行时不根据关键词读取任何示例。

## 坐标、操作和材料

所有普通坐标为三个整数 `[x,y,z]`。X 向东、Y 向上、Z 向南，端点包含在内。`center` 和 `pivot` 可为半整数，几何变换后方块必须在整数格。设计允许负坐标。`offset` 记录原局部最小角。世界 `origin` 是镜像、顺时针旋转后包围盒的最小角。`entryDoor` 是门下半格，`entry` 是站立脚点。

`program.version` 固定为 1。按顺序执行 `ops`，末尾可混合 `components` 和 `edits`。命名操作使用 `id`，`emit:false` 将结果用作后续操作的输入而不落入最终设计。`source` 或 `refs` 只能引用先前定义。重复同状态会合并，不同状态重叠需显式 `replacePlan:true`。这只覆盖设计，永远不会启用全局 `overwrite`。每个输出格保留 `opId`、`phase` 和可选 `group`。

| 操作 | 字段与行为 |
| --- | --- |
| `put`、`orient` | `at` 与 `use` 或 `block`，可附 `state`、`facing`。明确状态优先 |
| `line`、`plane`、`box`、`corners` | `from`、`to`。线段沿最长轴等距采样后逐轴取整。`connected:true` 依次补齐 X、Y、Z 的面连接。`corners` 取四条竖棱 |
| `outline`、`shell` | `from`、`to`、`thickness`。前者是平面轮廓，后者支持 `faces` 为 `sides`、`all` 或面名数组，面名可用 `north/east/south/west/top/bottom` |
| `ellipse`、`ellipsoid`、`arc` | `center`、正 `radius` 或 `radii`。平面法线 `axis` 默认 Y，半径按其余坐标轴顺序填写。椭圆与椭球按格心采样，`thickness` 可生成空心层。弧的 `start/end` 使用角度 |
| `polyline`、`bezier`、`sweep` | `path` 或 `points`。曲线采用 de Casteljau 插值，可指定 `steps`。扫掠通过 `section` 给出每个路径点的固定截面偏移 |
| `polygon`、`extrude` | `points` 外环与可选 `holes`，或 `rings` 依次写外环、内环。所有点共面。外环含边界，内环含边界一起扣除。拉伸另传 `vector` |
| `group`、`copy`、`translate`、`rotate`、`mirror`、`array` | `source` 或 `refs` 配合 `pivot`、`offset`、`rotation`、`mirror`、`anchor`。`array` 需 `count`、`spacing`，含第零个副本。`alsoMirrorX` 是沿指定 X 值额外镜像一次的简写 |
| `union`、`subtract`、`intersect`、`mask`、`clip` | 使用 `refs`。交集与掩码沿用首集合材质。裁切用 `source` 加 `from/to`。布尔差集仅从计划扣除，不清理世界 |
| `pair`、`attach` | `pair` 从门下半或床尾 `at` 自动生成一对，显式 `state.facing` 优先。`attach` 的 `face` 指从支撑格朝向依附格的方向，施工前后核对支撑 |
| `components`、`edits`、`clear` | 嵌入旧构件，或以 `{at,use,state,phase,group}` 精确编辑。显式 `clear` 要提供 `at` 或 `from/to`，仅在支持逐格预期状态的桥上清除已核实的普通占位，容器、流体与保护区域仍会阻止施工 |

`use` 接受方块名、已注册模组方块 ID、`palette` 别名或材料对象。`{"block":"oak_log","state":{"axis":"x"}}` 给出固定属性。`{"gradient":["andesite","stone","calcite"],"axis":"y","range":[0,8]}` 按高度分布。权重示例见上文。取材使用种子、源坐标和操作 ID，重放同一修订不重新抽样。`program.anchors` 是命名局部坐标对象。操作附带的 `supports`、`targets`、`keepClear`、`preserve`、`protect` 与构件一起移动。

## 落位和保护

- `placement.kind` 默认为 `near_player`，自动选择唯一服务端与唯一匹配玩家。飞行玩家用地表高度，维度跟随玩家。零玩家时用 `near_anchor` 加 `anchor:{x,y,z}`，或 `fixed` 加 `origin:{x,y,z}`。`foundation` 使用 `hit`、`materials` 和连通层证据。多解、缺口、未知或遮挡均不另找地块。
- `rotation` 和 `allowRotations` 只能取 0、90、180、270。`mirror` 为 `none`、`x` 或 `z`。`radius` 限制水平候选区域。`constraints.supports` 可为局部落点数组，或 `{"select":"planned_bottom_faces","y":0}`。`allowSupports` 为真时，`maxRise` 限制补撑格数，`supportMaterial` 指定补撑材料，缺省继承对应设计底材。没有指定支撑的桥洞和悬挑不补柱。
- `constraints.keepClear` 指定必须为空气的局部体积，`preserve` 和 `localProtect` 随构件移动。`constraints.protect`、`placement.protect`、`placement.preserve` 使用世界坐标。所有区域都用 `{from:[x,y,z],to:[x,y,z]}`。`replaceAtWrites` 仅允许精查确认可替换且名称匹配的实际落点，例如 `["minecraft:short_grass"]`。没有全局清场。
- `checks` 使用 `entry`、`approach` 与 `targets:[{name,at,kind}]` 声明通行。声明目标后进行碰撞往返检查。`mechanical`、`interactions`、`visual`、`reference` 要求额外证据，自动施工不会虚报通过。返回 `pending_verification` 时查看具体检查，视觉可用原 `minecraft_capture_views` 采集，再人工或由宿主判断。

## 分区和恢复

`project` 可传 `projectId`、`regionId`、`baseRevision`、`dependsOn`、`bounds`、`interfaces`、`finalize`。同一世界与维度内，区域有唯一写入所有者。首次 `build` 成功后使用返回的 `regionRevision` 作为后续 `mode: "patch"` 的 `baseRevision`。传入该区完整新设计，保持原落位。若希望只改一堵墙，先把墙作为独立区域。只传差异会被解释为从该区域删除其他构件。

补丁对照旧设计、已验收状态和新设计。已经正确的位置不重写，玩家后改位置保留。删减构件走原子任务的选择性撤销，需要游戏端真实写入历史。`dependsOn` 中的区域必须已经发布，`finalize` 会重验已发布区域。旧版桥遇到无法保证玩家防护、指定替换或选择性撤销的任务会明确拒绝。默认情况下，工程、请求、修订与预览范围为本次 MCP 进程。重启后使用已保存的原始设计、确切位置和游戏任务号做只读对账，不能根据同名存档自动恢复施工。

流式实现当前只覆盖独立 box、plane、line 和简单 array，要求 fixed origin。内存模拟已验证约 101,614 格现场预览，2,000,002 格只验证离线索引尾页，未宣称完整大工程或真实服务端流式写入。复杂组合体受当前进程工作内存和游戏端容量约束。收到 `region_required`、`clearance_exceeds_limit`、`group_exceeds_limit` 或 `blueprint_store_full` 时，保留原设计并拆为独立区域。不可拆的门床组不会被截断。`minecraft_upload_blueprint` 可上传 UTF-8 的 `minecraft_create_blueprint` 参数对象，包括 `program`，按原始字节分片并做 SHA-256 校验。上传完成只创建修订，不提交施工。

### 跨区接口及删除边界

`interfaces` 的每个元素形如 `{"name":"passage","at":{"x":2,"y":65,"z":3},"facing":"east","headroom":2}`。`at` 为世界脚点。最终验收要求同名接口恰好来自两个不同区域，双方均声明朝向时须互为相反方向。程序检查两端净高和覆盖两个端点的局部碰撞路径，未声明的接缝没有额外的连通性保证。`finalize` 还会重读本工程其他已发布区域。当前修订在本区完成后发布，跨区失败会返回异常，不能据此宣布整个工程已完成。

删除权限取自游戏 `tasks/detail` 的真实变更坐标。仅预检时预计会变化、原本已经符合设计、缺少历史或历史页不完整的格子，不会因此取得所有权。删除时按真实写入历史和修订链逆序选择任务。单次历史可验证时调用 `positions` 选择性撤销。跨多个修订且无法证明初始基线的格子会 fail-closed 返回 `multi_revision_restore_requires_explicit_history`，不会只撤销最近一层。跨多个补丁删除不会自动穿透所有历史版本。涉及不完整配对、被修改的容器或新增依附物时，游戏端仍可拒绝恢复。撤销工程任务只对该次任务的普通写入子任务逆序操作，不自动反转已经执行的选择性撤销。

### 大体积程序

单独的 `box`、`plane`、普通 `line` 和由一个未输出 `put` 构成的规则 `array` 超过 100,000 格时，可以按索引分区求值。满足条件的设计返回 `streamed:true`。通过 `minecraft_build_report` 的 `design` 章节按需获取目标。施工使用固定世界原点，按分片预检，提交前逐片核对现场指纹，完工后再按片回读。单片最多 16,384 格，游戏声明的容量更小时以游戏为准。带复杂集合运算、关联路径、局部保留或承重约束、项目补丁的设计要拆成可独立验证的区段。跨片的长距离通行依赖应以命名接口显式声明。真实世界超大工程仍受已加载区块、历史保留量与游戏性能约束。

### 可选重启对账

在启动 MCP 的环境中设置 `MINECRAFT_MCP_PROJECT_DIR`，可将任务清单与请求索引写到指定的本地目录。程序先写临时文件再原子替换，在提交子任务前记录待发请求号。目录不可写时，尚未提交的子任务会停止。未设置该变量时只使用进程内记录。清单包含实例与会话、维度、落位、种子、修订、子任务和计数等信息，不含令牌、桥接地址、完整蓝图、方块实体数据或永久撤销历史。

重启 MCP 后，用原 `requestId` 查询 `minecraft_request_status`，或用原 `project:` 任务号查询 `minecraft_get_task`。目标实例、原世界会话仍在且具有观察权限时，程序只读查询最近最多 8 个子任务及未确认请求，返回 `reconciliation_required`、`readOnly:true` 与 `retrySafe:false`。同一请求不会重新施工。更换会话即停止对账。清单不能恢复在途队列、重建项目所有权或授权跨重启写入。完整现场核对仍需原设计和变换。

## 自动验证

在 `mcp` 目录运行 `npm.cmd test`。自由设计的离线和内存桥接用例见 [free-build.test.mjs](test/free-build.test.mjs)。覆盖上述示例设计、种子和变换、严格坐标、预览冻结、授权替换、历史分页、工程补丁、流式设计、重启对账及跨区通行。真实 SDK 的 stdio 与 loopback Streamable HTTP smoke 已通过，覆盖 34 个旧工具和 2 个新工具。重启后真实 Codex 宿主尚未做安装态复验。内存桥模拟会话、方块与碰撞，不能据此推断双加载器的实际游戏效果。
