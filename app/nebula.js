// The homepage shares the star camera and the animation clock in scene.js.
// No extra canvases in the DOM, network requests, or per-control blur layers.
(() => {
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  const solid=matchMedia('(prefers-reduced-transparency: reduce), (prefers-contrast: more)');
  const {sin,cos,abs,min,max,floor,sqrt,exp}=Math;
  const gauss=x=>exp(-x*x);
  const fade=x=>x<=0?0:x>=1?1:x*x*(3-2*x);
  const atlas=document.createElement('canvas');
  atlas.width=atlas.height=0;
  const brush=atlas.getContext('2d');
  let width=0,height=0,size=0,panes=[],ready=false,builds=0;
  if(!brush)return;
  let focal=0,vx=0,vy=0,travel=0,visible=0;
  // Irregular spacing along the original camera's flight path, without a loop.
  const random=(id,n)=>{
    const v=sin(78.233*id+37.713*n)*43758.5453;
    return v-floor(v);
  };
  const distance=id=>id*1.86+.82*(random(id,17)-random(0,17));
  // An atlas of field samples. The camera flies through their 3D distribution.
  // This seed is deliberately independent of the original star field.
  const field=new Uint8Array(4096);
  let seed=52071;
  for(let i=0;i<field.length;i++){
    seed=seed*16807%2147483647;
    field[i]=seed&255;
  }
  function noise(x,y){
    const ix=floor(x),iy=floor(y),sx=fade(x-ix),sy=fade(y-iy);
    const a=(iy&63)*64,b=((iy+1)&63)*64,i=ix&63,j=(ix+1)&63;
    return ((field[a+i]*(1-sx)+field[a+j]*sx)*(1-sy)+
      (field[b+i]*(1-sx)+field[b+j]*sx)*sy)/255;
  }
  function dust(x,y){
    let v=0,amp=.53;
    for(let k=0;k<6;k++){
      v+=amp*noise(x,y);
      const xx=x*1.67-y*1.26+10;
      y=y*1.67+x*1.26+4;x=xx;amp*=.51;
    }
    return v;
  }
  let red=0,green=0,blue=0;
  function sample(x,y,style){
    let a,b,c;
    const u=x-.54*y, v=y+.54*x;
    if(style){
      const flow=dust(5*x+29*style,6*y+style)-.5;
      const n=dust(11*x+flow*3,11*y-2.4*flow+19*style);
      const r=sqrt(x*x+y*y);
      const filaments=.25+.75*gauss((n-.53)/.15);
      if(style===1){ // an open shell with a transparent core
        const ring=r-.24-.17*flow-.053*n;
        a=gauss(ring/.072)*(28+44*filaments)*gauss((x-.12)/.33);
        b=gauss((ring-.067)/.046)*35*n;
        red=.62*a+b;green=.84*a+.75*b;blue=a+.6*b;
      }else if(style===2){ // rust-coloured branched dust lanes
        const lane=abs(y+.25*x+.25*flow)-.32*(x+.26);
        a=gauss(lane/.077)*filaments*(32+62*n);
        b=gauss((lane+.093)/.133)*n*42;
        red=a+.39*b;green=.65*a+.52*b;blue=.52*a+b;
      }else if(style===3){ // violet knots
        a=gauss((r+.17*flow)/.224)*(15+72*filaments);
        b=gauss((v-.27*flow)/.045)*34*(1-n);
        red=.78*a+.37*b;green=.66*a+.85*b;blue=a+b;
      }else{ // cold windswept wisps
        const filament=y+.11*sin(9*x)+.23*flow;
        a=(61*gauss(filament/.043)+26*gauss((filament+.08)/.10))*filaments;
        red=.41*a;green=.82*a;blue=a;
      }
      return;
    }
    const drift=dust(5*u+11,4*v+7)-.5;
    const warp=dust(6*u+1.8*drift,5*v+3*drift+11)-.5;
    const d=v+.31*drift+.15*warp+.038*sin(12*u);
    const n=dust(13*u+4*drift,19*d+2*warp);
    const f=gauss((d+.01)/.148)*gauss((u-.045)/.44);
    const ridge=gauss((n-.52)/.088)+.45*gauss((n-.65)/.035);
    a=f*(6+36*ridge)*fade((n-.28)*4);
    b=42*gauss((d-.069)/.073)*gauss((u+.16)/.26)*fade((.73-n)*4);
    c=17*f*gauss((d+.04)/.029)*(1-n);
    red=.58*a+b+.79*c;green=.74*a+.69*b+.87*c;blue=a+.58*b+c;
  }

  // The upper half holds a detailed dust lane. Four smaller clouds share
  // the lower half. A single eight-row scratch buffer bounds peak memory.
  function bake(){
    const stripe=brush.createImageData(size,8),data=stripe.data;
    const slice=size*.75;
    for(let row=0;row<atlas.height;row+=8){
      for(let j=0;j<8;j++){
        const near=row+j<slice;
        const rowSize=near?slice:slice/2;
        const colSize=near?size:size/2;
        const y=(row+j+.5)%rowSize/rowSize-.5;
        const vertical=fade((.5-abs(y))/.17);
        for(let i=0;i<size;i++){
          const x=(i+.5)%colSize/colSize-.5;
          const f=vertical*fade((.5-abs(x))/.13);
          sample(x,y,near?0:1+floor(i/colSize)+2*floor((row+j-slice)/rowSize));
          const k=4*(j*size+i);
          const peak=max(.001,red,green,blue);
          data[k]=red*167/peak;data[k+1]=green*167/peak;data[k+2]=blue*167/peak;
          data[k+3]=peak*f*255/167;
        }
      }
      brush.putImageData(stripe,0,row);
    }
    builds++;
  }
  function measure(w,h,cards,dpr){
    const input=document.querySelector('body.collections-view > .app .collection-search');
    if(!input||solid.matches){
      if(ready){ready=false;panes=[];lenses=[];lensKey='';atlas.width=atlas.height=size=0}
      return;
    }
    ready=true;width=w;height=h;
    // With star.x += .018 dt, star.y += .004 dt and star.z -= .12 dt,
    // these are the exact vanishing point and focal length of app/scene.js.
    focal=max(w,h)*.62;
    vx=w*.5-focal*.018/.12;
    vy=h*.45-focal*.004/.12;
    const rects=[input.getBoundingClientRect(),...cards.map(c=>c.rect)];
    panes=rects.map((p,i)=>({left:p.left,right:p.right,top:p.top,bottom:p.bottom,
      r:min(p.height/2,p.width/2,i?max(16,min(w*.049,22)):99)}));
    prepareLenses(dpr);
    // Even the temporary stripe and the noise table fit inside the old pixel budget.
    const used=lenses.reduce((n,l)=>n+4*l.w*l.h+l.map.byteLength+l.shine.byteLength+l.samples.byteLength,0);
    const free=min(1500000,w*h*min(devicePixelRatio||1,1.5)**2)-
      Math.round(w*dpr)*Math.round(h*dpr)-Math.ceil(used/4)-6144;
    const n=16*floor(min(304,sqrt(max(0,free*.93)/1.5))/16);
    if(size===n)return;
    size=n;atlas.width=size;atlas.height=size*1.5;
    if(size)bake();
  }

  // Every point is fixed relative to the flight axis. Only camera Z changes.
  // Perspective provides the screen motion, including the outward acceleration.
  function atmosphere(z){
    return fade((z-.25)/.59)*fade((4.25-z)/2.32);
  }
  function patch(ctx,tile,x,y,z,r,angle,opacity,stretch=1){
    const alpha=opacity*atmosphere(z);
    if(alpha<.006)return;
    const k=focal/z,w=r*k,h=w*stretch;
    const px=vx+x*k,py=vy+y*k;
    const extent=.58*max(w,h);
    if(px+extent<0||py+extent<0||px-extent>width||py-extent>height)return;
    const sw=tile?size/2:size,sh=sw*.75;
    const sx=tile?(tile-1)%2*sw:0,sy=tile?(2+floor((tile-1)/2))*sh:0;
    ctx.save();ctx.translate(px,py);ctx.rotate(angle);ctx.globalAlpha=alpha;
    ctx.drawImage(atlas,sx,sy,sw,sh,-w/2,-h/2,w,h);
    ctx.restore();visible++;
  }

  // These knots have independent world-space positions and radii. Some pass
  // to the left of the observer while others remain behind the vanishing point.
  function nebula(ctx,id,z,x,y,roll){
    const shape=(id%5+5)%5;
    const ca=cos(roll),sa=sin(roll);
    const extent=.87+.29*random(id,7);
    for(let j=5;j>=-4;j--){
      const u=j*.157;
      const bend=shape===0?-.44*u:shape===1 ? .28*sin(5*u):
        shape===2 ? .42*abs(u):shape===3 ? .2*cos(6*u):-.24*sin(4*u);
      const across=u+.12*(random(id,j+60)-.5);
      const up=bend+.2*(random(id,j+90)-.5);
      const depth=z+u*.91+.22*(random(id,j+34)-.5);
      const a=x+extent*(ca*across-sa*up),b=y+extent*(sa*across+ca*up);
      const tile=(j===0||j===2)?shape:1+floor(random(id,j+23)*4);
      const radius=j===0?1.59:.44+.62*random(id,j+104);
      const alpha=j===0 ? .9:(.22+.36*random(id,j+72))*(1-abs(u)*.49);
      patch(ctx,tile,a,b,depth,radius,roll+(j===0?0:random(id,j+42)*1.9-.95),alpha,.71+.29*random(id,j+15));
    }
  }

  function paint(ctx,t){
    visible=0;
    if(!ready||!size)return;
    travel=t*.12;
    const mid=Math.round(travel/1.86);
    for(let id=mid+2;id>=mid-2;id--){
      const z=1.52+(distance(id)-travel);
      if(z<-.65||z>5.6)continue;
      const side=id%2?-.11:.26;
      const x=id===0 ? .22:side+.33*(random(id,3)-.35);
      const y=id===0?-.354:(id%3===1 ? .32:-.39)+.25*(random(id,9)-.5);
      const roll=id===0?-.077:(random(id,5)-.5)*2.85;
      nebula(ctx,id,z,x,y,roll);
    }
  }
  solid.addEventListener('change',()=>document.dispatchEvent(new Event('collectionsceneupdate')));

  // Reuse B's rounded-rectangle normal, depth curve, specular lobes and
  // transmission. Only the curved edge needs an address and a glint value.
  // A single packed read per group replaces the old full-size test canvas.
  let lenses=[],lensKey='';
  function prepareLenses(dpr){
    const calendar=document.querySelector('#calendar-button').getBoundingClientRect();
    const groups=[panes];
    if(calendar.width)groups.push([{left:calendar.left,right:calendar.right,top:calendar.top,bottom:calendar.bottom,r:calendar.width/2}]);
    const token=JSON.stringify([dpr,width,height,groups]);
    if(lensKey===token)return;
    lensKey=token;
    lenses=groups.map((group,index)=>{
      const x0=max(0,floor(min(...group.map(p=>p.left))*dpr));
      const y0=max(0,floor(min(...group.map(p=>p.top))*dpr));
      const w=min(Math.round(width*dpr),Math.ceil(max(...group.map(p=>p.right))*dpr))-x0;
      const h=min(Math.round(height*dpr),Math.ceil(max(...group.map(p=>p.bottom))*dpr))-y0;
      if(w<1||h<1)return null;
      const perim=group.reduce((a,p)=>a+2*(p.right-p.left+p.bottom-p.top),0);
      const limit=min(w*h,Math.ceil(perim*dpr*(8.5*dpr+1)));
      const map=new Uint32Array(limit),shine=new Uint8Array(limit);
      let count=0;
      for(const p of group){
        const rx=(p.right-p.left)/2,ry=(p.bottom-p.top)/2,r=p.r;
        for(let y=max(y0,floor(p.top*dpr));y<min(y0+h,p.bottom*dpr);y++){
          for(let x=max(x0,floor(p.left*dpr));x<min(x0+w,p.right*dpr);x++){
            const dx=(x+.5)/dpr-p.left-rx,dy=(y+.5)/dpr-p.top-ry;
            const u=abs(dx)-rx+r,v=abs(dy)-ry+r;
            const d=sqrt(max(u,0)**2+max(v,0)**2);
            const depth=r-d-min(0,max(u,v));
            if(depth<0||depth>8.5)continue;
            const nx=Math.sign(dx)*(d?max(u,0)/d:Number(u>v));
            const ny=Math.sign(dy)*(d?max(v,0)/d:Number(v>=u));
            const offset=14.5*(1-depth/8.5)**2.1;
            const sx=Math.round(-nx*offset*dpr),sy=Math.round(-ny*offset*dpr);
            if(x+sx<x0||y+sy<y0||x+sx>=x0+w||y+sy>=y0+h)continue;
            const dot=nx*.56+ny*.83;
            const glint=Math.pow(abs(dot),5)*(dot>0 ? .76:1);
            const s=(glint*82+8)*exp(-((2*depth-1.1)**2)/2.1)+(glint*25+2)*exp(-((2*depth-7)**2)/18);
            // 20 bits for the strip address, two signed 6-bit offsets.
            map[count]=(x-x0+(y-y0)*w)|((sx+32)<<20)|((sy+32)<<26);
            shine[count++]=Math.round(s);
          }
        }
      }
      return {x0,y0,w,h,map,shine,count,samples:new Uint8ClampedArray(3*count),opacity:index ? .37:.79};
    }).filter(Boolean);
  }
  function finish(ctx){
    if(!ready)return;
    for(const {x0,y0,w,h,map,shine,count,samples,opacity} of lenses){
      const area=ctx.getImageData(x0,y0,w,h);
      const data=area.data;
      for(let i=0;i<count;i++){
        const code=map[i],at=4*(code&1048575);
        const from=at+4*(((code>>>20)&63)-32+((code>>>26)-32)*w);
        const s=shine[i];
        samples[3*i]=data[from]+s;
        samples[3*i+1]=data[from+1]+s;
        samples[3*i+2]=data[from+2]+s*1.04;
      }
      // Sample every ray before writing any pixels, including the inner rim.
      for(let i=0;i<count;i++){
        const at=4*(map[i]&1048575);
        data[at]+=opacity*(samples[3*i]-data[at]);
        data[at+1]+=opacity*(samples[3*i+1]-data[at+1]);
        data[at+2]+=opacity*(samples[3*i+2]-data[at+2]);
      }
      ctx.putImageData(area,x0,y0);
    }
  }
  // The original B highlight follows the touch without an animation loop.
  const target='.collection-search,.collection-card,.collections-view #calendar-button';
  function reflect(e){
    const surface=e.target.closest(target);
    if(!surface||reduced.matches)return;
    const rect=surface.getBoundingClientRect();
    surface.style.setProperty('--px',(e.clientX-rect.left)+'px');
    surface.style.setProperty('--py',(e.clientY-rect.top)+'px');
  }
  for(const event of ['pointermove','pointerdown'])document.addEventListener(event,reflect,{passive:true});
  document.addEventListener('pointerout',e=>{
    const surface=e.target.closest(target);
    if(!surface||surface.contains(e.relatedTarget))return;
    surface.style.removeProperty('--px');surface.style.removeProperty('--py');
  });
  window.InspirationNebula={measure,paint,finish,
    stats:()=>({nebula:ready&&size>0,builds,travel,visible,vx,vy,lenses:panes.length,lightPixels:atlas.width*atlas.height,
      stripBytes:lenses.reduce((n,l)=>n+l.w*l.h*4,0),mapBytes:lenses.reduce((n,l)=>n+l.map.byteLength+l.shine.byteLength+l.samples.byteLength,0)})};
})();
