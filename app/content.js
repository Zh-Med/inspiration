// Small reading cache, separate from bookmarks and preferences. External text never becomes executable markup.
window.Content=(()=>{
 const prefix=window.InspirationRuntime?.localPilot?'inspiration-pilot:':'inspiration:';
 const key=prefix+'content-v1',savedKey=prefix+'saved-content-v1',readerKey=prefix+'reader-v1';
 const empty=()=>({schemaVersion:1,mode:'live',updatedAt:null,stories:[],tools:[],digests:{},tldrIssues:{},status:'loading'});
 const valid=x=>x?.schemaVersion===1&&Array.isArray(x.stories)&&Array.isArray(x.tools)&&x.digests&&typeof x.digests==='object';
 function read(k,f){try{return JSON.parse(localStorage.getItem(k))||f}catch{return f}}
 let snapshot=read(key,null);if(!valid(snapshot))snapshot=empty();
 // Keep a bookmark, its displayed snapshot and its passages in one storage write.
 // Only fall back to the two older keys before the first successful edit.
 function readLibrary(){
  const data=JSON.parse(localStorage.getItem(readerKey)??'null');
  if(data!==null){
   if(typeof data!=='object'||Array.isArray(data))throw Error('Invalid reader data');
   // Fail closed on damaged records so opening the reader cannot overwrite them.
   for(const [id,entry] of Object.entries(data)){
    if(!entry||typeof entry!=='object'||Array.isArray(entry)
      ||(entry.item!=null&&entry.item.id!==id)
      ||('events' in entry&&!Array.isArray(entry.events))
      ||('clips' in entry&&(!Array.isArray(entry.clips)||entry.clips.some(c=>
        typeof c?.clipId!=='string'||typeof c.text!=='string'||typeof c.from!=='string')))){
     throw Error('Invalid reading record');
    }
   }
   return data;
  }
  const old=JSON.parse(localStorage.getItem(savedKey)??'{}');
  const ids=JSON.parse(localStorage.getItem(prefix+'bookmarks')??'null')??Object.keys(old);
  return Object.fromEntries(ids.filter(id=>typeof id==='string').map(id=>{
   const item=old[id]?.id===id?readingSnapshot(old[id]):null;
   return [id,{bookmarked:true,item}];
  }));
 }
 let library={};
 try{library=readLibrary()}catch{/* Leave inaccessible records untouched. */}
 function record(id){return Object.hasOwn(library,id)?library[id]:{}}
 function bookmarkIds(){return Object.keys(library).filter(id=>library[id].bookmarked)}
 function savedItems(){return Object.values(library).filter(entry=>entry.bookmarked&&entry.item).map(entry=>entry.item)}
 function readingSnapshot(item){
  const fields=['id','collection','category','name','title','english','source','sourceId','author','authors',
   'url','originalUrl','publishedAt','articlePublishedAt','collectedAt','sourceUpdatedAt','version','evidence',
   'selectionDate','excerptTruncated','contentKind','doi','indexUrl','originalAbstract','abstractComplete',
   'excerptKind','license','coverConfirmed','coverEvidenceUrl','issueMonth','editorialText','relatedUrl',
   'relatedLabel','fullName','pushedAt','stars','forks','topics','readmeExcerpt','readmeSha','scoring',
   'readingHint','bodyHash','archive'];
  const copy=Object.fromEntries(fields.filter(k=>item[k]!=null).map(k=>[k,item[k]]));
  const summary=window.SummaryClient?.cached(item);
  if(item.collection==='bloggers'){
   if(summary)copy.fullSummary=summary;
  }else{
   if(item.summary)copy.summary=item.summary;
   if(summary)copy.generatedSummary={text:summary.text,model:summary.model,basis:summary.basis,generatedAt:summary.generatedAt};
  }
  return copy;
 }
 function edit(id,change){
  if(!id||typeof id!=='string')return false;
  try{
   const next=readLibrary();
   const entry=change(Object.hasOwn(next,id)?next[id]:{});
   if(entry.bookmarked||entry.clips?.length||entry.events?.length)next[id]=entry;
   else delete next[id];
   localStorage.setItem(readerKey,JSON.stringify(next));
   library=next;
   return true;
  }catch{return false}
 }
 function feedback(id){
  const entry=record(id);
  return {bookmarked:!!entry.bookmarked,clips:entry.clips||[],vote:entry.events?.at(-1)?.vote||'neutral',savedAt:entry.savedAt};
 }
 function revision(item){return item.bodyHash||item.readmeSha||item.sourceUpdatedAt||item.version||item.pushedAt||item.selectionDate||null}
 function remember(id,on,displayed,clip){
  const item=displayed||[...articles(snapshot),...snapshot.tools].find(x=>x.id===id);
  if(on&&item?.id!==id)return false;
  return edit(id,entry=>{
   entry.bookmarked=on;
   if(!on){
    if(!entry.clips?.length){delete entry.item;delete entry.savedAt}
    return entry;
   }
   const now=new Date().toISOString();
   entry.savedAt??=now;
   entry.item??=readingSnapshot(item);
   if(clip){
    const {text,from}=clip;
    if(!text?.trim()||!from)throw Error('Missing passage');
    entry.clips??=[];
    if(!entry.clips.some(c=>c.text===text&&c.from===from)){
     entry.clips.push({clipId:id+'-'+(entry.clips.length+1),text,from,savedAt:now,version:revision(item)});
    }
   }
   return entry;
  });
 }
 function vote(item,kind){
  if(!['like','dislike'].includes(kind))return false;
  return edit(item.id,entry=>{
   entry.events??=[];
   const last=entry.events.at(-1),votedAt=new Date().toISOString();
   const vote=last?.vote===kind?'neutral':kind;
   entry.events.push({eventId:item.id+'-'+votedAt+'-'+entry.events.length,vote,votedAt,
    replaces:last?.eventId||null,version:revision(item)});
   // A vote has its own provenance and never creates a bookmark.
   entry.voteItem={id:item.id,collection:item.collection,title:item.title||item.fullName||item.name,
    source:item.source||item.fullName,url:item.originalUrl||item.url,publishedAt:item.publishedAt};
   return entry;
  });
 }
 function exportBookmarks(current){
  const ids=bookmarkIds(),items=[],missingIds=[];
  for(const id of ids){
   const entry=record(id),item=entry.item||current.find(x=>x.id===id);
   if(!item){missingIds.push(id);continue}
   items.push({...(entry.item||readingSnapshot(item)),savedAt:entry.savedAt||null,clips:entry.clips||[]});
  }
  return {version:2,prototype:false,total:ids.length,missingIds,items};
 }
 window.addEventListener('storage',event=>{
  if(event.key!==readerKey&&event.key!==null)return;
  try{library=readLibrary()}catch{return}
  document.dispatchEvent(new Event('reader-update'));
 });
 function persist(k,v){try{localStorage.setItem(k,JSON.stringify(v))}catch{document.dispatchEvent(new Event('content-storage-warning'))}}
 function cache(data){
  const dates=Object.keys(data.digests).sort().slice(-3),digests=Object.fromEntries(dates.map(d=>[d,data.digests[d]])),ids=new Set(Object.values(digests).flatMap(d=>d.items.map(i=>i.eventId)));
  const tldrDates=Object.keys(data.tldrIssues||{}).sort().slice(-3);
  const tldrIssues=Object.fromEntries(tldrDates.map(d=>[d,data.tldrIssues[d]]));
  const reduced={...data,tldrIssues,digests,stories:data.stories.filter(x=>ids.has(x.id)||(data.recommendations?.medicine||[]).some(p=>p.id===x.id)),tools:data.tools.slice(0,40)};
  // Keep all ten links even when a long transcript would crowd out the reading cache.
  let size=JSON.stringify(reduced).length;
  if(size>=1_500_000&&data.bloggers?.items){
   const items=data.bloggers.items.slice();
   for(let i=items.length-1;i>=0&&size>=1_500_000;i--){
    const {originalBlocks,...link}=items[i];
    if(!originalBlocks)continue;
    size-=JSON.stringify(items[i]).length-JSON.stringify(link).length;
    items[i]=link;
   }
   reduced.bloggers={...data.bloggers,items};
   reduced.status='cached';
  }
  if(size<1_500_000)persist(key,reduced);
 }
 function notify(reason='refresh'){const event=new CustomEvent('content-update',{detail:snapshot});event.refreshReason=reason;document.dispatchEvent(event)}
 async function enrich(){if(!window.SummaryClient)return;const before=snapshot,data=await window.SummaryClient.enrich(before);if(snapshot!==before||data===before)return;snapshot=data;cache(snapshot);notify()}
 async function json(path){const target=window.InspirationRuntime?.contentMode==='static'?new URL('data/'+path.replace(/^\/api\//,'')+'.json',document.baseURI):new URL('.'+path,document.baseURI);const response=await fetch(target,{cache:'no-store',signal:AbortSignal.timeout(12000)});if(!response.ok)throw Error('Content unavailable');return response.json()}
 let refreshing=null,lastAttempt=0,resumeRequested=false;
 function refresh({reason='refresh'}={}){
  if(reason==='resume')resumeRequested=true;
  if(refreshing)return refreshing;
  lastAttempt=Date.now();
  refreshing=(async()=>{try{const data=await json('/api/content');if(!valid(data))throw Error('Invalid content');snapshot=data;cache(snapshot);notify(resumeRequested?'resume':reason);void enrich()}catch{snapshot={...snapshot,status:snapshot.updatedAt?'cached':'unavailable'};notify(resumeRequested?'resume':reason)}finally{refreshing=null;resumeRequested=false}})();
  return refreshing;
 }
 function refreshVisible(reason='resume'){
  if(document.hidden||window.navigator?.onLine===false||(!refreshing&&Date.now()-lastAttempt<30000))return;
  return refresh({reason});
 }
 function articles(data){
  return [...data.stories,...(data.bloggers?.items||[]),...Object.values(data.tldrIssues||{}).flatMap(i=>i.items)];
 }
 const loading=new Set();
 async function ensure(route){
  let path;if(/^news\/\d{4}-\d{2}-\d{2}$/.test(route)&&!snapshot.digests[route.slice(5)])path='/api/digests/'+route.slice(5);
  else if(/^(story|tool)\/[\w-]+$/.test(route)&&![...articles(snapshot),...snapshot.tools,...savedItems()].some(x=>x.id===route.split('/')[1]))path='/api/items/'+route.split('/')[1];
  if(!path||loading.has(path))return;loading.add(path);
  try{const data=await json(path);if(path.includes('/digests/')){snapshot.digests[data.date]=data;for(const s of data.stories)if(!snapshot.stories.some(x=>x.id===s.id))snapshot.stories.push(s)}else{const list=data.collection==='tools'?snapshot.tools:snapshot.stories;list.push(data)}notify();void enrich()}catch{/* Missing/uncached dates remain explicit empty states. */}finally{loading.delete(path)}
 }
 function clear(){window.SummaryClient?.clear();try{localStorage.removeItem(key)}catch{};snapshot=empty()}
 function reset(){
  try{for(const id of [savedKey,prefix+'bookmarks',readerKey])localStorage.removeItem(id)}catch{return false}
  clear();library={};return true;
 }
 document.addEventListener('DOMContentLoaded',()=>void refresh({reason:'resume'}),{once:true});window.addEventListener('online',()=>void refresh({reason:'resume'}));
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)void refreshVisible()});
 window.addEventListener('pageshow',()=>void refreshVisible());window.addEventListener('focus',()=>void refreshVisible());
 window.setInterval?.(()=>void refreshVisible('resume'),300000);
 return {get snapshot(){return snapshot},get saved(){return savedItems()},get bookmarks(){return bookmarkIds()},
  refresh,ensure,remember,feedback,vote,exportBookmarks,clear,reset};
})();
