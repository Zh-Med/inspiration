"""Extract only delimited article text. No JavaScript, images or secondary requests."""
import re
from datetime import date, datetime, timezone
from email.utils import parsedate_to_datetime
from html.parser import HTMLParser
from urllib.parse import urljoin, urlsplit
from xml.etree.ElementTree import Element

SKIP = set('script style nav aside form button iframe video audio footer header template noscript object canvas svg'.split())
VOID = set('area base br col embed hr img input link meta param source track wbr'.split())
KINDS = {'li': 'bullet', 'pre': 'code', 'blockquote': 'quote',
         **{f'h{i}': 'heading' for i in range(1, 7)}}
BLOCK = set(KINDS) | set('p div section ul ol tr figure figcaption table'.split())
ADS = {'advertisement', 'ad-slot', 'sponsored-links'}
AUXILIARY = ADS | {'comments', 'related-posts', 'share-buttons', 'anchor', 'entryFooter'}
GATE = re.compile(
    r'\b(?:paid subscribers only|this (?:post|article|story) is (?:only )?for (?:paying |paid )?(?:subscribers|members)|'
    r'(?:paying|paid) subscribers can (?:read|access) (?:the rest|(?:this|the full) (?:article|post|story|piece))|'
    r'(?:keep|continue) reading with (?:a |the )?(?:\d+[- ]day )?(?:free )?trial|'
    r'(?:subscribe(?: now| for free)?|sign in|log in|login|enter your email|upgrade(?: to paid)?|'
    r'become a (?:paid )?subscriber) to (?:read|continue|unlock|view|keep reading)\b'
    r'(?! (?:the )?(?:comments|future posts|other posts)\b)|'
    r'to (?:keep reading|continue reading|read the rest|read the full (?:article|post)),? (?:please )?'
    r'(?:subscribe|sign in|log in|upgrade)|'
    r'verify (?:that )?you(?: are|[’\x27]re) (?:a )?human|just a moment(?:\.\.\.|…)|access denied|'
    r'too many requests|checking your browser|enable javascript and cookies)', re.I)
TEASER = re.compile(
    r'(?:(?:(?<!\bto )\b|click here to )(?:read more|(?:keep|continue) reading)|'
    r'\bread (?:the )?rest(?: of (?:the|this) (?:article|post|story))?|'
    r'\b(?:read|view) (?:the )?full (?:article|post|story))(?: (?:on|at) [^\n]{1,100})?\s*[→»….\]]*\s*$', re.I)
ELLIPSIS = re.compile(r'(?:\.{3}|…|\[\s*(?:\.{3}|…)\s*\])\s*$')
SIGNUP = re.compile(r'^(?:thanks for reading|subscribe\b|sign up\b|become a subscriber\b)|'
                    r'\b(?:receive new posts|reader-supported publication)\b', re.I)


def substantive(text):
    return len(text.split()) >= 8 and not SIGNUP.search(text)


def truncated(rows):
    # Interior quotes and links to further reading can precede real prose.
    # An invitation to subscribe is not evidence that the article continues.
    later_text = False
    for row in reversed(rows):
        text = row['text']
        links = row.get('links', [])
        label = links[-1]['text'] if links else ''
        linked_prompt = TEASER.search(label) and text.rstrip(' →»….]').endswith(label.rstrip(' →»….]'))
        reference = later_text and linked_prompt and re.fullmatch(r'read more\s*[→»….]*', label, re.I)
        if (((TEASER.search(text) or linked_prompt) and not reference) or '\ufffd' in text
                or (ELLIPSIS.search(text) and not later_text)):
            return True
        if row['kind'] in ('paragraph', 'quote', 'bullet') and substantive(text):
            later_text = True
    return False


def published(value):
    if not value:
        return None
    try:
        if len(value) == 10:
            return date.fromisoformat(value).isoformat()
        try:
            stamp = datetime.fromisoformat(value.replace('Z', '+00:00'))
        except ValueError:
            stamp = parsedate_to_datetime(value)
        if stamp.tzinfo:
            return stamp.astimezone(timezone.utc).isoformat(timespec='milliseconds').replace('+00:00', 'Z')
    except (ValueError, TypeError, OverflowError):
        pass
    return None


def clean(text):
    return ' '.join(text.split())


def auxiliary(node):
    return ('hidden' in node.attrib or node.get('aria-hidden') == 'true'
            or bool(set(node.get('class', '').split()) & AUXILIARY))


def continuation(node):
    """Check trailing controls and footers that blocks() omits from the body."""
    pending = False
    parts = []

    def flush(in_control):
        nonlocal pending
        text = clean(' '.join(parts))
        parts.clear()
        if in_control and TEASER.search(text):
            pending = True
        elif not in_control and substantive(text):
            pending = False

    def visit(n, in_control=False):
        nonlocal pending
        tag = n.tag
        if auxiliary(n) or (tag in SKIP and tag not in ('button', 'footer', 'form')):
            return
        control = tag in ('button', 'footer', 'form', 'input') or n.get('role') == 'button'
        boundary = control or tag in BLOCK or (tag == 'a' and in_control)
        if boundary:
            flush(in_control)
        in_control = in_control or control
        if control or tag == 'a':
            labels = [n.get('aria-label', ''), n.get('title', '')]
            if tag == 'input' and n.get('type', '').lower() in ('button', 'submit'):
                labels.append(n.get('value', ''))
            if any(TEASER.search(clean(label)) for label in labels):
                pending = True
        parts.append(n.text or '')
        for child in n:
            visit(child, in_control)
            parts.append(child.tail or '')
        if boundary:
            flush(in_control)

    visit(node)
    flush(False)
    return pending


def newsletter_form(node):
    """Only optional email signups. A continuation prompt still blocks extraction."""
    if node.tag != 'form':
        return False
    fields = {n.get('type', '').lower() for n in node.iter('input')}
    text = clean(' '.join(node.itertext()))
    return ('email' in fields and 'password' not in fields
            and re.search(r'\b(?:newsletter|updates|new posts|inbox)\b', text, re.I)
            and not GATE.search(text))


class Document(HTMLParser):
    def __init__(self, html):
        super().__init__()
        self.root = Element('root')
        self.stack = [self.root]
        self.closed = set()
        self.feed(html)
        self.close()

    def handle_starttag(self, tag, attrs):
        node = Element(tag, {k: v or '' for k, v in attrs})
        self.stack[-1].append(node)
        if tag not in VOID:
            self.stack.append(node)

    def handle_endtag(self, tag):
        for i in range(len(self.stack) - 1, 0, -1):
            if self.stack[i].tag == tag:
                self.closed.add(self.stack[i])
                del self.stack[i:]
                return

    def handle_data(self, data):
        node = self.stack[-1]
        if len(node):
            node[-1].tail = (node[-1].tail or '') + data
        else:
            node.text = (node.text or '') + data

    def metadata(self):
        meta = {(n.get('property') or n.get('name') or '').lower(): n.get('content')
                for n in self.root.iter('meta') if n.get('content')}

        def first(tag):
            return next((clean(''.join(n.itertext())) for n in self.root.iter(tag)), '')

        stamp = next((n.get('datetime') for n in self.root.iter('time')
                      if n.get('itemprop') == 'datePublished' or 'pubdate' in n.attrib
                      or 'published' in n.get('class', '').split()), None)
        byline = next((clean(''.join(n.itertext())) for n in self.root.iter('a')
                       if 'author' in n.get('rel', '').split()), None)
        return dict(title=meta.get('og:title') or first('h1') or first('title'),
                    source=meta.get('og:site_name'), author=meta.get('author') or byline,
                    publishedAt=meta.get('article:published_time') or stamp)

    def restricted(self):
        visible = []
        optional = set()
        ads = set()
        for n in self.root.iter():
            marker = n.get('class', '') + ' ' + n.get('id', '')
            if re.search(r'\b(?:paywall(?:ed)?|cf-challenge|challenge-form|subscribers?-only)\b', marker, re.I):
                return True
            if n.tag == 'input' and n.get('type', '').lower() == 'password':
                return True
            if n not in optional and newsletter_form(n):
                optional.update(n.iter())
            if n not in optional and re.search(r'\b(?:captcha|g-recaptcha|cf-turnstile)\b', marker, re.I):
                return True
            if n in ads:
                continue
            if set(n.get('class', '').split()) & ADS:
                ads.update(n.iter())
                visible.append(n.tail or '')
                continue
            if n.tag not in SKIP or n.tag in ('form', 'button', 'footer'):
                visible.append(n.text or '')
            if n.tag in ('button', 'input', 'a') or n.get('role') == 'button':
                visible.append(n.get('aria-label', ''))
                if n.tag == 'input' and n.get('type', '').lower() in ('button', 'submit'):
                    visible.append(n.get('value', ''))
            visible.append(n.tail or '')
        return bool(GATE.search(clean(' '.join(visible))))

    def container(self, host):
        # Existing project adapters first, then explicit publishing conventions.
        selectors = {'www.jeffgeerling.com': ('section', 'body'),
                     'minimaxir.com': ('div', 'post-content'),
                     'simonwillison.net': ('div', 'entryPage')}
        tag, css = selectors.get(host, ('', ''))
        groups = [
            [n for n in self.root.iter(tag) if css in n.get('class', '').split()] if tag else [],
            [n for n in self.root.iter('div') if {'body','markup'} <= set(n.get('class','').split())],
            [n for n in self.root.iter() if n.get('itemprop') == 'articleBody' or
             set(n.get('class', '').split()) & {'entry-content', 'post-content', 'body-markup', 'article-body'}],
            list(self.root.iter('article')),
        ]
        for nodes in groups:
            if nodes:
                return nodes[0] if len(nodes) == 1 else None
        return None


def link(base, value):
    try:
        target = urljoin(base, value)
        u = urlsplit(target)
        if u.scheme in ('https', 'http') and u.hostname and u.username is None and len(target) <= 2048:
            return target
    except ValueError:
        pass
    return None


def blocks(root, base):
    result, parts, links = [], [], []

    def flush(kind):
        raw = ''.join(parts)
        text = raw if kind == 'code' else clean(raw)
        if text.strip() and text.lower() not in ('subscribe', 'subscribe now', 'share', 'leave a comment'):
            result.append(dict(kind=kind, text=text, links=links.copy()))
        parts.clear()
        links.clear()

    def visit(node, kind):
        tag = node.tag
        if tag in SKIP or auxiliary(node):
            return
        boundary = kind != 'code' and tag in BLOCK
        if boundary:
            flush(kind)
            kind = KINDS.get(tag, kind)
        if tag == 'a' and node.get('href'):
            target = link(base, node.get('href'))
            if target:
                links.append(dict(text=clean(''.join(node.itertext())), href=target))
        if tag == 'br':
            parts.append('\n')
        parts.append(node.text or '')
        for child in node:
            visit(child, kind)
            parts.append(child.tail or '')
        if tag in ('td', 'th'):
            parts.append(' ')
        if boundary:
            flush(kind)

    visit(root, 'paragraph')
    flush('paragraph')
    return result


def from_saved(rows, base):
    result = []
    for row in rows:
        kind = row['kind']
        if kind not in {'paragraph', 'heading', 'bullet', 'quote', 'code'}:
            raise ValueError('unknown block')
        parts = row['parts']
        raw = ''.join(p if isinstance(p, str) else p['text'] for p in parts)
        links = [dict(text=p['text'], href=target) for p in parts if isinstance(p, dict)
                 and p.get('href') and (target := link(base, p['href']))]
        if raw.strip():
            result.append(dict(kind=kind, text=raw if kind == 'code' else clean(raw), links=links))
    return result


def full_text(rows):
    """Preserve article order and boundaries without sending HTML or synthetic IDs."""
    prefixes = {'heading': '## ', 'bullet': '- ', 'quote': '> '}
    return '\n\n'.join(prefixes.get(row['kind'], '') + row['text'] for row in rows)
