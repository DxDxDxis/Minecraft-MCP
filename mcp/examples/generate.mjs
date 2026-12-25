import {writeFile} from 'node:fs/promises';
import {createBlueprint,getBlueprint,previewBlueprint} from '../src/blueprints.mjs';

const reference={
  sources:['升级方案 §3.3 的 13 张分步图文字摘录，未提供原始图片'],
  observed:['左翼低、右侧三层','深色木框和浅色面板','正面向上通往二层的外楼梯','左侧水池','宽窗、花箱与条形天窗','平台、绿化和屋顶花园'],
  inferred:['占地 25×21 格，层间高差 4 格','室内直梯位置和宽度','卧室、储物、照明与花园动线'],
  design:{style:'villa',floors:3,width:25,depth:21,storyHeight:4,roof:'flat'},
};
const examples=[
  ['T01-cabin','文字木屋',{prompt:'在我旁边建一栋温馨的两层木屋，其他你自己发挥。'}],
  ['T02-villa','参考特征别墅',{reference}],
  ['T03-study','保留外观并改书房',{reference,prompt:'外观保留，二楼改成书房，增加室内楼梯。'}],
];
const save=(name,body)=>writeFile(new URL(name,import.meta.url),body+'\n','utf8');
for(const [label,title,args] of examples) {
  const input={blueprintId:label,...args};
  const result=createBlueprint(input);
  if(!result.ok) throw new Error(JSON.stringify(result));
  const b=getBlueprint(label,result.revision),preview=previewBlueprint(b);
  const grid=rows=>'```text\n'+rows.join('\n')+'\n```';
  const notes=[`# ${label} · ${title}`,
    `局部坐标按 X、Y、Z 排列。占地 ${b.size[0]} × ${b.size[2]} 格，高 ${b.size[1]} 格，共 ${b.edits.length} 个目标方块。`,
    `本地设计检查已覆盖 ${preview.checks.designRoutes.targetCount} 个目标点、${preview.checks.clearanceCells} 个净空检查格。此处仅记录设计预检，实际施工、实体通行与视觉对照需在游戏中另行核实。`,
    ...(args.prompt?[`文字要求为“${args.prompt}”`]:[]),
    ...(args.reference?['## 参考与推断',...args.reference.sources,`文字摘录中可见的特征包括${args.reference.observed.join('、')}。`,`设计推断包括${args.reference.inferred.join('、')}。原图还原度未验收。`]:[]),
    '## 读图',
    '平面图上北下南，左西右东。剖面图从左到右为北至南，顶部为最高层。`+` 为立柱，`#` 为实体，`=` 为玻璃，`>` 为楼梯类方块，`D` 为门，`B` 为床，`C` 为储物，`S` 为书架，`*` 为灯，`~` 为水，`o` 为绿植，`|` 为栏杆。空白处保留现场原状，另有净空检查。',
    '## 俯视图',grid(preview.topView),
    ...preview.floorPlans.flatMap(f=>[`## Y = ${f.y} 的水平切片`,grid(f.rows)]),
    `## 穿过楼梯的 X = ${preview.section.at} 剖面`,grid(preview.section.rows),
    '## 入口与使用位置',`室外地面起点为 ${b.approach.join(' / ')}，门外平台为 ${b.entry.join(' / ')}。`,
    '| 用途 | 脚点（X / Y / Z） |\n|---|---|\n'+b.targets.map(t=>`| ${t.name} | ${t.at.join(' / ')} |`).join('\n'),
    '## 材料统计','| 方块 ID | 目标位置数 |\n|---|---:|\n'+Object.entries(preview.materials).sort((a,b)=>b[1]-a[1]).map(([id,n])=>`| ${id} | ${n} |`).join('\n'),
  ];
  await save(`${label}.input.json`,JSON.stringify(input,null,2));
  await save(`${label}.blueprint.json`,JSON.stringify(b));
  await save(`${label}.md`,notes.join('\n\n'));
  console.log(label,b.size,b.edits.length,preview.checks.designRoutes.status);
}
await import('./viewer.mjs');
