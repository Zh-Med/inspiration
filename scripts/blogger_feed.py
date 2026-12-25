"""Read a verified publisher's RSS body in memory for a selected Bloggers post."""
import html
import http.client
import json
import re
import xml.etree.ElementTree as ET
from datetime import datetime, timezone

if __package__:
    from . import fetch_article as fetch
    from .utils import extract
else:
    import fetch_article as fetch
    from utils import extract

ENCODED = '{http://purl.org/rss/1.0/modules/content/}encoded'
CREATOR = '{http://purl.org/dc/elements/1.1/}creator'
OWNER_URL = re.compile(r'https://filwd\.substack\.com/p/[a-zA-Z0-9_-]+')
OWNER_FEED = 'https://filwd.substack.com/feed'


def get_feed(url):
    return fetch.get_page(url, feed=True)


def snapshot(url, get, *, single=False):
    """Index only direct RSS items. Never follow a link in XML."""
    try:
        final_url, xml = get(url)
        if final_url not in (url, url + '/'):
            return 'unverified_redirect', None
        if len(xml.encode()) > fetch.FEED_LIMIT:
            return 'too_large', None
        if re.match(r'\s*(?:<!doctype\s+html|<html\b)', xml, re.I):
            return 'unexpected_type', None
        if '\x00' in xml or re.search(r'<!\s*(?:DOCTYPE|ENTITY)', xml, re.I):
            return 'invalid_xml', None
        root = ET.fromstring(xml)
        if root.tag != 'rss' or len(root.findall('channel')) != 1:
            return 'invalid_xml', None
        items = root.findall('./channel/item')
        if single and len(items) != 1:
            return 'invalid_xml', None
        if len(items) > 200:
            return 'too_many_items', None
        index = {}
        for item in items:
            links = item.findall('link')
            for link in links:
                try:
                    key = fetch.canonical((link.text or '').strip())
                except ValueError:
                    continue
                # Ambiguous URLs are never resolved by taking the first entry.
                index[key] = item if key not in index and len(links) == 1 and not len(link) else None
        return 'ok', index
    except fetch.StopFetch as exc:
        return str(exc), exc.reason
    except (OSError, http.client.HTTPException):
        return 'fetch_failed', None
    except (ET.ParseError, ValueError, LookupError, RecursionError):
        return 'invalid_xml', None


def field(item, tag):
    nodes = item.findall(tag)
    if len(nodes) != 1 or len(nodes[0]):
        return ''
    return (nodes[0].text or '').strip()


def article_from_item(record, url, item):
    """RSS descriptions, media, summary fields and the public reading hint never qualify."""
    title = extract.clean(html.unescape(field(item, 'title')))
    stamp = extract.published(field(item, 'pubDate'))
    body = field(item, ENCODED)
    description = field(item, 'description')
    if description and extract.Document(description).restricted():
        return 'restricted', None
    if not body:
        return 'no_body', None
    article = fetch.fetch_article(dict(record, bodyMarkup=body, fullText=True, feedUrl=url,
                                      author=extract.clean(field(item, CREATOR))))
    if article['status'] != 'ready':
        return article['status'], None
    if (not title or title != extract.clean(record['title']) or not stamp
            or stamp != extract.published(record['publishedAt'])):
        return 'metadata_mismatch', None
    if body == description:
        return 'no_body', None
    # Short decks, even if copied into content:encoded, need a page check.
    if article['proseCount'] < 2 or article['proseChars'] < 240:
        return 'short_body', None
    return 'ready', article


def owner_article(record, packet):
    """A manual, one-item input. Revalidate all fields and never fall back to a different source."""
    url = record['url']
    if (not isinstance(packet, dict) or not OWNER_URL.fullmatch(url)
            or set(packet) != {'schemaVersion', 'articleId', 'originalUrl', 'collectedAt', 'xml'}
            or packet['schemaVersion'] != 1 or packet['articleId'] != record['id']
            or packet['originalUrl'] != url or not isinstance(packet['xml'], str)
            or len(json.dumps(packet, ensure_ascii=False, separators=(',', ':')).encode()) > 60000):
        raise ValueError('invalid source')
    stamp = packet['collectedAt']
    if not isinstance(stamp, str) or stamp != extract.published(stamp) or not stamp.endswith('Z'):
        raise ValueError('invalid date')
    age = datetime.now(timezone.utc) - datetime.fromisoformat(stamp.replace('Z', '+00:00'))
    if not 0 <= age.total_seconds() < 86400:
        raise ValueError('expired source')
    status, index = snapshot(OWNER_FEED, lambda endpoint: (endpoint, packet['xml']), single=True)
    if status != 'ok' or index.get(url) is None or field(index[url], 'link') != url:
        raise ValueError('invalid item')
    status, article = article_from_item(record, OWNER_FEED, index[url])
    if status != 'ready':
        raise ValueError('unverified body')
    return dict(article, collectedAt=stamp, sourceType='owner_feed')


def read(record, *, get, get_feed, cache, detail):
    """Only accept metadata already selected by blogger_job.selected()."""
    key = fetch.canonical(record['url'])
    target = fetch.checked(key)
    detail.update(feedStatus='not_applicable', pageStatus='not_requested')
    if (target.hostname in fetch.FEED_HOSTS and not target.query
            and re.fullmatch(r'/p/[a-zA-Z0-9_-]+', target.path)):
        url = f'https://{target.hostname}/feed'
        if url not in cache:
            cache[url] = snapshot(url, get_feed)
        status, data = cache[url]
        if status == 'ok':
            if key not in data:
                status = 'not_found'
            elif data[key] is None:
                status = 'ambiguous'
            else:
                try:
                    status, article = article_from_item(record, url, data[key])
                except (ValueError, LookupError, RecursionError):
                    status = 'invalid_item'
                if status == 'ready':
                    detail['feedStatus'] = status
                    return article
        elif data:
            detail['feedReason'] = data
        detail['feedStatus'] = status
        # An access challenge can also arrive as a 200 HTML response to /feed.
        if status in ('restricted', 'unexpected_type', 'unverified_redirect', 'redirect_limit'):
            return dict(fetch.fetch_article(record), sourceType='feed', status=status)
    article = fetch.fetch_article(record, online=True, get=get)
    detail['pageStatus'] = article['status']
    if article.get('reason'):
        detail['pageReason'] = article['reason']
    return article
