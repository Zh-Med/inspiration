import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';

const scripts=await Promise.all(['sky-gpu','nebula','scene'].map(name=>readFile(new URL('../app/'+name+'.js',import.meta.url),'utf8')));

// Exercise the actual production render loop with a deterministic refresh
// clock. The GL recorder checks allocation and submission, not shader output.
function phone({reduced=false,link=true,width=390,height=844,standalone=false,screenHeight=height,inset=0}={}){
 const rootClasses=new Set(),theme={content:'#141b25'};
 const screen={width,height:screenHeight};
 const events={},classes=new Set(['collections-view']),tasks=new Map(),textures=new Map();
 let now=0,id=0,calendar=false,texture,reads=0,batches=0,draws=0,copies=0,uploads=0,timers=0;
 const frames=[],programs=new Set();
 const gl={
  createShader(){return {}},createProgram(){const p={};programs.add(p);return p},
  getProgramParameter:()=>link,getProgramInfoLog:()=>'link failed',getExtension:()=>null,
  useProgram(p){assert.ok(programs.has(p))},getUniformLocation:(_,name)=>name,
  createBuffer(){return {}},createTexture(){return {}},bindTexture(_,t){texture=t},
  deleteTexture(t){textures.delete(t)},
  texStorage2D(_,levels,format,w,h){
   assert.equal(levels,1);assert.ok(w>0&&h>0);
   textures.set(texture,{w,h,bytes:w*h*({R8:1,RG8:2,RGBA8:4}[format])});
  },
  texSubImage2D(_,level,x,y,w,h,format,type,data){
   const map=textures.get(texture);
   assert.ok(x+w<=map.w&&y+h<=map.h);
   assert.ok(data.byteLength>=w*h*(format==='RED'?1:2));uploads++;
  },
  copyTexSubImage2D(_,level,dx,dy,x,y,w,h){
   const map=textures.get(texture);
   assert.ok(w<=map.w&&h<=map.h);
   assert.ok(x>=0&&y>=0&&x+w<=this.canvas.width&&y+h<=this.canvas.height);
   copies++;
  },
  drawArrays(){draws++},
  drawArraysInstanced(mode,start,n,count){
   assert.equal(n,4);assert.ok(count>0&&count<=650);
   frames.push(now);batches++;
  },
  readPixels(){assert.fail('CPU readback')}
 };
 for(const name of ['shaderSource','compileShader','attachShader','deleteShader','deleteProgram','linkProgram',
   'bindBuffer','bufferData','bufferSubData','vertexAttribPointer','vertexAttribDivisor','enableVertexAttribArray',
   'disableVertexAttribArray','uniform1i','uniform1f','uniform2f','uniform3f','uniform4f','activeTexture',
   'texParameteri','pixelStorei','disable','enable','viewport','clearColor','clear','blendFunc'])gl[name]=()=>{};
 for(const key of ['R8','RG8','RGBA8','RED','RG'])gl[key]=key;
 const image=(width,height)=>({width,height,data:new Uint8ClampedArray(width*height*4)});
 const ctx={
  createImageData:image,getImageData(x,y,w,h){reads++;return image(w,h)},
  createRadialGradient:()=>({addColorStop(){}}),fillRect(){},clearRect(){},drawImage(){},setTransform(){},
  save(){},restore(){},beginPath(){},arc(){},fill(){},rotate(){},translate(){},transform(){},putImageData(){}
 };
 const listen=(n,fn)=>{events[n]=fn};
 const makeCanvas=()=>({dataset:{},width:0,height:0,addEventListener:listen,setAttribute(){},replaceWith(){},
  getContext(kind,opts){
   if(kind!=='webgl2')return ctx;
   for(const key of ['antialias','depth','stencil','preserveDrawingBuffer'])assert.equal(opts[key],false);
   gl.canvas=this;return gl;
  }
 });
 const rect=(left,top,width,height)=>({style:{setProperty(){}},
   getBoundingClientRect:()=>({left,top,right:left+width,bottom:top+height,width,height})});
 const input=rect(22,92,width-44,46),button=rect(width-70,height-74,50,50);
 const cols=width<360?3:5,side=(width-44-(cols-1)*6)/cols;
 const cards=Array.from({length:5},(_,i)=>rect(22+i%cols*(side+6),164+Math.floor(i/cols)*(side+6),side,side));
 const document={hidden:false,addEventListener:listen,createElement:makeCanvas,
   body:{prepend(){},classList:{contains:name=>classes.has(name)}},documentElement:{classList:{add(){},remove(){},
     toggle(name,on){if(on)rootClasses.add(name);else rootClasses.delete(name)}}},
   querySelector:q=>q==='meta[name="theme-color"]'?theme:q.includes('collection-search')?(classes.has('collections-view')?input:null):button,
   querySelectorAll:()=>classes.has('collections-view')?cards:[]};
 const window={navigator:{standalone},WebGL2RenderingContext:class{},NewsCalendar:{isOpen:()=>calendar}};
 function schedule(fn){tasks.set(++id,fn);return id}
 const cancel=k=>tasks.delete(k);
 const env=vm.createContext({window,document,screen,getComputedStyle:()=>({paddingTop:inset+'px'}),
   innerWidth:width,innerHeight:height,devicePixelRatio:3,
   performance:{timeOrigin:0,now:()=>now},addEventListener:listen,MutationObserver:class{observe(){}},
   matchMedia:q=>({matches:reduced&&q.includes('reduced-motion'),addEventListener(){}}),
   requestAnimationFrame:schedule,cancelAnimationFrame:cancel,clearTimeout:cancel,
   setTimeout(fn){timers++;return schedule(fn)}});
 for(const s of scripts)vm.runInContext(s,env);
 return {frames,events,theme,
  belowBar:()=>rootClasses.has('sky-below-bar'),
  resume(h,top){env.innerHeight=h;inset=top;events.focus()},
  stats:()=>({...window.ScenePerformance.snapshot(),tasks:tasks.size,reads,quads:draws,batches,copies,uploads,timers,
   allocated:[...textures.values()].reduce((sum,t)=>sum+t.bytes,0)}),
  step(ms){assert.equal(tasks.size,1);const [k,fn]=tasks.entries().next().value;tasks.delete(k);now+=ms;fn(now)},
  route(name){classes.clear();classes.add(name);events.collectionsceneupdate()},
  calendar(open){calendar=open;events.collectionsceneupdate()}
 };
}

test('60/120 Hz clocks submit one star batch per 30 Hz frame with no timers or readback',()=>{
 for(const hz of [60,120]){
  const p=phone();
  assert.equal(p.stats().builds,0,'No synchronous full atlas on an animated first frame');
  for(let i=0;i<hz*2;i++)p.step(1000/hz);
  const s=p.stats();
  assert.equal(s.renderer,'webgl2');assert.equal(s.timers+s.reads,0);
  assert.equal(s.builds,1);assert.equal(s.wallBuilds,1);assert.equal(s.wallLight,1);
  assert.equal(s.draws,61);assert.equal(s.batches,61);assert.equal(s.copies,3*s.batches);
  assert.ok(s.quads+s.batches<=40*s.draws,'Bound total draw submissions, including dust and glass');
  for(let i=1;i<p.frames.length;i++)assert.ok(Math.abs(p.frames[i]-p.frames[i-1]-1000/30)<.001);
  assert.ok(Math.abs(s.travel-.24)<.00001);
  p.step(83);p.step(1000/60);assert.equal(p.stats().batches,62,'No catch-up burst');
  assert.equal(p.stats().uploads,s.uploads);
 }
});

test('iPhone status bar blend is confined to a shortened, zero-inset home viewport',()=>{
 const p=phone({standalone:true,width:390,height:797,screenHeight:844});
 assert.equal(p.belowBar(),true);assert.equal(p.stats().stars,283);
 p.route('deck-view');assert.equal(p.belowBar(),false);assert.equal(p.theme.content,'#050505');
 p.route('news-reading');assert.equal(p.belowBar(),false);
 p.route('collections-view');assert.equal(p.belowBar(),true);assert.equal(p.theme.content,'#141b25');
 p.resume(844,47);assert.equal(p.belowBar(),false);assert.equal(p.stats().stars,299);
 assert.equal(p.stats().tasks,1);
 p.resume(797,0);assert.equal(p.belowBar(),true);
 for(const config of [{standalone:false},{inset:47},{height:844},{height:485},{width:844,height:343,screenHeight:390}]){
  const other=phone({standalone:true,height:797,screenHeight:844,...config});
  assert.equal(other.belowBar(),false,JSON.stringify(config));
 }
});

test('retains all source dimensions and halves the v80 phone buffer budget',()=>{
 const p=phone({reduced:true}),s=p.stats();
 assert.equal(s.tasks,0);assert.equal(s.instances,299);
 assert.equal(s.lightPixels,208*312);assert.equal(s.wallPixels,512*256);
 assert.equal(s.backingPixels,158806);assert.equal(s.wallLight,1);
 assert.equal(s.stripBytes+s.mapBytes+s.hazePixels,0);
 assert.equal(s.allocated,s.textureBytes+s.lensBytes);
 // v80 production, 390x844 DPR 3. Include both star batches on the new
 // path, the noise table, and room for all five cached cloud groups.
 const bytes=s.backingPixels*4+s.extraBytes+4096+s.wallBytes+5*360;
 assert.ok(bytes<=1840039/2,String(bytes));
});

test('calendar and shelf suspend work, reading frees textures, lost context falls back once',()=>{
 const p=phone();
 for(let i=0;i<65;i++)p.step(1000/60);
 const a=p.stats();
 p.calendar(true);assert.equal(p.stats().tasks,0);
 p.calendar(false);p.calendar(false);assert.equal(p.stats().tasks,1);
 p.route('deck-view');assert.equal(p.stats().tasks,0);
 p.route('collections-view');assert.equal(p.stats().uploads,a.uploads);
 p.route('news-reading');assert.equal(p.stats().allocated,0);assert.equal(p.stats().targetFPS,18);
 p.route('collections-view');assert.equal(p.stats().tasks,1);
 p.events.webglcontextlost();
 const b=p.stats();
 assert.equal(b.renderer,'2d');assert.equal(b.allocated,0);assert.ok(b.reads>0);assert.equal(b.tasks,1);
 assert.equal(phone({link:false,reduced:true}).stats().renderer,'2d');
});

test('wrapped cards, landscape and successive encounters reuse bounded GPU surfaces',()=>{
 for(const [width,height] of [[320,568],[844,390]]){
  const p=phone({width,height});
  for(let i=0;i<60;i++)p.step(1000/60);
  const a=p.stats();
  for(let i=0;i<630;i++)p.step(1000/30);
  const b=p.stats();
  assert.equal(b.allocated,a.allocated);assert.equal(b.builds,1);
  assert.equal(b.wallBuilds,2);assert.notEqual(b.wallStyle,a.wallStyle);
  assert.equal(b.reads,0);assert.equal(b.tasks,1);assert.ok(b.knotBytes<=1800);
 }
});
