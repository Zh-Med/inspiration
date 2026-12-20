"""Bounded RSS 2 / Atom / RDF extraction using the standard XML parser, never executing markup."""
import html, json, re, sys
import xml.etree.ElementTree as ET
bloggers='--bloggers' in sys.argv
limit=4_000_000 if bloggers else 2_000_000
raw=sys.stdin.buffer.read(limit+1)
if len(raw)>limit or re.search(br'<!\s*(DOCTYPE|ENTITY)',raw,re.I):
    raise ValueError('Unsupported or oversized XML')
root=ET.fromstring(raw)
def local(tag): return tag.rsplit('}',1)[-1].lower()
def value(el, names):
    for child in el:
        if local(child.tag) in names: return ''.join(child.itertext()).strip()
    return ''
items=[]
for el in root.iter():
    if local(el.tag) not in ('item','entry'): continue
    links=[c for c in el if local(c.tag)=='link']
    url=next((c.get('href') for c in links if c.get('href') and c.get('rel','alternate')=='alternate'),None)
    url=url or value(el,{'link'}) or value(el,{'guid','id'})
    items.append(dict(title=value(el,{'title'}),url=url,publishedAt=value(el,{'pubdate','published','date'}),updatedAt=value(el,{'updated'}),excerpt=value(el,{'description','summary','abstract','encoded'})))
    if bloggers:
        # Keep body markup transient. Only selected posts go through the reader.
        body=value(el,{'encoded','content'})
        excerpt=value(el,{'description','summary','abstract'})
        del items[-1]['excerpt']
        items[-1]['bodyMarkup']=body
        items[-1]['summaryMarkup']=excerpt if not body else ''
        # A standalone publisher description can accompany a separate full post.
        # Never treat Atom summary alone as a blurb (some feeds put the post there).
        if body and excerpt and len(excerpt)<=500:
            items[-1]['description']=html.unescape(excerpt)
        items[-1]['title']=html.unescape(items[-1]['title'])
        items[-1]['restricted']=bool(re.search(r'paid subscribers only|this post is for (paying |paid )?subscribers|subscribe to (read|continue) (the |this )?(rest|full post)|class=["\x27]paywall',body+' '+excerpt,re.I))
    if len(items)>=200: break
if local(root.tag) not in ('rss','feed','rdf'): raise ValueError('Not a supported feed')
print(json.dumps(items,ensure_ascii=False))
