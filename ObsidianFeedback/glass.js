// Local study. All positions are in space or viewport coordinates. The
// controls affect the ray at the glass edge, never the path of the flight.
(() => {
  const root=document.documentElement;
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  const solid=matchMedia('(prefers-reduced-transparency: reduce), (prefers-contrast: more)');
  const params=new URLSearchParams(location.search), initial=params.get('scene');
  let scene=/^[0-6]$/.test(initial)?Number(initial):1;
  const {sin,cos,abs,min,max,floor,sqrt,exp}=Math;
  const gauss=x=>exp(-x*x);
  const fade=x=>x<=0?0:x>=1?1:x*x*(3-2*x);
  const atlas=document.createElement('canvas');
  atlas.width=atlas.height=0;
  const brush=atlas.getContext('2d');
  let width=0,height=0,size=0,panes=[],ready=false,key='',builds=0;
  let time=0,travel=0,origin=0;
  let cx=0,cy=0,span=0,strength=0,focal=0,vx=0,vy=0;
  let encounter=0,visible=0,lastSent=-1;
  const start=max(0,min(1000,Number(params.get('encounter'))||0));
  const advance=max(-9,min(30,Number(params.get('seconds'))||0));
  // Irregular spacing along the original camera's flight path, without a loop.
  const random=(id,n)=>{
    const v=sin(78.233*id+37.713*n)*43758.5453;
    return v-floor(v);
  };
  const distance=id=>id*1.86+.82*(random(id,17)-random(0,17));
  origin=distance(floor(start))+.12*advance;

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
  function sky(x,y,near,style){
    let a,b,c;
    switch(scene){
      case 1:{ // Dark lanes of dust crossing two differently lit gas layers.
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
          break;
        }
        const drift=dust(5*u+11,4*v+7)-.5;
        const warp=dust(6*u+1.8*drift,5*v+3*drift+11)-.5;
        const d=v+.31*drift+.15*warp+.038*sin(12*u);
        const n=dust(13*u+4*drift,19*d+2*warp);
        if(near){
          const f=gauss((d+.01)/.148)*gauss((u-.045)/.44);
          const ridge=gauss((n-.52)/.088)+.45*gauss((n-.65)/.035);
          a=f*(6+36*ridge)*fade((n-.28)*4);
          b=42*gauss((d-.069)/.073)*gauss((u+.16)/.26)*fade((.73-n)*4);
          c=17*f*gauss((d+.04)/.029)*(1-n);
          red=.58*a+b+.79*c;green=.74*a+.69*b+.87*c;blue=a+.58*b+c;
        }else{
          a=(18+31*n)*gauss((d+.03)/.2)*gauss((u-.09)/.39);
          b=17*gauss((d-.06)/.14)*gauss((u+.25)/.16);
          red=.44*a+b;green=.6*a+.52*b;blue=a+.42*b;
        }
        break;
      }
      case 2:{ // A folded curtain. Filaments follow the folds toward the zenith.
        const u=x+.13*y+.026*sin(8*y+4*x);
        const fold=style===0 ? .106*sin(8.8*u+.32)+.039*sin(21*u+1.2)+.014*sin(36*u):
          style===1 ? .15*cos(6*u-.4)-.05*sin(11*u):
          style===2 ? .115*sin(17*u+.6)+.032*cos(33*u):
          style===3 ? .23*sin(4*u)+.036*cos(19*u):.132*cos(11*u)+.12*sin(5*u);
        const d=y-fold+.17*x;
        const rays=.48+.32*noise(130*u+4,1+.6*y)+.2*noise(291*u,7+y);
        if(near||style){
          const f=gauss((x+.03)/.44)*(.71+.29*cos(16*u+.4));
          a=f*rays*(40*gauss((d+.035)/.084)+39*gauss(d/.023)+29*gauss(d/.008));
          b=f*21*rays*gauss((d+.14)/.1);
          if(style===1){red=.5*a+b;green=.65*a+.5*b;blue=a+b}
          else if(style===2){red=.56*a+.76*b;green=a+.65*b;blue=.57*a+b}
          else if(style===3){red=.78*a+.47*b;green=.54*a+.71*b;blue=a+b}
          else if(style===4){red=.41*a+.72*b;green=.84*a+.54*b;blue=a+b}
          else{red=.36*a+.72*b;green=a+.59*b;blue=.87*a+b}
        }else{
          a=gauss((x-.075)/.39)*gauss((d+.08)/.19)*18;
          b=gauss((y+.095*sin(x*9)+.14)/.087)*gauss((x+.1)/.31)*17;
          red=.39*a+.53*b;green=.87*a+.55*b;blue=a+b;
        }
        break;
      }
      case 3:{ // Light grazing the curved front and back of a moving lens.
        const u=x+.11,v=(y-.11+.19*x)*1.27;
        const d=sqrt(u*u+v*v)-.36;
        const grazing=gauss((x-.065)/.35)*fade((.132-y)*5);
        if(near){
          a=(32*gauss(d/.03)+56*gauss(d/.006)+12*gauss((d-.023)/.004))*grazing;
          b=(19*gauss((d+.02)/.014)+10*gauss((d+.07)/.049))*grazing;
          red=.62*a+b;green=.83*a+.76*b;blue=a+.62*b;
        }else{
          a=25*gauss(d/.10)*grazing;
          b=12*gauss((d+.14)/.082)*grazing;
          red=.37*a+.61*b;green=.57*a+.5*b;blue=a+b;
        }
        break;
      }
      case 4:{
        const mist=dust(x*5+23,y*6+5);
        a=(near?21:24)*gauss((y-.34*x+.12*mist)/.19)*gauss(x/.39)*mist;
        red=.75*a;green=.8*a;blue=a;
        break;
      }
      case 5:{
        // Blue and amber light on separate planes, passing at different speeds.
        const v=y+.56*x,falloff=gauss((x-(near ? .09:-.08))/.43);
        const d=v+(near ? .06:-.086);
        a=near?(13+75*fade((.006-d)/.014))*gauss(d/.145):0;
        b=near?0:(10+58*fade((d+.006)/.017))*gauss(d/.149);
        c=near?28*gauss((d+.008)/.012):23*gauss((d-.009)/.013);
        red=falloff*(.6*a+b+(near ? .68:1)*c);
        green=falloff*(.77*a+.79*b+.84*c);
        blue=falloff*(a+.57*b+(near?1:.64)*c);
        break;
      }
    }
  }
  // One larger sample and four smaller ones share a single bounded texture.
  // Other scenes keep two separate light profiles in the same footprint.
  function bake(){
    const stripe=brush.createImageData(size,8),data=stripe.data;
    for(let row=0;row<atlas.height;row+=8){
      for(let j=0;j<8;j++){
        const varied=scene===1||scene===2;
        const slice=varied?size*.75:size;
        const near=row+j<slice;
        const rowSize=near?slice:varied?slice/2:size/2;
        const colSize=near||!varied?size:size/2;
        const y=(row+j+.5)%rowSize/rowSize-.5;
        const vertical=fade((.5-abs(y))/.17);
        for(let i=0;i<size;i++){
          const x=(i+.5)%colSize/colSize-.5;
          const f=vertical*fade((.5-abs(x))/.13);
          sky(x,y,near,near||!varied?0:1+floor(i/colSize)+2*floor((row+j-slice)/rowSize));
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
      if(ready){ready=false;panes=[];lenses=[];lensKey=key='';atlas.width=atlas.height=size=0}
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
    const n=scene&&scene!==6?16*floor(min(304,sqrt(max(0,free*.93)/1.5))/16):0;
    if(key===scene+'/'+n)return;
    key=scene+'/'+n;
    size=n;atlas.width=size;atlas.height=size*1.5;
    if(size)bake();
  }

  // The wave front bends the original starlight for the duration of the pass.
  // The B glass then refracts that image locally. Neither changes star state.
  function project(x,y){
    let moved=false;
    if(scene===3&&strength>0){
      const u=(x-cx)/span,v=(y-cy)/span;
      const a=u+.11,b=(v-.11+.19*u)*1.27;
      const d=sqrt(a*a+b*b)-.36;
      if(abs(d)<.11&&v<.132){
        const q=span*.047*strength*gauss(d/.035)*gauss((u-.065)/.35)*fade((.132-v)*5);
        x+=q*a;y+=q*b;moved=true;
      }
    }
    api.x=x;api.y=y;return moved;
  }

  const constellation=[[-.32,-.08],[-.203,-.128],[-.08,-.018],[.007,-.055],[.11,-.019],[.18,.135],[.31,.051]];
  function trace(ctx){
    ctx.save();
    ctx.translate(cx,cy);ctx.scale(span,span);
    ctx.beginPath();
    for(const [x,y] of constellation)ctx.lineTo(x,y);
    ctx.moveTo(...constellation[3]);ctx.lineTo(...constellation[6]);
    ctx.strokeStyle='#d9c7ae';ctx.globalAlpha=.26*strength;ctx.lineWidth=.65/span;ctx.stroke();
    for(const [x,y] of constellation){
      ctx.fillStyle='#ffedcc';
      for(const r of [8,4,1.25]){
        ctx.globalAlpha=(r===8 ? .032:r===4 ? .09:.9)*strength;
        ctx.beginPath();ctx.arc(x,y,r/610,0,2*Math.PI);ctx.fill();
      }
    }
    ctx.restore();
  }

  // The approved B test light, with a steeper angle and a wider footprint.
  const stops=[[0,'#99bbff00'],[.29,'#6e91c587'],[.36,'#b4d9faad'],[.37,'#6f94cc50'],
    [.53,'#b8b2ce30'],[.57,'#e9be8455'],[.58,'#ffdeb5a0'],[.62,'#dfac7777'],[1,'#f7c58800']];
  let beam=null,beamKey='';
  function staticLight(ctx){
    const original=params.get('light')==='reference';
    const token=[width,height,ctx.canvas.width,original].join('/');
    if(beamKey!==token){
      beamKey=token;
      const scale=min(1.55,width/390);
      const y=original?85:168*scale;
      beam=ctx.createLinearGradient(0,y,original?width*.32:266*scale,y+(original?215:193*scale));
      for(const [at,color] of stops)beam.addColorStop(at,color);
    }
    ctx.fillStyle=beam;ctx.fillRect(0,0,width,height);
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

  // A curtain is a curved vertical surface in 3D. Project consecutive strips
  // at different Z values, so the folds change separation as we pass them.
  function curtain(ctx,tile,x,y,z,angle,scale,depth,opacity){
    if(z<-.48||z>5)return;
    const sw=tile?size/2:size,sh=sw*.75;
    const sx=tile?(tile-1)%2*sw:0,sy=tile?(2+floor((tile-1)/2))*sh:0;
    const n=tile?30:44,ca=cos(angle),sa=sin(angle);
    const ox=x*ca+y*sa,oy=y*ca-x*sa;
    ctx.save();ctx.translate(vx,vy);ctx.rotate(angle);
    let prevX=0,prevY=0,prevZ=0;
    for(let i=0;i<=n;i++){
      const u=i/n-.5;
      const pz=z+depth*(u+.092*sin(9*u+tile));
      const scaleZ=focal/max(.19,pz);
      const px=(ox+u*scale)*scaleZ,py=(oy+.083*sin(6*u+tile*.81))*scaleZ;
      if(i){
        const dz=(prevZ+pz)*.5;
        const a=opacity*atmosphere(dz);
        const dx=px-prevX;
        if(a>.006&&dx>.01){
          const h=scale*.76*focal/dz;
          ctx.save();ctx.globalAlpha=a;
          ctx.transform(1,(py-prevY)/dx,0,1,prevX,prevY);
          ctx.drawImage(atlas,sx+(i-1)*sw/n,sy,sw/n,sh,0,-h/2,dx,h);
          ctx.restore();
        }
      }
      prevX=px;prevY=py;prevZ=pz;
    }
    ctx.restore();visible++;
  }
  function aurora(ctx,id,z,x,y,roll){
    const shape=(id%5+5)%5;
    const depth=(id%2?-.87:.98)*(.82+random(id,41)*.45);
    curtain(ctx,(shape+1)%5,x+.10,y-.23,z+.65,roll+.23,2.23,-depth*.8,.42);
    curtain(ctx,shape,x,y,z,roll,1.85,depth,1);
    curtain(ctx,(shape+3)%5,x-.27,y+.17,z-.48,roll-.29,1.3,depth*.65,.32);
  }

  function passingLight(ctx,z,x,y,near){
    const k=focal/z;
    const r=k*(near?1.74:2.03),px=vx+k*x,py=vy+k*y;
    const a=atmosphere(z);
    if(a<=0)return;
    if(near&&(scene===4||a>strength)){cx=px;cy=py;span=r;strength=a}
    ctx.globalAlpha=a;
    ctx.drawImage(atlas,0,near?0:size,size,near?size:size/2,px-r/2,py-r/2,r,r);
    ctx.globalAlpha=1;visible++;
    if(scene===4&&near)trace(ctx);
  }

  function paint(ctx,t){
    time=t;strength=0;visible=0;
    if(!ready||!size||scene===6)return;
    travel=origin+t*.12;
    const mid=Math.round(travel/1.86);
    let closest=Infinity;
    for(let id=mid+2;id>=mid-2;id--){
      const delta=distance(id)-travel,z=1.52+delta;
      if(z<-.65||z>5.6)continue;
      if(abs(delta)<closest){closest=abs(delta);encounter=id}
      const side=id%2?-.11:.26;
      const x=id===0 ? .22:side+.33*(random(id,3)-.35);
      const y=id===0?-.354:(id%3===1 ? .32:-.39)+.25*(random(id,9)-.5);
      const roll=id===0?-.077:(random(id,5)-.5)*(scene===1?2.85:1.45);
      if(scene===1)nebula(ctx,id,z,x,y,roll);
      if(scene===2)aurora(ctx,id,z,x,y,roll);
      if(scene>=3){
        const py=y+(scene===3 ? .284:0);
        passingLight(ctx,z+.34,x+.04,py-.024,false);
        passingLight(ctx,z,x,py,true);
      }
    }
    if(parent!==window&&encounter!==lastSent){
      lastSent=encounter;
      parent.postMessage({channel:'inspiration-route',encounter},'*');
    }
  }
  function choose(n,skip){
    if(!Number.isInteger(n)||n<0||n>6)return;
    if(n===scene&&(!skip||n===6))return;
    if(skip&&n!==6)origin=distance(encounter+1)-time*.12;
    else if(n&&scene)origin=distance(floor(start))-time*.12;
    lastSent=-1;scene=n;root.dataset.scene=scene;
    document.dispatchEvent(new Event('collectionsceneupdate'));
  }
  const notify=()=>{if(window!==parent)parent.postMessage({channel:'inspiration-route',route:location.hash.slice(1)},'*')};
  addEventListener('message',e=>{
    if(parent===window||e.source!==parent||e.data?.channel!=='inspiration-review')return;
    choose(e.data.scene,e.data.skip);
    if(['collections','bloggers','story/blog-7a29b3c1d46688b421747efa','story/blog-long'].includes(e.data.route))location.hash=e.data.route;
  });
  addEventListener('hashchange',notify);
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
    if(scene===6)staticLight(ctx);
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
  const target='.collection-search,.collection-card,#calendar-button,.glass';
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
  const api=window.ReviewGlass={x:0,y:0,measure,paint,project,finish,
    stats:()=>({scene,builds,travel,encounter,visible,vx,vy,span,strength,lenses:panes.length,lightPixels:atlas.width*atlas.height,
      stripBytes:lenses.reduce((n,l)=>n+l.w*l.h*4,0),mapBytes:lenses.reduce((n,l)=>n+l.map.byteLength+l.shine.byteLength+l.samples.byteLength,0)})};
  root.dataset.scene=scene;notify();
})();
