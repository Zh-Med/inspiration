// One sky, one moving area light. The glass samples a common screen-space field.
(()=>{
 const flat=document.createElement('canvas');
 let canvas=flat,gpu=null,renderer,ctx;
 canvas.id='night-sky';canvas.setAttribute('aria-hidden','true');document.body.prepend(canvas);
 const nebula=window.InspirationNebula;
 // Reading and the fallback share the same lazy Canvas 2D path.
 const textureContext=c=>c.getContext('2d',nebula?{willReadFrequently:true}:undefined);
 const motion=matchMedia('(prefers-reduced-motion: reduce)');
 let density=0,width=0,height=0,stars=[],panels=[],frame=0,timer=0,last=0,elapsed=0,skyDrawTime=0,lastLight=-Infinity,inactive=false;
 const stats={draws:0,lightUpdates:0,pixelRatio:1};
 let savedPixels=0;
 function sprite(rgb,halo,small=false){
  const c=document.createElement('canvas'),side=small?(halo?24:12):96;
  c.width=c.height=side;const g=textureContext(c);
  g.setTransform(side/96,0,0,side/96,0,0);
  if(halo){const glow=g.createRadialGradient(48,48,0,48,48,36);glow.addColorStop(0,`rgba(${rgb},.19)`);glow.addColorStop(.3,`rgba(${rgb},.065)`);glow.addColorStop(1,`rgba(${rgb},0)`);g.fillStyle=glow;g.fillRect(12,12,72,72)}
  // Give faint points enough coverage to survive subpixel filtering.
  g.fillStyle=`rgb(${rgb})`;g.beginPath();g.arc(48,48,small&&!halo?11:8,0,Math.PI*2);g.fill();return c;
 }
 const palette=['244,229,199','204,222,245','237,240,242'];
 let sprites=[],compact;
 let spillTexture;
 function prepareSprites(home){
  sprites=palette.map(rgb=>[sprite(rgb,false,home),sprite(rgb,true,home)]);
  spillTexture=document.createElement('canvas');spillTexture.width=spillTexture.height=128;
  const spillContext=textureContext(spillTexture),spill=spillContext.createRadialGradient(64,64,0,64,64,64);
  spill.addColorStop(0,'rgba(180,175,154,.035)');spill.addColorStop(1,'rgba(180,175,154,0)');spillContext.fillStyle=spill;spillContext.fillRect(0,0,128,128);
 }
 let seed=7241;const random=()=>{seed=(seed*16807)%2147483647;return (seed-1)/2147483646};
 function measure(){
  panels=[...document.querySelectorAll('body > .app .collection-card')].map(el=>({el,rect:el.getBoundingClientRect()})).filter(p=>p.rect.width>0);
  nebula?.measure(width,height,panels,stats.pixelRatio,savedPixels,gpu,stars.length);
 }
 const overview=()=>document.body.classList.contains('collections-view');
 const masthead=document.querySelector('.masthead');
 const topInset=()=>getComputedStyle(masthead).paddingTop;
 let measuredInset;
 // Only the opt-in :sky check needs these layout reads. Edit the text node
 // in place so the child-list observer never restarts the renderer.
 function updateSkyMetrics(){
  const text=document.querySelector('#sky-metrics')?.firstChild;
  if(!text)return;
  const sky=canvas.getBoundingClientRect();
  const inset=topInset();
  const visible=Math.round(window.visualViewport?.height??innerHeight);
  const value=`Screen ${screen.width} × ${screen.height} · Page ${innerWidth} × ${innerHeight}\nVisible ${visible} px · Top inset ${inset}\nSky ${Math.round(sky.height)} px · Starts at ${Math.round(sky.top)} px`;
  if(text.data!==value)text.data=value;
 }
 // Two iPhone launches can report the same short innerHeight. Only a positive
 // matching inset means the sky starts behind the clock and needs more rows.
 function syncStatusBar(){
  if(!window.navigator?.standalone)return innerHeight;
  measuredInset=overview()?topInset():null;
  const gap=screen.height-innerHeight,inset=parseFloat(measuredInset);
  const short=overview()&&innerHeight>innerWidth&&Math.abs(screen.width-innerWidth)<=1&&
    gap>=20&&gap<=80;
  const extend=short&&Math.abs(gap-inset)<=1;
  const style=document.body.style;
  const target=extend?screen.height+'px':'';
  if(style.getPropertyValue('--home-sky-height')!==target)style.setProperty('--home-sky-height',target);
  const below=short&&inset===0&&Math.abs(canvas.getBoundingClientRect().height-innerHeight)<=1;
  document.documentElement.classList.toggle('sky-below-bar',below);
  const theme=document.querySelector('meta[name="theme-color"]');
  const color=overview()?'#141b25':'#050505';
  if(theme&&theme.content!==color)theme.content=color;
  return extend?screen.height:innerHeight;
 }
 function fitCanvas(){
  const tight=height<540||width<360;
  const ratio=nebula
    ? Math.min(density*(tight ? .65:.79),tight ? .95:1.12,Math.sqrt(1_000_000/Math.max(1,width*height)))
    : Math.min(density,1.5,Math.sqrt(1_500_000/Math.max(1,width*height)));
  // Keep the existing backing resolution. Never retain both backing stores.
  const home=!!nebula&&overview();
  if(home&&renderer===undefined){
   // A PWA update can briefly serve the previous nebula.js from cache.
   renderer=nebula.prepare&&window.InspirationSkyGPU?.()||null;
   renderer?.canvas.addEventListener('webglcontextlost',()=>{
    renderer=null;
    if(gpu)sync();
   });
  }
  gpu=home?renderer:null;
  const next=gpu?.canvas||flat;
  if(next!==canvas){
   next.id='night-sky';next.setAttribute('aria-hidden','true');next.hidden=canvas.hidden;
   canvas.replaceWith(next);canvas.width=canvas.height=1;canvas=next;
   sprites=[];spillTexture=null;
  }
  if(!gpu){
   ctx??=flat.getContext('2d',nebula?{alpha:false,willReadFrequently:true}:undefined);
   if(compact!==home||!sprites.length)prepareSprites(home);
  }
  compact=home;
  const dpr=home?ratio*.62:ratio;
  savedPixels=Math.round(width*ratio)*Math.round(height*ratio)-Math.round(width*dpr)*Math.round(height*dpr);
  if(dpr===stats.pixelRatio&&canvas.width===Math.round(width*dpr)&&canvas.height===Math.round(height*dpr))return;
  stats.pixelRatio=dpr;
  canvas.width=Math.round(width*dpr);canvas.height=Math.round(height*dpr);
  if(!gpu)ctx.setTransform(dpr,0,0,dpr,0,0);
 }
 function resize(skyHeight){
  density=devicePixelRatio||1;width=innerWidth;height=skyHeight;
  seed=7241;
  const focal=Math.max(width,height)*.62;
  stars=Array.from({length:Math.min(650,Math.round(width*height/1100))},()=>{
   const z=1.1+Math.sqrt(random())*8;
   return {x:(random()*width-width*.5)*z/focal,y:(random()*height-height*.45)*z/focal,z,initialZ:z,size:.28+Math.pow(random(),5)*1.35,alpha:.32+random()*.64,tint:random()};
  });
  skyDrawTime=elapsed;
 }
 function draw(forceLight=false){
  if(document.hidden)return;
  // Continuous orbital movement of a broad light in front of the display plane.
  const t=elapsed/1000,lampX=width*(.48+.44*Math.sin(t*.30)),lampY=height*.17+height*.15*Math.sin(t*.23+.6);
  if(!canvas.hidden){
  if(nebula)nebula.paint(ctx,t);
  else ctx.clearRect(0,0,width,height);
  stats.draws++;
  if(gpu)gpu.lamp(lampX,lampY,width);
  else ctx.drawImage(spillTexture,lampX-width*.8,lampY-width*.8,width*1.6,width*1.6);
  // Project a 3D stellar field through a slowly advancing, laterally moving camera.
  // Depth changes angular velocity and apparent size; no flat wrapping or blinking.
  const dt=motion.matches?0:Math.max(0,Math.min(.1,(elapsed-skyDrawTime)/1000));skyDrawTime=elapsed;
  const focal=Math.max(width,height)*.62;
  // Filter subpixel stars as they cross backing pixels.
  if(compact&&!gpu)ctx.imageSmoothingQuality='medium';
  for(const star of stars){
   star.z-=dt*.12;star.x+=dt*.018;star.y+=dt*.004;
   let x=width*.5+star.x*focal/star.z,y=height*.45+star.y*focal/star.z;
   if(star.z<.65||x< -24||x>width+24||y< -24||y>height+24){
    star.z=8+random()*2;star.initialZ=star.z;
    // New distant stars enter softly, instead of jumping to the opposite edge.
    star.x=(random()*width-width*.5)*star.z/focal;
    star.y=(random()*height-height*.45)*star.z/focal;star.birth=elapsed;
    x=width*.5+star.x*focal/star.z;y=height*.45+star.y*focal/star.z;
   }
   const fade=star.birth===undefined?1:Math.min(1,(elapsed-star.birth)/1800);
   const scale=Math.sqrt(star.initialZ/star.z);
   const radius=Math.min(2.3,star.size*scale);
   const alpha=Math.min(.98,star.alpha*(gpu?Math.sqrt(scale):Math.pow(star.initialZ/star.z,.25)))*fade;
   const tint=star.tint>.82?0:star.tint<.25?1:2;
   if(gpu){gpu.star(x,y,radius,alpha,tint);continue}
   const pair=sprites[tint];
   ctx.globalAlpha=alpha;ctx.drawImage(pair[radius>.8?1:0],x-radius*6,y-radius*6,radius*12,radius*12);

  }
  if(!gpu){if(compact)ctx.imageSmoothingQuality='low';ctx.globalAlpha=1}
  nebula?.finish(ctx);
  }
  skyDrawTime=elapsed;
  // The sky, refracted light and touch highlight already move. Reposition
  // the faint CSS glint only on layout changes, not on every other frame.
  if(!forceLight&&(nebula||elapsed-lastLight<1000/12))return;lastLight=elapsed;stats.lightUpdates++;
  for(const {el,rect:r} of panels){
   const dx=lampX-(r.left+r.width/2),dy=lampY-(r.top+r.height/2);
   el.style.setProperty('--reflection-x',`${(r.width*.5+dx*.36).toFixed(2)}px`);
   el.style.setProperty('--reflection-y',`${(r.height*.5+dy*.36).toFixed(2)}px`);
  }
 }
 const skyVisible=()=>document.body.classList.contains('news-reading')||document.body.classList.contains('collections-view')||document.body.classList.contains('collection-transition-active');
 const transitioning=()=>document.body.classList.contains('collection-transition-active');
 const calendarOpen=()=>overview()&&window.NewsCalendar?.isOpen();
 const active=()=>!document.hidden&&!inactive&&skyVisible()&&!motion.matches&&!transitioning()&&!calendarOpen();
 const targetFPS=()=>document.body.classList.contains('news-reading')?18:gpu?30:24;
 const interval=()=>1000/targetFPS();
 function cancel(){cancelAnimationFrame(frame);clearTimeout(timer);frame=0;timer=0}
 function schedule(){
  if(gpu){frame=requestAnimationFrame(tick);return}
  // Drawing time belongs to this interval. Don't add it to the next wait.
  const cost=compact?Math.max(0,performance.now()-last):0;
  timer=setTimeout(()=>{timer=0;frame=requestAnimationFrame(tick)},Math.max(0,interval()-cost));
 }
 function tick(now){
  frame=0;if(!active()){last=0;canvas.dataset.running='false';return}
  if(gpu){
   // Align 30 fps with every second 60 Hz (or fourth 120 Hz) refresh.
   // Anchor to an actual refresh. Never follow a late frame with a burst.
   if(now-last<1000/30-3){
    nebula.prepare((elapsed+Math.max(0,now-last))/1000);
    schedule();return;
   }
  }
  if(last||gpu)elapsed+=Math.max(0,Math.min(now-last,100));
  last=now;draw();
  if(canvas.dataset.running!=='true')canvas.dataset.running='true';
  schedule();
 }
 function sync(){
  cancel();last=0;
  canvas.hidden=!skyVisible();canvas.dataset.running='false';
  const skyHeight=syncStatusBar();
  if(density!==(devicePixelRatio||1)||width!==innerWidth||height!==skyHeight)resize(skyHeight);
  if(overview())updateSkyMetrics();
  if(document.hidden||inactive||calendarOpen())return;
  // Keep the current sky intact behind the opening shelf animation.
  if(transitioning()&&!overview()&&!canvas.hidden&&stats.draws)return;
  if(!canvas.hidden)fitCanvas();
  measure();
  if(!canvas.hidden)draw(true);
  if(active()){last=performance.now();schedule()}
 }
 new MutationObserver(sync).observe(document.body,{attributes:true,attributeFilter:['class']});
 new MutationObserver(sync).observe(document.querySelector('#main'),{childList:true,subtree:true});
 document.addEventListener('collectionsceneupdate',sync);
 const calendar=document.querySelector('#calendar-button');
 if(calendar)new MutationObserver(sync).observe(calendar,{attributes:true,attributeFilter:['aria-expanded']});
 // A keyboard or a late safe-area update can change only the visible area.
 // Keep star positions and the existing animation clock when dimensions match.
 addEventListener('resize',sync);addEventListener('scroll',measure,{passive:true});
 addEventListener('pageshow',event=>{if(event.persisted)sync()});
 window.visualViewport?.addEventListener('resize',updateSkyMetrics);
 if(window.navigator?.standalone&&typeof ResizeObserver!=='undefined'){
  // The glass is painted into the sky. If the safe area arrives after resize,
  // align it with the shifted search field and cards, even in reduced motion.
  const layout=new ResizeObserver(()=>{
   if(!overview())return;
   const previousInset=measuredInset;
   const skyHeight=syncStatusBar();
   if(measuredInset!==previousInset||skyHeight!==height||width!==innerWidth)sync();
   else updateSkyMetrics();
  });
  layout.observe(masthead,{box:'border-box'});
  layout.observe(document.body,{box:'border-box'});
 }
 addEventListener('blur',()=>{inactive=true;document.documentElement.classList.add('window-inactive');sync()});
 addEventListener('focus',()=>{inactive=false;document.documentElement.classList.remove('window-inactive');sync()});
 document.addEventListener('visibilitychange',sync);motion.addEventListener('change',sync);
 window.ScenePerformance={snapshot:()=>({...stats,...nebula?.stats(),...gpu?.stats(),renderer:gpu?'webgl2':'2d',backingPixels:canvas.width*canvas.height,stars:stars.length,running:active(),targetFPS:targetFPS()})};
 // A window can move between displays without changing its CSS dimensions.
 function trackDisplay(){
  const display=matchMedia('(resolution: '+(devicePixelRatio||1)+'dppx)');
  display.addEventListener('change',()=>{sync();trackDisplay()},{once:true});
 }
 if(nebula)trackDisplay();
 sync();
})();
