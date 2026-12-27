import {test} from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
const read=name=>readFile(new URL(name,import.meta.url),'utf8');
const [lighting,production,original,review,optics]=await Promise.all(['light.js','../app/nebula.js','../app/scene.js','skies.js','glass.js'].map(read));

function flight(scene,w=390,h=844,dpr=3,timeOrigin=0){
  let contours=0;
  const samples=[],gas=[];
  const clock=new Map(),events={},points=[],layers=[];
  const media={matches:false,addEventListener(){}};
  const classes=new Set(['collections-view']);
  let now=0,id=0,modal=null,openChanged,calendarChanged,calendarOpen=false;
  const projections=[];
  const wait=(fn,dt)=>{clock.set(++id,{at:now+dt,fn});return id};
  const clear=n=>clock.delete(n);
  const pixels=(w,h)=>({width:w,height:h,data:new Uint8ClampedArray(4*w*h)});
  const gradient=()=>({addColorStop(){}});
  const ctx={
    clearRect(){points.length=0},setTransform(){},fillRect(){},beginPath(){},arc(){},fill(){},
    createRadialGradient:gradient,createLinearGradient:gradient,createConicGradient:gradient,
    closePath(){contours++},
    stroke(){},save(){},restore(){},rotate(){},scale(){},transform(...matrix){projections.push(matrix)},translate(x,y){layers.push([x,y])},
    moveTo(){},lineTo(x,y){
      if(scene!=='light'&&scene!=='home')return;
      if(!Number.isFinite(x)||!Number.isFinite(y))throw Error('Invalid light projection');
      if(samples.length<24)samples.push(x,y,this.globalAlpha);
    },
    createImageData:pixels,
    putImageData({data,width},x,y){
      // At 390 × 844, the 512-wide strip belongs to the gas. The atlas
      // never exceeds 304 and lens readbacks are narrower than the screen.
      if(scene!=='home'||width!==512)return;
      if(!y)gas.length=0;
      let peak=0,total=0;
      for(let i=0;i<data.length;i+=4){
        peak=Math.max(peak,data[i],data[i+1],data[i+2]);
        total+=data[i]+data[i+1]+data[i+2];
      }
      gas.push({peak,total});
    },getImageData:(x,y,w,h)=>pixels(w,h),
    drawImage(c,x,y,w,h){if(c.width===c.height&&[96,24,12].includes(c.width))points.push([x+w/2,y+h/2,w,this.globalAlpha])}
  };
  const canvas=()=>({dataset:{},setAttribute(){},getContext(){ctx.canvas=this;return ctx}});
  const node=(x,y,width,height)=>({style:{setProperty(){}},getBoundingClientRect:()=>({left:x,top:y,right:x+width,bottom:y+height,width,height})});
  const search=node(22,92,w-44,46),button=node(w-70,h-74,50,50);
  const n=w<360?3:5,side=(w-44-(n-1)*6)/n;
  const cards=Array.from({length:5},(_,i)=>node(22+i%n*(side+6),164+Math.floor(i/n)*(side+6),side,side));
  const listen=(name,fn)=>{events[name]=fn};
  const doc={body:{prepend(){},classList:{contains:c=>classes.has(c)}},hidden:false,
    documentElement:{dataset:{},classList:{add(){},remove(){}}},
    querySelector:q=>q==='.clip-dialog[open]'?modal:q==='#calendar-button'?button:q.includes('collection-search')?(classes.has('collections-view')?search:null):{},
    querySelectorAll:()=>cards,createElement:canvas,addEventListener:listen,dispatchEvent:e=>events[e.type]()};
  const host={postMessage(){}};
  const env=vm.createContext({document:doc,window:{NewsCalendar:{isOpen:()=>calendarOpen}},parent:host,location:{search:'?scene='+scene,hash:'#collections'},
    innerWidth:w,innerHeight:h,devicePixelRatio:dpr,performance:{now:()=>now,timeOrigin},matchMedia:()=>media,
    addEventListener:listen,URLSearchParams,Event,MutationObserver:class{
      constructor(fn){this.fn=fn}
      observe(_,options){
        if(options.attributeFilter?.includes('open'))openChanged=this.fn;
        if(options.attributeFilter?.includes('aria-expanded'))calendarChanged=this.fn;
      }
    },setTimeout:wait,clearTimeout:clear,
    requestAnimationFrame:fn=>wait(fn,1000/120),cancelAnimationFrame:clear});
  if(scene!==null)vm.runInContext(scene==='home'||scene==='light'?production:optics,env);
  if(scene==='light')vm.runInContext(lighting,env);
  vm.runInContext(scene===null||scene==='home'?original:review,env);
  return {points,layers,samples,gas,projections,stats:()=>env.window.ScenePerformance.snapshot(),pending:()=>clock.size,
    project(t){
      samples.length=projections.length=layers.length=0;
      env.window.InspirationNebula.paint(ctx,t);
      return env.window.ScenePerformance.snapshot();
    },
    light:(action,opts={})=>events.message({source:host,data:{channel:'nebula-light',action,...opts}}),
    contours:()=>contours,
    density(value){env.devicePixelRatio=value;events.collectionsceneupdate()},
    select:(scene,skip=false)=>events.message({source:host,data:{channel:'inspiration-review',scene,skip}}),
    dialog(open){modal=open?{}:null;openChanged()},
    calendar(open){calendarOpen=open;calendarChanged()},
    route(name){classes.clear();classes.add(name);events.collectionsceneupdate()},
    hide(){doc.hidden=true;events.visibilitychange()},
    advance(ms){
      const end=now+ms;
      while(clock.size){
        const [key,next]=clock.entries().next().value;
        if(next.at>end)break;
        clock.delete(key);now=next.at;
        if(next.fn.name==='tick')points.length=layers.length=samples.length=projections.length=0;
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

test('Phone surfaces, lens maps and scratch stay in budget, moving pixels and readback at most half of v78',()=>{
  for(const scene of [2,'home'])for(const [w,h] of [[320,568],[360,740],[390,844],[430,932],[844,390]]){
    const d=flight(scene,w,h);
    const s=d.stats();
    const bytes=4*(s.backingPixels+s.lightPixels+(s.wallPixels||0)+(s.hazePixels||0))+s.stripBytes+s.mapBytes+6144*4;
    assert.ok(s.lightPixels>0);
    assert.ok(bytes<=4*Math.round(w*1.5)*Math.round(h*1.5),String([w,h,bytes]));
    if(scene==='home'){
      const old=flight('light',w,h).stats();
      assert.ok(s.hazePixels>0 && s.wallPixels>0);
      assert.ok(2*(s.backingPixels+s.hazePixels)<=old.backingPixels);
      assert.ok(2*s.stripBytes<=old.stripBytes);
      assert.ok(bytes<4*(old.backingPixels+old.lightPixels)+old.stripBytes+old.mapBytes+6144*4);
    }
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

test('Six full-resolution studies share the shipped camera, stars and lens geometry',()=>{
  const home=flight('home'),light=flight('light');
  const signatures=new Set();
  for(let mode=1;mode<=6;mode++){
    const count=light.contours();
    light.light('choose',{mode});
    signatures.add(light.contours()-count);
    light.advance(100);home.advance(100);
    const s=light.stats(),b=home.stats();
    assert.equal(s.light,mode);
    assert.ok(s.visibleLight>0 && light.contours()>count);
    assert.equal(s.builds,1);
    assert.equal(light.pending(),1);
    assert.deepEqual(light.points,home.points);
    assert.deepEqual(light.layers,home.layers);
    for(const key of ['lenses','vx','vy'])assert.equal(s[key],b[key]);
    for(const key of ['backingPixels','stripBytes','mapBytes','lightPixels'])assert.ok(b[key]>0&&b[key]<s[key]);
  }
  assert.equal(signatures.size,6);
});

test('Paused comparisons preserve the flight position, and a natural pass has a dark interval',()=>{
  const light=flight('light');
  light.advance(350);
  light.light('pause',{paused:true});
  const s=light.stats(),count=light.contours();
  light.light('compare',{compare:true});
  light.advance(1000);
  assert.equal(light.pending(),0);
  assert.equal(light.stats().visibleLight,0);
  assert.equal(light.contours(),count);
  light.light('compare',{compare:false});
  assert.equal(light.stats().travel,s.travel);
  assert.equal(light.stats().visibleLight,s.visibleLight);
  light.light('pause',{paused:false});
  light.light('choose',{mode:1,natural:true});
  light.advance(12000);
  assert.equal(light.stats().pass,1);
  assert.ok(light.stats().wait>0);
  assert.equal(light.stats().visibleLight,0);
  assert.equal(light.pending(),1);
  light.advance(1000*(light.stats().wait+6));
  assert.ok(light.stats().visibleLight>.95);
  light.hide();assert.equal(light.pending(),0);
});

test('The wall shares the flight camera and lights the dust without a vector outline',()=>{
  const home=flight('home'),preview=flight('light');
  assert.equal(home.stats().wallBuilds,0);
  assert.equal(home.stats().wallLight,0);
  assert.ok(home.gas.length>0&&home.gas.length<64);
  assert.equal(home.projections.length,0);
  for(const ms of [1650,1500]){
    home.advance(ms);preview.advance(ms);
    const s=home.stats(),ref=preview.stats();
    assert.equal(s.wallLight,ref.visibleLight);
    assert.equal(s.wallPass,ref.pass);
    assert.equal(s.wallBuilds,1);
    assert.equal(home.contours(),0);
    assert.equal(home.projections.length,1);
    const [a,b,c,d,x,y]=home.projections[0];
    const k=844*.62/(384*(1.36-ref.age*.12));
    assert.ok(Math.abs(Math.hypot(a,b)-k)<1e-6);
    assert.ok(Math.abs(x-s.vx-67*k)<1e-6&&Math.abs(y-s.vy+174*k)<1e-6);
    assert.ok(Math.abs(a-d)<1e-6&&Math.abs(b+c)<1e-6);
    assert.deepEqual(home.points,preview.points);
    assert.equal(home.pending(),1);
    assert.equal(s.builds,1);
    assert.ok(s.wallBytes>0 && s.wallBytes+4096+304*4*4<=24*1024);
  }
});

test('Each group visits five distinct fronts with a short gap and one shared wall surface',()=>{
  const home=flight('home');
  home.advance(1000);
  const start=home.stats();
  let current=start;
  const styles=new Set(),profiles=new Set();
  for(let i=0;i<15;i++){
    assert.equal(current.wallPass,i);
    assert.equal(current.wallBuilds,i+1);
    assert.equal(current.wallPixels,start.wallPixels);
    assert.equal(current.wallBytes,start.wallBytes);
    assert.equal(current.builds,1);
    const peak=home.project(current.wallPeak);
    assert.equal(peak.wallLight,1);
    assert.equal(home.projections.length,1);
    styles.add(peak.wallStyle);
    assert.equal(home.gas.length,64);
    const peakChannel=Math.max(...home.gas.map(strip=>strip.peak));
    assert.ok(peakChannel>60&&peakChannel<190);
    assert.ok(home.gas[0].peak<6&&home.gas.at(-1).peak<6);
    profiles.add(JSON.stringify(home.gas));
    if(i%5===4){
      assert.equal(styles.size,5);
      assert.equal(profiles.size,5);
      styles.clear();profiles.clear();
    }
    const before=home.contours();
    for(let j=0;j<8;j++){
      current=home.project(peak.wallPeak+7.61+.05*j);
      assert.equal(current.wallLight,0);
      assert.equal(home.projections.length,0);
      assert.ok(current.wallPeak-peak.wallPeak>=15.5&&current.wallPeak-peak.wallPeak<=21.5);
      assert.notEqual(current.wallStyle,peak.wallStyle);
      assert.equal(current.wallBuilds,i+1+Number(j===7));
    }
    assert.equal(home.contours()-before,0);
  }
  assert.equal(home.pending(),1);
  const openings=new Set();
  for(let slot=0;slot<5;slot++)openings.add(flight('home',390,844,3,slot*900000).stats().wallStyle);
  assert.equal(openings.size,5);
});

test('Changing display density without a viewport resize keeps the wall and a single timer',()=>{
  const home=flight('home');
  for(const [dpr,ratio] of [[1,.79],[3,1.12]]){
    home.density(dpr);home.advance(1000);
    const s=home.stats();
    assert.equal(s.pixelRatio,ratio*.62);
    assert.ok(s.nebula&&s.wallLight>0);
    assert.equal(home.pending(),1);
  }
});

test('Idle glass does not repaint the DOM, calendar pauses flight, shelf reuses the wall and reader releases it',()=>{
  const home=flight('home'),start=home.stats();
  home.advance(1000);
  assert.equal(home.stats().lightUpdates,start.lightUpdates);
  assert.ok(home.stats().draws-start.draws>=18);
  home.calendar(true);
  const paused=home.stats();
  home.advance(2500);
  assert.equal(home.pending(),0);
  assert.equal(home.stats().draws,paused.draws);
  home.calendar(false);home.calendar(false);
  assert.equal(home.pending(),1);
  home.route('deck-view');
  assert.equal(home.pending(),0);
  assert.equal(home.stats().hazePixels,0);
  home.route('collections-view');
  assert.equal(home.stats().builds,1);
  assert.equal(home.stats().wallBuilds,1);
  home.route('news-reading');
  const reader=home.stats();
  assert.equal(reader.pixelRatio,1.12);
  assert.equal(reader.targetFPS,18);
  assert.equal(reader.wallPixels+reader.lightPixels+reader.hazePixels+reader.stripBytes,0);
  home.route('collections-view');
  assert.equal(home.stats().backingPixels,start.backingPixels);
  assert.equal(home.pending(),1);
});
