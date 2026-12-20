"""Hosted Bloggers job. Importable for offline tests, no local model or key files."""
import argparse
import http.client
import json
import os
import re
from urllib.parse import quote, urlsplit

if __package__:
    from . import fetch_article, summarize
else:
    import fetch_article, summarize

HOST = 'inspiration.landooomed.workers.dev'
ENDPOINT = '/v1/bloggers/'
MODEL = 'V4.1-Flash-1214'
BLOG_ID = re.compile(r'blog-[0-9a-f]{24}')


class Stopped(Exception):
    """Fixed reason only. Never log requests, remote errors, or tokens."""


def https(host, path, *, data=None, auth=None, limit=65536):
    headers = {'Accept': 'application/json'}
    if auth:
        headers['Authorization'] = 'Bearer ' + auth
    if data is not None:
        headers['Content-Type'] = 'application/json'
        data = json.dumps(data, ensure_ascii=False, separators=(',', ':')).encode()
    conn = http.client.HTTPSConnection(host, timeout=65)
    try:
        conn.request('POST' if data is not None else 'GET', path, data, headers)
        response = conn.getresponse()
        if response.status != 200:
            raise Stopped('http-' + str(response.status))
        raw = response.read(limit + 1)
        if len(raw) > limit:
            raise Stopped('oversize')
        return json.loads(raw)
    finally:
        conn.close()


def identity():
    # Actions runner injects these at runtime. Fetch a fresh short-lived ID token.
    url = urlsplit(os.environ['ACTIONS_ID_TOKEN_REQUEST_URL'])
    if (url.scheme != 'https' or not url.hostname or not url.hostname.endswith('.actions.githubusercontent.com')
            or url.username is not None or url.port not in (None, 443)):
        raise Stopped('invalid-issuer-endpoint')
    query = (url.query + '&' if url.query else '') + 'audience=' + quote('https://' + HOST, safe='')
    return https(url.hostname, url.path + '?' + query, auth=os.environ['ACTIONS_ID_TOKEN_REQUEST_TOKEN'])['value']


def send(action, data):
    return https(HOST, ENDPOINT + action, data=data, auth=identity())


def shelf():
    data = https('zh-med.github.io', '/inspiration/data/content.json', limit=2_000_000)
    rows = data['bloggers']['items']
    if data['schemaVersion'] != 1 or not isinstance(rows, list) or len(rows) > 10:
        raise Stopped('invalid-feed')
    return rows


def selected(row):
    # Never accept injected HTML, excerpt, saved text or URL overrides from Pages.
    if (row.get('collection') != 'bloggers' or not BLOG_ID.fullmatch(row.get('id', ''))
            or row.get('restricted') or fetch_article.checked(row['url']).hostname not in fetch_article.HOSTS
            or fetch_article.fetch_article({'url': row['url']})['articleId'] != row['id']):
        return None
    return {k: row[k] for k in ('id', 'url', 'title', 'source', 'publishedAt')}


def process(article, mode, post=send):
    if article['scope'] != 'full' or article['status'] != 'ready':
        return 'no_full_text'
    groups = summarize.groups(article['body'], summarize.MAX_CHARS)
    if mode == 'once' and len(groups) != 1:
        return 'needs_multiple_calls'
    base = dict(articleId=article['articleId'], bodyHash=article['bodyHash'], scope='full',
                version=summarize.version_id(article, MODEL), originalUrl=article['originalUrl'],
                rules=summarize.RULES, count=len(groups), mode=mode)
    ticket = None
    index = 0

    def generate(messages):
        nonlocal index, ticket
        unit = json.loads(messages[1]['content'])
        index += 1
        result = post('step', dict(base, index=index, system=messages[0]['content'], **unit))
        if unit['stage'] == 'final':
            ticket = result['ticket']
        return result['completion']

    # Use the very same coverage, numeric, evidence and synthesis checks as the CLI.
    result = summarize.summarize(article, model=MODEL, generate=generate)
    if result['status'] != 'ready' or not ticket:
        raise Stopped(result['status'])
    receipt = post('publish', dict(base, ticket=ticket, summary=result['summary'], refs=result['refs'],
                                  paragraphs=len(article['body'])))
    if receipt.get('status') != 'published':
        raise Stopped('publish-failed')
    return 'published'


def plan(article):
    if article['status'] != 'ready' or article['scope'] != 'full':
        return 0, 0
    groups = summarize.groups(article['body'], summarize.MAX_CHARS)
    count = len(groups)
    if not count or count > summarize.MAX_UNITS:
        return count, 0
    # Match the v8 Worker's serialized input limit before paying for any fragment.
    def compact(data):
        return json.dumps(data, ensure_ascii=False, separators=(',', ':'))
    for group in groups:
        payload = compact({'stage': 'notes' if count > 1 else 'final', 'units': group})
        messages = [{'role': 'system', 'content': summarize.SYSTEM}, {'role': 'user', 'content': payload}]
        if len(compact(messages).encode()) > 14000:
            return count, 0
    return count, count + int(count > 1)


def capacity(health):
    if (health.get('codeVersion') != 8 or health.get('generation', {}).get('mode') != 'auto'
            or health.get('enabled') is not True or health.get('priceReviewRequired') is not False):
        return 0
    budget = health.get('budget', {})
    keys = ('dailyLimit', 'daily', 'monthlyLimit', 'monthly')
    if not all(type(budget.get(k)) is int and budget[k] >= 0 for k in keys):
        return 0
    return max(0, min(10, budget['dailyLimit'] - budget['daily'], budget['monthlyLimit'] - budget['monthly']))


def run(mode, *, feed=shelf, post=send, get=fetch_article.get_page, public=https,
        remaining=None, report=None):
    if mode not in ('audit', 'check', 'once', 'auto'):
        raise Stopped('invalid-mode')
    # Audit is read-only. All other paths must authenticate before fetching articles.
    if mode != 'audit':
        check = post('check', {'mode': mode})
        if check.get('mode') != mode:
            raise Stopped('mode-mismatch')
        if mode != 'check' and not check.get('enabled'):
            raise Stopped('generation-paused')
    if mode == 'auto' and remaining is None:
        remaining = capacity(public(HOST, '/health'))
    stats = {}
    seen = set()
    for row in feed():
        article = None
        count = calls = 0
        try:
            record = selected(row)
        except (KeyError, AttributeError, TypeError, ValueError):
            record = None
        if not record:
            status = 'ineligible'
        elif record['id'] in seen:
            status = 'duplicate'
        elif mode == 'check':
            status = 'selected'
        else:
            article = fetch_article.fetch_article(record, online=True, get=get)
            count, calls = plan(article)
            if article['status'] != 'ready' or article['scope'] != 'full':
                status = 'no_full_text'
            else:
                old = public(HOST, '/summaries?id=' + article['articleId'])['items']
                if any(r.get('version') == summarize.version_id(article, MODEL) for r in old):
                    status = 'cached'
                elif not calls:
                    status = 'too_large'
                elif mode == 'audit':
                    status = 'ready_to_summarize'
                elif mode == 'auto' and calls > remaining:
                    status = 'deferred_budget'
                else:
                    status = process(article, mode, post)
                    if status == 'published' and mode == 'auto':
                        remaining -= calls
        if record:
            seen.add(record['id'])
        if report:
            report(dict(id=record['id'] if record else None, status=status,
                        extraction=article['status'] if article else None,
                        paragraphs=len(article['body']) if article else 0, chunks=count,
                        requiredCalls=0 if status == 'cached' else calls))
        stats[status] = stats.get(status, 0) + 1
        if status == 'published' and mode == 'once':
            break
    return stats


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('mode', choices=['audit', 'check', 'once', 'auto'])
    args = parser.parse_args()
    if args.mode != 'audit' and (os.environ.get('GITHUB_ACTIONS') != 'true' or os.environ.get('GITHUB_REF') != 'refs/heads/main'):
        print('Hosted main workflow required')
        return 1
    try:
        remaining = None
        if args.mode == 'auto':
            health = https(HOST, '/health')
            remaining = capacity(health)
            if not remaining:
                print('Generation paused. Check Worker mode, lock, pricing and budget.')
                return 0 if os.environ.get('GITHUB_EVENT_NAME') == 'schedule' else 1
        print(json.dumps(run(args.mode, remaining=remaining,
                             report=lambda entry: print(json.dumps(entry), flush=True))))
        return 0
    except Stopped as error:
        print('Stopped:', str(error))
    except Exception:
        print('Job failed')
    return 1


if __name__ == '__main__':
    raise SystemExit(main())
