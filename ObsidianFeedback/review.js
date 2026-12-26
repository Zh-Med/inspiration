(() => {
  const $=s=>document.querySelector(s);
  const frame=$('iframe');
  const choices=['星云','极光','曲速泡','星座','动态侧光','静态侧光'];
  const params=new URLSearchParams(location.search);
  const routes=Array.from(document.querySelectorAll('[data-route]'));
  let route=routes[({read:1,long:2})[params.get('view')]||0].dataset.route;
  let scene=/^[1-6]$/.test(params.get('scene'))?Number(params.get('scene')):1;
  let original=params.get('scene')==='0';
  const current=()=>original?0:scene;
  let encounter=/^\d{1,4}$/.test(params.get('encounter'))?'&encounter='+params.get('encounter'):'';
  const url=()=>'reader.html?scene='+current()+encounter+'#'+route;
  const send=data=>frame.contentWindow.postMessage({channel:'inspiration-review',...data},'*');
  function mark(){
    for (const button of routes) {
      const active=button.dataset.route===route ||
        (button===routes[1] && route!==routes[2].dataset.route && /^(story|tool)\//.test(route));
      button.setAttribute('aria-pressed',String(active));
    }
    for(const button of $('.choices').children){
      const n=Number(button.dataset.scene),active=n===current();
      const next=active&&n<=2;
      button.setAttribute('aria-pressed',String(active));
      button.setAttribute('aria-label',choices[n-1]+(next?'，再点查看下一片':''));
      button.querySelector('small').textContent=next?'下一片':'0'+n;
    }
    $('#compare').setAttribute('aria-pressed',String(original));
    $('#standalone').href=url();
  }
  choices.forEach((text,i)=>{
    const button=document.createElement('button');
    button.dataset.scene=i+1;
    button.innerHTML='<span>'+text+'</span><small>0'+(i+1)+'</small>';
    button.onclick=()=>{const skip=!original&&scene===i+1;scene=i+1;original=false;update(skip)};
    $('.choices').append(button);
  });
  function update(skip=false){
    send({scene:current(),skip});mark();
    const next=new URL(location.href);
    next.searchParams.set('scene',current());
    history.replaceState(null,'',next);
  }
  $('#compare').onclick=()=>{original=!original;update()};
  for(const button of routes)button.onclick=()=>{
    route=button.dataset.route;mark();send({route});
  };
  addEventListener('message',event=>{
    const data=event.data;
    if(event.source!==frame.contentWindow||data?.channel!=='inspiration-route')return;
    if(Number.isSafeInteger(data.encounter)&&data.encounter>=0){
      encounter='&encounter='+data.encounter;
      $('#standalone').href=url();
    }
    if(typeof data.route==='string'&&/^[a-z0-9/-]+$/i.test(data.route)){route=data.route;mark()}
  });
  frame.onload=()=>send({scene:current()});
  mark();
  frame.src=url();
  function resize(){
    const mobile=innerWidth<=739;
    const scale=mobile?1:Math.max(.58,Math.min(1,(innerHeight-44)/844,(innerWidth-372)/390));
    document.documentElement.style.setProperty('--scale',scale);
  }
  resize();
  addEventListener('resize',resize);
})();
