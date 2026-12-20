import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import vm from 'node:vm';
import {bloggerSources} from '../server/config.mjs';
import {bloggerPost,bloggerCoverage} from '../server/bloggers.mjs';
import {collect,parseFeed} from '../server/pipeline.mjs';
import {readState} from '../server/store.mjs';
import {contentView,createApi} from '../server/api.mjs';
import {buildPages} from '../scripts/build-pages.mjs';

const feed={id:'blog-test',url:'https://author.example/feed',name:'Author'};
const now='2026-12-13T01:00:00.000Z';
const stamp=i=>new Date(Date.parse('2026-12-13T00:00:00Z')-i*3600000).toISOString();
const post=(i,tag='')=>`<item><title>Post ${i}</title><link>https://author.example/${i}${tag}</link><pubDate>${stamp(i)}</pubDate><description>Original ${i}</description></item>`;
const rss=body=>'<rss><channel>'+body+'</channel></rss>';

test('fifteen distinct blog feeds, Atom dates, unsafe URLs, and explicit subscriber walls',async()=>{
 assert.equal(bloggerSources.length,15);
 assert.equal(new Set(bloggerSources.map(f=>f.url)).size,bloggerSources.length);
 assert.equal(new Set(bloggerSources.map(f=>f.id)).size,bloggerSources.length);
 const [atom]=await parseFeed('<feed><entry><title>A &amp;amp; B</title><published>2026-12-12T23:59:59Z</published><link href="https://author.example/post"/><summary>&lt;b&gt;hello&lt;/b&gt;</summary></entry></feed>','bloggers');
 const item=bloggerPost(atom,feed,now);
 assert.equal(item.summary,undefined);assert.equal(item.title,'A & B');
 for(const url of ['https://other.example/post','https://author.example@other.example','javascript:alert(1)'])assert.equal(bloggerPost({...atom,url},feed,now),null);
 const [paid]=await parseFeed(rss(post(1).replace('</item>','<encoded>For paid subscribers only.</encoded></item>')),'bloggers');
 assert.equal(bloggerPost(paid,feed,now),null);
 assert.equal(bloggerPost({...atom,publishedAt:'bad'},feed,now),null);
 assert.deepEqual(bloggerCoverage([item,{publishedAt:stamp(0)}],'2026-12-13',3),
  {days:3,through:'2026-12-13',articles:1,activeDays:1,emptyDates:['2026-12-11','2026-12-12'],longestGap:2});
});

test('blog connection resets use the URL allowlist and HTTP refusals never trigger fallback',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'inspiration-blog-retry-'));
 t.after(()=>rm(dir,{recursive:true,force:true}));
 // The test feed is outside the allowlist, so the fallback must stop before calling curl.
 for(const error of ['Network ECONNRESET','Network UND_ERR_CONNECT_TIMEOUT','HTTP 403','HTTP 429']){
  const request=async()=>{throw Error(error)};
  const run=await collect({dir,now,request,scope:'bloggers',feedConfig:[],searchConfig:[],enrich:false,bloggerConfig:[feed]});
  assert.deepEqual(run.failures,[{source:feed.id,error:error.startsWith('Network')?'Unknown blogger source':error}]);
 }
});

test('rolling ten survive failures and empty feeds, rotate at Beijing 08:00, and export independently',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'inspiration-blogs-'));
 t.after(()=>rm(dir,{recursive:true,force:true}));
 let calls=0,body=rss(Array.from({length:13},(_,i)=>post(i)).join('')+post(1,'?utm_source=news'));
 const request=async()=>{calls++;if(!body)throw Error('HTTP 403');return {body}};
 const opts={dir,now,request,feedConfig:[],searchConfig:[],enrich:false,bloggerConfig:[feed]};
 const first=await collect(opts);
 assert.equal(first.bloggers.coverage[0].articles,12);
 const state=await readState(dir),initial=state.bloggers.items;
 assert.deepEqual(initial.map(x=>x.title),Array.from({length:10},(_,i)=>'Post '+(i+1)));
 assert.equal(Object.keys(state.events).length,0);
 assert.equal(contentView(state,now).stories.length,0);
 await collect({...opts,now:'2026-12-13T23:59:59.000Z'});assert.equal(calls,1);
 const next={...opts,now:'2026-12-14T00:00:00.000Z'};
 body=rss(post(0)+post(1));
 const rotated=await collect(next);assert.equal(rotated.bloggers.added,1);
 assert.equal(calls,2);
 const after=(await readState(dir)).bloggers;
 assert.equal(after.items[0].title,'Post 0');assert.equal(after.items.length,10);
 assert.equal(after.items[1].firstSeenAt,now);
 assert.equal((await collect({...next,scope:'bloggers'})).bloggers.added,0);
 body=rss('');await collect({...next,scope:'bloggers'});
 body=null;const failure=await collect({...next,scope:'bloggers'});
 assert.equal(failure.failures.length,1);
 assert.deepEqual((await readState(dir)).bloggers,after);
 const out=join(dir,'site');
 await buildPages({dir,out});
 const data=JSON.parse(await readFile(join(out,'data/content.json'),'utf8'));
 assert.deepEqual(data.bloggers.items,after.items);
 const item=data.bloggers.items[0];
 assert.deepEqual(JSON.parse(await readFile(join(out,'data/items/'+item.id+'.json'),'utf8')),item);
 let result;
 await createApi({dir})({method:'GET'},{writeHead(s){assert.equal(s,200)},end(s){result=JSON.parse(s)}},new URL('http://localhost/api/items/'+item.id));
 assert.deepEqual(result,item);
});

test('removing a feed retires its cached tail even when the remaining feed is offline',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'inspiration-blog-roster-'));
 t.after(()=>rm(dir,{recursive:true,force:true}));
 const retired={id:'blog-old',name:'Old',url:'https://old.example/feed'};
 const request=async url=>({body:rss(url===feed.url?post(1):post(2).replace('author.example','old.example'))});
 const opts={dir,now,scope:'bloggers',feedConfig:[],searchConfig:[],enrich:false};
 await collect({...opts,request,bloggerConfig:[feed,retired]});
 const before=(await readState(dir)).bloggers;
 assert.deepEqual(before.items.map(item=>item.sourceId),[feed.id,retired.id]);
 const later='2026-12-13T01:10:00.000Z';
 await collect({...opts,now:later,request:async()=>{throw Error('offline')},bloggerConfig:[feed]});
 const after=(await readState(dir)).bloggers;
 assert.deepEqual(after.items,[before.items[0]]);
 assert.equal(after.updatedAt,later);
});

test('opening a post puts it after all unread posts without changing membership, including after reload',async()=>{
 const code=await readFile('app/app.js','utf8');
 const sort=vm.runInNewContext(code.slice(code.indexOf('function bloggerOrder'),code.indexOf('function selectShelf'))+';bloggerOrder');
 const items=Array.from({length:10},(_,i)=>({id:'blog-'+i,publishedAt:stamp(i)}));
 const seen=JSON.parse(JSON.stringify(['blog-0','blog-3','old-bookmark']));
 assert.deepEqual(sort(items,seen).map(x=>x.id),[1,2,4,5,6,7,8,9,0,3].map(i=>'blog-'+i));
 assert.equal(items[0].id,'blog-0');
 assert.deepEqual(sort(items,items.map(x=>x.id)),items);
});

test('cached blog reading survives offline relaunch, bookmarks outlive rotation and clearing the cache',async()=>{
 const code=await readFile('app/content.js','utf8'),memory=new Map();
 const item={id:'blog-post',collection:'bloggers',originalBlocks:[{kind:'paragraph',parts:['Original post']}]};
 const data={schemaVersion:1,updatedAt:now,status:'ok',stories:[],tools:[],digests:{},bloggers:{items:[item]}};
 const client=()=>{
  const ctx={window:{addEventListener(){}},document:{baseURI:'http://localhost/',addEventListener(){},dispatchEvent(){}},
   localStorage:{getItem:k=>memory.get(k),setItem:(k,v)=>memory.set(k,v),removeItem:k=>memory.delete(k)},
   AbortSignal,URL,CustomEvent:class{},fetch:async()=>({ok:true,json:async()=>data})};
  vm.runInNewContext(code,ctx);return ctx.window.Content;
 };
 const first=client();await first.refresh();
 const offline=client();assert.deepEqual(structuredClone(offline.snapshot.bloggers.items[0].originalBlocks),item.originalBlocks);
 const long={...item,id:'blog-long',originalBlocks:[{kind:'paragraph',parts:['x'.repeat(200000)]}]};
 data.bloggers.items=[item,...Array.from({length:9},(_,i)=>({...long,id:long.id+i}))];
 await first.refresh();
 const reduced=client().snapshot;
 assert.equal(reduced.bloggers.items.length,10);assert.equal(reduced.status,'cached');
 assert.ok(reduced.bloggers.items[0].originalBlocks);assert.equal(reduced.bloggers.items.at(-1).originalBlocks,undefined);
 assert.ok(first.snapshot.bloggers.items.at(-1).originalBlocks);
 offline.remember(item.id,true);data.bloggers.items=[];await offline.refresh();
 offline.clear();assert.equal(client().saved[0].id,item.id);
 offline.reset();assert.equal(client().saved.length,0);
});

test('the reader keeps full publisher paragraphs and safe links without rendering a blurb or HTML',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'inspiration-blog-reader-'));
 t.after(()=>rm(dir,{recursive:true,force:true}));
 const html='<h2>Research</h2><p>'+('Original text. '.repeat(80))+'<a href="/notes">notes</a></p>'+
  '<script>alert(1)</script><p><a href="javascript:alert(1)">untrusted link</a> &lt;img onerror=bad&gt;</p>'+
  '<pre>if a &lt; b:\n    print(a)</pre><blockquote>Last paragraph.</blockquote>';
 const xml=rss(post(1).replace('</item>','<encoded><![CDATA['+html+']]></encoded></item>')+post(2));
 const request=async()=>({body:xml});
 const opts={dir,now,request,scope:'bloggers',feedConfig:[],searchConfig:[],enrich:false,bloggerConfig:[feed]};
 const run=await collect(opts);
 assert.equal(run.bloggers.withOriginal,1);
 const [item,teaser]=(await readState(dir)).bloggers.items;
 assert.equal(item.textSource,'feed');assert.equal(teaser.evidence,'title-only');
 assert.equal(item.originalBlocks[1].parts[0].length,1200);
 assert.equal(JSON.stringify(item).includes('Original 1'),false);
 const code=await readFile('app/app.js','utf8');
 const render=vm.runInNewContext(code.slice(code.indexOf('const esc='),code.indexOf('const storagePrefix='))+
  code.slice(code.indexOf('function safeLink'),code.indexOf('function dateText'))+';blogReading',{URL,icon:()=>''});
 const output=render(item);
 assert.match(output,/<h2>Research<\/h2>/);assert.match(output,/Last paragraph\./);
 assert.match(output,/https:\/\/author.example\/notes/);
 assert.match(output,/if a &lt; b:\n    print/);
 assert.doesNotMatch(output,/<script|<img|javascript:|alert\(1\)/);
 assert.doesNotMatch(render({...teaser,summary:'old blurb'}),/old blurb|Source excerpt/);
 assert.doesNotMatch(render(teaser),/Read on Author|<a /);
 assert.match(render(teaser),/Loading English summary/);
 const out=join(dir,'site');await buildPages({dir,out});
 const exported=JSON.parse(await readFile(join(out,'data/items/'+item.id+'.json'),'utf8'));
 assert.deepEqual(exported.originalBlocks,item.originalBlocks);
});

test('public exports and collection history retain blog links without copying local bodies',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'inspiration-blog-public-'));
 t.after(()=>rm(dir,{recursive:true,force:true}));
 const request=async()=>({body:rss(post(1).replace('</item>','<encoded>Local body only</encoded></item>'))});
 const options={dir,now,scope:'bloggers',request,feedConfig:[],searchConfig:[],enrich:false,bloggerConfig:[feed]};
 await collect(options);
 const local=(await readState(dir)).bloggers.items[0];
 assert.ok(local.originalBlocks?.length);
 const out=join(dir,'site');
 const report=await buildPages({dir,out,publicBuild:true});
 assert.equal(report.bloggerItems,1);
 const item=JSON.parse(await readFile(join(out,'data/items/'+local.id+'.json'),'utf8'));
 assert.equal(item.url,local.url);
 assert.equal(item.evidence,'title-only');
 assert.ok(!item.originalBlocks&&!item.textSource);
 assert.deepEqual(JSON.parse(await readFile(join(out,'data/content.json'),'utf8')).bloggers.items,[item]);
 assert.deepEqual((await readState(dir)).bloggers.items,[local]);
 await collect({...options,publicBuild:true,scope:'news',bloggerConfig:[]});
 assert.deepEqual((await readState(dir)).bloggers.items,[item]);
 const run=await collect({...options,publicBuild:true});
 assert.equal(run.bloggers.withOriginal,0);
 assert.deepEqual((await readState(dir)).bloggers.items,[item]);
});

test('feed-only teasers use a scoped article body and skip navigation, comments and repeat requests',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'inspiration-blog-pages-'));
 t.after(()=>rm(dir,{recursive:true,force:true}));
 const jeff=bloggerSources.find(f=>f.id==='blog-jeff-geerling');
 const url='https://www.jeffgeerling.com/blog/2026/article';
 const calls=[];
 const request=async target=>{
  calls.push(target);
  return {body:target===jeff.url?rss(post(1).replace('https://author.example/1',url)):
   '<article><nav>Nav</nav><section class="body"><p>All the words.</p></section><p>Comments</p></article>'};
 };
 const opts={dir,now,request,scope:'bloggers',feedConfig:[],searchConfig:[],enrich:false,bloggerConfig:[jeff]};
 await collect(opts);await collect(opts);
 const item=(await readState(dir)).bloggers.items[0];
 assert.deepEqual(calls,[jeff.url,url+'/',jeff.url]);
 assert.equal(item.textSource,'page');
 assert.deepEqual(item.originalBlocks,[{kind:'paragraph',parts:['All the words.']}]);
});

test('a separate short description survives public builds, never a body, title echo, link or long excerpt',async()=>{
 const blurb='Here is a separate public description of the work.';
 const row=async(description,body)=>{
  const [record]=await parseFeed(rss(post(1).replace('Original 1',description).replace('</item>',body?'<encoded>'+body+'</encoded></item>':'</item>')),'bloggers');
  return bloggerPost(record,feed,now);
 };
 assert.equal((await row(blurb,'Private post')).feedDescription,blurb);
 assert.equal((await row(blurb,'')).feedDescription,undefined);
 assert.equal((await row(blurb,blurb+' More text')).feedDescription,undefined);
 for(const desc of ['Post 1',blurb.repeat(5),blurb+' https://example.org',blurb+' Subscribe now'])
  assert.equal((await row(desc,'Private post')).feedDescription,undefined);
});

test('public metadata alone renders an English brief and one source link before the Worker responds',async()=>{
 const post={id:'blog-9e0728d502ea8e6f837a0ea4',collection:'bloggers',source:'Jeff Geerling',
  title:'The Xserve RAID Battery Module has an iBook G3 battery inside',
  url:'https://www.jeffgeerling.com/blog/2026/xserve-raid-battery-module-ibook-battery',publishedAt:'2026-12-14T22:47:00.000Z'};
 const {emptyState}=await import('../server/store.mjs');
 const view=p=>contentView({...emptyState(),bloggers:{items:[p]}}).bloggers.items[0];
 const item=view(post);
 assert.ok(item.blogBrief.text.includes('12-inch'));
 assert.equal(view({...post,title:'Updated'}).blogBrief,undefined);
 assert.equal(view({...post,sourceUpdatedAt:'2027-01-01'}).blogBrief,undefined);
 const code=await readFile('app/app.js','utf8');
 const location={hash:'#story/'+post.id},window={SummaryClient:{cached:()=>undefined}};
 const ctx={URL,icon:()=>'',window,location,stories:[item],reading:[item.id],returnRoute:'bloggers',bookmark:()=>'',newsDateText:()=>''};
 const {detail,refreshBlogReading}=vm.runInNewContext(
  code.slice(code.indexOf('const esc='),code.indexOf('const storagePrefix='))+
  code.slice(code.indexOf('function safeLink'),code.indexOf('function dateText'))+
  code.slice(code.indexOf('function currentReadingItem'),code.indexOf('function isPaper'))+
  code.slice(code.indexOf('function detail('),code.indexOf('function applyContent('))+
  ';({detail,refreshBlogReading})',ctx);
 const html=detail(post.id,false);
 assert.equal(html.split(post.url).length,2);
 assert.match(html,/<h2>Summary<\/h2>/);assert.match(html,/12-inch/);
 const slot={isConnected:true,dataset:{blogSummary:item.id},querySelector:()=>null},container={querySelector:()=>slot};
 window.SummaryClient.lookup=async()=>({summary:'Fresh text & findings'});
 await refreshBlogReading(container,item);
 assert.match(slot.innerHTML,/<h2>Summary<\/h2>.*Fresh text &amp; findings/);
 window.SummaryClient.lookup=async()=>{throw Error('offline')};
 await refreshBlogReading(container,item);assert.match(slot.innerHTML,/12-inch/);
 await refreshBlogReading(container,post);assert.match(slot.innerHTML,/Could not load/);
 window.SummaryClient.lookup=async()=>undefined;
 await refreshBlogReading(container,post);assert.match(slot.innerHTML,/No English summary/);
 window.SummaryClient.lookup=async()=>{location.hash='#story/other';return {summary:'Late result'}};
 await refreshBlogReading(container,item);assert.doesNotMatch(slot.innerHTML,/Late result/);
});
