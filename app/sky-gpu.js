// Mobile sky renderer. One opaque drawing surface, no depth, multisampling,
// frame history or CPU readback. scene.js owns the clock and camera.
(()=>{
 'use strict';
 const vertex=`#version 300 es
 precision highp float;
 uniform vec2 viewport;
 uniform vec4 box;  // centre, size in backing pixels
 uniform vec2 turn;
 out vec2 uv;
 void main(){
   uv=vec2(gl_VertexID&1,gl_VertexID>>1);
   vec2 v=(uv-.5)*box.zw;
   vec2 p=box.xy+mat2(turn.x,turn.y,-turn.y,turn.x)*v;
   gl_Position=vec4(p/viewport*vec2(2.,-2.)+vec2(-1.,1.),0.,1.);
 }`;
 const header=`#version 300 es
 precision highp float;
 in vec2 uv;
 out vec4 pixel;
 `;
 const cloud=header+`
 uniform sampler2D light;
 uniform sampler2D tint;
 uniform vec4 tile;
 uniform vec2 gain;
 void main(){
   vec2 p=tile.xy+uv*tile.zw;
   float y=texture(light,p).r;
   vec2 rb=texture(tint,p).rg*2.;
   vec3 rgb=vec3(rb.x,2.-.5*(rb.x+rb.y),rb.y)*y;
   float a=max(max(rgb.r,rgb.b),rgb.g)*gain.y;
   pixel=vec4(rgb,a)*gain.x;
 }`;
 const lampShader=header+`
 uniform vec4 colour;
 uniform vec2 core; uniform float coreRadius;
 void main(){
   float d=length(uv-.5)*2.;
   float a=1.-d;
   if(core.y>0.){
     a=d<.021?mix(1.,.83,d/.021):d<.063?mix(.83,.55,(d-.021)/.042):
       d<.17?mix(.55,.29,(d-.063)/.107):d<.44?mix(.29,.097,(d-.17)/.27):
       .097*(1.-d)/.56;
   }
   pixel=vec4(colour.rgb,1.)*(colour.a*max(0.,a));
   if(core.y>0.)pixel.rgb+=vec3(1.,.973,.906)*core.x*
     (1.-smoothstep(core.y-.7,core.y+.7,d*coreRadius));
 }`;
 const starVertex=`#version 300 es
 precision highp float;
 layout(location=0) in vec4 star;
 uniform vec2 viewport;
 uniform float ratio;
 out vec2 delta;
 flat out vec4 colour;
 flat out float radius;
 void main(){
   vec2 centre=star.xy*((viewport+32.)/65535.)-16.;
   radius=star.z/4096.;
   float t=floor(star.w/16384.);
   vec3 rgb=t<.5?vec3(244.,229.,199.):t<1.5?vec3(204.,222.,245.):vec3(237.,240.,242.);
   colour=vec4(rgb/255.,mod(star.w,16384.)/16383.);
   vec2 corner=vec2(gl_VertexID&1,gl_VertexID>>1)*2.-1.;
   delta=corner*max(1.8,4.5*radius*ratio);
   gl_Position=vec4((centre+delta)/viewport*vec2(2.,-2.)+vec2(-1.,1.),0.,1.);
 }`;
 const starFragment=`#version 300 es
 precision highp float;
 in vec2 delta;
 flat in vec4 colour;
 flat in float radius;
 uniform float ratio;
 out vec4 pixel;
 void main(){
   // Integrate faint points over a backing pixel. Moving through the gap
   // between pixels must not switch the entire star off for one frame.
   float d2=dot(delta,delta);
   float halo=smoothstep(.72,.88,radius);
   float r=ratio*radius*mix(1.375,1.,halo);
   float width=max(.41,r*.7);
   float point=min(1.,.5*r*r/(width*width))*exp(-.5*d2/(width*width));
   float q=sqrt(d2)/(4.5*ratio*radius);
   float glow=halo*max(0.,q<.3?mix(.19,.065,q/.3):.065*(1.-q)/.7);
   float alpha=colour.a*(point+glow*(1.-point));
   pixel=vec4(colour.rgb*alpha,alpha);
 }`;
 const glass=header+`
 uniform sampler2D source;
 uniform vec2 extent;
 uniform vec3 lens;
 uniform vec2 origin;
 void main(){
   vec2 p=(uv-.5)*extent;
   vec2 q=abs(p)-extent*.5+lens.x;
   vec2 v=max(q,0.);
   float d=length(v);
   float depth=lens.x-d-min(0.,max(q.x,q.y));
   if(depth<0.||depth>8.5)discard;
   vec2 n=sign(p)*(d>0.?v/d:q.x>q.y?vec2(1.,0.):vec2(0.,1.));
   vec2 offset=round(-n*14.5*pow(max(0.,1.-depth/8.5),2.1)*lens.y);
   ivec2 pos=ivec2(gl_FragCoord.xy-origin+offset*vec2(1.,-1.));
   vec3 colour=texelFetch(source,pos,0).rgb;
   float dotLight=dot(n,vec2(.56,.83));
   float glint=pow(abs(dotLight),5.)*(dotLight>0.?.76:1.);
   vec2 h=2.*depth-vec2(1.1,7.);
   vec2 e=exp(-h*h/vec2(2.1,18.));
   float s=round(dot(e,vec2(glint*82.+8.,glint*25.+2.)))/255.;
   pixel=vec4(min(vec3(1.),colour+s*vec3(1.,1.,1.04)),1.)*lens.z;
 }`;

 function program(gl,vs,fs,names){
   const p=gl.createProgram();
   for(const [stage,source] of [[gl.VERTEX_SHADER,vs],[gl.FRAGMENT_SHADER,fs]]){
     const s=gl.createShader(stage);
     gl.shaderSource(s,source);gl.compileShader(s);gl.attachShader(p,s);gl.deleteShader(s);
   }
   gl.linkProgram(p);
   if(!gl.getProgramParameter(p,gl.LINK_STATUS)){
     const reason=gl.getProgramInfoLog(p);
     gl.deleteProgram(p);
     throw Error(reason||'Sky shader unavailable');
   }
   const uniforms={id:p};
   for(const name of ['viewport','box','turn',...names])uniforms[name]=gl.getUniformLocation(p,name);
   return uniforms;
 }
 function texture(gl,w,h,format,linear=true){
   const target=gl.TEXTURE_2D,tex=gl.createTexture();
   gl.bindTexture(target,tex);
   for(const filter of [gl.TEXTURE_MIN_FILTER,gl.TEXTURE_MAG_FILTER])
     gl.texParameteri(target,filter,linear?gl.LINEAR:gl.NEAREST);
   for(const wrap of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T])gl.texParameteri(target,wrap,gl.CLAMP_TO_EDGE);
   gl.texStorage2D(target,1,format,w,h);
   return tex;
 }

 // Preserve a full-resolution brightness sample for every dust filament.
 // Only the slow-changing colour ratios are shared within a 4x4 patch.
 function pack(rgba,w,tint){
   for(let x=0;x<w;x+=4){
     let red=0,blue=0,light=0;
     for(let row=0;row<4;row++){
       const end=row*w+x+4;
       for(let i=end-4;i<end;i++){
         red+=rgba[4*i];blue+=rgba[4*i+2];light+=rgba[4*i+1];
       }
     }
     light=(red+2*light+blue)*.25;
     tint[x/2]=light?Math.min(255,Math.round(127.5*red/light)):128;
     tint[x/2+1]=light?Math.min(255,Math.round(127.5*blue/light)):128;
   }
   // The stripe is consumed once. Compact it in place, before uploading.
   for(let i=0;i<w*4;i++){
     const j=i*4;
     rgba[i]=(rgba[j]+2*rgba[j+1]+rgba[j+2]+2)>>2;
   }
 }

 function renderer(gl){
   const canvas=gl.canvas,target=gl.TEXTURE_2D;
   const gas=program(gl,vertex,cloud,['tile','gain','light','tint']);
   const glow=program(gl,vertex,lampShader,['colour','core','coreRadius']);
   const lens=program(gl,vertex,glass,['extent','lens','origin','source']);
   const stars=program(gl,starVertex,starFragment,['ratio']);
   const buffer=gl.createBuffer();
   gl.bindBuffer(gl.ARRAY_BUFFER,buffer);
   gl.vertexAttribPointer(0,4,gl.UNSIGNED_SHORT,false,0,0);
   gl.vertexAttribDivisor(0,1);
   gl.useProgram(gas.id);gl.uniform1i(gas.tint,1);
   gl.pixelStorei(gl.UNPACK_ALIGNMENT,1);
   gl.disable(gl.DITHER);gl.enable(gl.BLEND);
   let ratio=1,points=new Uint16Array(0),count=0,unitX=0,unitY=0,viewportW=0,viewportH=0;
   let scratch=null,groups=[],sw=0,sh=0,field=null,wall=null,active=null,tint=null;
   function use(p){
     if(active===p)return;
     active=p;gl.useProgram(p.id);
     gl.uniform2f(p.viewport,canvas.width,canvas.height);
   }
   function bind(unit,tex){
     gl.activeTexture(gl.TEXTURE0+unit);gl.bindTexture(target,tex);
   }
   function quad(p,x,y,w,h,c=1,s=0){
     gl.uniform4f(p.box,x*ratio,y*ratio,w*ratio,h*ratio);
     gl.uniform2f(p.turn,c,s);
     gl.drawArrays(gl.TRIANGLE_STRIP,0,4);
   }
   function drop(map){
     if(map){gl.deleteTexture(map.light);gl.deleteTexture(map.tint)}
   }
   function allocate(map,w,h){
     if(map?.w===w&&map.h===h)return map;
     drop(map);
     return {w,h,light:texture(gl,w,h,gl.R8),tint:texture(gl,w/4,h/4,gl.RG8)};
   }
   function upload(isWall,y,data){
     const map=isWall?wall:field,w=map.w;
     pack(data,w,tint);
     bind(0,map.light);gl.texSubImage2D(target,0,0,y,w,4,gl.RED,gl.UNSIGNED_BYTE,data);
     bind(1,map.tint);gl.texSubImage2D(target,0,0,y/4,w/4,1,gl.RG,gl.UNSIGNED_BYTE,tint);
   }
   function configure(dpr,n,ww,rects,starCount){
     ratio=dpr;
     viewportW=canvas.width;viewportH=canvas.height;
     unitX=65535/(viewportW+32);unitY=65535/(viewportH+32);
     const capacity=starCount*4;
     if(points.length!==capacity){
       points=new Uint16Array(capacity);
       gl.bufferData(gl.ARRAY_BUFFER,points.byteLength,gl.DYNAMIC_DRAW);
     }
     if(n)field=allocate(field,n,n*1.5);
     if(ww)wall=allocate(wall,ww,ww/2);
     const bytes=Math.max(ww,n)/2;
     if(tint?.length!==bytes)tint=new Uint8Array(bytes);
     // One tightly bounded row, reused by the search bar, each row of
     // cards and the calendar. No full-screen intermediate framebuffer.
     groups=[];
     for(const [i,p] of rects.entries()){
       const x=Math.max(0,Math.floor(p.left*dpr)),y=Math.max(0,Math.floor(p.top*dpr));
       const right=Math.min(canvas.width,Math.ceil(p.right*dpr)),bottom=Math.min(canvas.height,Math.ceil(p.bottom*dpr));
       if(right<=x||bottom<=y)continue;
       const prev=groups.at(-1);
       if(i>1&&!p.calendar&&prev&&prev.y===y&&prev.bottom===bottom){
         prev.right=Math.max(prev.right,right);prev.x=Math.min(prev.x,x);prev.panes.push(p);
       }else groups.push({x,y,right,bottom,panes:[p]});
     }
     const w=Math.max(0,...groups.map(g=>g.right-g.x)),h=Math.max(0,...groups.map(g=>g.bottom-g.y));
     if(sw!==w||sh!==h){
       gl.deleteTexture(scratch);sw=w;sh=h;
       scratch=w&&h?texture(gl,w,h,gl.RGBA8,false):null;
     }
   }
   function release(){
     drop(field);drop(wall);field=wall=tint=null;
     gl.deleteTexture(scratch);scratch=null;
     groups=[];sw=sh=0;
     points=new Uint16Array(0);gl.bufferData(gl.ARRAY_BUFFER,0,gl.DYNAMIC_DRAW);
   }
   function begin(){
     count=0;active=null;
     gl.viewport(0,0,canvas.width,canvas.height);
     gl.clearColor(3/255,4/255,5/255,1);gl.clear(gl.COLOR_BUFFER_BIT);
     gl.blendFunc(gl.ONE,gl.ONE_MINUS_SRC_ALPHA);
     if(field){bind(0,field.light);bind(1,field.tint)}
   }
   function patch(x,y,w,h,c,s,a,sx,sy,tw,th){
     use(gas);
     gl.uniform4f(gas.tile,sx/field.w,sy/field.h,tw/field.w,th/field.h);
     gl.uniform2f(gas.gain,a,255/167);
     quad(gas,x,y,w,h,c,s);
   }
   function front(x,y,w,h,c,s,a){
     bind(0,wall.light);bind(1,wall.tint);
     gl.blendFunc(gl.ONE,gl.ONE);
     use(gas);gl.uniform4f(gas.tile,0,0,1,1);gl.uniform2f(gas.gain,a,0);
     quad(gas,x,y,w,h,c,s);
   }
   function halo(x,y,r,rgb,a,core=0,strength=1){
     use(glow);
     gl.uniform4f(glow.colour,rgb[0]/255,rgb[1]/255,rgb[2]/255,a*strength);
     gl.uniform2f(glow.core,.97*strength,core*ratio);
     gl.uniform1f(glow.coreRadius,r*ratio);
     quad(glow,x,y,r*2,r*2);
   }
   const spill=[180,175,154];
   function lamp(x,y,w){
     gl.blendFunc(gl.ONE,gl.ONE_MINUS_SRC_ALPHA);
     halo(x,y,w*.8,spill,.035);
   }
   function star(x,y,r,a,tint){
     const px=x*ratio,py=y*ratio;
     if(px< -12||py< -12||px>viewportW+12||py>viewportH+12)return;
     const i=4*count++;
     points[i]=Math.round((px+16)*unitX);points[i+1]=Math.round((py+16)*unitY);
     points[i+2]=Math.round(r*4096);
     points[i+3]=Math.round(a*16383)+tint*16384;
   }
   function finish(){
     if(count){
       use(stars);gl.uniform1f(stars.ratio,ratio);
       gl.bufferSubData(gl.ARRAY_BUFFER,0,points,0,count*4);
       gl.enableVertexAttribArray(0);
       gl.drawArraysInstanced(gl.TRIANGLE_STRIP,0,4,count);
       gl.disableVertexAttribArray(0);
     }
     if(!groups.length)return;
     use(lens);bind(0,scratch);
     for(const {x,y,right,bottom,panes} of groups){
       const base=canvas.height-bottom;
       gl.copyTexSubImage2D(target,0,0,0,x,base,right-x,bottom-y);
       gl.uniform2f(lens.origin,x,base);
       for(const p of panes){
         const w=p.right-p.left,h=p.bottom-p.top;
         gl.uniform2f(lens.extent,w,h);
         gl.uniform3f(lens.lens,p.r,ratio,p.calendar ? .37:.79);
         quad(lens,p.left+w/2,p.top+h/2,w,h);
       }
     }
   }
   function stats(){
     const textureBytes=((field?.w||0)*(field?.h||0)+(wall?.w||0)*(wall?.h||0))*1.125;
     const extraBytes=textureBytes+sw*sh*4+points.byteLength*2+(tint?.byteLength||0);
     return {textureBytes,lensBytes:sw*sh*4,extraBytes,instances:count};
   }
   return {canvas,configure,release,begin,upload,patch,front,halo,lamp,star,finish,stats};
 }
 window.InspirationSkyGPU=()=>{
   if(!window.WebGL2RenderingContext)return null;
   const canvas=document.createElement('canvas');
   canvas.width=canvas.height=1;
   const gl=canvas.getContext('webgl2',{alpha:true,antialias:false,depth:false,stencil:false,preserveDrawingBuffer:false});
   if(!gl)return null;
   try{return renderer(gl)}
   catch(error){console.warn('Using the 2D sky.',error);gl.getExtension('WEBGL_lose_context')?.loseContext();return null}
 };
})();
