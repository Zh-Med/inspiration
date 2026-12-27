(() => {
  const $=q=>document.querySelector(q),frame=$('iframe');
  const items=[
    ['尘盘投影','投影','HBC 672 · 尘盘投影','年轻恒星周围的尘盘挡住一束星光。看右上方的星，两道亮边向它收拢，中间的暗楔是尘盘投在云上的影子。','asset/hubble/bat-shadow/','M4 19 26 7 9 27M6 14 21 8M15 25 24 13M26 4v6m-3-3h6'],
    ['反射尘丝','尘丝','M45 · 反射尘丝','星光被附近的尘埃散射。左上方的亮星照出几束银蓝色细丝，飞近时，近处的尘丝比远处的更快分开。','missions/hubble/reflecting-merope/','M3 8c9 0 12 9 25 11M6 12c10 1 9 9 21 12M11 9c8 1 9 5 17 5M5 5v6M2 8h6'],
    ['受光云壁','云壁','Orion Bar · 受光云壁','星团的紫外线照向致密的分子云。冷色气体与暖色尘埃在起伏的云壁上交界，明暗边缘随云层掠过玻璃。','asset/webb/orion-bar-nircam-image/','M3 24q6-8 10-8t6-5q2-4 9-6M5 27q4-6 10-7t7-6q2-4 7-5M8 8h4m-2-2v4'],
    ['双极空腔','空腔','L1527 · 双极空腔','原恒星的外流在两端吹出空腔。光沿腔壁散射，尘盘遮住中间的细腰。两侧穿过的尘埃厚度不同。','asset/webb/webb-telescope-reveals-the-protostar-l1527-irs/','M4 15Q13 16 15 17Q12 21 11 29M20 3Q20 10 17 15Q23 14 29 16M13 13l6 6'],
    ['恒星弓激波','弓激波','ζ Ophiuchi · 恒星弓激波','高速恒星的星风压缩、加热前方尘埃。看蓝白亮星前方那道弧，它的亮边向两侧逐渐变薄。','image-article/apod-2024-january-4-zeta-oph-runaway-star/','M3 9C18 4 26 10 28 27M9 12Q23 9 24 24M12 17v6m-3-3h6'],
    ['星际光回声','回声','V838 Mon · 光回声','一次增亮的星光先后照到两层尘埃。弧线扩张时，改变的是被照亮的位置，尘埃仍留在原处。','missions/hubble/light-echoes-from-v838-mon/','M3 17Q12 1 29 10M7 21Q16 8 28 16M13 25q7-9 14-4M21 24v5m-2.5-2.5h5']
  ];
  const params=new URLSearchParams(location.search);
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  const solid=matchMedia('(prefers-reduced-transparency: reduce), (prefers-contrast: more)');
  let mode=/^[1-6]$/.test(params.get('light'))?Number(params.get('light')):3;
  let natural=params.get('pace')!=='loop',paused=false,compare=false;
  const url=()=>'light-sky.html?light='+mode+(natural?'&pace=flight':'&pace=loop')+'#collections';
  let ready=false,changed=false;
  function send(action){
    if(!ready){changed=true;return}
    frame.contentWindow.postMessage({channel:'nebula-light',action,mode,natural,paused,compare},'*');
  }
  function mark(){
    $('.options').querySelectorAll('button').forEach((b,i)=>b.setAttribute('aria-pressed',i===mode-1));
    const item=items[mode-1];
    $('h2').textContent=item[2];$('.detail p').textContent=item[3];
    $('#source').href='https://science.nasa.gov/'+item[4];
    $('#open').href=url();
    $('#base').setAttribute('aria-pressed',compare);
    $('#base').textContent=compare?'恢复光影':'仅星云';
    $('#play').classList.toggle('stopped',paused||reduced.matches);
    $('#play').title=paused?'继续飞行':'暂停';
    $('#play').setAttribute('aria-label',$('#play').title);
    $('#play').disabled=reduced.matches;
    $('#loop').setAttribute('aria-pressed',!natural);
    $('#flight').setAttribute('aria-pressed',natural);
    $('#caption').textContent=solid.matches?'当前对比度或透明度偏好已隐藏云层和折射。':reduced.matches?'系统已开启减少动态效果，显示侧光最亮时的静帧。':
      compare?'已隐藏侧光。点「恢复光影」对照当前星云。':
      paused?'飞行已暂停。点「仅星云」可对照同一帧。':
      natural?'两次相遇间隔约 29 至 46 秒。点重播可提前遇见。':'每 16 秒经过一次。点「自然飞行」体验偶尔相遇。';
    const u=new URL(location.href);
    u.searchParams.set('light',mode);
    u.searchParams.set('pace',natural?'flight':'loop');
    history.replaceState(null,'',u);
  }
  function restart(i){
    mode=i;compare=false;mark();send('choose');
  }
  items.forEach(([name,short,,,,path],i)=>{
    const b=document.createElement('button');
    b.setAttribute('aria-label',name);b.title=name;
    b.innerHTML='<span>0'+(i+1)+'</span><svg aria-hidden="true" viewBox="0 0 32 32"><path d="'+path+'"/></svg><b style="font-weight:500">'+name+'</b><small>'+short+'</small>';
    b.onclick=()=>restart(i+1);$('.options').append(b);
  });
  $('#play').onclick=()=>{paused=!paused;send('pause');mark()};
  $('#base').onclick=()=>{compare=!compare;send('compare');mark()};
  $('#again').onclick=()=>restart(mode);
  function pace(value){
    natural=value;compare=false;send('choose');mark();
  }
  $('#flight').onclick=()=>pace(true);
  $('#loop').onclick=()=>pace(false);
  reduced.addEventListener('change',mark);solid.addEventListener('change',mark);
  addEventListener('keydown',e=>{
    if(e.ctrlKey||e.metaKey||e.altKey)return;
    if(/^[1-6]$/.test(e.key))restart(Number(e.key));
    if(e.key==='ArrowRight'||e.key==='ArrowLeft'){
      e.preventDefault();restart((mode+(e.key==='ArrowRight'?0:4))%6+1);
      $('.options button[aria-pressed=true]').focus({preventScroll:true});
    }
  });
  function size(){
    document.documentElement.style.setProperty('--scale',Math.min(1,Math.max(.58,(innerHeight-48)/844),(innerWidth-375-Math.min(110,Math.max(42,innerWidth*.07)))/390));
  }
  size();addEventListener('resize',size);
  // Apply any selections made before a cold iframe has finished loading.
  frame.onload=()=>{ready=true;if(changed)send('choose')};
  mark();frame.src=url();
})();
