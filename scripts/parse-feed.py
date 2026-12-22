"""Bounded RSS 2 / Atom / RDF extraction using the standard XML parser, never executing markup."""
import html, json, re, sys
import xml.etree.ElementTree as ET
bloggers='--bloggers' in sys.argv
if bloggers:
    from utils.extract import Document, GATE, TEASER, ELLIPSIS, clean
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


def reading_hint(title, description, body, atom):
    """A short publisher deck or section titles. Never export a body paragraph."""
    def usable(text):
        return (text.casefold() != title.casefold() and not GATE.search(text)
                and not TEASER.search(text) and not ELLIPSIS.search(text)
                and not re.search(r'[<>@\ufffd]|https?://|\b(?:subscribe|newsletter|sign up|click here|'
                                  r'view in browser|leave a comment|share this|hello|welcome)\b', text, re.I))

    # Atom summary often contains an entire post. Never truncate it into a deck.
    if (body or not atom) and 24 <= len(description) <= 1000 and description != body and not re.search(
            r'<(?:script|style|form|iframe|button|nav|aside|template)\b|\b(?:hidden|paywall)\b', description, re.I):
        text = clean(''.join(Document(description).root.itertext()))
        if 24 <= len(text) <= 180 and 5 <= len(text.split()) <= 24 and usable(text):
            return dict(kind='description', text=text)
    markup = body or description
    if not re.search(r'<h[2-4]\b', markup, re.I):
        return None
    doc = Document(markup)
    if doc.restricted():
        return None
    headings = []
    def visit(node):
        if (len(headings) >= 32 or node.tag in ('script','style','nav','aside','form','footer','header','template','noscript')
                or 'hidden' in node.attrib or node.get('aria-hidden') == 'true'):
            return
        if node.tag in ('h2', 'h3', 'h4') and node in doc.closed:
            text = clean(''.join(node.itertext()))
            if (10 <= len(text) <= 76 and 2 <= len(text.split()) <= 12 and usable(text)
                    and text not in headings and text.lower() not in ('introduction','final thoughts','our picks','table of contents')):
                headings.append(text)
            return
        for child in node:
            visit(child)
    visit(doc.root)
    # Prefer concrete questions and technical terms over short introductory labels.
    def score(text):
        return (2 * text.endswith('?') + bool(re.search(r'\b(?:[A-Z]{2,}|[A-Za-z]*\d+[A-Za-z]+)\b', text))
                + min(len(text.split()), 7) / 7)
    best = sorted(headings, key=score, reverse=True)[:2]
    return dict(kind='headings', text=' · '.join(sorted(best, key=headings.index))) if best else None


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
        items[-1]['title']=html.unescape(items[-1]['title'])
        items[-1]['restricted']=bool(re.search(r'paid subscribers only|this post is for (paying |paid )?subscribers|subscribe to (read|continue) (the |this )?(rest|full post)|class=["\x27]paywall',body+' '+excerpt,re.I))
        if not items[-1]['restricted']:
            try:
                items[-1]['readingHint']=reading_hint(items[-1]['title'],excerpt,body,local(el.tag)=='entry')
            except (ValueError, RecursionError):
                pass  # Optional preview failures cannot drop a feed.
    if len(items)>=200: break
if local(root.tag) not in ('rss','feed','rdf'): raise ValueError('Not a supported feed')
print(json.dumps(items,ensure_ascii=False))
