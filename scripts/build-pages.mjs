import {mkdir,readFile,writeFile,copyFile,rm,lstat} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {readState,dataDir} from '../server/store.mjs';
import {contentView,publicEvent,publicTool} from '../server/api.mjs';
import {retiredSourceIds} from '../server/config.mjs';
import {bloggerLinks} from '../server/bloggers.mjs';
import summaryRules from '../app/summary-client.js';

async function readPublished(id){
 const url='https://inspiration.landooomed.workers.dev/summaries?id='+id;
 const response=await fetch(url,{credentials:'omit',redirect:'error',signal:AbortSignal.timeout(7000)});
 if(!response.ok)throw Error('Worker unavailable');
 const payload=await response.json();
 if(payload?.schemaVersion!==1||!Array.isArray(payload.items)||payload.items.length>1)throw Error('Invalid response');
 return payload.items[0];
}

// Only public GETs. No generation, stored input, or private fields in the static site.
async function includePublished(items,read){
 let failed=0;
 await Promise.all(items.map(async item=>{
  if(!/^blog-[a-f0-9]{24}$/.test(item.id))return;
  try{
   const r=await read(item.id);
   if(!r)return;
   if(!summaryRules.blogMatches(item,r)){failed++;return}
   const {id,articleId,collection,schemaVersion,originalUrl,bodyHash,version,model,rulesVersion,
          scope,generatedAt,summary}=r;
   const evidence=rulesVersion==='en-blog-v3'?{inputBytes:r.inputBytes}:
    {refs:r.refs,coverage:{chunks:r.coverage.chunks,paragraphs:r.coverage.paragraphs}};
   item.fullSummary={id,articleId,collection,schemaVersion,originalUrl,bodyHash,version,model,rulesVersion,
                     scope,generatedAt,summary,...evidence};
  }catch{failed++}
 }));
 return failed;
}
// Explicit asset list: never recursively copy the workspace or runtime data.
export const assets=['index.html','style.css','reading-feedback.css','reading-feedback.js','app.js','provider-settings.js','summary-client.js','content.js','runtime-config.js','news-dates.js','calendar.js','collection-motion.js','sky-gpu.js','nebula.js','scene.js','manifest.webmanifest','icon.svg','icon-192.png','icon-512.png','paper-gold.webp','paper-blank-1.webp','paper-blank-2.webp','paper-blank-3.webp','paper-blank-4.webp','paper-blank-5.webp','paper-breath.webp','sw.js'];
export async function buildPages({dir=dataDir,out=resolve('dist'),publicBuild=false,readSummary=null}={}){
 const state=await readState(dir),view=contentView(state);
 if(publicBuild)view.bloggers=bloggerLinks(view.bloggers);
 const blogs=view.bloggers?.items||[];
 const failed=publicBuild&&readSummary?await includePublished(blogs,readSummary):0;
 if(!state.updatedAt||(!view.stories.length&&!view.bloggers?.items.length&&!Object.values(view.tldrIssues||{}).some(i=>i.items.length)))throw Error('No collected reading content; refusing to publish an empty replacement');
 const root=resolve(out);
 if(root===resolve('.')||!['dist','site'].includes(root.split('/').pop()))throw Error('Build output must be a dedicated dist or site directory');
 await rm(root,{recursive:true,force:true});await mkdir(root,{recursive:true});
 for(const name of assets){const source=resolve('app',name);if(!(await lstat(source)).isFile())throw Error('Build assets must be regular files');await copyFile(source,join(root,name))}
 await writeFile(join(root,'runtime-config.js'),"window.InspirationRuntime=Object.freeze({contentMode:'static',llmServiceUrl:'https://inspiration.landooomed.workers.dev'});\n");
 const json=async(path,value)=>{const target=join(root,'data',path+'.json');await mkdir(resolve(target,'..'),{recursive:true});await writeFile(target,JSON.stringify(value))};
 await json('content',view);
 await json('health',{updatedAt:state.updatedAt,status:view.status,sources:Object.values(state.sources).filter(s=>!retiredSourceIds.includes(s.id)).map(({id,status,lastCheckedAt,lastSuccessAt,error})=>({id,status,lastCheckedAt,lastSuccessAt,error})),paidCalls:0});
 for(const [date,digest] of Object.entries(view.digests))await json('digests/'+date,{...digest,stories:digest.items.map(i=>state.events[i.eventId]).filter(Boolean).map(publicEvent)});
 for(const e of Object.values(view.tldrIssues||{}).flatMap(i=>i.items))await json('items/'+e.id,e);
 for(const e of view.bloggers?.items||[])await json('items/'+e.id,e);
 for(const e of view.stories)await json('items/'+e.id,e);
 for(const t of view.tools)await json('items/'+t.id,publicTool(t));
 // Keep the verified iPhone launch document at its installed URL. Other
 // platforms and existing standalone installs keep the standard manifest.
 const shell=await readFile(join(root,'index.html'),'utf8');
 const appleShell=shell.replace(/<meta name="(?:mobile-web-app-capable|theme-color)"[^>]*>|<link rel="manifest"[^>]*>/g,'')
   .replace('</head>','<script>if(!location.hash)history.replaceState(null,"","#collections")</script></head>');
 await writeFile(join(root,'ios.html'),appleShell);
 const iphoneEntry='<script>if(/iPhone/i.test(navigator.userAgent)&&!navigator.standalone)location.replace("ios.html"+location.search+location.hash)</script>';
 await writeFile(join(root,'index.html'),shell.replace('<meta charset="UTF-8">',tag=>tag+iphoneEntry));
 // Shell version follows source bytes; news-only changes do not reinstall the PWA.
 const hash=createHash('sha256');for(const name of [...assets,'ios.html'])hash.update(await readFile(join(root,name)));
 const sw=await readFile(join(root,'sw.js'),'utf8');
 await writeFile(join(root,'sw.js'),sw.replace("const FILES=[","const FILES=['ios.html',")
   .replace(/PREFIX\+'v\d+'/,`PREFIX+'${hash.digest('hex').slice(0,16)}'`));
 await writeFile(join(root,'.nojekyll'),'');
 const tldr=Object.values(view.tldrIssues||{}).at(-1);
 const report={builtAt:new Date().toISOString(),contentUpdatedAt:state.updatedAt,stories:view.stories.length,tools:view.tools.length,bloggerItems:view.bloggers?.items.length||0,tldrDate:tldr?.date??null,tldrStatus:tldr?.status??null,tldrItems:tldr?.items.length??0,issues:Object.keys(view.digests).length,status:view.status,summaryServiceConfigured:true,summaryServiceVerified:false};
 report.bloggerFullSummaries=blogs.filter(p=>p.fullSummary).length;
 report.bloggerMissingSummaries=blogs.length-report.bloggerFullSummaries;
 report.bloggerFeedPreviews=blogs.filter(p=>!p.fullSummary&&p.readingHint).length;
 report.bloggerTitleOnly=blogs.filter(p=>!p.fullSummary&&!p.readingHint&&!p.originalBlocks?.length).length;
 report.bloggerLookupFailures=failed;
 await writeFile(join(root,'build-info.json'),JSON.stringify(report,null,2)+'\n');return report;
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 try{
  const publicBuild=process.env.GITHUB_ACTIONS==='true';
  const report=await buildPages({publicBuild,readSummary:publicBuild?readPublished:null});
  console.log(JSON.stringify(report,null,2));
  if(publicBuild&&report.bloggerMissingSummaries)console.warn('::warning::Missing full-text summaries: '+report.bloggerMissingSummaries+'/'+report.bloggerItems);
 }catch(e){console.error(e.message);process.exitCode=1}
}
