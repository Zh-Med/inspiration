import {hash} from './domain.mjs';

// Original English reading notes from public excerpts checked on 2026-12-20.
// These are separate from the Worker’s full-text summaries and never enter selection.
const checkedAt='2026-12-20T14:49:00.000Z';
const briefs=new Map([
 ['https://www.interconnects.ai/p/anthropics-guardrails-against-open',
  'Anthropic’s guardrails against open science will rapidly increase AI risk',
  'Nathan Lambert argues that blocking AI assistance for pretraining research could slow independent safety work. A technique that makes models cheaper to train can also make a safety experiment affordable for a small lab. He wants more researchers to be able to test and share those techniques.'],
 ['https://www.understandingai.org/p/the-rapid-pace-of-ai-progress-is',
  'The rapid pace of AI progress is a little bit illusory',
  'A model that passes a 40-hour coding task on METR’s chart can still fail half the time. The author explains why long tasks are especially hard to measure. Few experienced programmers can spare weeks for a benchmark, so researchers estimated some human completion times indirectly. The chart also leaves out much of the work that is hard to turn into a self-contained test.'],
 ['https://filwd.substack.com/p/how-do-we-teach-data-visualization',
  'How do we teach data visualization now?',
  'Enrico Bertini plans to teach students how to specify a chart and verify the result when AI writes the code. Choosing a tool such as SQL can make the data transformations easier to inspect. He also proposes setting aside time in class for students to work without devices so he can see which skills they have mastered.'],
 ['https://www.jeffgeerling.com/blog/2026/macos-27-on-raspberry-pi-5',
  'macOS 27 runs on Raspberry Pi 5 (bare metal XNU)',
  'Jeff Geerling used ProjectMalum to boot macOS 27.2 directly on a Raspberry Pi 5. The desktop ran at just one or two frames per second in his test, even with graphics acceleration and reduced visual effects. He reports that later rendering changes brought the rate up to 10–15 frames per second.'],
 ['https://www.interconnects.ai/p/can-you-trust-hugging-face-downloads',
  'Can you trust Hugging Face downloads as a metric of success?',
  'A change in how software checks for cached models can make a popular model look less popular. Nathan Lambert explains that repeated loads by automated systems once registered as fresh Hugging Face downloads. When those systems reuse a cached copy, reported downloads can fall even if usage stays steady.'],
 ['https://www.jeffgeerling.com/blog/2026/xserve-raid-battery-module-ibook-battery',
  'The Xserve RAID Battery Module has an iBook G3 battery inside',
  'Jeff Geerling opened a failing Xserve RAID battery module and found a battery made for a 12-inch iBook G3 or G4. A separate board and wiring connect it to the module’s status light. The discovery gave him a specific replacement part to look for, though he had yet to test a replacement iBook battery.','summary'],
 ['https://www.interconnects.ai/p/latest-open-artifacts-26-new-deepseek',
  'Latest open artifacts (#26): New DeepSeek Today!, Thinking Machines on top, and finally getting Qwen 4 amid open-models’ regulatory uncertainty',
  'Interconnects covers the release of DeepSeek V4.1 Flash alongside a debate over who should bear responsibility when people modify open models. The authors discuss two US proposals that could affect model publishers and people downloading weights. They see both as potential obstacles to sharing models.'],
 ['https://simonwillison.net/2026/Dec/13/astra-is-a-beast',
  'GPT-6.3 Astra is a beast at video creation and 3D modeling',
  'Simon Willison asked Astra to make a deliberately over-the-top video, then inspected how it made the clip. The model generated six still images and wrote a custom C++ animation engine for the 30-second sequence. Willison shares the image prompts behind the flooded city, crying kitten and unlikely rescue by a pelican on a bicycle.'],
 ['https://attentionmarkets.substack.com/p/the-year-in-review',
  'The Year in Review',
  'Nick Hagar committed to publishing every other week in February. He finished the year with 23 posts and more than twice as many subscribers. Reviewing what readers liked, he highlights two practical questions about AI tools. How do readers adapt software for themselves, and why can an agent struggle to edit a single page?'],
 ['https://www.jeffgeerling.com/blog/2026/nanovna-dipstick-firmware',
  'Flashing the NanoVNA DipStick Firmware for a modern VNA UI',
  'Jeff Geerling tried DipStick firmware on a NanoVNA-H4 that he rarely used because the menus made calibration difficult. The new interface points to the connector to use and makes tasks such as measuring coaxial cable length easier to find. He also explains why the clock chip inside the instrument matters when choosing firmware.']
].map(([url,title,text,basis='excerpts'])=>[url,{title,text,basis}]));

export function withBlogBrief(item){
 const brief=briefs.get(item.url);
 if(!brief||item.id!=='blog-'+hash(item.url)||brief.title!==item.title||
    [item.publishedAt,item.sourceUpdatedAt].some(d=>Date.parse(d)>Date.parse(checkedAt)))return item;
 return {...item,blogBrief:{text:brief.text,basis:brief.basis,checkedAt}};
}
