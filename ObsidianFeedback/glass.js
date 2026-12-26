// Local comparison only. The lenses sample the app's own star canvas, never page text.
(() => {
  const root=document.documentElement;
  const options=new URLSearchParams(location.search);
  const variant=options.get('glass');
  root.dataset.glass=['original','clear','amber'].includes(variant)?variant:'smoke';
  const refract=variant==='clear' || variant==='amber';
  const warm=variant==='amber';
  const sky=document.querySelector('#night-sky');
  const calendar=document.querySelector('#calendar-button');
  const motion=matchMedia('(prefers-reduced-motion: reduce)');
  const opaque=matchMedia('(prefers-reduced-transparency: reduce), (prefers-contrast: more)');
  const source=document.createElement('canvas');
  const ctx=source.getContext('2d',{willReadFrequently:true});
  let timer;
  let lenses=[];
  const beam=options.has('light')?document.createElement('canvas'):null;
  if (beam) {
    beam.id='test-light';
    beam.setAttribute('aria-hidden','true');
    sky.after(beam);
  }
  function light() {
    // Optional, identical illumination target for visually comparing displacement.
    beam.width=innerWidth*2;
    beam.height=innerHeight*2;
    const g=beam.getContext('2d');
    g.scale(2,2);
    const gradient=g.createLinearGradient(0,85,innerWidth*.32,300);
    for(const [at,color] of [[0,'#99bbff00'],[.29,'#6e91c587'],[.36,'#b4d9faad'],[.37,'#6f94cc50'],
      [.53,'#b8b2ce30'],[.57,'#e9be8455'],[.58,'#ffdeb5a0'],[.62,'#dfac7777'],[1,'#f7c58800']]) gradient.addColorStop(at,color);
    g.fillStyle=gradient;g.fillRect(0,0,innerWidth,innerHeight);
  }
  function lens(el, startY=0) {
    let layer=el.querySelector('.glass-lens');
    if (!layer) {
      layer=makeLayer();
      el.prepend(layer);
    }
    const box=el.getBoundingClientRect();
    const width=Math.round(box.width*2),height=Math.round(box.height*2);
    layer.width=width;layer.height=height;
    if (!width || !height) return;
    const radius=Math.min(width/2,height/2,parseFloat(getComputedStyle(el).borderTopLeftRadius)*2);
    const out=layer.getContext('2d');
    const pixels=out.createImageData(width,height);
    const sample=new Int32Array(width*height);
    const shine=new Float32Array(width*height);
    // Rounded-rectangle distance and outward normal. Refraction is zero on the flat face.
    for (let y=0,i=0;y<height;y++) for (let x=0;x<width;x++,i++) {
      const dx=x+.5-width/2,dy=y+.5-height/2;
      const u=Math.abs(dx)-width/2+radius, v=Math.abs(dy)-height/2+radius;
      const d=Math.hypot(Math.max(0,u),Math.max(0,v));
      const depth=radius-d-Math.min(0,Math.max(u,v));
      const nx=Math.sign(dx)*(d?Math.max(u,0)/d:Number(u>v));
      const ny=Math.sign(dy)*(d?Math.max(v,0)/d:Number(v>=u));
      const t=Math.max(0,Math.min(1,depth/(warm?24:17)));
      const offset=(warm?22:29)*Math.pow(1-t,2.1);
      const sx=Math.round(box.left*2+x-nx*offset),sy=Math.round(box.top*2+y-ny*offset);
      sample[i]=4*(sx+(sy-startY)*source.width);
      const dot=nx*.56+ny*.83;
      const glint=Math.pow(Math.abs(dot),5)*(dot>0?.76:1);
      shine[i]=(glint*82+8)*Math.exp(-((depth-1.1)**2)/2.1)
        +(glint*25+2)*Math.exp(-((depth-7)**2)/18);
    }
    return buffer=>{
      const data=pixels.data;
      for (let i=0,j=0;i<sample.length;i++,j+=4) {
        const at=sample[i], s=shine[i];
        data[j]=buffer[at]+s;
        data[j+1]=buffer[at+1]+s*(warm?.87:1);
        data[j+2]=buffer[at+2]+s*(warm?.64:1.04);
        data[j+3]=255;
      }
      out.putImageData(pixels,0,0);
    };
  }
  function makeLayer(){
    const layer=document.createElement('canvas');
    layer.className='glass-lens';
    layer.setAttribute('aria-hidden','true');
    return layer;
  }
  function draw() {
    clearTimeout(timer);
    if (!lenses.length || document.hidden || opaque.matches || sky.hidden || !document.body.classList.contains('collections-view')) return;
    ctx.fillStyle='#030405';
    ctx.fillRect(0,0,source.width,source.height);
    ctx.drawImage(sky,0,0,source.width,innerHeight*2);
    if (beam) ctx.drawImage(beam,0,0);
    // Pack the bottom button into one extra strip, skipping the empty middle of the screen.
    const strip=source.height-104;
    const offset=strip-Math.round(calendar.getBoundingClientRect().top*2);
    ctx.save();
    ctx.beginPath();ctx.rect(0,strip,source.width,104);ctx.clip();
    ctx.fillStyle='#030405';ctx.fillRect(0,strip,source.width,104);
    ctx.drawImage(sky,0,offset,source.width,innerHeight*2);
    if (beam) ctx.drawImage(beam,0,offset);
    ctx.restore();
    const data=ctx.getImageData(0,0,source.width,source.height).data;
    for (const render of lenses) render(data);
    if (!motion.matches) timer=setTimeout(draw,80);
  }
  function sync() {
    clearTimeout(timer);
    lenses=[];
    const home=document.body.classList.contains('collections-view');
    if (beam && home) light();
    if (!home || !refract || opaque.matches) {
      calendar.querySelector('.glass-lens')?.remove();
      return;
    }
    const surfaces=[...document.querySelectorAll('.collection-search,.collection-card')];
    source.width=innerWidth*2;
    source.height=Math.min(innerHeight,Math.max(1,...surfaces.map(e=>e.getBoundingClientRect().bottom))+1)*2;
    source.height+=104;
    lenses=surfaces.map(el=>lens(el)).filter(Boolean);
    const cal=lens(calendar,Math.round(calendar.getBoundingClientRect().top*2)-source.height+104);
    if (cal) lenses.push(cal);
    draw();
  }
  for (const mq of [opaque,motion]) mq.addEventListener('change',sync);
  const observer=new MutationObserver(list=>{
    if (list.some(m=>m.target.id==='main'||m.target.id==='collection-results')) sync();
  });
  observer.observe(document.querySelector('#main'),{childList:true,subtree:true});
  addEventListener('resize',sync);
  document.addEventListener('visibilitychange',draw);
  document.addEventListener('collectionsceneupdate',sync);
  if (variant!=='original') {
    const target='.collection-search,.collection-card,#calendar-button,.glass';
    function reflect(e) {
      const surface=e.target.closest(target);
      if(!surface || motion.matches) return;
      const rect=surface.getBoundingClientRect();
      surface.style.setProperty('--px',(e.clientX-rect.left)+'px');
      surface.style.setProperty('--py',(e.clientY-rect.top)+'px');
    }
    document.addEventListener('pointermove',reflect,{passive:true});
    document.addEventListener('pointerdown',reflect,{passive:true});
    document.addEventListener('pointerout',e=>{
      const surface=e.target.closest(target);
      if(!surface || surface.contains(e.relatedTarget)) return;
      surface.style.removeProperty('--px');surface.style.removeProperty('--py');
    });
  }
  sync();
})();
