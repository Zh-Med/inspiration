// Offline design study. No vault access, storage, network requests or clipboard reads.
(() => {
  const main = document.querySelector('#main');
  const calendar = document.querySelector('#calendar-button');
  const params = new URLSearchParams(location.search);
  const mode = ['a','b','c'].includes(params.get('clip')) ? params.get('clip') : 'a';
  const notes = new Map();
  const shapes = {
    save:'<path d="M5 5.3A2.6 2.6 0 0 1 7.6 2.7h8.8A2.6 2.6 0 0 1 19 5.3v15.1a.9.9 0 0 1-1.4.75L12 17.4l-5.6 3.75A.9.9 0 0 1 5 20.4Z"/>',
    thumb:'<path d="M7.1 10.2c2.5-2 4.3-4.2 5.2-7.3.2-.7.7-1 1.4-.8 2.2.6 2.7 2.7 1.6 6.9h4.1c1.9 0 2.9 1.5 2.6 3.2l-1.4 6.6c-.3 1.6-1.4 2.5-3 2.5h-5.1c-1.7 0-3.4-.3-5.4-1.2zM7.1 10.2H3.9A1.7 1.7 0 0 0 2.2 12v6.5c0 1 .7 1.7 1.7 1.7h3.2"/>',
    close:'<path d="m6 6 12 12M18 6 6 18"/>',
    plus:'<path d="M5 12h14M12 5v14"/>',
    check:'<path d="m5 12 5 5 9-10"/>',
    back:'<path d="m14 6-6 6 6 6"/>'
  };
  const glyph = name => '<svg aria-hidden="true" viewBox="0 0 24 24">'+shapes[name]+'</svg>';
  function make(tag,cls,text) {
    const el = document.createElement(tag);
    el.className = cls;
    if (text != null) el.textContent = text;
    return el;
  }
  function button(label,cls,fn,icon) {
    const el = make('button',cls);
    el.type='button';
    el.setAttribute('aria-label',label);
    if (icon) el.innerHTML=glyph(icon);
    else el.textContent=label;
    el.onclick=fn;
    return el;
  }
  function plainURL(url) {
    const parsed = new URL(url);
    if (!['http:','https:'].includes(parsed.protocol) || parsed.username || parsed.password) throw Error();
    parsed.hash='';
    return parsed.href;
  }
  function markdown(note) {
    const header = ['---','schemaVersion: 1', ...Object.entries(note.meta)
      .map(([key,value])=>key+': '+JSON.stringify(value)), '---', '# '+note.meta.title,
      '', '[Original article]('+note.meta.originalUrl+')', '', '## 摘录'];
    for (const clip of note.clips) {
      const quote = clip.text.replace(/[\\`*_{}[\]<>!|~]/g,'\\$&').split(/\r?\n/).map(line=>'> '+line);
      header.push('', '<!-- clipId: '+clip.id+' -->', ...quote, '', clip.from);
    }
    return header.join('\n');
  }
  let cleanup = ()=>{};
  let staged = params.get('sample')==='selection';
  function mount() {
    cleanup();
    const article = main.querySelector('article.news-article');
    const item = currentReadingItem();
    document.body.classList.toggle('has-feedback',Boolean(article && item));
    if (!article || !item) return;
    const abort = new AbortController();
    const listen = (node,type,fn,options={})=>node.addEventListener(type,fn,{signal:abort.signal,...options});
    const title = item.title || item.name;
    const url = item.originalUrl || item.url;
    if (!notes.has(item.id)) notes.set(item.id,{
      meta:{articleId:item.id,title,originalUrl:url,collection:item.collection,source:item.source||new URL(url).hostname,
        publishedAt:item.publishedAt||null,scope:'excerpt'},
      clips:[],vote:null,bookmarked:false
    });
    const note = notes.get(item.id);
    article.querySelectorAll('[data-save]').forEach(el=>el.remove());
    const dock = make('div','feedback');
    const votes = make('div','vote-actions glass');
    const panel = make('div','clip-panel glass mode-'+mode);
    const dialog = make('dialog','clip-dialog glass');
    const save = button('Clippings','clip-action glass',saveAction,'save');
    save.dataset.kind='save';
    save.setAttribute('aria-haspopup','dialog');
    votes.setAttribute('role','group');
    votes.setAttribute('aria-label','Rate article');
    for (const kind of ['like','dislike']) {
      const btn = button(kind==='like'?'Like':'Dislike','clip-action',()=>{
        note.vote=note.vote===kind?null:kind;
        refresh();
      },'thumb');
      btn.dataset.kind=kind;
      votes.append(btn);
    }
    dock.append(save,votes);
    panel.hidden=true;
    panel.setAttribute('role','group');
    panel.setAttribute('aria-label','Save selected text');
    calendar.before(dock,panel,dialog);
    let passage=null;
    const queue=[];
    let simulated=false;
    let revealTimer;
    let selecting=false;
    const clearHighlight=()=>CSS.highlights?.delete('excerpt');
    cleanup=()=>{
      abort.abort();
      clearTimeout(revealTimer);
      CSS.highlights?.delete('queued');
      clearHighlight();
      if (dialog.open) dialog.close();
      dock.remove(); panel.remove(); dialog.remove();
      cleanup=()=>{};
    };
    function refresh() {
      save.setAttribute('aria-pressed',String(note.bookmarked));
      if (passage || queue.length) save.removeAttribute('aria-haspopup');
      else save.setAttribute('aria-haspopup','dialog');
      save.setAttribute('aria-label',passage ? (mode==='c'?'Add selection':'Save selection') :
        queue.length?'Save selected passages':'Clippings, '+note.clips.length+' saved');
      for (const btn of votes.children) btn.setAttribute('aria-pressed',String(btn.dataset.kind===note.vote));
      save.classList.toggle('ready',!!passage || !!queue.length);
    }
    function sourceFor(el) {
      if (el.closest('.source-demo')) return 'Original';
      if (el.closest('[data-blog-summary][data-blog-state="ready"]')) return 'Summary';
      if (el.closest('[data-blog-summary]')) return 'Reading guide';
      if (el.closest('h1')) return 'Title';
      if (el.closest('.news-byline')) return 'Source';
      if (el.closest('.blog-text') && !el.closest('[data-blog-summary]')) return el.matches('.blog-text')?'Reading page':'Article';
      if (el.closest('.news-summary')) {
        if (item.collection==='tldr') return 'TLDR excerpt';
        if (item.collection==='medicine') return 'Original abstract';
        if (item.collection==='tools') return 'Skills';
      }
      return 'Reading page';
    }
    function readRange(range,text) {
      const el=range.commonAncestorContainer;
      return {range:range.cloneRange(),from:sourceFor(el.nodeType===1?el:el.parentElement),text:text.trim()};
    }
    function clearSelection() {
      simulated=false;
      clearHighlight();
      passage=null;
      const sel=getSelection();
      if (sel?.rangeCount && main.contains(sel.anchorNode)) sel.removeAllRanges();
    }
    function deselect() {
      clearSelection();
      renderPanel();
    }
    function accept(entries) {
      let count=0;
      for (const {from,text} of entries) {
        if (!text || note.clips.some(c=>c.text===text && c.from===from)) continue;
        note.clips.push({id:item.id+'-'+(note.clips.length+1),from,text});
        count++;
      }
      if (!note.meta.savedAt) note.meta.savedAt=new Date().toISOString();
      note.bookmarked=true;
      queue.splice(0);
      deselect();
      toast(count ? (count===1?'1 passage':count+' passages')+' saved · Preview' : 'Already saved');
    }
    function toggleClip(entry) {
      const ix=queue.findIndex(q=>q.text===entry.text && q.from===entry.from);
      if (ix===-1) queue.push(entry);
      else queue.splice(ix,1);
      deselect();
    }
    function saveAction() {
      if (passage) {
        if (mode==='c') toggleClip(passage);
        else accept([passage]);
      } else if (queue.length) accept(queue);
      else showNote();
    }
    function place() {
      if (!passage || mode!=='a' || panel.hidden) return;
      const box=passage.range.getBoundingClientRect();
      const maxY=save.getBoundingClientRect().top-panel.offsetHeight-12;
      const y=box.top>panel.offsetHeight+22 ? box.top-panel.offsetHeight-12 : box.bottom+12;
      panel.style.top=Math.max(8,Math.min(y,maxY))+'px';
      let x=(box.left+box.right-panel.offsetWidth)/2;
      // Prefer unused space to the right of a short heading.
      for(const heading of article.querySelectorAll('h2')) {
        const line=new Range();
        line.selectNodeContents(heading);
        const rect=line.getBoundingClientRect();
        if (rect.bottom>y && rect.top<y+panel.offsetHeight && rect.right+panel.offsetWidth+24<innerWidth) {
          x=Math.max(x,rect.right+16);
        }
      }
      panel.classList.toggle('below',y>=box.bottom);
      panel.style.left=Math.max(8,Math.min(innerWidth-panel.offsetWidth-8,x))+'px';
    }
    // Wait until the selection handles settle, then expose any line behind the dock.
    function revealSelection() {
      clearTimeout(revealTimer);
      if (mode==='a' || panel.hidden || selecting) return;
      const range=passage?.range || queue.at(-1)?.range;
      if (!range) return;
      revealTimer=setTimeout(()=>{
        if (!article.contains(range.startContainer) || panel.hidden || selecting) return;
        const box=range.getBoundingClientRect();
        const overlap=box.bottom+14-panel.getBoundingClientRect().top;
        if (overlap>0 && box.top>12 && box.top<innerHeight) {
          scrollBy({top:Math.min(overlap,box.top-12),behavior:'instant'});
        }
      },180);
    }
    listen(article,'pointerdown',()=>{selecting=true});
    for (const type of ['pointerup','pointercancel']) listen(window,type,()=>{
      if (!selecting) return;
      selecting=false;
      revealSelection();
    });
    function renderPanel() {
      refresh();
      panel.replaceChildren();
      panel.hidden=!passage && !queue.length;
      if (mode==='c') {
        CSS.highlights?.delete('queued');
        if (window.Highlight) CSS.highlights.set('queued',new Highlight(...queue.map(c=>c.range).filter(r=>article.contains(r.startContainer))));
        article.querySelectorAll('[data-picked]').forEach(p=>delete p.dataset.picked);
        queue.forEach((entry,i)=>{ if(entry.paragraph) entry.paragraph.dataset.picked=i+1 });
      }
      if (panel.hidden) return;
      if (mode==='a') {
        const action=button('Save quote','clip-primary',saveAction);
        action.insertAdjacentHTML('afterbegin',glyph('save'));
        panel.append(action);
      } else if (mode==='b') {
        const details=make('div','clip-text');
        details.append(make('small','',passage.from),make('p','',passage.text));
        panel.append(details,button('Cancel','clip-x',deselect,'close'),button('Save','clip-primary',saveAction));
      } else {
        const info=passage ? passage.from : queue.length+(queue.length===1?' passage':' passages');
        const cancel=()=>{if (!passage) queue.splice(0); deselect()};
        panel.append(button('Clear selection','clip-x',cancel,'close'),make('strong','',info),
          button(passage?'Add':'Save all','clip-primary',saveAction));
      }
      place();
      revealSelection();
    }
    function showNote() {
      const head=make('div','clip-head');
      head.append(make('h2','','Clippings'),button('Close','clip-x',()=>dialog.close(),'close'));
      dialog.setAttribute('aria-label','Clippings preview');
      dialog.replaceChildren(head,make('h3','',title),make('small','clip-source',url));
      if (!note.clips.length) {
        dialog.append(make('p','clip-help',mode==='c'?'Tap paragraphs or select a few words. Save a group together.':'Select text anywhere in this article, then tap the bookmark.'));
      }
      for (const clip of note.clips) {
        const block=make('blockquote','');
        block.append(make('small','',clip.from),make('p','',clip.text));
        dialog.append(block);
      }
      const actions=make('div','note-actions');
      actions.append(button('Paste from original','clip-primary',paste));
      if (note.bookmarked || note.clips.length) actions.append(button('Markdown','clip-link',()=>{
        const body=make('textarea','note-preview');
        body.readOnly=true;
        body.value=markdown(note);
        body.setAttribute('aria-label','Markdown preview');
        dialog.replaceChildren(head,make('small','',title+' — '+item.id.replace(/^[^-]+-/,'').slice(0,8)+'.md'),body,button('Back','clip-link',showNote));
        body.focus();
      }));
      if (!note.bookmarked) actions.append(button('Save link','clip-link',()=>{
        note.bookmarked=true;note.meta.savedAt=new Date().toISOString();refresh();showNote();
      }));
      dialog.append(actions);
      if (note.bookmarked) dialog.append(button('Remove bookmark','remove-local',()=>{
        note.bookmarked=false;
        refresh();
        showNote();
      }));
      dialog.append(make('small','preview-only','Preview only · No vault writes'));
      if (!dialog.open) dialog.showModal();
      dialog.scrollTop=0;
    }
    function paste() {
      const input=make('textarea','paste-input');
      input.placeholder='Paste the selected text here';
      input.setAttribute('aria-label','Text from original article');
      const problem=make('p','clip-error');
      problem.setAttribute('role','alert');
      const action=button('Save quote','clip-primary',()=>{
        let text=input.value.trim();
        if (text.startsWith('InspirationClip:')) {
          try {
            const data=JSON.parse(text.slice('InspirationClip:'.length));
            if (plainURL(data.url)!==plainURL(url)) {
              problem.textContent='Different article. Open the matching article first.'; return;
            }
            text=data.text.trim();
          } catch {
            problem.textContent='Invalid Safari selection. Copy the passage again.';return;
          }
        }
        if (!text) {problem.textContent='Paste a passage first.';return}
        accept([{from:'Original',text}]);showNote();
      });
      const actions=make('div','note-actions');
      actions.append(action,button('Cancel','clip-link',showNote));
      dialog.replaceChildren(make('h3','',title),make('small','clip-source',url),input,problem,actions);
      input.focus();
    }
    listen(document,'selectionchange',()=>{
      if (dialog.open) return;
      const selection=getSelection();
      if(simulated && selection.isCollapsed) return;
      if(simulated) {clearHighlight();simulated=false}
      const range=selection.rangeCount && selection.getRangeAt(0);
      const text=selection.toString().trim();
      if (range && text && article.contains(range.startContainer) && article.contains(range.endContainer)) {
        passage=readRange(range,text);
      } else if (!passage) return;
      else passage=null;
      renderPanel();
    });
    // A pointer on a save control must not collapse the text range before click.
    for (const el of [panel,save]) listen(el,'pointerdown',e=>e.preventDefault());
    listen(document,'pointerdown',e=>{
      if (simulated && !panel.contains(e.target) && !dock.contains(e.target)) deselect();
    },{capture:true});
    listen(document,'keydown',e=>{
      if(e.key==='Escape' && !dialog.open && !panel.hidden) {
        if (!passage) queue.splice(0);
        deselect();
      }
    });
    listen(document,'news-calendar-open',()=>{deselect();panel.hidden=true});
    listen(calendar,'focus',()=>{if (queue.length && !NewsCalendar.isOpen()) renderPanel()});
    listen(document.querySelector('#news-calendar'),'toggle',e=>{if(e.newState==='closed')renderPanel()});
    listen(window,'scroll',place,{passive:true});
    listen(window,'resize',place);
    // A separate local sample represents content that a real PWA cannot inspect cross-origin.
    function sampleOriginal() {
      const section=make('section','source-demo');
      const summary=article.querySelector('.news-summary');
      const back=button('Back to reading page','return-reading',()=>{
        deselect(); section.remove();summary.hidden=false;
      });
      back.insertAdjacentHTML('afterbegin',glyph('back'));
      section.append(back,make('small','','ORIGINAL · LOCAL SAMPLE'),make('h2','',title));
      const texts=(item.originalBlocks||[]).filter(b=>b.kind==='paragraph').map(b=>b.parts.join(''));
      if (!texts.length) texts.push(item.originalAbstract||item.readmeExcerpt||item.summary||title);
      for (const text of texts) section.append(make('p','',text));
      summary.hidden=true;
      article.append(section);
      deselect();
    }
    function paragraph(el) {
      const range=new Range();range.selectNodeContents(el);
      return {...readRange(range,range.toString()),paragraph:el};
    }
    listen(article,'click',e=>{
      if (e.target.closest('a[href]')) {
        e.preventDefault();
        if (!article.querySelector('.source-demo')) sampleOriginal();
        return;
      }
      if (e.target.closest('button')) return;
      const target=e.target.closest('p,blockquote,li,pre,h1,h2,time');
      if (mode==='c' && target && !getSelection().toString().trim() && target.textContent.trim()) toggleClip(paragraph(target));
    });
    if (staged && item.collection==='bloggers') {
      staged=false;
      const paragraphs=article.querySelectorAll('.blog-text > p');
      if (mode==='c') {
        queue.push(paragraph(paragraphs[0]),paragraph(paragraphs[2]));
      } else {
        simulated=true;
        passage=paragraph(paragraphs[0]);
        if (window.Highlight) CSS.highlights.set('excerpt',new Highlight(passage.range));
        else getSelection().addRange(passage.range);
      }
    }
    renderPanel();
  }
  new MutationObserver(mount).observe(main,{childList:true});
  mount();
})();
