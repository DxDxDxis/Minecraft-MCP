// Generate a single-file inspection tool. Geometry is always read from the saved plans.
import {readFile,writeFile} from 'node:fs/promises';
const designs=[];
for (const [file,name] of [['T01-cabin','两层木屋'],['T02-villa','三层木质别墅'],['T03-study','二楼改书房']]) {
  const b=JSON.parse(await readFile(new URL(`${file}.blueprint.json`,import.meta.url),'utf8'));
  designs.push({file,name,size:b.size,design:b.design,rooms:b.rooms,targets:b.targets,entry:b.entry,palette:b.palette,
    cells:b.edits.map(e=>[...e.at,e.paletteIndex]),section:b.edits.find(e=>e.phase==='stairs'&&e.at[1]>0).at[0]});
}
const html=`<!doctype html>
<html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Minecraft MCP · 住宅蓝图</title>
<style>
*{box-sizing:border-box}body{background:#f5f5f5;color:#2d3142;margin:0;font:15px/1.6 'Microsoft YaHei UI','PingFang SC',sans-serif}button,input{font:inherit}button{padding:10px 16px;border:0;cursor:pointer;background:transparent;color:inherit}button:hover{background:#e8e8e8}button:focus-visible,a:focus-visible,input:focus-visible{outline:3px solid #bf4520;outline-offset:2px}button[aria-pressed=true]{background:#2d3142;color:#fff}header,main,footer{width:min(1360px,94%);margin:auto}header,nav,.line,.controls,.details,footer{display:flex;align-items:center;gap:12px;flex-wrap:wrap}header,footer{padding:23px 0;justify-content:space-between;border-bottom:1px solid #bfc0c0}nav,.controls{gap:3px}.mark{width:18px;height:18px;display:inline-block;background:#bf4520;box-shadow:6px -6px #2d3142;margin:0 16px 0 2px;vertical-align:-2px}b{font-weight:650}main{display:grid;grid-template-columns:minmax(0,1fr) 300px;gap:42px;padding:28px 0}section{min-width:0}.line{justify-content:space-between;margin-bottom:20px}.controls button{padding:6px 14px}h1{font-size:30px;margin:0;letter-spacing:-1px;line-height:1.3}h2{font-size:16px;margin:20px 0 12px}p{margin:5px 0 13px;color:#4f5d75;font-size:14px}.code,output,.coords,.legend{font-family:Consolas,'Microsoft YaHei UI',monospace;font-size:13px;letter-spacing:.01em}.code{font-size:12px;color:#4f5d75}.sheet{background:#fff;border:1px solid #c7cbd0;position:relative;display:grid;place-items:center;padding:12px}.sheet svg{display:block;max-width:100%;width:100%;height:clamp(400px,62vh,760px)}svg text{font-family:Consolas,monospace;fill:#4f5d75}rect.cell{cursor:crosshair;stroke:white;stroke-width:1.1}rect.cell:hover{stroke:#bf4520;stroke-width:3}aside{border-left:1px solid #bfc0c0;padding-left:26px}.eyebrow{font-size:12px;color:#bf4520;letter-spacing:.08em;font-weight:bold}.details{align-items:baseline;justify-content:space-between;padding:11px 0;border-bottom:1px solid #dce0e1}.legend{display:grid;grid-template-columns:1fr 1fr;gap:9px 10px}.legend i{display:inline-block;width:14px;height:14px;margin-right:9px;vertical-align:-2px}.coords{border-top:1px solid #dce0e1;padding:12px 0;display:flex;gap:18px;align-items:center;flex-wrap:wrap}#hover{color:#8e361d;overflow-wrap:anywhere}input[type=range]{accent-color:#bf4520;width:clamp(80px,14vw,225px);vertical-align:middle}a{color:#2e5aa8;text-underline-offset:4px}#rooms{margin:0;padding:0;list-style:none;font-size:14px}#rooms li{padding:5px 0;display:flex;justify-content:space-between}footer{margin:0 auto;border-top:1px solid #bfc0c0;border-bottom:none;font-size:13px;color:#4f5d75}.color{color:#bf4520}#slices{display:flex;gap:5px;flex-wrap:wrap}#slices button{padding:4px 10px;font-size:14px}#slices button[aria-pressed=true]{background:#bf4520}.hint{display:block;color:#4f5d75;font-size:13px;margin:12px 0}#proof{margin-top:22px;line-height:1.75}#viewtitle{min-height:24px} [hidden]{display:none!important}
@media(max-width:960px){main{grid-template-columns:1fr;gap:6px}aside{border:0;border-top:1px solid #bfc0c0;padding:18px 0}header{gap:12px}header button,.controls button{padding:7px 9px;font-size:14px}.sheet svg{height:auto;max-height:64vh}.legend{grid-template-columns:repeat(auto-fill,minmax(115px,1fr))}.sheet{padding:4px}h1{font-size:25px}}
@media print{nav,.controls,.coords,#slices,input,footer{display:none}main{display:block}.sheet svg{height:60vh}.legend{grid-template-columns:repeat(4,1fr)}aside{break-inside:avoid}*{print-color-adjust:exact}}
</style>
<header><b><span class="mark"></span>Minecraft MCP　<span class="code">0.2.0　/　住宅蓝图</span></b><nav id="cases" aria-label="选择案例"></nav></header>
<main><section><div class="line"><h1 id="name"></h1><div id="modes" class="controls" aria-label="投影方式"></div></div>
<div class="line"><div id="slices"></div><label id="slider"><output id="indicator"></output>　<input id="axis" type="range" min="0" aria-label="调整剖切坐标"></label><span id="viewtitle" class="code"></span></div>
<div class="sheet"><svg id="plot" role="img" aria-labelledby="plans-title plans-desc"></svg></div>
<div class="coords"><span>方块坐标与材料</span><output id="hover">移动指针或点按格子查看</output></div></section>
<aside><div class="eyebrow" id="tag"></div><h2 style="margin-top:8px">设计数据</h2><div id="stats"></div>
<h2>材料图例</h2><div class="legend" id="legend"></div>
<h2>房间与使用点</h2><ul id="rooms"></ul><p class="hint" id="helper"></p>
<p id="proof"></p><div class="controls"><a id="drawing">完整图纸</a>　<a id="download" download>导出蓝图 JSON</a></div></aside></main>
<footer><span>局部坐标以西北角为原点，Y 轴向上。每格代表一个方块。</span><span>建筑设计预览　/　不连接游戏</span></footer>
<noscript><p>请启用 JavaScript 查看互动切片，或阅读同目录内的 Markdown 图纸。</p></noscript>
<script>
const designs=${JSON.stringify(designs).replaceAll('<','\\u003c')};
const el=id=>document.getElementById(id), elements={};
let index=0,mode=0,axis=1,b,grid;
const legend=[['木材与楼板','#d7b58a'],['立柱与梁','#72533f'],['玻璃','#93c9d7'],['门与楼梯','#bc673d'],['石材与器具','#83919d'],['灯具','#f4c854'],['床与坐席','#c6685e'],['绿植','#719875'],['水面','#4b91bd'],['家具与储物','#987653'],['栏杆','#796e60'],['留空或未指定','#eff1f3']];
const paletteIndex=id=>{for(const [re,i] of [[/glass/,2],[/_log$/,1],[/stairs|door/,3],[/stone_bricks|furnace/,4],[/lantern/,5],[/_bed/,6],[/grass|leaves|poppy|flower/,7],[/water/,8],[/book|barrel|lectern|crafting/,9],[/fence/,10]]) if(re.test(id))return i;return 0};
const makeButtons=(id,labels,active,fn)=>{el(id).replaceChildren(...labels.map((name,i)=>{const btn=document.createElement('button');btn.textContent=name;btn.setAttribute('aria-pressed',active===i);btn.onclick=()=>fn(i);return btn}))};
el('legend').innerHTML=legend.map(([name,color])=>'<span><i style="background:'+color+'"></i>'+name+'</span>').join('');
function choose(i){
  index=i;b=designs[index];const [w,h,d]=b.size;grid=new Map(b.cells.map(c=>[c.slice(0,3).join(),c]));
  makeButtons('cases',designs.map((v,k)=>'0'+(k+1)+'　'+v.name),index,choose);
  el('name').textContent=b.name;el('tag').textContent=b.file.toUpperCase();
  el('stats').innerHTML=[['占地',w+' × '+d+' 格'],['高度',h+' 格'],['目标方块',b.cells.length.toLocaleString('zh-CN')+' 格'],['验收目标',b.targets.length+' 处']].map(([k,v])=>'<div class="details"><span>'+k+'</span><b>'+v+'</b></div>').join('');
  el('proof').textContent=index?'本案按方案第 3.3 节的文字摘录设计。室内与尺寸含推断，尚未核对原始图片。':'按文字要求生成。梯口、门内外和家具使用点均有净空要求。';
  el('drawing').href=b.file+'.md';el('download').href='data:application/json;charset=utf-8,'+encodeURIComponent(JSON.stringify(sources[index]));el('download').download=b.file+'.blueprint.json';
  selectMode(0);
}
function selectMode(i){mode=i;axis=i===2?b.section:1;makeButtons('modes',['分层平面','正立面','楼梯剖面','俯视图'],mode,selectMode); draw()}
function draw(){
  const [w,h,d]=b.size,section=mode===2,side=mode===1||section;
  const floors=Array.from({length:b.design.floors},(_,i)=>1+i*b.design.storyHeight);if(b.targets.some(t=>t.name==='屋顶花园'))floors.push(1+b.design.floors*b.design.storyHeight);
  makeButtons('slices',mode===0?floors.map((_,i)=>i===b.design.floors?'屋顶':(i+1)+' 层'):[],floors.indexOf(axis),i=>{axis=floors[i];draw()});
  el('indicator').textContent=(section?'X':'Y')+' = '+axis;el('slider').hidden=mode!==0&&!section;el('axis').max=section?w-1:h-1;el('axis').value=axis;
  el('viewtitle').textContent=['北 ↑　南 ↓','南面向北看','北 ←　→ 南','北 ↑　南 ↓'][mode];
  const focus=b.targets.filter(t=>mode===0?t.at[1]===axis:section?t.at[0]===axis:t.kind==='room');
  el('rooms').innerHTML=focus.map(t=>'<li><span>'+t.name+'</span><span class="code">'+t.at.join(' / ')+'</span></li>').join('')||'<li>本切片没有指定使用点</li>';
  el('helper').textContent=mode===0?'圆点表示人物站立的脚点。滑动 Y 轴可逐层查看墙体和楼梯。':'数字为局部方块坐标。切到分层平面可查看各层的使用点。';
  const rows=side?h:d,cols=section?d:w,u=30,pad=32;
  let s='<title id="plans-title">'+b.name+' · '+['分层平面','正立面','楼梯剖面','俯视图'][mode]+'</title><desc id="plans-desc">每格一个方块。图例和当前切片的空间目标在图旁列出。</desc>';
  const cells=new Map();
  for (const c of b.cells){const [x,y,z,p]=c;if((mode===0&&y!==axis)||(section&&x!==axis))continue;
    const k=(section?z:x)+','+(side?h-1-y:z),prev=cells.get(k);
    if(!prev || mode===1&&z>prev[2] || mode===3&&y>prev[1]) cells.set(k,c);
  }
  const text=(x,y,txt)=>'<text x="'+x+'" y="'+y+'" font-size="12" text-anchor="middle">'+txt+'</text>';
  for(let i=0;i<cols;i++)s+=text(pad+i*u+u/2,20,i);
  for(let j=0;j<rows;j++){
    s+=text(14,pad+j*u+u/2+4,side?h-j-1:j);
    for(let i=0;i<cols;i++){
      const cell=cells.get(i+','+j),m=cell?b.palette[cell[3]]:null,x=pad+i*u,y=pad+j*u;
      const coords=cell?.slice(0,3)??(mode===0?[i,axis,j]:section?[axis,h-1-j,i]:[]);
      const info=coords.join(' / ')+'　'+(m?m.block+' '+Object.entries(m.state??{}).map(([k,v])=>k+'='+v).join(' '):'未指定方块');
      const color=legend[m?paletteIndex(m.block):11][1];s+='<rect class="cell" data-info="'+info+'" x="'+x+'" y="'+y+'" width="30" height="30" fill="'+color+'"/>';
      if(m && mode===0 && m.block.endsWith('stairs')){const a={north:0,east:90,south:180,west:270}[m.state?.facing]??0;s+='<path pointer-events="none" transform="translate('+(x+15)+' '+(y+15)+') rotate('+a+')" d="M-7 2L0 -5L7 2M-7 8H7" fill="none" stroke="white" stroke-width="2"/>'}
      if(mode===0&&focus.some(t=>t.at[0]===i&&t.at[2]===j))s+='<circle pointer-events="none" cx="'+(x+15)+'" cy="'+(y+15)+'" r="5" fill="#bf4520" stroke="white" stroke-width="2"/>';
    }
  }
  el('plot').setAttribute('viewBox','0 0 '+(cols*u+44)+' '+(rows*u+44));el('plot').innerHTML=s;el('hover').textContent='移动指针或点按格子查看';
}
const sources=${JSON.stringify(await Promise.all(designs.map(async b=>JSON.parse(await readFile(new URL(`${b.file}.blueprint.json`,import.meta.url),'utf8'))))).replaceAll('<','\\u003c')};
el('axis').oninput=e=>{axis=Number(e.target.value);draw()};
for(const type of ['pointermove','click']) el('plot').addEventListener(type,e=>{if(e.target.dataset.info)el('hover').textContent=e.target.dataset.info});
choose(0);
</script></html>`;
await writeFile(new URL('plans.html',import.meta.url),html,'utf8');
