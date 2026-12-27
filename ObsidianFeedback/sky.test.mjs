import {test} from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
const read=name=>readFile(new URL(name,import.meta.url),'utf8');
const [production,original,review,optics]=await Promise.all(['../app/nebula.js','../app/scene.js','skies.js','glass.js'].map(read));

function flight(scene,w=390,h=844,dpr=3){
  const clock=new Map(),events={},points=[],layers=[];
  const media={matches:false,addEventListener(){}};
  const classes=new Set(['collections-view']);
  let now=0,id=0,modal=null,openChanged;
  const wait=(fn,dt)=>{clock.set(++id,{at:now+dt,fn});return id};
  const clear=n=>clock.delete(n);
  const pixels=(w,h)=>({data:new Uint8ClampedArray(4*w*h)});
  const gradient=()=>({addColorStop(){}});
  const ctx={
    clearRect(){points.length=0},setTransform(){},fillRect(){},beginPath(){},arc(){},fill(){},
    createRadialGradient:gradient,createLinearGradient:gradient,
    stroke(){},save(){},restore(){},rotate(){},scale(){},transform(){},translate(x,y){layers.push([x,y])},
    moveTo(){},lineTo(){},createImageData:pixels,putImageData(){},getImageData:(x,y,w,h)=>pixels(w,h),
    drawImage(c,x,y,w,h){if(c.width===96)points.push([x+w/2,y+h/2,w,this.globalAlpha])}
  };
  const canvas=()=>({dataset:{},setAttribute(){},getContext(){ctx.canvas=this;return ctx}});
  const node=(x,y,width,height)=>({style:{setProperty(){}},getBoundingClientRect:()=>({left:x,top:y,right:x+width,bottom:y+height,width,height})});
  const search=node(22,92,w-44,46),button=node(w-70,h-74,50,50);
  const n=w<360?3:5,side=(w-44-(n-1)*6)/n;
  const cards=Array.from({length:5},(_,i)=>node(22+i%n*(side+6),164+Math.floor(i/n)*(side+6),side,side));
  const listen=(name,fn)=>{events[name]=fn};
  const doc={body:{prepend(){},classList:{contains:c=>classes.has(c)}},hidden:false,
    documentElement:{dataset:{},classList:{add(){},remove(){}}},
    querySelector:q=>q==='.clip-dialog[open]'?modal:q==='#calendar-button'?button:q.includes('collection-search')?search:{},
    querySelectorAll:()=>cards,createElement:canvas,addEventListener:listen,dispatchEvent:e=>events[e.type]()};
  const host={postMessage(){}};
  const env=vm.createContext({document:doc,window:{},parent:host,location:{search:'?scene='+scene,hash:'#collections'},
    innerWidth:w,innerHeight:h,devicePixelRatio:dpr,performance:{now:()=>now},matchMedia:()=>media,
    addEventListener:listen,URLSearchParams,Event,MutationObserver:class{
      constructor(fn){this.fn=fn}
      observe(_,options){if(options.attributeFilter?.includes('open'))openChanged=this.fn}
    },setTimeout:wait,clearTimeout:clear,
    requestAnimationFrame:fn=>wait(fn,1000/120),cancelAnimationFrame:clear});
  if(scene!==null)vm.runInContext(scene==='home'?production:optics,env);
  vm.runInContext(scene===null||scene==='home'?original:review,env);
  return {points,layers,stats:()=>env.window.ScenePerformance.snapshot(),pending:()=>clock.size,
    select:(scene,skip=false)=>events.message({source:host,data:{channel:'inspiration-review',scene,skip}}),
    dialog(open){modal=open?{}:null;openChanged()},
    hide(){doc.hidden=true;events.visibilitychange()},
    advance(ms){
      const end=now+ms;
      while(clock.size){
        const [key,next]=clock.entries().next().value;
        if(next.at>end)break;
        clock.delete(key);now=next.at;
        if(next.fn.name==='tick')points.length=layers.length=0;
        next.fn(now);
      }
      now=end;
    }
  };
}

test('The original stars keep their projected position, size and brightness as the camera moves',()=>{
  const base=flight(null),demo=flight(1);
  for(let i=0;i<12;i++){
    demo.advance(100);base.advance(100);
    assert.equal(demo.stats().stars,299);
    assert.deepEqual(demo.points,base.points);
    assert.equal(demo.pending(),1);
  }
  demo.hide();assert.equal(demo.pending(),0);
});

test('The shipped homepage follows the selected nebula flight on the original star clock',()=>{
  const home=flight('home'),demo=flight(1);
  for(let i=0;i<12;i++){
    home.advance(100);demo.advance(100);
    assert.ok(home.stats().nebula && home.layers.length);
    assert.deepEqual(home.layers,demo.layers);
    assert.deepEqual(home.points,demo.points);
    assert.equal(home.pending(),1);
  }
  assert.equal(home.stats().builds,1);
  home.hide();assert.equal(home.pending(),0);
});

test('Clouds diverge from the stellar vanishing point at different rates, without a moving screen offset',()=>{
  const demo=flight(1);
  const {vx,vy}=demo.stats();
  const initial=demo.layers.slice();
  demo.advance(100);
  let rates=[];
  for(const [x,y] of initial){
    for(const [a,b] of demo.layers){
      if(Math.abs((x-vx)*(b-vy)-(a-vx)*(y-vy))<1e-5&&(a-vx)/(x-vx)>1)rates.push((a-vx)/(x-vx));
    }
  }
  assert.ok(rates.length>=4);
  assert.ok(Math.max(...rates)-Math.min(...rates)>.001);
  assert.equal(demo.stats().builds,1);
});

test('Switching encounters keeps the clock and atlas. Static light needs no texture',()=>{
  const demo=flight(2);
  for(let i=1;i<7;i++){
    demo.select(2,true);
    assert.equal(demo.stats().encounter,i);
    assert.equal(demo.stats().builds,1);
    assert.equal(demo.pending(),1);
  }
  demo.select(0);assert.equal(demo.stats().lightPixels,0);
  demo.select(6);assert.equal(demo.stats().lightPixels,0);
  demo.advance(250);assert.ok(demo.stats().running);
});

test('Phone backing stores, one live readback, lens maps and bake scratch fit the former sky pixel budget',()=>{
  for(const scene of [2,'home'])for(const [w,h] of [[320,568],[360,740],[390,844],[430,932],[844,390]]){
    const d=flight(scene,w,h);
    const s=d.stats();
    const bytes=4*(s.backingPixels+s.lightPixels)+s.stripBytes+s.mapBytes+6144*4;
    assert.ok(s.lightPixels>0);
    assert.ok(bytes<=4*Math.round(w*1.5)*Math.round(h*1.5),String([w,h,bytes]));
  }
});

test('Clippings suspends the sky and restores only one timer when closed',()=>{
  const demo=flight(2);
  demo.advance(100);demo.dialog(true);
  const paused=demo.stats().draws;
  demo.advance(500);
  assert.equal(demo.stats().draws,paused);
  assert.equal(demo.pending(),0);
  demo.dialog(false);demo.dialog(false);
  assert.equal(demo.pending(),1);
  demo.advance(100);assert.ok(demo.stats().draws>paused);
});
