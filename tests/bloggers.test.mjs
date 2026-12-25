import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import vm from 'node:vm';
import {bloggerSources} from '../server/config.mjs';
import {bloggerPost,bloggerCoverage} from '../server/bloggers.mjs';
import {collect,parseFeed} from '../server/pipeline.mjs';
import {readState,writeState} from '../server/store.mjs';
import {contentView,createApi} from '../server/api.mjs';
import {buildPages} from '../scripts/build-pages.mjs';

const feed={id:'blog-test',url:'https://author.example/feed',name:'Author'};
const now='2026-12-13T01:00:00.000Z';
const stamp=i=>new Date(Date.parse('2026-12-13T00:00:00Z')-i*3600000).toISOString();
const post=(i,tag='')=>`<item><title>Post ${i}</title><link>https://author.example/${i}${tag}</link><pubDate>${stamp(i)}</pubDate><description>Original ${i}</description></item>`;
const rss=body=>'<rss><channel>'+body+'</channel></rss>';

test('hosted summaries read a matching publisher body privately, and stop on a restricted feed',()=>{
 const run=`from scripts import blogger_job as job, fetch_article as fetch
import json,sys
from unittest.mock import Mock
urls=json.load(sys.stdin)
assert all('https://'+host+'/feed' in urls for host in fetch.FEED_HOSTS)
url='https://filwd.substack.com/p/example'
row=dict(url=url,id=fetch.fetch_article({'url':url})['articleId'],collection='bloggers',
         source='FILWD',title='Example',publishedAt='2026-12-16T00:00:00.000Z')
body=('<p>'+'Private evidence from the author. '*6+'</p>')*3
xml=('<rss xmlns:content="http://purl.org/rss/1.0/modules/content/"><channel><item>'+
     '<link>'+url+'</link><title>Example</title><pubDate>'+row['publishedAt']+'</pubDate>'+
     '<content:encoded><![CDATA['+body+']]></content:encoded></item></channel></rss>')
deny=Mock(side_effect=AssertionError('unexpected outbound request'))
read=Mock(side_effect=[('https://filwd.substack.com/feed',xml),fetch.StopFetch('restricted','http_403')])
for _ in range(2):
 job.run('audit',feed=lambda:[row],get=deny,get_feed=read,post=deny,public=lambda *args:{'items':[]},
         report=lambda report:print(json.dumps(report)))
deny.assert_not_called()`;
 const log=execFileSync('python3',['-B','-c',run],{
  cwd:new URL('../',import.meta.url),encoding:'utf8',input:JSON.stringify(bloggerSources.map(f=>f.url))
 });
 assert.doesNotMatch(log,/Private evidence/);
 const [full,blocked]=log.trim().split('\n').map(line=>JSON.parse(line));
 assert.deepEqual([full.sourceType,full.extraction,full.paragraphs],['feed','ready',3]);
 assert.deepEqual([blocked.status,blocked.feedReason,blocked.pageStatus],['no_full_text','http_403','not_requested']);
});

test('fifteen distinct blog feeds, Atom dates, unsafe URLs, and explicit subscriber walls',async()=>{
 assert.equal(bloggerSources.length,15);
 assert.equal(new Set(bloggerSources.map(f=>f.url)).size,bloggerSources.length);
 assert.equal(new Set(bloggerSources.map(f=>f.id)).size,bloggerSources.length);
 const [atom]=await parseFeed('<feed><entry><title>A &amp;amp; B</title><published>2026-12-12T23:59:59Z</published><link href="https://author.example/post"/><summary>&lt;b&gt;hello&lt;/b&gt;</summary></entry></feed>','bloggers');
 const item=bloggerPost(atom,feed,now);
 assert.equal(item.summary,undefined);assert.equal(item.title,'A & B');
 const [short]=await parseFeed('<feed><entry><summary>A complete short post must stay private.</summary></entry></feed>','bloggers');
 assert.ok(!short.readingHint);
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
 // A pre-upgrade shelf gets one chance to collect hints on the same day.
 delete state.bloggers.hintVersion;
 await writeState(state,dir);
 await collect(opts);await collect(opts);
 assert.equal(calls,2);
 const next={...opts,now:'2026-12-14T00:00:00.000Z'};
 body=rss(post(0)+post(1));
 const rotated=await collect(next);assert.equal(rotated.bloggers.added,1);
 assert.equal(calls,3);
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
 assert.match(render(teaser),/Reading guide[\s\S]*Title only/);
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

test('only a full-text summary may appear under Summary, even with old descriptions cached',async()=>{
 const item={id:'blog-9e0728d502ea8e6f837a0ea4',collection:'bloggers',source:'Jeff Geerling',
  title:'The Xserve RAID Battery Module has an iBook G3 battery inside',
  url:'https://www.jeffgeerling.com/blog/2026/xserve-raid-battery-module-ibook-battery',publishedAt:'2026-12-14T22:47:00.000Z',
  blogBrief:{text:'Old brief'},feedDescription:'Old blurb',summary:'Unverified'};
 const code=await readFile('app/app.js','utf8');
 const location={hash:'#story/'+item.id},window={SummaryClient:{cached:()=>undefined}};
 const ctx={URL,icon:()=>'',window,location,stories:[item],reading:[item.id],returnRoute:'bloggers',bookmark:()=>'',newsDateText:()=>''};
 const {detail,refreshBlogReading}=vm.runInNewContext(
  code.slice(code.indexOf('const esc='),code.indexOf('const storagePrefix='))+
  code.slice(code.indexOf('function safeLink'),code.indexOf('function dateText'))+
  code.slice(code.indexOf('function currentReadingItem'),code.indexOf('function isPaper'))+
  code.slice(code.indexOf('function detail('),code.indexOf('function applyContent('))+
  ';({detail,refreshBlogReading})',ctx);
 const html=detail(item.id,false);
 assert.equal(html.split(item.url).length,2);
 assert.doesNotMatch(html,/Old brief|Old blurb|Unverified|<h2>Summary/);
 const slot={isConnected:true,dataset:{blogSummary:item.id},querySelector:()=>null},container={querySelector:()=>slot};
 window.SummaryClient.lookup=async()=>({scope:'full',summary:'Fresh text & findings'});
 await refreshBlogReading(container,item);
 assert.match(slot.innerHTML,/<h2>Summary<\/h2>.*Fresh text &amp; findings/);
 window.SummaryClient.lookup=async()=>{throw Error('offline')};
 await refreshBlogReading(container,item);assert.match(slot.innerHTML,/Fresh text/);
 slot.dataset.blogState='loading';
 await refreshBlogReading(container,item);
 assert.doesNotMatch(slot.innerHTML,/Old brief|Old blurb|Unverified|Could not load/);
 assert.match(slot.innerHTML,/Reading guide[\s\S]*hardware[\s\S]*Summary service unavailable/);
 window.SummaryClient.lookup=async()=>undefined;
 await refreshBlogReading(container,item);assert.match(slot.innerHTML,/No full-text summary/);
 window.SummaryClient.lookup=async()=>{location.hash='#story/other';return {summary:'Late result'}};
 await refreshBlogReading(container,item);assert.doesNotMatch(slot.innerHTML,/Late result/);
});

test('public reading guides use a short publisher description or headings and never republish the post',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'inspiration-guide-')),out=join(dir,'site');
 t.after(()=>rm(dir,{recursive:true,force:true}));
 const deck='Do longer tasks predict success in daily work?';
 const article=(i,description,body)=>post(i).replace('Original '+i,'<![CDATA['+description+']]>')
  .replace('</item>','<encoded><![CDATA['+body+']]></encoded></item>');
 const privateBody='<p>Private paragraph.</p>'.repeat(40);
 const headings='<h2>Where time goes</h2><h3>Cache and memory</h3><h2>Extra heading</h2>';
 const body=rss(article(1,'<em>'+deck+'</em>',privateBody)+
  article(2,'Subscribe to get more posts by email',privateBody+'<aside><h2>Private sidebar</h2></aside>'+headings)+
  article(3,'<script>Private script</script>',privateBody)+article(4,'A truncated description that ends…',privateBody)+
  article(5,'This is much too long. '.repeat(50),'<form><h2>Private heading</h2></form>'));
 const opts={dir,now,scope:'bloggers',publicBuild:true,request:async()=>({body}),
  feedConfig:[],searchConfig:[],enrich:false,bloggerConfig:[feed]};
 await collect(opts);
 const {items}= (await readState(dir)).bloggers;
 assert.deepEqual(items[0].readingHint,{kind:'description',text:deck});
 assert.deepEqual(items[1].readingHint,{kind:'headings',text:'Where time goes · Cache and memory'});
 assert.equal(items[0].evidence,'feed-preview');
 assert.ok(items.slice(2).every(p=>!p.readingHint&&p.evidence==='title-only'));
 assert.doesNotMatch(JSON.stringify(items),/Private|Extra heading|Subscribe|truncated/);
 const report=await buildPages({dir,out,publicBuild:true,readSummary:async()=>{throw Error('timeout')}});
 assert.equal(report.bloggerLookupFailures,5);assert.equal(report.bloggerFeedPreviews,2);assert.equal(report.bloggerTitleOnly,3);
 const content=JSON.parse(await readFile(join(out,'data/content.json')));
 assert.deepEqual(content.bloggers.items,items);
 const single=JSON.parse(await readFile(join(out,'data/items/'+items[0].id+'.json')));
 assert.deepEqual(single,items[0]);
 const code=await readFile('app/app.js','utf8');
 const render=vm.runInNewContext(code.slice(code.indexOf('const esc='),code.indexOf('const storagePrefix='))+
  code.slice(code.indexOf('function blogSummary('),code.indexOf('function blogReading('))+';blogSummary');
 const html=render(single,null,'error');
 assert.ok(html.includes(deck));assert.doesNotMatch(html,/Could not load|<h2>Summary/);
 assert.match(render(items[1],null,'empty'),/Section titles/);
 assert.doesNotMatch(render({...single,readingHint:{kind:'description',text:'<img onerror=attack>'}},null,'empty'),/<img/);
 assert.doesNotMatch(render(single,{scope:'full',summary:'Verified result'},'ready'),/Reading guide|longer tasks/);
 const later='2026-12-13T02:05:00.000Z';
 await collect({...opts,now:later,request:async()=>({body:body.replace(deck,'A second question about the same experiment.')})});
 const changed=(await readState(dir)).bloggers;
 assert.equal(changed.updatedAt,later);assert.equal(changed.items[0].id,single.id);
 assert.match(changed.items[0].readingHint.text,/second question/);
});
