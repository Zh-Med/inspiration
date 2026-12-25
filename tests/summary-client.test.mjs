import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
const source=await readFile(new URL('../app/summary-client.js',import.meta.url),'utf8');
const item={id:'event-'+'a'.repeat(24),version:1,title:'Official title',summary:'Original excerpt',body:'Original excerpt',url:'https://example.com/news',publishedAt:'2026-11-15T00:00:00Z',evidence:'official-claim',collection:'news'};
const record={schemaVersion:1,id:item.id,version:1,title:item.title,sourceUrl:item.url,publishedAt:item.publishedAt,evidence:item.evidence,sourceText:item.body,basis:'source-excerpt',verification:'model-generated-not-independent-evidence',model:'deepseek-flash',text:'厂商声称改善性能。',generatedAt:new Date().toISOString()};
function setup(fetcher){const window={InspirationRuntime:{llmServiceUrl:'https://inspiration.landooomed.workers.dev'}};vm.runInNewContext(source,{window,fetch:fetcher,AbortSignal,Date});return window.SummaryClient}
test('only matching source revisions receive AI text; English originals and TLDR survive',async()=>{
 let calls=0;const client=setup(async(url,options)=>{calls++;assert.ok(url.endsWith('/summaries'));assert.equal(options.credentials,'omit');return {ok:true,json:async()=>({schemaVersion:1,items:[record]})}});
 const data={stories:[item,{...item,id:'tldr-test',collection:'tldr'}]},enriched=await client.enrich(data);
 assert.equal(enriched.stories[0].generatedSummary.text,record.text);assert.equal(enriched.stories[0].summary,item.summary);assert.equal(data.stories[0].generatedSummary,undefined);assert.equal(enriched.stories[1].generatedSummary,undefined);
 for(const changes of [{version:2},{body:'New excerpt'},{url:'https://other.example'},{publishedAt:'2026-11-14T00:00:00Z'}])assert.equal(client.matches({...item,...changes},record),false);
 assert.equal(client.matches(item,{...record,basis:'full-article'}),false);
 assert.equal(client.matches(item,{...record,text:'�'}),false);
 assert.equal(client.matches(item,{...record,generatedAt:'invalid'}),false);
 await client.enrich(data);assert.equal(calls,1);
});
test('network errors preserve reading data and service status is candid',async()=>{
 const client=setup(async()=>{throw Error('offline')});const data={stories:[item]};assert.equal(await client.enrich(data),data);assert.match(await client.status(),/service unavailable/);
 const disabled=setup(async()=>({ok:true,json:async()=>({mode:'news-summaries',enabled:false})}));assert.match(await disabled.status(),/not enabled/);
});
test('article lookup accepts analysis only for this revision and falls back to the item endpoint',async()=>{
 const v2={...record,schemaVersion:2,collection:'news',basis:'article-passages',impact:'可能改变比较方法。'};
 const paths=[];
 const client=setup(async url=>{paths.push(url);return {ok:true,json:async()=>({schemaVersion:1,items:url.includes('?id=')?[v2]:[]})}});
 assert.equal((await client.lookup(item)).impact,v2.impact);
 assert.equal(client.cached(item).id,item.id);
 assert.ok(paths.at(-1).endsWith('?id='+item.id));
 assert.equal(client.matches({...item,sourceUpdatedAt:'2026-11-22'},v2),false);
 assert.equal(client.cached({...item,id:'other'}),undefined);
 assert.equal(client.matches(item,{...v2,model:'codex-preview'}),false);
 client.clear();assert.equal(client.cached(item),undefined);
});

const blog={collection:'bloggers',id:'blog-'+'3'.repeat(24),url:'https://author.example/p/story',publishedAt:'2026-01-01T00:00:00Z'};
const full={schemaVersion:1,collection:'bloggers',id:blog.id,articleId:blog.id,originalUrl:blog.url+'/',
 model:'V4.1-Flash-1214',rulesVersion:'en-blog-v2',scope:'full',generatedAt:new Date().toISOString(),
 coverage:{paragraphs:2,chunks:1},refs:['p1'],summary:'An English summary of the article.',bodyHash:'a'.repeat(64),version:'b'.repeat(64)};
function blogClient(fetch,storage=new Map()){
 const window={InspirationRuntime:{llmServiceUrl:'https://inspiration.landooomed.workers.dev'}};
 const localStorage={getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)};
 vm.runInNewContext(source,{window,fetch,localStorage,URL,AbortSignal,Date});
 return window.SummaryClient;
}
test('v8 blog lookups use only the ID endpoint and share pending requests and cached English text',async()=>{
 const paths=[],storage=new Map();
 const client=blogClient(async(url,options)=>{
  paths.push(url);assert.equal(options.credentials,'omit');
  return {ok:true,json:async()=>({schemaVersion:1,items:[full]})};
 },storage);
 const [a,b]=await Promise.all([client.lookup(blog),client.lookup(blog)]);
 assert.equal(a.summary,full.summary);assert.equal(b.summary,full.summary);
 assert.deepEqual(paths,['https://inspiration.landooomed.workers.dev/summaries?id='+blog.id]);
 const offline=blogClient(async()=>{throw Error('offline')},storage);
 assert.equal(offline.cached(blog).summary,full.summary);
 await assert.rejects(offline.lookup(blog),/offline/);
 offline.clear();assert.equal(offline.cached(blog),undefined);
});
test('blog checks reject unrelated, stale and malformed records and distinguish empty results',async()=>{
 const client=blogClient(async()=>({ok:true,json:async()=>({schemaVersion:1,items:[]})}));
 assert.equal(await client.lookup(blog),undefined);
 for(const change of [{collection:'news'},{id:'other'},{articleId:'other'},{scope:'excerpt'},
  {originalUrl:blog.url+'s'},{originalUrl:'https://other.example/p/story/'},{originalUrl:blog.url+'?x'},
  {rulesVersion:'other'},{version:'bad'},{coverage:null},{refs:[]},{refs:['p3']},{model:'manual'},{generatedAt:'2020-01-01'},{summary:' '},{summary:'<img onerror=attack>'}]){
  assert.equal(client.matches(blog,{...full,...change}),false,JSON.stringify(change));
 }
 assert.equal(client.matches({...blog,bodyHash:'b'.repeat(64)},full),false);
 assert.equal(client.matches({...blog,sourceUpdatedAt:new Date(Date.now()+1000).toISOString()},full),false);
 assert.equal(client.matches(item,full),false);
});

test('Vision shortcut is hidden while its panel and trigger remain wired',async()=>{
 const [html,css,js]=await Promise.all(['index.html','style.css','provider-settings.js'].map(file=>readFile(new URL('../app/'+file,import.meta.url),'utf8')));
 assert.match(html,/<button[^>]*id="provider-button"[^>]*\bhidden\b/);
 assert.match(css,/\.provider-shortcut\[hidden\]\s*\{\s*display:\s*none/);
 assert.match(html,/id="provider-panel"/);
 assert.match(js,/#provider-button/);
});

test('static Blogger snapshots include only verified full records and work offline',async t=>{
 const {mkdtemp,rm,readFile}=await import('node:fs/promises');
 const {tmpdir}=await import('node:os');
 const {join}=await import('node:path');
 const {buildPages}=await import('../scripts/build-pages.mjs');
 const {emptyState,writeState}=await import('../server/store.mjs');
 const dir=await mkdtemp(join(tmpdir(),'blog-snapshot-')),out=join(dir,'site');
 t.after(()=>rm(dir,{recursive:true,force:true}));
 const items=['3','4','5','6','7'].map(c=>({...blog,id:'blog-'+c.repeat(24),originalBlocks:['PRIVATE'],feedDescription:'UNVERIFIED',blogBrief:{text:'OLD'},fullSummary:full}));
 await writeState({...emptyState(),updatedAt:new Date().toISOString(),bloggers:{items}},dir);
 const report=await buildPages({dir,out,publicBuild:true,readSummary:async id=>{
  if(id===items[1].id)return {...full,id,articleId:id,scope:'excerpt'};
  if(id===items[2].id)throw Error('unavailable');
  if(id===items[3].id)return undefined;
  if(id===items[4].id)return {...full,id,articleId:id,rulesVersion:'en-blog-v3',inputBytes:76153,body:'PRIVATE'};
  return {...full,privateNotes:'PRIVATE',coverage:{...full.coverage,body:'PRIVATE'}};
 }});
 assert.equal(report.bloggerFullSummaries,2);assert.equal(report.bloggerMissingSummaries,3);
 assert.equal(report.bloggerLookupFailures,2);
 const content=await readFile(join(out,'data/content.json'),'utf8');
 assert.doesNotMatch(content,/PRIVATE|UNVERIFIED|OLD/);
 const published=JSON.parse(content).bloggers.items;
 assert.deepEqual(published[0].fullSummary,full);
 assert.equal(published.slice(1,4).some(p=>p.fullSummary),false);
 const client=blogClient(async()=>{throw Error('offline')});
 const direct=published[4].fullSummary;
 assert.equal(direct.inputBytes,76153);
 assert.ok(!('refs' in direct || 'coverage' in direct));
 assert.equal(client.cached(published[4]).summary,full.summary);
 for(const inputBytes of [undefined,0,1.5,256001])assert.equal(client.matches(published[4],{...direct,inputBytes}),false);
 assert.equal(client.cached(published[0]).summary,full.summary);
 assert.equal(client.cached({...published[0],fullSummary:{...full,scope:'excerpt'}}),undefined);
});

test('a rejected generation is separate from an absent record or an unreadable response',async()=>{
 for(const [body,reason] of [
  [{schemaVersion:1,items:[],generationStatus:'rejected'},/Summary rejected/],
  [{schemaVersion:1,items:[{...full,scope:'excerpt'}]},/No matching blog revision/],
  [{schemaVersion:7,items:[]},/Invalid summaries/]
 ]){
  const client=blogClient(async()=>({ok:true,json:async()=>body}));
  await assert.rejects(client.lookup(blog),reason);
  assert.equal(client.cached(blog),undefined);
 }
});
