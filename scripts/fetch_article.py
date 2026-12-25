"""Convert selected Bloggers records or approved public HTTPS pages into article.json."""
import argparse
import hashlib
import http.client
import re
import ssl
from urllib.parse import parse_qsl, quote, urlencode, urljoin, urlsplit, urlunsplit

if __package__:
    from .utils import common, extract
else:
    from utils import common, extract

# Network boundary only. Selection, polling and ordering remain in server/bloggers.mjs.
HOSTS = frozenset("""
www.oneusefulthing.org minimaxir.com maggieappleton.com www.normaltech.ai
simonwillison.net www.interconnects.ai chipsandcheese.com www.understandingai.org
www.jeffgeerling.com www.dwarkesh.com lucasgerads.com tmy.se filwd.substack.com
sushmey.substack.com attentionmarkets.substack.com
""".split())
LIMIT = 2_000_000
FEED_LIMIT = 4_000_000
# Only publishers whose public RSS bodies have been compared with article pages.
FEED_HOSTS = frozenset(('filwd.substack.com', 'www.oneusefulthing.org', 'www.interconnects.ai',
                        'chipsandcheese.com', 'www.dwarkesh.com'))


def checked(url):
    u = urlsplit(url)
    if (u.scheme != 'https' or not u.hostname or '.' not in u.hostname or u.username is not None
            or u.port not in (None, 443) or re.search(r'[\s\\\x00-\x1f]', url)):
        raise ValueError('invalid URL')
    return u


def canonical(url):
    u = checked(url)
    pairs = [(k, v) for k, v in parse_qsl(u.query, keep_blank_values=True)
             if not re.match('utm_|fbclid|gclid', k, re.I)]
    query = urlencode(sorted(pairs, key=lambda item: item[0]), safe='*').replace('~', '%7E')
    path = quote(u.path.removesuffix('/') or '/', safe="/%:@!$&'()*+,;=-._~")
    return urlunsplit(('https', u.hostname.encode('idna').decode(), path, query, ''))


class StopFetch(Exception):
    """Only locally defined reasons may reach a hosted job report."""
    def __init__(self, status, reason=None):
        super().__init__(status)
        self.reason = reason


def get_page(url, *, feed=False):
    """Bounded GET with no proxy, credentials, cookies, JS or cross-host redirects."""
    host = checked(url).hostname
    if host not in HOSTS:
        raise StopFetch('unapproved_host')
    if feed and (host not in FEED_HOSTS or url != f'https://{host}/feed'):
        raise StopFetch('unapproved_feed')
    types = ('application/rss+xml', 'application/xml', 'text/xml') if feed else ('text/html', 'application/xhtml+xml')
    limit = FEED_LIMIT if feed else LIMIT
    key = canonical(url)
    for _ in range(4):
        u = checked(url)
        if u.hostname != host or re.search(r'/(?:log-?in|sign-?in|subscribe|challenge)(?:/|$)', u.path, re.I):
            raise StopFetch('restricted', 'access_redirect')
        if canonical(url) != key:
            raise StopFetch('unverified_redirect')
        conn = http.client.HTTPSConnection(host, timeout=15)
        try:
            target = urlunsplit(('', '', u.path or '/', u.query, ''))
            conn.request('GET', target, headers={'User-Agent': 'Inspiration/0.3 (personal read-only research radar)'})
            response = conn.getresponse()
            if response.status in (401, 402, 403, 407, 429, 451):
                raise StopFetch('restricted', f'http_{response.status}')
            if response.getheader('cf-mitigated'):
                raise StopFetch('restricted', 'challenge')
            if response.status in (301, 302, 303, 307, 308) and response.getheader('Location'):
                url = urljoin(url, response.getheader('Location'))
                continue
            if response.status != 200:
                raise StopFetch('http_error', f'http_{response.status}')
            if response.headers.get_content_type() not in types:
                raise StopFetch('unexpected_type')
            data = response.read(limit + 1)
            size = response.getheader('Content-Length')
            if len(data) > limit or (size and int(size) != len(data)):
                raise StopFetch('size_mismatch')
            return url, data.decode('utf-8-sig' if feed else response.headers.get_content_charset() or 'utf-8')
        except TimeoutError:
            raise StopFetch('fetch_failed', 'timeout') from None
        except ssl.SSLError:
            raise StopFetch('fetch_failed', 'tls') from None
        finally:
            conn.close()
    raise StopFetch('redirect_limit')


def fetch_article(record, *, online=False, get=get_page):
    """Pure conversion for local records. Passing a URL explicitly requests a page."""
    if isinstance(record, str):
        record, online = {'url': record}, True
    url = record.get('originalUrl') or record['url']
    key = canonical(url)
    uid = record.get('articleId') or record.get('id') or 'blog-' + hashlib.sha256(key.encode()).hexdigest()[:24]
    host = checked(url).hostname
    article = dict(articleId=common.valid_id(uid), canonicalUrl=key, originalUrl=url,
                   domain=host, requestDomain=host, title=record.get('title') or '',
                   author=record.get('author') or '', source=record.get('source') or '',
                   publishedAt=extract.published(record.get('publishedAt')), collectedAt=common.now(),
                   sourceType='link', body='', paragraphs=0, bodyHash=None, status='link_only', scope='link',
                   extractionVersion='blog-v3')
    if record.get('restricted'):
        return dict(article, status='restricted')
    if record.get('collectedAt') and (record.get('bodyMarkup') or record.get('summaryMarkup')
                                      or 'html' in record or record.get('excerpt')):
        article['collectedAt'] = extract.published(record['collectedAt'])
    full = False
    try:
        if record.get('originalBlocks'):
            origin = record.get('textSource')
            request_host = host if origin == 'page' else None
            if origin == 'feed' and record.get('feedUrl'):
                request_host = checked(record['feedUrl']).hostname
            article.update(sourceType='saved', savedSourceType=origin, requestDomain=request_host,
                           collectedAt=extract.published(record.get('collectedAt')))
            rows = extract.from_saved(record['originalBlocks'], url)
            full = record.get('fullText') is True
        else:
            markup = record.get('bodyMarkup') or record.get('summaryMarkup')
            if markup:
                article.update(sourceType='feed', requestDomain=checked(record['feedUrl']).hostname
                               if record.get('feedUrl') else None)
                full = bool(record.get('bodyMarkup')) and record.get('fullText') is True
            elif record.get('html') is not None or (online and not record.get('excerpt')):
                article['sourceType'] = 'page'
                if record.get('html') is not None:
                    markup = record['html']
                else:
                    url, markup = get(url)
                    if checked(url).hostname != host or canonical(url) != key:
                        raise StopFetch('unverified_redirect')
                    article['originalUrl'] = url
            elif record.get('excerpt'):
                abstract = record.get('excerptKind') == 'abstract'
                article.update(sourceType='abstract' if abstract else 'excerpt', requestDomain=None)
                markup = None
                rows = [dict(kind='paragraph', text=record['excerpt'], links=[])]
            else:
                return article

            if markup is not None:
                if len(markup.encode()) > LIMIT:
                    raise StopFetch('too_large')
                doc = extract.Document(markup)
                if doc.restricted():
                    raise StopFetch('restricted', 'access_marker')
                if article['sourceType'] == 'page':
                    meta = doc.metadata()
                    for field in ('title', 'source', 'author', 'publishedAt'):
                        value = extract.published(meta[field]) if field == 'publishedAt' else meta[field]
                        article[field] = article[field] or value or article[field]
                    node = doc.container(host)
                    if node is None:
                        return dict(article, status='no_container')
                    full = node in doc.closed
                else:
                    node = doc.root
                    full = full and len(doc.stack) == 1
                full = full and not extract.continuation(node)
                rows = extract.blocks(node, url)
    except StopFetch as exc:
        return dict(article, status=str(exc), reason=exc.reason or str(exc))
    except (OSError, http.client.HTTPException, LookupError, ValueError, RecursionError):
        return dict(article, status='fetch_failed')

    if not rows or not any(r['text'].strip() and r['kind'] != 'heading' for r in rows):
        return dict(article, status='empty')
    if any(extract.GATE.search(r['text']) for r in rows):
        return dict(article, status='restricted')
    if (extract.truncated(rows)
            or record.get('truncated') or record.get('fullText') is False
            or record.get('scope') in ('excerpt', 'abstract', 'link')):
        full = False
    scope = 'full' if full else ('abstract' if article['sourceType'] == 'abstract' else 'excerpt')
    body = extract.full_text(rows)
    # Match already published v2 results without storing old IDs in the new text.
    legacy_hash = common.digest([dict(row, id=f'p{i}') for i, row in enumerate(rows, 1)])
    prose = [r['text'] for r in rows if r['kind'] in ('paragraph', 'quote', 'bullet')
             and extract.substantive(r['text'])]
    return dict(article, body=body, bodyHash=common.digest(body), scope=scope,
                links=[link for row in rows for link in row['links']], paragraphs=len(rows),
                proseCount=len(prose), proseChars=sum(map(len, prose)), legacyBodyHash=legacy_hash,
                status='ready' if full else scope)


def save_article(record, *, output=common.OUTPUT, **kwargs):
    article = fetch_article(record, **kwargs)
    path = output / 'articles' / article['articleId'] / 'article.json'
    common.write_json(path, article)
    return article


def fetch_many(inputs, **kwargs):
    return common.batch(inputs, lambda row: save_article(row, **kwargs), 'ready')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('inputs', nargs='+', help='HTTPS URL or Prototype JSON file')
    parser.add_argument('--online', action='store_true', help='also fetch pages for link records in JSON')
    args = parser.parse_args()
    raise SystemExit(fetch_many(common.records(args.inputs, urls=True), online=args.online))
