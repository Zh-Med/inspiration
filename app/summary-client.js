// Both endpoints expose public, precomputed results. No clicks start a model job.
 function articleUrl(value){
  try{
   const u=new URL(value);
   if(u.protocol!=='https:'||u.username||u.password)return null;
   u.pathname=u.pathname.replace(/\/$/,'');
   return u.href;
  }catch{return null}
 }
 function blogMatches(item,r){
  if(!item||item.collection!=='bloggers'||!r||r.id!==item.id)return false;
  const age=Date.now()-Date.parse(r.generatedAt);
  const {paragraphs,chunks}=r.coverage||{};
  const url=articleUrl(item.url);
  const legacy=r.rulesVersion==='en-blog-v2'&&
   Number.isInteger(paragraphs)&&paragraphs>0&&paragraphs<=1024&&
   Number.isInteger(chunks)&&chunks>=1&&chunks<=32&&
   Array.isArray(r.refs)&&r.refs.length>0&&r.refs.length<=paragraphs&&
   r.refs.every(ref=>typeof ref==='string'&&/^p[1-9]\d*$/.test(ref)&&Number(ref.slice(1))<=paragraphs);
  const direct=r.rulesVersion==='en-blog-v3'&&Number.isInteger(r.inputBytes)&&r.inputBytes>0&&r.inputBytes<=256000;
  return r.schemaVersion===1&&r.collection==='bloggers'&&r.articleId===item.id&&
   /^blog-[a-f0-9]{24}$/.test(item.id)&&!!url&&articleUrl(r.originalUrl)===url&&
   r.scope==='full'&&(legacy||direct)&&r.model==='V4.1-Flash-1214'&&
   /^[a-f0-9]{64}$/.test(r.bodyHash)&&/^[a-f0-9]{64}$/.test(r.version)&&
   (!item.bodyHash||item.bodyHash===r.bodyHash)&&
   age>=-300000&&age<30*86400000&&
   ![item.publishedAt,item.sourceUpdatedAt].some(d=>Date.parse(d)>Date.parse(r.generatedAt))&&
   typeof r.summary==='string'&&r.summary.length<=1600&&/[a-z]{2}/i.test(r.summary)&&
   !/<[^>]+>|https?:\/\/|\ufffd/i.test(r.summary);
 }
// The static builder and PWA apply the same acceptance rules.
if(typeof module!=='undefined'&&module.exports)module.exports={blogMatches};
else window.SummaryClient=(()=>{
 const origin='https://inspiration.landooomed.workers.dev';
 const cacheKey='inspiration:article-readings-v2';
 const bases=new Set(['source-excerpt','article-passages','readme-excerpt','paper-abstract']);
 const blogRequests=new Map();
 let pending=null,records=[],loadedAt=0;
 let cache=[];
 try {
  const saved=JSON.parse(localStorage.getItem(cacheKey));
  if(Array.isArray(saved))cache=saved.slice(0,30);
 }catch{}
 function preview(){return window.InspirationRuntime?.phonePreview===true}
 async function get(path){
  if(window.InspirationRuntime?.llmServiceUrl!==origin)throw Error('Summary service not configured');
  const target=preview()?'./reading-api'+path:origin+path;
  const response=await fetch(target,{cache:'no-store',credentials:'omit',redirect:'error',signal:AbortSignal.timeout(10000)});
  if(!response.ok)throw Error('Summary service unavailable');
  try{return await response.json()}catch{throw Error('Invalid summaries')}
 }
 function unpack(data){
  if(data?.schemaVersion!==1||!Array.isArray(data.items)||data.items.length>30)throw Error('Invalid summaries');
  return data.items;
 }
 async function list(){
  if(Date.now()-loadedAt<60000)return records;
  if(!pending)pending=get('/summaries').then(data=>{records=unpack(data);loadedAt=Date.now();return records}).finally(()=>{pending=null});
  return pending;
 }
 function matches(item,r){
  if(item?.collection==='bloggers')return !!r&&r.id===item.id&&blogMatches(item,r);
  if(!item||!r||r.id!==item.id||r.verification!=='model-generated-not-independent-evidence')return false;
  const tool=item.collection==='tools',tldr=item.collection==='tldr';
  const text=String(tool?item.readmeExcerpt||item.summary||'':item.body||item.summary||'').trim().slice(0,2200);
  const version=tool?item.pushedAt:tldr?item.selectionDate:item.version;
  if(r.version!==version||r.title!==String(item.title||item.fullName||item.name||'').slice(0,300)||
     r.sourceUrl!==(tldr?item.originalUrl||item.url:item.url)||r.sourceText!==text||
     r.publishedAt!==(item.publishedAt||null)||r.evidence!==item.evidence)return false;
  const age=Date.now()-Date.parse(r.generatedAt);
  if(!Number.isFinite(age)||age < -300000||age>=30*86400000||typeof r.text!=='string'||
     !r.text.trim()||r.text.includes('\ufffd')||r.text.length>2000)return false;
  if(r.schemaVersion===1)return !tool&&!tldr&&r.model==='deepseek-flash'&&r.basis==='source-excerpt';
  return r.schemaVersion===2&&r.collection===item.collection&&(r.revision||null)===(tool?item.readmeSha||null:item.sourceUpdatedAt||null)&&bases.has(r.basis)&&
    (r.model==='deepseek-flash'||(preview()&&r.model==='codex-preview'))&&
    typeof r.impact==='string'&&r.impact.length<=900&&!r.impact.includes('\ufffd');
 }
 function best(item,items){return items.filter(r=>matches(item,r)).sort((a,b)=>b.schemaVersion-a.schemaVersion||Date.parse(b.generatedAt)-Date.parse(a.generatedAt))[0]}
 function remember(record){
  cache=[record,...cache.filter(r=>r.id!==record.id)].slice(0,30);
  try{localStorage.setItem(cacheKey,JSON.stringify(cache))}catch{}
 }
 function cached(item){return best(item,item?.collection==='bloggers'?[item.fullSummary,...cache]:cache)}
 // The v8 list contains legacy notes only. A blog record is available by ID.
 async function lookupBlog(item){
  if(!/^blog-[a-f0-9]{24}$/.test(item.id))throw Error('Invalid blog ID');
  const id=item.id;
  if(!blogRequests.has(id)){
   const request=get('/summaries?id='+id).then(data=>{
    const items=unpack(data);
    if(!items.length&&data.generationStatus==='rejected')throw Error('Summary rejected');
    return items;
   }).finally(()=>blogRequests.delete(id));
   blogRequests.set(id,request);
  }
  const items=await blogRequests.get(id);
  const fresh=best(item,items);
  if(items.length&&!fresh)throw Error('No matching blog revision');
  const result=best(item,[fresh,cached(item)]);
  if(result&&result===fresh)remember(result);
  return result;
 }
 async function lookup(item){
  if(item.collection==='bloggers')return lookupBlog(item);
  const batch=await list();
  let result=best(item,batch);
  if(!result)result=best(item,unpack(await get('/summaries?id='+encodeURIComponent(item.id))));
  result=best(item,[result,cached(item)]);
  if(result?.model==='codex-preview'){
   const excerpt=best(item,batch.filter(r=>r.schemaVersion===1));
   if(excerpt)result={...result,excerptSummary:excerpt.text};
  }
  if(result)remember(result);
  return result;
 }
 function clear(){records=[];cache=[];loadedAt=0;try{localStorage.removeItem(cacheKey)}catch{}}
 async function enrich(data){
  try{
   const items=await list();let changed=false;
   const stories=data.stories.map(item=>{
    const record=best(item,items.filter(r=>r.schemaVersion===1));
    if(!record||item.generatedSummary?.text===record.text)return item;
    changed=true;return {...item,generatedSummary:{text:record.text,model:record.model,generatedAt:record.generatedAt,basis:record.basis}};
   });
   return changed?{...data,stories}:data;
  }catch{return data}
 }
 async function status(){try{const h=await get('/health');if(!h.enabled&&h.mode==='bloggers')return 'New summaries paused. Published summaries remain available.';if(!h.enabled)return 'Summary service connected but not enabled';return h.lastRun?.status==='provider-failed'?'Generation paused. Saved summaries remain available.':'Summary service connected'}catch{return 'Summary service unavailable. Source excerpts remain available.'}}
 return {enrich,status,matches,cached,lookup,clear};
})();
