// Offline flight study. Draw inside the original sky, before the stars and lens pass.
(() => {
  'use strict';
  const sky=window.InspirationNebula;
  const {abs,min,max,sin,cos,sqrt,exp,PI}=Math;
  const params=new URLSearchParams(location.search);
  const motion=matchMedia('(prefers-reduced-motion: reduce)');
  const limit=x=>min(1,max(0,x));
  const fade=x=>limit(x)**2*(3-2*limit(x));
  const random=n=>{const v=sin(n*78.23+11.2)*43758.545;return v-Math.floor(v)};
  const clampMode=n=>Number.isInteger(n)&&n>=1&&n<=6?n:3;
  let mode=clampMode(Number(params.get('light'))),compare=false,paused=false;
  let natural=params.get('pace')!=='loop',last=0,peak=1.65,pass=0,wait=0;
  let age=0,visible=0,w=0,h=0,tilt=0,ctx;
  const blue=[134,184,249],white=[194,221,255],gold=[250,188,124],
        peach=[255,213,166],rust=[221,116,89],ice=[149,218,234];
  function color(rgb,a){return 'rgba('+rgb+','+limit(a)+')'}
  // A young star's nearly edge-on disc cuts a wedge in the illumination
  // of a cloud behind it. Both boundaries extrapolate to the same source.
  function shadow({at,glow,veil,grain}){
    const tip=191;
    const [sx,sy]=at(tip,0);
    // Scattered light either side of the occulting disc. The narrow
    // penumbra subtends a fixed angle at the star, not a fixed pixel width.
    if(ctx.createConicGradient){
      const field=ctx.createConicGradient(tilt+PI/2,sx,sy);
      for(const [angle,c,a] of [
        [-.67,gold,0],[-.45,gold,.048],[-.26,gold,.23],[-.178,gold,.36],
        [-.158,peach,.59],[-.145,peach,.115],[-.09,peach,.032],[0,blue,.034],
        [.085,blue,.067],[.145,blue,.118],[.157,white,.63],[.184,blue,.40],
        [.31,blue,.19],[.46,blue,.066],[.68,blue,0]
      ])field.addColorStop(.25+angle/(2*PI),color(c,a));
      ctx.fillStyle=field;ctx.fillRect(0,0,w,h);
    }
    for(const s of [-1,1]){
      const band=(offset,width,amp)=>x=>{
        const d=tip-x;
        return [s*d*offset+min(1,d/100)*amp*grain(x,1+s),width*d*(1+.12*grain(x,3+s)),.04*d];
      };
      veil(-430,tip,band(.225,.07,3.4),0,s<0?blue:gold,.14,9,.63);
      veil(-440,tip,band(.156,.012,.88),0,s<0?white:peach,ctx.createConicGradient ? .13:.56,6,.64);
      veil(-385,tip,band(.28,.02,2.9),0,s<0?white:rust,.06,4,.51);
    }
    glow(tip,0,0,142,peach,.68,1.55);
    glow(tip,0,0,27,white,.72);
  }
  // A nearby star side-lights blue dust. Filaments sit at different depths.
  function cirrus({glow,veil,grain}){
    glow(-192,-6,-10,170,blue,.73,1.86);
    glow(-192,-6,-10,38,white,.63);
    const drift=x=>10*sin(.009*x-.4)+.024*x;
    veil(-240,470,x=>[drift(x),52+.04*x+7*grain(x,1),x*.09],0,blue,.46,17,.33);
    for(let i=0;i<14;i++){
      const offset=49*(random(i+7)-.5),slope=.21*(random(i+50)-.4);
      const depth=(i%4)*12-9,start=-201+random(i*11)*64;
      veil(start,205+225*random(i+39),x=>[
        drift(x)+offset*.55+(x+168)*slope+(1.4+.006*(x+190))*grain(x,i),
        (.58+5.4*random(i+27))*(1+.37*grain(x,i+3)),x*.08
      ],depth,i%3?white:ice,.055+.144*random(i+17),4,.19+i%4*.085);
    }
    veil(-248,390,x=>[drift(x)-.04*(x+163)-1,2.6+.8*grain(x,5),x*.08],-6,white,.37,6,.38);
  }
  // Cavities excavated by the bipolar flow. Looking through more dust on
  // the far side gives an attenuated amber lobe. The waist stays dark.
  function cavities({glow,veil,grain}){
    for(const s of [-1,1]){
      const lo=s===1?7:-410,hi=s===1?355:-7;
      const radius=x=>.75*abs(x)**.84;
      const middle=x=>.032*x+.00039*x*x;
      const tint=s<0?peach:blue;
      veil(lo,hi,x=>[middle(x),radius(x)*.83,.16*x],0,tint,.24,14,s<0?.81:.18);
      for(const side of [-1,1]){
        const wall=(width,offset)=>x=>[
          middle(x)+side*radius(x)*offset+min(1,abs(x)/88)*grain(x,side+4)*3,
          radius(x)*width*(1+.17*grain(x,3)),.16*x];
        veil(lo,hi,wall(.42,.86),0,tint,.37,10,s<0?.69:.29);
        veil(lo,hi,wall(.09,1),0,s<0?gold:white,.37,6,s<0?.78:.24);
        veil(lo,hi,wall(.045,.72),0,tint,.16,4,s<0?.79:.21);
      }
    }
    glow(0,0,0,47,peach,.30);
  }
  // The wind of a fast star compresses ambient dust into a curved shell.
  function bow({glow,veil,grain}){
    const front=x=>x*x/433;
    const shell=(a,b)=>x=>[front(x)+a+grain(x,5)*.7,b*(1+.28*grain(x,4)),.025*x];
    veil(-396,371,shell(19,42),0,rust,.34,14,.49);
    veil(-379,382,shell(7,15),0,gold,.52,12,.52);
    veil(-380,397,shell(0,3),0,peach,.51,6,.49);
    veil(-356,355,shell(26,3.5),3,peach,.15,5);
    glow(0,112,0,212,blue,.79,1.85);
    glow(0,112,0,41,white,.92);
  }
  // Extra path c*dt = sqrt(r²+d²) - d for a foreground dust sheet.
  // A pulse successively illuminates the two sheets, not an expanding shell.
  function echo({glow,veil,grain}){
    const delay=max(0,(age+6.9)*21);
    const x0=-130,y0=202;
    glow(x0,y0,0,158,peach,.52+.33*exp(-((age+5)**2)),1.56);
    glow(x0,y0,0,28,peach,.81);
    for(const d of [134,60]){
      const r=sqrt(delay*(delay+2*d));
      if(r<6)continue;
      const from=x0-r*.89,to=x0+r*.96;
      const arc=(b,offset)=>x=>{
        const y=sqrt(max(0,r*r-(x-x0)**2));
        return [y0-y+offset+1.9*grain(x,d),b*(1+.34*grain(x,d+5))*r/max(.1,y)];
      };
      const c=d===134?blue:peach,amp=fade(r/100);
      veil(from,to,arc(36,16),-d,c,.39*amp,13,.65);
      veil(from,to,arc(14,3),-d,c,.32*amp,9,.63);
      veil(from,to,arc(2,0),-d,d===134?white:peach,.39*amp,6,.66);
      veil(from,to,arc(6,35),-d,c,.09*amp,4,.43);
    }
  }
  // Preserve the original vector reference alongside the five other studies.
  function wallStudy({veil,glow,grain}){
    function layer(x0,x1,offset,radius,crumple,depth,rgb,gain,levels,fall){
      veil(x0,x1,x=>[
        13*sin(x*.016)+6*cos(x*.035)+6*grain(x,3.7)+2*grain(x*3,6)+offset+crumple*grain(x,0),
        radius*(1+.26*grain(x,2)),6*sin(.027*x)
      ],depth,rgb,gain,levels,fall);
    }
    layer(-391,403,-59,57,8,6,blue,.21,12,.63);
    layer(-420,390,31,47,5,0,rust,.33,14,.46);
    layer(-358,423,6,18,2,0,gold,.51,10,.47);
    layer(-414,360,0,3.3,0,0,peach,.58,6,.55);
    layer(-393,340,-9,4,.6,0,ice,.26,5,.67);
    for(let n=1;n<6;n++)layer(-355,333,n*11,1+n,7+n,-n*4,rust,.098,4,.31+.08*n);
    glow(148,-108,-6,137,blue,.59,1.5);
    glow(163,-103,-4,42,white,.51,1);
    glow(130,-119,3,34,white,.46,.83);
  }
  const phenomena=[shadow,cirrus,wallStudy,cavities,bow,echo];
  // Centres in world units relative to the vanishing point. Positive camera
  // travel moves the same fixed objects past us. No screen-space pan.
  const placement=[[78,-179,-.505],[85,-185,.46],[67,-174,-.62],
                   [112,-218,-.56],[29,-243,.54],[103,-193,-.54]];
  function illuminate(c,t){
    last=t;visible=0;

    // The short repeat mode is for review only. Natural encounters have
    // irregular world spacing with long stretches of untouched star field.
    while(t>peak+7.6){
      pass++;
      peak+=natural?29+random(pass+8)*17:16.4;
    }
    age=t-peak;wait=max(0,-age-7.4);
    if(compare)return;
    let [x,y,angle]=placement[mode-1];
    tilt=angle;
    if(natural&&pass){
      tilt+=.42*(random(pass+2)-.5);
      x+=54*(random(pass+16)-.5);y+=67*(random(pass+37)-.5);
    }
    ctx=c;
    visible=sky.illuminate(c,age,x,y,tilt,phenomena[mode-1]);
  }
  function restart(){pass=0;peak=last+(paused||motion.matches?0:1.65)}
  if(motion.matches)peak=0;
  const sync=()=>document.dispatchEvent(new Event('collectionsceneupdate'));
  motion.addEventListener('change',()=>{restart();sync()});
  window.ReviewGlass={
    get paused(){return paused},
    measure(width,height,cards,dpr){
      sky.measure(width,height,cards,dpr);
      w=width;h=height;
    },
    paint(c,t){sky.paintClouds(c,t);illuminate(c,t)},
    finish:sky.finish,
    stats:()=>({...sky.stats(),light:mode,age,visibleLight:visible,pass,wait,compare,paused,natural})
  };
  addEventListener('message',e=>{
    const m=e.data;
    if(e.source!==parent||m?.channel!=='nebula-light')return;
    if(m.action==='choose'){
      mode=clampMode(m.mode);compare=m.compare===true;natural=m.natural===true;
      paused=m.paused===true;restart();
      if(location.hash!=='#collections')location.hash='collections';
    }else if(m.action==='pause')paused=m.paused===true;
    else if(m.action==='compare')compare=m.compare===true;
    else return;
    sync();
  });
})();
