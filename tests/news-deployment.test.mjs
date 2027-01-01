import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,readFile,readdir,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import vm from 'node:vm';
import {parseFeed,mergeArticle,buildDigest} from '../server/pipeline.mjs';
import {normalizeArticle} from '../server/domain.mjs';
import {newsPriority,selectNews} from '../server/news-priority.mjs';
import {emptyState,writeState} from '../server/store.mjs';
import {buildPages,assets} from '../scripts/build-pages.mjs';
const now='2026-11-14T04:00:00.000Z';
const source={id:'official',name:'Publisher',evidence:'official-claim'};
const event=(title,i,extra={})=>normalizeArticle({title,url:`https://example.com/${i}`,publishedAt:'2026-11-12T13:48:00Z',excerpt:'Publisher announcement.',...extra},source,now);
test('official leadership and model launches survive a crowded research day',()=>{
 const ceo=event('NVIDIA Announces CEO Transition',1);
 const release=event('Introducing Claude Fable 5.2 and Claude Mythos 5.2',2);
 const papers=Array.from({length:25},(_,i)=>({...event('New brain research model '+i,i+3),sourceId:'papers',collection:'medicine',evidence:'preprint'}));
 const selected=selectNews([...papers,ceo,release]);
 assert.equal(selected[0].id,ceo.id);assert.ok(selected.some(e=>e.id===release.id));assert.equal(selected.filter(e=>e.collection==='medicine').length,3);
 assert.equal(newsPriority({...ceo,evidence:'title-only'}).major,false);
 assert.equal(newsPriority({...release,evidence:'publisher-claim'}).major,false);
});
test('newsroom parser retains card dates, excludes cross-origin links and ignores executable text',async()=>{
 const html=`<html><script>throw new Error('never run')</script><section><article><header><time>Nov 9, 2026</time></header><a href="/models/new"><h2>Introducing Model</h2><p>A publisher description sufficiently long for extraction.</p></a></article><article><time>Nov 10, 2026</time><a href="https://other.example.com/news"><h2>Other domain</h2></a></article><a href="/undated"><h2>Missing date</h2></a></section></html>`;
 const rows=await parseFeed(html,'newsroom','https://example.com/news');
 assert.equal(rows.length,1);assert.equal(rows[0].publishedAt,'2026-11-09');assert.equal(rows[0].publishedPrecision,'day');
 assert.equal(rows[0].url,'https://example.com/models/new');
 const detail=await parseFeed('<meta name="description" content="Publisher &amp; summary">','newsroom-article','https://example.com/news');assert.equal(detail[0].excerpt,'Publisher & summary');
});
test('late discovery backfills the original issue, not the current day',()=>{
 const state=emptyState(),e=event('Introducing Claude Fable 5.2',1,{publishedAt:'2026-11-09',publishedPrecision:'day'});mergeArticle(state,e);
 assert.equal(buildDigest(state,'2026-11-10',now).items[0].eventId,e.id);
 assert.equal(buildDigest(state,'2026-11-14',now).items.length,0);
 assert.equal(e.publishedPrecision,'day');
});
test('static export copies only public assets and records; works under a repository subpath',async()=>{
 const temp=await mkdtemp(join(tmpdir(),'inspiration-pages-'));
 try{
  const state=emptyState(),e=event('NVIDIA Announces CEO Transition',1);mergeArticle(state,e);state.updatedAt=now;buildDigest(state,'2026-11-13',now);await writeState(state,temp);
  // An unrelated private file must never be read or copied by export.
  await writeFile(join(temp,'unrelated-private.txt'),'DO-NOT-PUBLISH');
  const out=join(temp,'dist');await buildPages({dir:temp,out});
  const files=await readdir(out);assert.ok(!files.includes('state.json'));assert.ok(!files.includes('unrelated-private.txt'));
  const payload=JSON.parse(await readFile(join(out,'data/content.json')));assert.equal(payload.stories[0].id,e.id);assert.ok(!('sources' in payload));
  const manifest=JSON.parse(await readFile(join(out,'manifest.webmanifest')));assert.equal(new URL(manifest.scope,'https://user.github.io/Inspiration/manifest.webmanifest').pathname,'/Inspiration/');
  let requested;const listeners={};const context={window:{InspirationRuntime:{contentMode:'static'},addEventListener(){}},document:{baseURI:'https://user.github.io/Inspiration/',addEventListener(n,f){listeners[n]=f},dispatchEvent(){}},localStorage:{getItem(){return null},setItem(){}},URL,AbortSignal,CustomEvent:class{},fetch:async url=>{requested=String(url);return {ok:true,json:async()=>payload}}};
  vm.runInNewContext(await readFile('app/content.js','utf8'),context);await context.window.Content.refresh();assert.equal(requested,'https://user.github.io/Inspiration/data/content.json');
  await context.window.Content.ensure('news/2026-11-12');assert.equal(requested,'https://user.github.io/Inspiration/data/digests/2026-11-12.json');
  const sw=await readFile(join(out,'sw.js'),'utf8');assert.ok(sw.includes("relative.startsWith('data/')"));assert.ok(!/PREFIX\+'v\d+'/.test(sw));
  const shell=await readFile(join(out,'index.html'),'utf8');
  // A request for edge-to-edge display does not guarantee the device grants it.
  assert.equal(manifest.display,'standalone');
  assert.match(shell,/<meta name="viewport" content="[^"]*viewport-fit=cover/);
  assert.match(shell,/<meta name="apple-mobile-web-app-capable" content="yes"/);
  assert.match(shell,/<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent"/);
  assert.ok(shell.includes('<meta name="theme-color" content="'+manifest.theme_color+'">'));
  assert.match(shell,/<link rel="manifest" href="manifest.webmanifest">/);
  const apple=await readFile(join(out,'ios.html'),'utf8');
  assert.ok(sw.includes("'ios.html'"));
  assert.doesNotMatch(apple,/rel="manifest"|name="(?:theme-color|mobile-web-app-capable)"/);
  assert.match(apple,/apple-mobile-web-app-capable" content="yes"/);
  assert.match(apple,/apple-mobile-web-app-status-bar-style" content="black-translucent"/);
  assert.match(apple,/viewport-fit=cover/);
  assert.equal(apple.split('<body>')[1],shell.split('<body>')[1]);
  // Apple has no redirect of its own. Preserve subpaths, query and deep links.
  assert.doesNotMatch(apple,/location\.replace\(/);
  const entry=shell.match(/<script>([^<]+)<\/script>/)[1];
  assert.ok(shell.indexOf(entry)<shell.indexOf('rel="manifest"'));
  const launch=(userAgent,standalone,search='',hash='')=>{
   let target;
   const location={search,hash,replace:path=>{target=new URL(path,'https://example.org/inspiration/').href}};
   vm.runInNewContext(entry,{navigator:{userAgent,standalone},location});
   return target;
  };
  const iphone='Mozilla/5.0 (iPhone; CPU iPhone OS 18_7_8 like Mac OS X)';
  assert.equal(launch(iphone,false),'https://example.org/inspiration/ios.html');
  assert.equal(launch(iphone,false,'?ref=home','#story/test'),'https://example.org/inspiration/ios.html?ref=home#story/test');
  assert.equal(launch(iphone,true),undefined);
  for(const platform of ['Macintosh','Android','iPad'])assert.equal(launch(platform,false),undefined);
  const boot=apple.match(/<script>([^<]+)<\/script>/)[1];
  for(const hash of ['','#story/test']){
   const location={hash};
   vm.runInNewContext(boot,{location,history:{replaceState:(_,title,h)=>{location.hash=h}}});
   assert.equal(location.hash,hash||'#collections');
  }
  assert.ok(files.includes('sky-gpu.js')&&sw.includes("'sky-gpu.js'")&&shell.includes('src="sky-gpu.js"'));
  assert.ok(files.includes('nebula.js')&&sw.includes("'nebula.js'"));
  assert.match(shell,/<script src="nebula\.js" defer><\/script><script src="scene\.js" defer>/);
  assert.ok(!files.includes('ObsidianFeedback'));
  for(const asset of assets)assert.ok(files.includes(asset));
 }finally{await rm(temp,{recursive:true,force:true})}
});
test('offline launch keeps the Apple and standard documents separate even with a query',async()=>{
 const scope='https://example.org/inspiration/',listeners={};
 const self={registration:{scope},addEventListener:(name,fn)=>{listeners[name]=fn}};
 const caches={match:async(request,{ignoreSearch})=>{
  const url=new URL(request.url);
  if(ignoreSearch)url.search='';
  return url.href;
 }};
 vm.runInNewContext(await readFile('app/sw.js','utf8'),{self,URL,caches,fetch:async()=>{throw Error('offline')}});
 const load=path=>{
  let response;
  listeners.fetch({request:{method:'GET',url:new URL(path,scope).href},respondWith:r=>{response=r}});
  return response;
 };
 for(const path of ['./','index.html','ios.html']){
  assert.equal(await load(path+'?sky=82'),new URL(path,scope).href);
 }
 assert.equal(await load('scene.js?v=1'),scope+'scene.js?v=1');
 for(const path of ['data/content.json?q=1','api/items?i=1','../ios.html','https://other.example/ios.html']){
  assert.equal(load(path),undefined);
 }
});
test('empty collection cannot replace a working deployment',async()=>{
 const temp=await mkdtemp(join(tmpdir(),'inspiration-empty-'));
 try{await assert.rejects(buildPages({dir:temp,out:join(temp,'dist')}),/No collected reading content/)}finally{await rm(temp,{recursive:true,force:true})}
});

test('shared paper textures are transparent WebP assets with a bounded download budget',async()=>{
 const textures=assets.filter(name=>name.startsWith('paper-'));
 assert.equal(textures.length,7);let bytes=0;
 for(const name of textures){
  const data=await readFile(new URL('../app/'+name,import.meta.url));bytes+=data.length;
  assert.equal(data.toString('ascii',0,4),'RIFF');assert.equal(data.toString('ascii',8,12),'WEBP');
  assert.equal(data.toString('ascii',12,16),'VP8X');assert.ok(data[20]&0x10,'transparent padding must survive encoding');
  const width=data.readUIntLE(24,3)+1,height=data.readUIntLE(27,3)+1;assert.ok(width*height<=900000);
 }
 assert.ok(bytes<400000,`texture downloads ${bytes} bytes`);
});
