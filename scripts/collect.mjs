import {bloggerSources,tldrSource} from '../server/config.mjs';
import {collect} from '../server/pipeline.mjs';
import {readState} from '../server/store.mjs';
import {collectionScope} from '../server/publication.mjs';
try {
 const now=new Date().toISOString();
 const newsOnly=process.argv.includes('--news-only')||(process.argv.includes('--scheduled')&&collectionScope(await readState(),now)==='news');
 const tldrOnly=process.argv.includes('--tldr-only');
 const bloggersOnly=process.argv.includes('--bloggers-only');
 const single={now,feedConfig:[],searchConfig:[],projectConfig:[],enrich:false};
 const options=bloggersOnly?{...single,scope:'bloggers',bloggerConfig:bloggerSources}
   :tldrOnly?{...single,scope:'tldr',tldrConfig:tldrSource}
   :newsOnly?{now,scope:'news',searchConfig:[],enrich:false}
   :{now,scope:'full'};
 const run=await collect({...options,publicBuild:process.env.GITHUB_ACTIONS==='true'});
 console.log(JSON.stringify(run,null,2));
 // A partial run is publishable; a fatal storage/task error never is.
 if(run.failures.length)process.exitCode=2;
}catch(e){console.error(e.message);process.exitCode=1}
