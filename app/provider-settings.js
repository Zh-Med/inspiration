(()=>{
 const panel=document.querySelector('#provider-panel'), trigger=document.querySelector('#provider-button');
 const status=panel.querySelector('[role=status]');
 const result=document.querySelector('#reading-result');
 const native=typeof panel.showPopover==='function';
 let generation=0;
 if(!native)panel.hidden=true;
 const opened=()=>native?panel.matches(':popover-open'):!panel.hidden;
 function close(focus=false){
  generation++;if(opened()){if(native)panel.hidePopover();else panel.hidden=true}
  trigger.setAttribute('aria-expanded','false');
  if(focus)trigger.focus({preventScroll:true});
 }
 function paragraph(text){
  const p=document.createElement('p');p.textContent=text;result.append(p);
 }
 function sourceExcerpt(item){
  const text=item.originalAbstract||item.editorialText||item.readmeExcerpt||item.body||item.summary;
  if(text)paragraph(text);
 }
 function display(record){
  result.replaceChildren();
  if(!record)return;
  // Keep the English reading surface intact. Existing translations stay opt-in.
  if(/\p{Script=Han}/u.test(record.text+(record.impact||''))){
   const translation=document.createElement('details'),label=document.createElement('summary');
   label.textContent='Chinese AI notes';translation.append(label);
   for(const text of [record.text,record.impact,record.excerptSummary].filter(Boolean)){
    const p=document.createElement('p');p.lang='zh';p.textContent=text;translation.append(p);
   }
   result.append(translation);return;
  }
  paragraph(record.text);
  if(record.impact)paragraph(record.impact);
  if(record.model==='codex-preview'&&record.excerptSummary){
   const details=document.createElement('details'),label=document.createElement('summary'),p=document.createElement('p');
   label.textContent='View DeepSeek summary';p.textContent=record.excerptSummary;
   details.append(label,p);result.append(details);
  }
 }
 async function open(){
  if(opened()){close(true);return}
  NewsCalendar.close(false);document.dispatchEvent(new Event('news-calendar-open'));
  const ticket=++generation,route=location.hash,item=currentReadingItem();
  result.replaceChildren();status.textContent='';
  if(native)panel.showPopover();else panel.hidden=false;
  panel.scrollTop=0;trigger.setAttribute('aria-expanded','true');
  panel.querySelector('[data-provider-close]').focus({preventScroll:true});
  if(!item){status.textContent='Select a story, tool or paper to open Vision.';return}
  if(item.collection==='bloggers'){
   result.innerHTML=blogReading(item,window.SummaryClient?.cached(item));
   await refreshBlogReading(result,item);return;
  }
  if(isPaper(item)){
   if(readableItem(item)){paragraph('Original abstract');paragraph(item.originalAbstract);status.textContent='Abstract only · Full text not reviewed.'}
   else status.textContent='Original abstract unavailable.';
   return;
  }
  const client=window.SummaryClient;
  if(!client){sourceExcerpt(item);status.textContent=item.editorialText?'Editorial note':'Source excerpt';return}
  const previous=client.cached(item)||item.generatedSummary;
  display(previous);
  status.textContent=previous?'':'Loading notes…';
  const current=()=>ticket===generation&&opened()&&location.hash===route&&currentReadingItem()?.id===item.id;
  try{
   const record=await client.lookup(item);
   if(!current())return;
   display(record||previous);
   if(!record&&!previous)sourceExcerpt(item);
   status.textContent=record||previous?'':'No notes yet.';
  }catch{
   if(!current())return;
   if(!previous)sourceExcerpt(item);
   status.textContent=previous?'Showing saved notes.':'Notes unavailable. Try again when online.';
  }
 }
 trigger.addEventListener('click',open);
 panel.querySelector('[data-provider-close]').addEventListener('click',()=>close(true));
 panel.addEventListener('toggle',e=>{trigger.setAttribute('aria-expanded',String(e.newState==='open'))});
 document.addEventListener('news-calendar-open',()=>{if(opened())close(false)});
 document.addEventListener('pointerdown',e=>{if(!native&&opened()&&!panel.contains(e.target)&&!trigger.contains(e.target))close(false)},true);
 document.addEventListener('keydown',e=>{if(e.key==='Escape'&&opened()){e.preventDefault();close(true)}});
 window.addEventListener('hashchange',()=>close(false));document.addEventListener('visibilitychange',()=>{if(document.hidden)close(false)});
 window.ProviderSettings={close,isOpen:opened};
})();
