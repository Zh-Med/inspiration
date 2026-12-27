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
  const brush=atlas.getContext('2d',{willReadFrequently:true});
  const wall=document.createElement('canvas');
  wall.width=wall.height=0;
  const pigment=wall.getContext('2d',{willReadFrequently:true});
  const haze=document.createElement('canvas');
  haze.width=haze.height=0;
  const mist=haze.getContext('2d',{alpha:false,willReadFrequently:true});
  let wallWidth=0,wallBuilds=0,gpu=null,knots=null;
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
  // the lower half. A single four-row scratch buffer bounds peak memory.
  let atlasRow=0,stripe=null,cloudStart=-1,cloudGain=1;
  function bake(until=Infinity){
    stripe??=brush.createImageData(size,4);
    const data=stripe.data;
    const slice=size*.75;
    const stop=until===Infinity?size*1.5:min(size*1.5,atlasRow+32);
    while(atlasRow<stop){
      const row=atlasRow;
      for(let j=0;j<4;j++){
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
          if(gpu){
            data[k]=red*f;data[k+1]=green*f;data[k+2]=blue*f;
            continue;
          }
          const peak=max(.001,red,green,blue);
          data[k]=red*167/peak;data[k+1]=green*167/peak;data[k+2]=blue*167/peak;
          data[k+3]=peak*f*255/167;
        }
      }
      if(gpu)gpu.upload(false,row,data);
      else brush.putImageData(stripe,0,row);
      atlasRow+=4;
      if(until!==Infinity&&performance.now()>=until)break;
    }
    if(atlasRow===size*1.5){stripe=null;builds++}
  }
  function release(){
    if(gpu)gpu.release();
    if(atlas.width)atlas.width=atlas.height=0;
    if(wall.width)wall.width=wall.height=0;
    size=wallWidth=row=atlasRow=0;strip=stripe=knots=null;builtPass=-1;cloudStart=-1;cloudGain=1;
  }
  function measure(w,h,cards,dpr,savedPixels=0,renderer=null,starCount=0){
    width=w;height=h;
    if(renderer!==gpu){release();gpu=renderer;lensKey='';lenses=[]}
    const input=document.querySelector('body.collections-view > .app .collection-search');
    if(!input||solid.matches){
      // Reuse the dust samples when returning from a shelf. Release the
      // atlas while reading, where the full-size star canvas is in use.
      ready=false;panes=[];lenses=[];lensKey='';
      if(haze.width)haze.width=haze.height=0;
      if(solid.matches||document.body.classList.contains('news-reading'))release();
      if(gpu&&document.body.classList.contains('collections-view'))gpu.configure(dpr,0,0,[],starCount);
      return;
    }
    ready=true;
    // With star.x += .018 dt, star.y += .004 dt and star.z -= .12 dt,
    // these are the exact vanishing point and focal length of app/scene.js.
    focal=max(w,h)*.62;
    vx=w*.5-focal*.018/.12;
    vy=h*.45-focal*.004/.12;
    const rects=[input.getBoundingClientRect(),...cards.map(c=>c.rect)];
    panes=rects.map((p,i)=>({left:p.left,right:p.right,top:p.top,bottom:p.bottom,
      r:min(p.height/2,p.width/2,i?max(16,min(w*.049,22)):99)}));
    if(gpu){
      const calendar=document.querySelector('#calendar-button').getBoundingClientRect();
      const glass=calendar.width?[...panes,{left:calendar.left,top:calendar.top,right:calendar.right,
        bottom:calendar.bottom,r:calendar.width/2,calendar:true}]:panes;
      const ww=16*floor(min(512,sqrt(max(0,savedPixels-Math.round(w*dpr*.5)*Math.round(h*dpr*.5))*1.6))/16);
      if(wallWidth!==ww){wallWidth=ww;strip=null;row=0}
      size=208;knots??=[];
      gpu.configure(dpr,size,wallWidth,glass,starCount);
      return;
    }
    prepareLenses(dpr);
    // Even the temporary stripe and the noise table fit inside the old pixel budget.
    const used=lenses.reduce((n,l)=>n+4*l.w*l.h+l.map.byteLength+l.shine.byteLength+l.samples.byteLength,0);
    const free=min(1500000,w*h*min(devicePixelRatio||1,1.5)**2)-
      Math.round(w*dpr)*Math.round(h*dpr)-Math.ceil(used/4)-6144;
    // The soft, overlapping dust doesn't need the resolution of the stars
    // or wall. Both offscreen surfaces come out of the saved pixel budget.
    if(mist&&savedPixels){
      const mw=Math.round(w*dpr*.5),mh=Math.round(h*dpr*.5);
      if(haze.width!==mw||haze.height!==mh){haze.width=mw;haze.height=mh}
      mist.setTransform(mw/w,0,0,mh/h,0,0);
    }
    const diffuse=haze.width*haze.height;
    const spare=max(0,min(savedPixels,free*.93)-diffuse);
    wallWidth=pigment?16*floor(min(512,sqrt(spare*1.6))/16):0;
    if(wall.width&&wall.width!==wallWidth){wall.width=wall.height=0;strip=null}
    const n=16*floor(min(savedPixels?208:304,sqrt(max(0,free*.93-diffuse-wallWidth**2/2)/1.5))/16);
    if(size===n)return;
    atlasRow=0;size=n;atlas.width=size;atlas.height=size*1.5;
    if(size)bake();
  }

  // Every point is fixed relative to the flight axis. Only camera Z changes.
  // Perspective provides the screen motion, including the outward acceleration.
  function atmosphere(z){
    return fade((z-.25)/.59)*fade((4.25-z)/2.32);
  }
  function patch(ctx,tile,x,y,z,r,rotation,opacity,stretch,rotationY){
    const alpha=opacity*atmosphere(z);
    if(alpha<.006)return;
    const k=focal/z,w=r*k,h=w*stretch;
    const px=vx+x*k,py=vy+y*k;
    const extent=.58*max(w,h);
    if(px+extent<0||py+extent<0||px-extent>width||py-extent>height)return;
    const sw=tile?size/2:size,sh=sw*.75;
    const sx=tile?(tile-1)%2*sw:0,sy=tile?(2+floor((tile-1)/2))*sh:0;
    if(gpu){gpu.patch(px,py,w,h,rotation,rotationY,alpha*cloudGain,sx,sy,sw,sh);visible++;return}
    ctx.save();ctx.translate(px,py);ctx.rotate(rotation);ctx.globalAlpha=alpha;
    ctx.drawImage(atlas,sx,sy,sw,sh,-w/2,-h/2,w,h);
    ctx.restore();visible++;
  }

  // These knots have independent world-space positions and radii. Some pass
  // to the left of the observer while others remain behind the vanishing point.
  function nebula(ctx,id,z,x,y,roll,cache){
    const shape=(id%5+5)%5;
    const ca=cos(roll),sa=sin(roll);
    const extent=.87+.29*random(id,7);
    for(let j=5;j>=-4;j--){
      const u=j*.157;
      const bend=shape===0?-.44*u:shape===1 ? .28*sin(5*u):
        shape===2 ? .42*abs(u):shape===3 ? .2*cos(6*u):-.24*sin(4*u);
      const across=u+.12*(random(id,j+60)-.5);
      const up=bend+.2*(random(id,j+90)-.5);
      const dz=.22*(random(id,j+34)-.5);
      const a=x+extent*(ca*across-sa*up),b=y+extent*(sa*across+ca*up);
      const tile=(j===0||j===2)?shape:1+floor(random(id,j+23)*4);
      const radius=j===0?1.59:.44+.62*random(id,j+104);
      const alpha=j===0 ? .9:(.22+.36*random(id,j+72))*(1-abs(u)*.49);
      const angle=roll+(j===0?0:random(id,j+42)*1.9-.95),stretch=.71+.29*random(id,j+15);
      if(cache)cache.set([tile,a,b,u*.91+dz,radius,cos(angle),alpha,stretch,sin(angle)],(5-j)*9);
      else patch(ctx,tile,a,b,z+u*.91+dz,radius,angle,alpha,stretch);
    }
  }

  function paintClouds(ctx,t){
    visible=0;
    if(!ready||!size||!cloudGain)return;
    travel=t*.12;
    const mid=Math.round(travel/1.86);
    for(let id=mid+2;id>=mid-2;id--){
      const z=1.52+(distance(id)-travel);
      if(z<-.65||z>5.6)continue;
      // Five consecutive ids can be visible. Reuse their fixed geometry
      // and rotation, advancing just the perspective and density each tick.
      const slot=(id%5+5)%5;
      const entry=gpu?(knots[slot]??={id:null,data:new Float32Array(10*9)}):null;
      if(entry?.id!==id){
        const side=id%2?-.11:.26;
        const x=id===0 ? .22:side+.33*(random(id,3)-.35);
        const y=id===0?-.354:(id%3===1 ? .32:-.39)+.25*(random(id,9)-.5);
        const roll=id===0?-.077:(random(id,5)-.5)*2.85;
        nebula(ctx,id,z,x,y,roll,entry?.data);
        if(entry)entry.id=id;
      }
      if(entry){
        const a=entry.data;
        for(let i=0;i<a.length;i+=9)
          patch(ctx,a[i],a[i+1],a[i+2],z+a[i+3],a[i+4],a[i+5],a[i+6],a[i+7],a[i+8]);
      }
    }
  }

  // The molecular cloud wall uses the same focal length, camera and clock as
  // the stars. Its three illuminating stars and the gas move together.
  const limit=x=>min(1,max(0,x));
  let ctx,z,cx,cy,ca,sa,strength;
  // Local coordinates are in the sky's moving reference frame (384 units per
  // world unit). The beam, dust and source never depend on a control's bounds.
  const scale=384;
  const wallBlue=[134,184,249],white=[194,221,255],gold=[250,188,124],
        peach=[255,213,166],rust=[221,116,89],ice=[149,218,234];
  function at(x,y,depth=0){
    const k=focal/(scale*z+depth);
    return [vx+(cx+ca*x-sa*y)*k,vy+(cy+sa*x+ca*y)*k,k];
  }
  function color(rgb,a){return 'rgba('+rgb+','+limit(a)+')'}
  const halo=[[0,1],[.021,.83],[.063,.55],[.17,.29],[.44,.097],[1,0]];
  function glow(x,y,depth,r,rgb,a,core=0){
    const [u,v,k]=at(x,y,depth),radius=k*r;
    if(radius<.1||u+radius<0||u-radius>width||v+radius<0||v-radius>height)return;
    if(gpu){gpu.halo(u,v,radius,rgb,a,min(3.1,k*core),strength);return}
    const g=ctx.createRadialGradient(u,v,0,u,v,radius);
    for(const [p,m] of halo)g.addColorStop(p,color(rgb,a*m));
    ctx.fillStyle=g;ctx.fillRect(u-radius,v-radius,radius*2,radius*2);
    if(core){
      ctx.fillStyle=color([255,248,231],.97);
      ctx.beginPath();ctx.arc(u,v,min(3.1,k*core),0,2*Math.PI);ctx.fill();
    }
  }

  // One reusable set of projected cross sections. Integrate a sparse stack
  // of progressively thinner scattering layers and taper along the dust.
  const N=84;
  let edges;
  const grain=(x,p)=>.43*sin(x*.046+p)+.26*sin(x*.093+2*p)+.20*cos(x*.164-3*p)+.11*sin(x*.34+p);
  function veil(x0,x1,curve,depth,rgb,gain,levels=10,fall=.5){
    edges??=new Float32Array((N+1)*4);
    for(let i=0;i<=N;i++){
      const x=x0+(x1-x0)*i/N;
      let y,r,d;
      if(typeof curve==='function'){
        [y,r,d=0]=curve(x);
      }else{
        y=curve[3*i];r=curve[3*i+1];d=curve[3*i+2];
      }
      const k=focal/(scale*z+depth+d),offset=i*4;
      edges[offset]=vx+(cx+ca*x-sa*y)*k;
      edges[offset+1]=vy+(cy+sa*x+ca*y)*k;
      edges[offset+2]=-sa*r*k;
      edges[offset+3]=ca*r*k;
    }
    contours(ctx,strength,rgb,gain,levels,fall);
  }
  function contours(ctx,strength,rgb,gain,levels,fall){
    // Nested equal-brightness contours fade both along and across a
    // filament. Solid fills avoid compounded gradient dithering in the dark.
    ctx.fillStyle=color(rgb,1);
    for(let l=0;l<levels;l++){
      const b=(l+.5)/levels,span=sqrt(b),t=1.74*b*b+.065;
      const start=max(0,Math.floor(N*fall*(1-span))),end=min(N,Math.ceil(N*(fall+(1-fall)*span)));
      ctx.globalAlpha=limit(strength*gain*(1.58-1.16*b)/levels);
      ctx.beginPath();
      for(let dir=1;dir>=-1;dir-=2){
        for(let i=dir===1?start:end;i>=start&&i<=end;i+=dir){
          const q=(i/N-fall)/(i/N<fall?fall:1-fall);
          const r=dir*t*sqrt(max(0,1-q*q/b)),j=i*4;
          ctx.lineTo(edges[j]+edges[j+2]*r,edges[j+1]+edges[j+3]*r);
        }
      }
      ctx.closePath();ctx.fill();
    }
    ctx.globalAlpha=strength;
  }

  // Each front has its own silhouette, source cluster and scattering colours.
  // Positive local Y points into the shielded side of the wall.
  const fronts=[
    {name:'ridge',tilt:-.62,source:[148,-108],sky:wallBlue,edge:peach,gas:gold,dust:rust,
      coast:x=>13*sin(x*.016)+6*cos(x*.035)},
    {name:'cavity',tilt:.48,source:[-58,-67],sky:[147,168,255],edge:[220,249,255],gas:ice,dust:[78,106,201],
      coast:x=>104*gauss((x+28)/157)-56+7*sin(.026*x)},
    {name:'pillars',tilt:-.29,source:[-39,-107],sky:ice,edge:[255,234,190],gas:[255,157,83],dust:[194,87,72],
      coast:x=>28-95*gauss((x+76)/28)-51*gauss((x+21)/18)-75*gauss((x-96)/39)+12*sin(.039*x)},
    {name:'fork',tilt:.80,source:[76,-99],sky:[167,151,243],edge:[236,230,255],gas:[166,173,255],dust:[144,88,160],
      coast:x=>45*sin(.012*x+.5)-28*gauss((x-82)/62)},
    {name:'wave',tilt:-.88,source:[11,-117],sky:wallBlue,edge:[255,229,215],gas:[253,160,120],dust:[167,85,126],
      coast:x=>58*sin(.018*x+.6)+17*sin(.034*x+2.3)-22*gauss((x+19)/26)}
  ];
  // Sample the illuminated gas itself. The same noise as the nebula drives
  // the broad plume, eroded pockets, and the small folds within each pocket.
  let front=fronts[0],phase=0,builtPass=-1,row=0,strip,readyAt=0;
  const span=640;
  function turbulence(x,y){
    const a=.52*noise(x,y)+.27*noise(1.68*x-1.26*y,1.26*x+1.68*y);
    return a+.14*noise(4.1*x+1.72*y,4.1*y-1.72*x)+.07*noise(9.1*y,9.1*x);
  }
  function bakeWall(rows,until=Infinity){
    if(!strip||strip.width!==wallWidth){
      if(!gpu){wall.width=wallWidth;wall.height=wallWidth/2}
      strip=pigment.createImageData(wallWidth,4);
      row=0;
    }
    if(builtPass!==pass){row=0;builtPass=pass}
    if(row>=wallWidth/2)return;
    const unit=span/wallWidth,end=min(wallWidth/2,row+rows);
    const {sky,gas,dust:shade,edge,coast,name}=front;
    const data=strip.data;
    const drift=23*sin(phase),salt=order[pass%order.length]*11+phase;
    while(row<end){
      for(let j=0;j<4;j++){
        const y=(row+j+.5)*unit-164;
        const vertical=fade((160-abs(y+4))/58);
        for(let i=0;i<wallWidth;i++){
          const x=(i+.5)*unit-320;
          const u=x*.018+salt,v=y*.021;
          const swirl=turbulence(u,v+19)-.5;
          const rift=turbulence(u*1.45+2.7*swirl,v*1.58-1.6*swirl)-.5;
          const slope=coast(x+drift+swirl*35);
          const d=y-slope+52*swirl+24*rift;
          const n=turbulence(x*.05+5*swirl+salt,d*.079+3*rift+12);
          const crease=d+17*(n-.5);
          const depth=fade((n+.65*rift-.2)*2.5);
          const fold=gauss((n-.57)/.105);
          const density=.36+.64*fade(.66+swirl*1.9-rift);
          const light=vertical*fade((320-abs(x))/132)*density;
          // The bright gas breaks into islands. Dark dust crosses its face
          // rather than leaving a continuous stroke along a geometric edge.
          const warm=gauss((crease-4)/24)*(.12+.38*depth+.22*fold);
          const knots=gauss(crease/10)*(.12+.19*fold)*depth*fade(.5+rift*3);
          const cool=gauss((d+36)/47)*(.09+.22*fold+.12*(1-depth));
          let dusty=gauss((d-34)/48)*(.1+.3*depth)*(.65+.35*fold);
          if(name==='fork')dusty+=.33*gauss((crease-64*gauss((x-47)/143))/14)*(.3+fold);
          const at=(j*wallWidth+i)*4;
          for(let c=0;c<3;c++){
            const radiance=warm*gas[c]+cool*sky[c]+dusty*shade[c]+knots*edge[c];
            data[at+c]=light*radiance/(1+.0028*radiance);
          }
          data[at+3]=255;
        }
      }
      if(gpu)gpu.upload(true,row,data);
      else pigment.putImageData(strip,0,row);
      row+=4;
      if(until!==Infinity&&performance.now()>=until)break;
    }
    if(row===wallWidth/2)wallBuilds++;
  }
  function ridge(){
    const k=focal/(scale*z);
    if(gpu)gpu.front(vx+(cx+sa*4)*k,vy+(cy-ca*4)*k,span*k,span*k/2,ca,sa,strength);
    else{
      ctx.save();
      ctx.transform(ca*k,sa*k,-sa*k,ca*k,vx+cx*k,vy+cy*k);
      ctx.drawImage(wall,-320,-164,span,span/2);
      ctx.restore();
    }
    const [x,y]=front.source;
    glow(x,y,-6,123,front.sky,.45,1.06);
    glow(x+15,y+5+9*sin(phase),-4,34,white,.35,.74);
    glow(x-18,y-11,3,27,white,.3,.55);
  }
  const brushes={at,glow,veil,grain};
  function place(x,y,tilt){
    cx=x;cy=y*min(1,max(.18,(vy-143)*scale*1.36/(179*focal)));
    ca=cos(tilt);sa=sin(tilt);
  }
  function illuminate(c,age,x,y,tilt,draw=ridge,gain=1){
    if(!ready||!size)return 0;
    z=1.36-age*.12;
    strength=gain*fade((2.25-z)/.57)*fade((z-.46)/.49);
    if(strength<.002)return 0;
    place(x,y,tilt);
    ctx=c;
    if(gpu){draw(brushes);return strength}
    ctx.save();
    ctx.globalCompositeOperation='lighter';
    ctx.globalAlpha=strength;
    draw(brushes);
    ctx.restore();
    return strength;
  }

  // Keep encounter spacing independent of the nebula and star generators.
  function variation(n){
    const v=sin(n*78.23+11.2)*43758.545;
    return v-floor(v);
  }
  // Rotate the opening scene across visits without storing a history.
  const slot=floor((performance.timeOrigin||0)/900000);
  let peak=1.65,pass=0,wallLight=0,next=0,selected=-1;
  const order=fronts.map((_,i)=>(slot+i)%fronts.length);
  function encounter(){
    // Shuffle only after visiting all five. Avoid a repeat at the seam.
    const index=pass%order.length;
    if(!index&&pass){
      for(let i=order.length-1;i>0;i--){
        const j=floor(variation(slot+pass+i+65)*(i+1));
        [order[i],order[j]]=[order[j],order[i]];
      }
      if(fronts[order[0]]===front)[order[0],order[1]]=[order[1],order[0]];
    }
    front=fronts[order[index]];
    phase=pass?variation(pass+slot+41)*Math.PI*2:0;
    selected=pass;
  }
  // Spend spare refreshes on small stripes, never a whole texture in a
  // moving frame. A still image is drawn once and needs both maps up front.
  function prepare(t){
    if(!ready||!size)return;
    // Reading can advance the shared star clock while the homepage is hidden.
    while(t>peak+7.6){
      pass++;
      peak+=15.5+variation(pass+8)*6;
    }
    if(selected!==pass)encounter();
    if(atlasRow<size*1.5){
      bake(reduced.matches?Infinity:performance.now()+2);
      if(atlasRow<size*1.5)return;
      cloudStart=t;
      if(!reduced.matches)return;
    }
    if(wallWidth&&(builtPass!==pass||!strip||row<wallWidth/2)){
      if(reduced.matches)bakeWall(wallWidth/2);
      else if(gpu)bakeWall(16,performance.now()+2);
      else bakeWall(32);
      if(row===wallWidth/2)readyAt=t;
    }
  }
  function paint(ctx,t){
    prepare(t);
    const dust=haze.width?mist:ctx;
    if(gpu){
      gpu.begin();
      cloudGain=atlasRow<size*1.5?0:reduced.matches?1:fade((t-cloudStart)/.18);
    }else{dust.fillStyle='#030405';dust.fillRect(0,0,width,height)}
    paintClouds(dust,t);
    if(haze.width)ctx.drawImage(haze,0,0,width,height);
    if(!ready||!size||!wallWidth){wallLight=0;return}
    const age=reduced.matches?0:t-peak;
    next=max(0,-age-7.5);
    if(builtPass!==pass||row<wallWidth/2){wallLight=0;return}
    if(next){wallLight=0;return}
    const x=67+(pass?54*(variation(pass+16)-.5):0);
    const y=-174+(pass?67*(variation(pass+37)-.5):0);
    const tilt=front.tilt+(pass ? .32*(variation(pass+2)-.5):0);
    const reveal=reduced.matches?1:fade((t-readyAt)/.38);
    wallLight=illuminate(ctx,age,x,y,tilt,ridge,reveal);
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
    if(gpu){gpu.finish();return}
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
  window.InspirationNebula={measure,prepare,paint,paintClouds,illuminate,finish,
    stats:()=>({nebula:ready&&size>0,builds,travel,visible,vx,vy,wallLight:ready?wallLight:0,wallPass:pass,wallBytes:(edges?.byteLength||0)+(strip?.data.byteLength||0)+(stripe?.data.byteLength||0),lenses:panes.length,lightPixels:size*size*1.5,
      wallBuilds,wallStyle:front.name,wallWait:next,wallPeak:peak,wallPixels:gpu?wallWidth*wallWidth/2:wall.width*wall.height,hazePixels:haze.width*haze.height,
      knotBytes:knots?.reduce((sum,k)=>sum+k.data.byteLength,0)||0,
      stripBytes:lenses.reduce((n,l)=>n+l.w*l.h*4,0),mapBytes:lenses.reduce((n,l)=>n+l.map.byteLength+l.shine.byteLength+l.samples.byteLength,0)})};
})();
