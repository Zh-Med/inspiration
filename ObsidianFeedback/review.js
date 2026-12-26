(() => {
  const home=document.body.dataset.review==='glass';
  const choices=home ? [
    ['original','','现版','现有方格与深灰搜索框'],
    ['smoke','A','墨色磨砂','柔和顶光，深色半透明底'],
    ['clear','B','透明透镜','边缘折射星点，中心保持通透'],
    ['amber','C','香槟暖光','宽高光呼应书架的金色纸面']
  ] : [
    ['a','A','就地摘录','选中文字，点旁边的书签保存'],
    ['b','B','底部预览','先看选文和出处，再点保存'],
    ['c','C','多段合收','点选不相邻的段落，一次保存']
  ];
  const sections=[],switches=[];
  function choose(index) {
    sections.forEach((section,i)=>section.classList.toggle('current',i===index));
    switches.forEach((btn,i)=>btn.setAttribute('aria-pressed',i===index));
  }
  for (const [id,letter,name,caption] of choices) {
    const index=sections.length;
    const sw=document.createElement('button');
    sw.textContent=letter||name;
    sw.setAttribute('aria-label',[letter,name].join(' '));
    sw.onclick=()=>choose(index);
    document.querySelector('#versions').append(sw);
    const section=document.createElement('section');
    section.dataset.id=id;
    section.innerHTML='<div class="heading"><h2><span>'+letter+'</span>'+name+'</h2><a target="_blank" rel="noopener">单独看 ↗</a></div><p>'+caption+'</p><div class="frame"><iframe title="'+name+'"></iframe></div>';
    document.querySelector('.layouts').append(section);
    sections.push(section);
    switches.push(sw);
  }
  function load(sample) {
    for (const el of document.querySelectorAll('[data-sample]')) el.setAttribute('aria-pressed',el.dataset.sample===sample);
    for (const section of sections) {
      const id=section.dataset.id;
      const route=sample==='shelf'?'bloggers':sample==='long'?'story/blog-long':'story/blog-7a29b3c1d46688b421747efa';
      const path=home?'glass='+id+(sample==='light'?'&light=1':'')+'#collections':'clip='+id+'&sample='+sample+'#'+route;
      section.querySelector('a').href='reader.html?'+path;
      section.querySelector('iframe').src='reader.html?'+path;
    }
  }
  const detail=document.querySelector('#detail');
  if (detail) detail.onclick=()=>{
    detail.setAttribute('aria-pressed',detail.getAttribute('aria-pressed')!=='true');
    resize();
  };
  function resize() {
    const width=document.documentElement.clientWidth;
    const zoom=home && width>=740 && detail.getAttribute('aria-pressed')==='true';
    document.body.classList.toggle('zoom',zoom);
    const compact=!zoom && width<(home?1030:850);
    document.body.classList.toggle('compact',compact);
    const n=choices.length;
    const scale=zoom ? Math.min((width-72)/780,Math.max(1,(innerHeight-302)/512),1.25) : compact ? (width-24)/390 : Math.min((width-50-20*(n-1))/(390*n),Math.max(.66,(innerHeight-206)/844));
    document.documentElement.style.setProperty('--scale',zoom?scale:Math.min(1,scale));
    for(const frame of document.querySelectorAll('iframe')) frame.inert=zoom;
  }
  for(const el of document.querySelectorAll('[data-sample]')) el.onclick=()=>load(el.dataset.sample);
  choose(0);resize();
  addEventListener('resize',resize);
  load(home?'sky':'selection');
})();
