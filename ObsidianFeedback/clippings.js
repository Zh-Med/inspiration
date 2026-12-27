// Offline design study. No vault access, storage, network requests or clipboard reads.
(() => {
  const main = document.querySelector('#main');
  const calendar = document.querySelector('#calendar-button');
  const params = new URLSearchParams(location.search);
  const notes = new Map();
  // A is the reading default. B and C are confined to the archived comparison.
  const archive=params.get('compare')==='1';
  const sheet=archive&&['b','c'].includes(params.get('sheet'))?params.get('sheet'):'a';
  let example = ['empty','saved','long'].includes(params.get('sample')) ? params.get('sample') : null;
  const shapes = {
    markdown:'<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6M8 13h8m-8 4h6"/>',
    paste:'<rect x="8" y="9" width="12" height="13" rx="2"/><path d="M6 17a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2m6 0h2a2 2 0 0 1 2 2v1"/><rect x="8" y="2" width="6" height="4" rx="1.6"/>',
    link:'<path d="m8.5 15.5 7-7M10 6l2-2a5.66 5.66 0 0 1 8 8l-2 2m-4 4-2 2a5.66 5.66 0 0 1-8-8l2-2"/>',
    next:'<path d="m9 5 7 7-7 7"/>',
    save:'<path d="M5 5.3A2.6 2.6 0 0 1 7.6 2.7h8.8A2.6 2.6 0 0 1 19 5.3v15.1a.9.9 0 0 1-1.4.75L12 17.4l-5.6 3.75A.9.9 0 0 1 5 20.4Z"/>',
    thumb:'<path d="M7.1 10.2c2.5-2 4.3-4.2 5.2-7.3.2-.7.7-1 1.4-.8 2.2.6 2.7 2.7 1.6 6.9h4.1c1.9 0 2.9 1.5 2.6 3.2l-1.4 6.6c-.3 1.6-1.4 2.5-3 2.5h-5.1c-1.7 0-3.4-.3-5.4-1.2zM7.1 10.2H3.9A1.7 1.7 0 0 0 2.2 12v6.5c0 1 .7 1.7 1.7 1.7h3.2"/>',
    close:'<path d="m6 6 12 12M18 6 6 18"/>',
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
    const panel = make('div','clip-panel glass mode-b');
    const dialog = make('dialog','clip-dialog');
    dialog.dataset.sheet=sheet;
    function previewPanel(id) {
      if(id==='calendar'){
        if(dialog.open)dialog.close();
        if(!NewsCalendar.isOpen())calendar.click();
        return;
      }
      if(id!=='a'&&!(archive&&['b','c'].includes(id)))return;
      NewsCalendar.close();
      dialog.dataset.sheet=id;
      if(!dialog.open)showNote();
    }
    listen(window,'message',e=>{
      if(parent===window||e.source!==parent||e.data?.channel!=='clippings-review')return;
      previewPanel(e.data.sheet);
    });
    listen(dialog,'click',e=>{
      if(e.target!==dialog)return;
      const r=dialog.getBoundingClientRect();
      if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)dialog.close();
    });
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
    let simulated=false;
    let revealTimer;
    let selecting=false;
    const clearHighlight=()=>CSS.highlights?.delete('excerpt');
    cleanup=()=>{
      abort.abort();
      clearTimeout(revealTimer);
      clearHighlight();
      if (dialog.open) dialog.close();
      dock.remove(); panel.remove(); dialog.remove();
      cleanup=()=>{};
    };
    function refresh() {
      save.setAttribute('aria-pressed',String(note.bookmarked));
      if (passage) save.removeAttribute('aria-haspopup');
      else save.setAttribute('aria-haspopup','dialog');
      save.setAttribute('aria-label',passage ? 'Save selection' : 'Clippings, '+note.clips.length+' saved');
      for (const btn of votes.children) btn.setAttribute('aria-pressed',String(btn.dataset.kind===note.vote));
      save.classList.toggle('ready',!!passage);
    }
    function sourceFor(el) {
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
      deselect();
      toast(count ? (count===1?'1 passage':count+' passages')+' saved · Preview' : 'Already saved');
    }
    function saveAction() {
      if (passage) accept([passage]);
      else showNote();
    }
    // Wait until the selection handles settle, then expose any line behind the dock.
    function revealSelection() {
      clearTimeout(revealTimer);
      if (panel.hidden || selecting) return;
      const range=passage?.range;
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
      panel.hidden=!passage;
      if (panel.hidden) return;
      const details=make('div','clip-text');
      details.append(make('small','',passage.from),make('p','',passage.text));
      panel.append(details,button('Cancel','clip-x',deselect,'close'),button('Save','clip-primary',saveAction));
      revealSelection();
    }
    function heading(label) {
      const head=make('header','clip-head');
      const icon=make('span','clip-mark');
      icon.innerHTML=glyph('save');
      const close=button('Close','clip-x',()=>dialog.close(),'close');
      const heading=make('h2','',label);
      heading.tabIndex=-1;
      head.append(icon,heading,close);
      dialog.setAttribute('aria-label',label);
      return head;
    }
    function sourceInfo() {
      const source=make('section','clip-article');
      source.append(make('h3','',title),make('small','clip-source',url));
      return source;
    }
    function action(label,kind,fn,icon) {
      const control=button(label,kind,fn);
      if(icon)control.insertAdjacentHTML('afterbegin',glyph(icon));
      if(icon)control.insertAdjacentHTML('beforeend','<span class="clip-next">'+glyph('next')+'</span>');
      return control;
    }
    function showMarkdown() {
      dialog.dataset.view='markdown';
      const body=make('textarea','note-preview');
      body.readOnly=true;
      body.value=markdown(note);
      body.setAttribute('aria-label','Markdown preview');
      const file=make('small','clip-source',title+' — '+item.id.replace(/^[^-]+-/,'').slice(0,8)+'.md');
      dialog.replaceChildren(heading('Markdown'),file,body,button('Back','clip-link',showNote));
      body.focus();
    }
    function showNote() {
      dialog.dataset.view='notes';
      const articleInfo=sourceInfo();
      const content=make('div','clip-content');
      if (!note.clips.length) {
        content.append(make('p','clip-help','Select a passage in the article, then tap the bookmark.'));
      }
      for (const clip of note.clips) {
        const block=make('blockquote','');
        block.append(make('small','',clip.from),make('p','',clip.text));
        content.append(block);
      }
      const actions=make('div','note-actions');
      actions.append(action('Paste from original','clip-primary',paste,'paste'));
      if (note.bookmarked || note.clips.length) actions.append(action('Markdown','clip-link',showMarkdown,'markdown'));
      if (!note.bookmarked) actions.append(action('Save link','clip-link',()=>{
        note.bookmarked=true;note.meta.savedAt=new Date().toISOString();refresh();showNote();
      },'link'));
      dialog.replaceChildren(heading('Clippings'),articleInfo,content,actions);
      if (note.bookmarked) dialog.append(button('Remove bookmark','remove-local',()=>{
        note.bookmarked=false;
        refresh();
        showNote();
      }));
      dialog.append(make('small','preview-only','Preview only · No vault writes'));
      if (!dialog.open) dialog.showModal();
      dialog.querySelector('h2').focus({preventScroll:true});
      dialog.scrollTop=0;
    }
    function paste() {
      dialog.dataset.view='paste';
      const input=make('textarea','paste-input');
      input.placeholder='Paste the selected text here';
      input.setAttribute('aria-label','Text from original article');
      const problem=make('p','clip-error');
      problem.setAttribute('role','alert');
      const action=button('Preview','clip-primary',()=>{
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
        dialog.close();
        passage={from:'Original',text};
        renderPanel();
      });
      // A single real paste can go straight to the B confirmation panel.
      input.addEventListener('paste',event=>{
        const value=event.clipboardData?.getData('text/plain');
        if(!value)return;
        event.preventDefault();
        input.value=value;
        action.click();
      });
      const actions=make('div','note-actions');
      actions.append(action,button('Cancel','clip-link',()=>dialog.close()));
      dialog.replaceChildren(heading('Paste from original'),sourceInfo(),input,problem,actions);
      input.focus();
    }
    listen(document,'selectionchange',()=>{
      if (dialog.open || passage?.from==='Original') return;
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
      if ((simulated || passage?.from==='Original') && !panel.contains(e.target) && !dock.contains(e.target)) deselect();
    },{capture:true});
    listen(document,'keydown',e=>{
      if(e.key==='Escape' && !dialog.open && !panel.hidden) {
        deselect();
      }
    });
    listen(document,'news-calendar-open',()=>{deselect();panel.hidden=true});
    // The reference site opens in an independent tab with no opener access.
    // Only a human-initiated paste crosses this boundary.
    for (const link of article.querySelectorAll('a[href]')) {
      link.href='original.html?article='+encodeURIComponent(item.id);
      link.target='_blank';
      link.rel='noopener noreferrer';
      link.title='Open sample original in a new tab';
      listen(link,'click',()=>{
        deselect();
        panel.hidden=false;
        const details=make('div','clip-text');
        details.append(make('small','','Original'),make('p','','Paste a quote from the new tab.'));
        panel.append(details,button('Dismiss','clip-x',deselect,'close'),button('Paste…','clip-primary',()=>{
          deselect();
          dialog.setAttribute('aria-label','Paste from original');
          dialog.showModal();
          paste();
        }));
      });
    }
    if (staged && item.collection==='bloggers') {
      staged=false;
      const paragraph=article.querySelector('.blog-text > p');
      if(paragraph){
        simulated=true;
        const range=new Range();
        range.selectNodeContents(paragraph);
        passage=readRange(range,range.toString());
        if (window.Highlight) CSS.highlights.set('excerpt',new Highlight(passage.range));
        else getSelection().addRange(passage.range);
      }
    }
    renderPanel();
    if(example&&item.collection==='bloggers'){
      // Populate only this explicitly requested, in-memory comparison.
      if(example==='saved'){
        note.bookmarked=true;
        note.meta.savedAt=sampleData.date;
        note.clips.push(
          {id:item.id+'-1',from:'Summary',text:item.fullSummary.summary},
          {id:item.id+'-2',from:'Article',text:item.originalBlocks[2].parts.join('')}
        );
        refresh();
      }
      example=null;
      previewPanel(params.get('panel')==='calendar'?'calendar':sheet);
    }
  }
  new MutationObserver(mount).observe(main,{childList:true});
  mount();
})();
