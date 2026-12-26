// The reader and independent source page use the same synthetic fixtures.
window.sampleData=(()=>{
  const source = 'Example Journal';
  const base = 'https://example.org/';
  const blog = (id,title,slug,publishedAt,summary,paragraphs) => ({
    id, title, english:title, source, collection:'bloggers', publishedAt, url:base+'notes/'+slug,
    fullSummary:{scope:'full',summary},
    originalBlocks:[{kind:'heading',parts:['From the essay']},...paragraphs.map(text=>({kind:'paragraph',parts:[text]}))]
  });
  const items = [
    blog('blog-7a29b3c1d46688b421747efa','Notes from a Quiet Week','quiet-week','2026-12-20',
      'Three entries from a week of keeping notes on questions, public spaces and a recipe.',
      ['I keep a notebook of questions that took me longer to phrase than to answer.',
       'A bench in the shade changed the way people used the whole square.',
       'The most useful line in the recipe was the one that told me what the dough should feel like.']),
    blog('blog-long','What I learned from reading the same paper twice, six months apart','reading-twice','2026-12-19',
      'Returning to an old paper with a different question changed which details seemed worth saving. The author compares two sets of notes, down to a sentence that had gone unnoticed the first time.',
      ['In June, I printed out a paper on how people read maps. I was interested in the pictures. I underlined the name of the typeface and copied a small diagram into my notebook.',
       'Six months later, I went back looking for the room. Where had people sat? How far away was the map? Could they walk up to it, or did they have to make sense of the street names from their chairs?',
       'There was a sentence in the methods section that I had skipped in June. The map was projected onto a wall, and the participants were free to stand and move around.',
       'By December I was helping a friend draw a floor plan for the entrance of a library. Someone had suggested printing it on the wall across from the doors. We took a tape measure to the building.',
       'It turned out that the queue for the front desk crossed the line of sight. At four in the afternoon you could barely see the wall. A child would have been looking at the backs of coats.',
       'We printed a small copy of the map and put it on a stand near the door. People could step to one side to read it without losing their place in line.',
       'When I looked at my notes again, I could tell which question I had been asking on each visit. Both sets of notes were useful. I left them on the same page.']),
    blog('blog-margin','A sketch in the margin','margin','2026-12-18',
      'A drawing left in a borrowed book gives the next reader a way to check a difficult passage.',
      ['Someone had drawn the room in pencil. There was a window on the left and a narrow table across the door.',
       'I had read that paragraph three times. The sketch made me notice the second door.']),
    blog('blog-small','A very small index','index','2026-12-17',
      'A hand-written index grew out of the notes on the last page of a notebook.',
      ['I wrote down the page numbers of things I kept looking up. By September I had a very good index.'])
  ];
  const date = NewsDates.today();
  const news = {id:'sample-news',title:'A new way to browse a library index',collection:'news',publishedAt:'2026-12-20',source,url:base+'index',summary:'The library has put its index on the wall beside the entrance. Each drawer has a short description and a map of the shelves.'};
  const medicine = {id:'sample-med',collection:'medicine',source:'Example Journal of Reading',title:'Finding study design details in journal abstracts',publishedAt:'2026-12-20',url:base+'abstract',contentKind:'paper',abstractComplete:true,excerptKind:'abstract',originalAbstract:'Layout sample only. This fictional abstract illustrates the position of study design, methods and outcome labels in a journal record. It contains no medical findings.'};
  const tool = {id:'sample-tool',collection:'tools',name:'margin-notes',fullName:'example/margin-notes',title:'margin-notes',url:base+'tools',stars:42,forks:5,pushedAt:'2026-12-20',readmeExcerpt:'A tiny file index for plain text notes. This is a fictional example for layout review.'};
  const tldr = {...news,id:'sample-tldr',collection:'tldr',source:'TLDR',url:base+'roundup',originalUrl:news.url,selectionDate:date,collectedAt:date};
  for (const entry of [news,medicine,tool,tldr]) entry.english=entry.title;
  return {items,news,medicine,tool,tldr,date};
})();
