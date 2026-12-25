// Local coordinates use +Y up and +Z towards the front door. A plan never reads or edits the world.
const axes={north:[0,-1],east:[1,0],south:[0,1],west:[-1,0]};
const dirs=Object.keys(axes);
const stop=(code,message,details)=>{throw Object.assign(new Error(message),{code,details});};
const offset=([x,y,z],f,n=1,dy=0)=>[x+axes[f][0]*n,y+dy,z+axes[f][1]*n];
const turn=(f,d)=>dirs[(dirs.indexOf(f)+(d==='right'?1:3))%4];
const above=([x,y,z],amount=1)=>[x,y+amount,z];
const between=(n,a,b)=>n>=a&&n<=b;
const same=(p,q)=>p.every((x,i)=>x===q[i]);
function addDoor(b,at,block,facing='north',hinge='left') {
  const group=`door-${at.join('-')}`;
  for(const half of ['lower','upper']) b.put(half==='lower'?at:above(at),block,'walls',{facing,hinge,half,open:'false'},group);
}
function addBed(b,at,facing='north') {
  const group=`bed-${at.join('-')}`;
  for (const part of ['foot','head']) b.put(part==='foot'?at:offset(at,facing),'red_bed','interior',{facing,part},group);
}

// The first step starts one block above the lower floor slab. The last step reaches the upper slab.
function staircase(b,{from,facing='north',width=1,rise,turn:corner,turnAfter,block='oak_stairs',headroom=3,state={},to},label) {
  if (!rise) stop('rise_required','Specify stair rise in blocks');
  const split=turnAfter??Math.ceil(rise/2);
  if (corner && split>=rise) stop('invalid_landing','Both flights must have at least one step');
  const side=turn(facing,'right'), points=[],platform=[];
  let last;
  for(let i=0;i<rise;i++) {
    const around=corner && i>=split,dir=around?turn(facing,corner):facing;
    const cornerAt=offset(from,facing,split,split-1);
    for(let j=0;j<width;j++) {
      let p=offset(offset(from,facing,i,i),side,j);
      if(around) {
        if (i===split) for(let k=0;k<width;k++) platform.push(offset(offset(cornerAt,facing,j),side,k));
        const shift=corner==='right'?width+i-split:-(i-split+1);
        p=offset(offset(cornerAt,side,shift,i-split+1),facing,j);
      }
      points.push({p,dir});
      if(j===0) last=p;
    }
  }
  if(to&&!same(last,to)) stop('stair_endpoint_mismatch',`Stair reaches ${last}, requested ${to}`,{end:last,offset:to.map((v,i)=>v-last[i])});
  const all=points.map(({p})=>p).concat(platform);
  const shortage=b.plan.size.map((limit,i)=>Math.max(0,...all.map(p=>Math.max(-p[i],p[i]+1+(i===1?headroom:0)-limit))));
  if (shortage.some(Boolean)) stop('stairs_do_not_fit',`Stair needs extra space [x,y,z] = ${shortage}`,{shortage});
  for(const {p,dir} of points) {
    b.cutout(p);
    b.put(p,block,'stairs',{half:'bottom',shape:'straight',...state,facing:dir});
    b.reserve(above(p),above(p,headroom),`${label} headroom`);
  }
  for(const p of platform) {b.cutout(p);b.put(p,'oak_planks','stairs');b.reserve(above(p),above(p,headroom),`${label} landing`);}
  return {last,landing:offset(last,points.at(-1).dir)};
}

function pool(b,from,to,block='stone_bricks') {
  const [x,y,z]=from,[X,,Z]=to;
  if (X-x<2 || Z-z<2) stop('pool_too_small','A contained pool needs at least 3×3 blocks');
  b.visit(from,[X,y,Z],p=>{b.put(p,block,'foundation');b.plan.supports.push(p);});
  b.visit([x,y+1,z],[X,y+1,Z],p=>{if([x,X].includes(p[0])||[z,Z].includes(p[2])) b.put(p,block,'frame');});
  b.visit([x+1,y+1,z+1],[X-1,y+1,Z-1],p=>b.put(p,'water','garden',{level:'0'}));
}
function gable(b,from,to,block,wall) {
  const [x,y,z]=from,[X,,Z]=to;
  for(let col=x;col<=X;col++) {
    const dy=Math.min(col-x,X-col),center=col-x===X-col;
    for(let row=z;row<=Z;row++) {
      const p=[col,y+dy,row];
      b.put(p,center?wall:block,'roof',center?undefined:{facing:col-x<X-col?'east':'west',half:'bottom',shape:'straight'});
      if ((row===z+1 || row===Z-1) && dy>0) for(let k=0;k<dy;k++) {
        const fill=[col,y+k,row];
        if (!b.has(fill)) b.put(fill,k===1&&Math.abs(col-(x+X)/2)<2?'glass':wall,'roof');
      }
    }
  }
}
export function expandComponent(b,c) {
  const {type,from,to=from,state}=c;
  if(type==='opening') return b.reserve(from,to,'opening');
  if(type==='stairs') return staircase(b,c,'stairs');
  if(type==='door') {
    b.cutout(from);b.cutout(above(from));
    return addDoor(b,from,c.block??'oak_door',c.facing,c.state?.hinge);
  }
  const lo=from.map((v,i)=>Math.min(v,to[i])),hi=from.map((v,i)=>Math.max(v,to[i]));
  const [x,y,z]=lo,[X,Y,Z]=hi;
  if(type==='pool') return pool(b,lo,hi,c.block);
  if(type==='gable') return gable(b,lo,hi,c.block??'spruce_stairs','spruce_planks');
  if(type==='line') {
    const delta=to.map((v,i)=>v-from[i]), steps=Math.max(1,...delta.map(Math.abs));
    for(let i=0;i<=steps;i++) b.put(from.map((v,k)=>v+Math.round(delta[k]*i/steps)),c.block??'oak_planks',c.phase??'frame',state);
    return;
  }
  if ((type==='column'&&(x!==X||z!==Z)) || (type==='wall'&&x!==X&&z!==Z) || (['floor','platform','flat','skylight','balcony'].includes(type)&&y!==Y) || (type==='plane'&&x!==X&&y!==Y&&z!==Z)) stop('invalid_component_extent',`Invalid ${type} bounds ${from}–${to}`);
  const [block,phase]=({column:['oak_log','frame'],wall:['oak_planks','walls'],window:['glass','windows'],rail:['spruce_fence','frame'],foundation:['stone_bricks','foundation'],flat:['spruce_planks','roof'],skylight:['glass','roof'],planter:['dirt','garden'],balcony:['spruce_planks','floor']})[type]??['oak_planks','floor'];
  b.visit(lo,hi,p=>{
    if (b.reserved(p) && ['box','wall','floor','plane','flat','foundation'].includes(type)) return;
    if(type==='window'||type==='skylight') b.cutout(p);
    b.put(p,c.block??block,c.phase??phase,state);
    if(type==='foundation'&&p[1]===y)b.plan.supports.push(p);
    if(type==='planter')b.put(above(p),'flowering_azalea_leaves','garden',{persistent:'true'});
    if(type==='balcony'&&(p[0]===x||p[0]===X||p[2]===Z)) b.put(above(p),'spruce_fence','garden');
  });
}

export function buildResidence(builder,design) {
  const {style,width:w,depth:d,storyHeight:h,floors,roof,studyFloor}=design;
  const villa=style==='villa', japanese=style==='japanese', terrace=villa&&roof==='flat';
  const minWidth=villa?23:14,minDepth=villa?2*h+11:h+11;
  if (w<minWidth || d<minDepth) stop('house_does_not_fit',`This layout needs at least ${minWidth}×${minDepth} for the stairs and furniture`,{minimum:[minWidth,minDepth],shortage:[Math.max(0,minWidth-w),Math.max(0,minDepth-d)]});
  const m={wall:japanese?'white_terracotta':villa?'birch_planks':'oak_planks',floor:japanese?'bamboo_planks':'spruce_planks',frame:japanese?'dark_oak_log':'stripped_dark_oak_log',stair:'oak_stairs',roof:japanese?'deepslate_tile_stairs':'spruce_stairs',glass:'glass',door:'oak_door',rail:'spruce_fence',base:'stone_bricks',...design.materials};
  const L=villa?w-14:1,R=w-2,F=villa?d-h-4:d-3,B=1,C=Math.floor((L+R)/2),sx=R-3,sz=h+4;
  const top=h*floors, height=roof==='gable'?top+Math.floor((R-L+2)/2)+2:top+(terrace?4:2);
  const b=builder([w,height,d]),plan=b.plan;
  plan.design={...design,materials:m};
  const addTarget=(name,at,kind='room')=>{
    plan.targets.push({name,at,kind});b.reserve(at,above(at),name);
  };
  function addRoom(name,from,to,at,floor) {
    plan.rooms.push({name,from,to,at,floor});addTarget(name,at);
  }
  const support=(p,block=m.base,state)=>{b.put(p,block,'foundation',state);plan.supports.push(p);};
  const foundation=(x,z,X,Z,block)=>b.visit([x,0,z],[X,0,Z],p=>support(p,block));
  plan.entry=[C,1,F+1];plan.approach=[C,0,d];
  b.reserve(plan.entry,above(plan.entry),'door approach');
  b.reserve([C,1,F-1],[C,2,F-1],'inside door');
  foundation(L,B,R,F,m.floor);
  foundation(C-1,F+1,C+1,d-2,m.base);
  for(let x=C-1;x<=C+1;x++) support([x,0,d-1],m.stair,{facing:'north',half:'bottom'});
  // Reserve the full stair shafts before laying a single upper floor. Straight flights stack vertically.
  for(let i=0;i<floors-1+(terrace?1:0);i++) {
    const y=i*h;
    staircase(b,{from:[sx,y+1,sz],width:2,rise:h,block:m.stair},`floor ${i+1} stairs`);
    b.reserve([sx,y+1,sz+1],[sx+1,y+2,sz+1],'stair approach');
    addTarget(`楼梯平台 ${i+2}`,[sx,y+h+1,4],'landing');
  }
  function slab(y,isRoof=false) {
    const passage=y<top||terrace;
    b.visit([L,y,B],[R,y,F],p=>{
      const [x,,z]=p;
      if(passage && between(x,sx,sx+1) && between(z,5,sz)) return;
      const light=!isRoof && z===B+2 && x===C;
      const skylight=isRoof && villa && x===L+3 && between(z,4,F-3);
      b.put(p,skylight?m.glass:light?'sea_lantern':m.floor,isRoof?'roof':'floor');
    });
  }
  function walls(y,level) {
    const doorX=level===1?C:villa&&level===2?sx:null;
    b.visit([L,y+1,B],[R,y+h-1,F],p=>{
      const [x,Y,z]=p,dy=Y-y,side=x===L||x===R,front=z===F,back=z===B;
      if(!side&&!front&&!back) return;
      if(front && x===doorX && dy<=2) return;
      if(villa && level<=2 && x===L && z===5 && dy<=2) return;
      const post=(side&&(back||front)) || ((back||front)&&[C-1,C+1].includes(x)) || (side&&z===sz);
      const window=!post&&dy>=2&&dy<h && (side?between(z,B+2,F-2):between(x,L+2,R-2));
      b.put(p,post?m.frame:window?m.glass:m.wall,post?'frame':window?'windows':'walls');
    });
    if(doorX!=null) addDoor(b,[doorX,y+1,F],m.door);
    if(villa && level===2) addDoor(b,[L,y+1,5],m.door,'east');
  }
  for(let i=0;i<floors;i++) {
    const level=i+1,y=i*h,study=level===studyFloor;
    if(i)slab(y);
    walls(y,level);
    const library=study || (i>0 && i%2===0 && studyFloor!==2);
    const name=study?'书房':i===0?'客厅与厨房':library?'阅览室':'卧室';
    addRoom(`${level} 层${name}`,[L+1,y+1,B+1],[R-1,y+h-1,F-1],[C,y+1,F-2],level);
    b.put([L+1,y+1,6],'barrel','interior',{facing:'east'});
    addTarget(`${level} 层储物`,[L+2,y+1,6],'interaction');
    b.put([C,y+1,2],'sea_lantern','interior');
    b.put([C,y+h-1,F-2],'lantern','interior',{hanging:'true'});
    b.put([C-1,y+1,2],'crafting_table','interior');
    addTarget(`${level} 层工作台`,[C-1,y+1,3],'interaction');
    if(i===0) {
      b.put([L+1,y+1,3],'furnace','interior',{facing:'east'});
      addTarget('厨房炉灶',[L+2,y+1,3],'interaction');
    }
    if(i===0 && (floors===1 || (floors===2 && studyFloor===2))) {
      addBed(b,[R-1,y+1,3]);addTarget('一层床侧',[R-2,y+1,3],'interaction');
    }
    if(library) {
      for(let z=3;z<=5;z++) for(let k=1;k<=2;k++) b.put([L+3,y+k,z],'bookshelf','interior');
      b.put([L+4,y+1,5],'lectern','interior',{facing:'south'});
      addTarget(`${level} 层阅读`,[L+4,y+1,6],'interaction');
    } else if(i>0) {
      addBed(b,[L+2,y+1,4]);addTarget(`${level} 层床侧`,[L+3,y+1,4],'interaction');
    }
    // An oak table and two seats leave the central north–south aisle free.
    b.put([L+2,y+1,F-3],'oak_planks','interior');
    for(const [dx,facing] of [[1,'west'],[3,'east']]) b.put([L+dx,y+1,F-3],'spruce_stairs','interior',{facing});
    if (i>0) for(let z=5;z<=sz;z++) b.put([sx-1,y+1,z],m.rail,'interior');
    if (!villa || level!==2) for (const x of [L+2,L+3,R-3,R-2]) {
      if (between(x,C-1,C+1)) continue;
      b.put([x,y+1,F+1],m.floor,'garden');
      b.put([x,y+2,F+1],'flowering_azalea_leaves','garden',{persistent:'true'});
    }
  }
  slab(top,true);
  if (roof==='gable') gable(b,[L-1,top+1,0],[R+1,top+1,F+1],m.roof,m.wall);
  if(!villa) {
    for(const x of [L,R]) {
      support([x,0,F+1],m.base);
      b.put([x,1,F+1],m.rail,'garden');
      b.put([x,2,F+1],'lantern','garden',{hanging:'false'});
    }
    for(const x of [L+2,L+3,R-3,R-2]) if(!between(x,C-1,C+1)) {
      support([x,0,F+1],m.base);
      support([x,0,F+2],'grass_block');
      b.put([x,1,F+2],x%2?'cornflower':'poppy','garden');
    }
  }
  if(villa) {
    const wingFront=F-2;
    foundation(1,2,L-1,wingFront,m.floor);
    b.visit([1,1,2],[L-1,h-1,wingFront],p=>{
      const [x,y,z]=p;
      if (x!==1&&z!==2&&z!==wingFront) return;
      const post=x===1&&(z===2||z===wingFront);
      b.put(p,post?m.frame:y===1?m.wall:m.glass,post?'frame':y===1?'walls':'windows');
    });
    b.visit([1,h,2],[L-1,h,wingFront],p=>b.put(p,m.floor,'roof'));
    for(let x=2;x<L-1;x++) b.put([x,h+1,3],'azalea_leaves','garden',{persistent:'true'});
    if(floors>=2) {
      for(let x=1;x<L;x++) for(let z=2;z<=wingFront;z++) if(x===1||z===2||z===wingFront) b.put([x,h+1,z],m.rail,'garden');
      addTarget('西翼露台',[L-2,h+1,5],'garden');
    }
    b.put([2,1,3],'sea_lantern','interior');
    addRoom('一层西翼休息室',[2,1,3],[L-1,h-1,wingFront-1],[L-2,1,5],1);
    b.reserve([L,1,5],[L,2,5],'wing passage');
    pool(b,[2,0,F],[L-3,0,d-3],m.base);
    if(floors>=2) {
      // The exterior run leads to a two-block-wide landing outside the second door.
      for(let x=sx;x<=sx+1;x++) for(let z=F+2;z<=F+h+1;z++) {
        support([x,0,z]);
        for(let y=1;y<=F+h+1-z;y++) b.put([x,y,z],m.base,'frame');
      }
      staircase(b,{from:[sx,1,F+h+1],width:2,rise:h,block:m.stair},'outside stairs');
      for(let x=sx;x<=sx+1;x++) b.put([x,h,F+1],m.floor,'floor');
      addTarget('二层外廊',[sx,h+1,F+1],'landing');
      for(let x=sx;x<=sx+1;x++) {support([x,0,F+h+2],m.base);support([x,0,F+h+3],m.stair,{facing:'north'});}
    }
    if(terrace) {
      b.visit([L,top+1,B],[R,top+1,F],p=>{
        const [x,,z]=p;
        if(x===L||x===R||z===B||z===F) b.put(p,m.rail,'garden');
        else if (x===L+1 && between(z,3,F-2)) b.put(p,'flowering_azalea_leaves','garden',{persistent:'true'});
        else if (x===sx-1 && between(z,5,sz)) b.put(p,m.rail,'garden');
      });
      addTarget('屋顶花园',[C,top+1,4],'garden');
    }
  }
  return b.finish();
}
