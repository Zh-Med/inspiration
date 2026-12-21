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
REJECTIONS = {'invalid-output', 'output-incomplete', 'output-json', 'output-length', 'output-text',
              'output-coverage', 'output-refs', 'output-number', 'output-echo',
              'output-words', 'output-chars', 'output-both'}
LOCAL_ERRORS = REJECTIONS | {'step-unavailable', 'invalid-step', 'invalid-notes', 'incomplete', 'too_long'}
WORKER_ERRORS = LOCAL_ERRORS | {'auth-failed', 'balance', 'rate-limit', 'provider-error', 'provider-response',
                               'storage-failed', 'not-reserved', 'locked', 'secret-unavailable', 'window-closed'}


class Stopped(Exception):
    """Fixed reason only. Never log requests, remote errors, or tokens."""

    def __init__(self, reason, payload=None):
        super().__init__(reason)
        self.counts = {}
        if reason in ('output-words', 'output-chars', 'output-both') and payload:
            for field in ('words', 'chars'):
                value = payload.get(field)
                if type(value) is int and 0 < value <= 65536:
                    self.counts[field] = value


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
            # Never propagate a remote message, model output, or authentication response.
            if host == HOST and path.startswith(ENDPOINT) and response.status in (400, 409, 502, 503):
                try:
                    payload = json.loads(response.read(1024))
                    code = payload['error']
                    if code in WORKER_ERRORS:
                        raise Stopped(code, payload)
                except (KeyError, ValueError, TypeError):
                    pass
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


def metadata(article, mode, count, recovery=None):
    base = dict(articleId=article['articleId'], bodyHash=article['bodyHash'], scope='full',
                version=summarize.version_id(article, MODEL), originalUrl=article['originalUrl'],
                rules=summarize.RULES, count=count, mode=mode)
    if recovery in ('retry', 'compact'):
        base[recovery] = True
    return base


def process(article, mode, post=send, *, recovery=None, diagnostic=None):
    if article['scope'] != 'full' or article['status'] != 'ready':
        return 'no_full_text'
    groups = summarize.groups(article['body'], summarize.MAX_CHARS)
    if mode == 'once' and len(groups) != 1:
        return 'needs_multiple_calls'
    base = metadata(article, mode, len(groups), recovery)
    ticket = None
    index = 0
    failure = None

    def generate(messages):
        nonlocal index, ticket, failure
        unit = json.loads(messages[1]['content'])
        index += 1
        if diagnostic is not None:
            diagnostic.update(stage=unit['stage'], index=index)
        try:
            result = post('step', dict(base, index=index, system=messages[0]['content'], **unit))
        except Stopped as exc:
            failure = exc
            raise
        if unit['stage'] == 'final':
            ticket = result['ticket']
        return result['completion']

    # Use the very same coverage, numeric, evidence and synthesis checks as the CLI.
    result = summarize.summarize(article, model=MODEL, generate=generate)
    if failure is not None:
        raise failure
    if result['status'] != 'ready' or not ticket:
        raise Stopped(result['status'])
    if diagnostic is not None:
        diagnostic.update(stage='publish')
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
    if (not isinstance(health, dict) or not isinstance(health.get('generation'), dict)
            or health.get('codeVersion') not in (8, 9, 10) or health['generation'].get('mode') != 'auto'
            or health.get('enabled') is not True or health.get('priceReviewRequired') is not False):
        return 0
    budget = health.get('budget', {})
    keys = ('dailyLimit', 'daily', 'monthlyLimit', 'monthly')
    if not isinstance(budget, dict) or not all(type(budget.get(k)) is int and budget[k] >= 0 for k in keys):
        return 0
    return max(0, min(10, budget['dailyLimit'] - budget['daily'], budget['monthlyLimit'] - budget['monthly']))


def remaining_after_failure(public, remaining, planned, detail):
    # A rejected chunk stops the article before later steps reserve anything.
    # Only the Worker knows which requests were cached and which were charged.
    try:
        available = capacity(public(HOST, '/health'))
    except (Stopped, OSError, http.client.HTTPException, ValueError):
        detail['budgetSource'] = 'conservative'
        return max(0, remaining - planned)
    detail['budgetSource'] = 'worker'
    return min(remaining, available)


def handle_article(article, mode, count, calls, remaining, post, check, recovery, detail, report):
    """Consult step history before reserving anything. Never retry a new version."""
    if mode in ('auto', 'diagnose') and check.get('codeVersion') in (9, 10):
        info = post('plan', metadata(article, mode, count, recovery))
        status, needed = info.get('status'), info.get('calls')
        if type(needed) is not int or not 0 <= needed <= calls:
            raise Stopped('invalid-plan')
        if status in ('rejected', 'retry-exhausted'):
            index, code, extra = info.get('index'), info.get('error'), info.get('manualRetryCalls')
            if (type(index) is not int or not 1 <= index <= calls or code not in REJECTIONS
                    or type(extra) is not int or not 0 <= extra <= calls):
                raise Stopped('invalid-plan')
            detail.update(error=code, index=index, manualRetryCalls=extra,
                          stage='notes' if count > 1 and index <= count else 'final')
            if info.get('manualCompactCalls') == 1:
                detail['manualCompactCalls'] = 1
            return status, 0
        if status == 'no-rejection':
            return status, 0
        if status != 'ready' or (recovery == 'compact' and needed != 1):
            raise Stopped('invalid-plan')
        calls = needed
    if mode == 'diagnose':
        return ('ready_to_summarize' if calls else 'steps_saved'), calls
    if mode == 'auto' and calls > remaining:
        return 'deferred_budget', calls
    try:
        return process(article, mode, post, recovery=recovery, diagnostic=detail), calls
    except Stopped as exc:
        code = str(exc)
        detail.update(exc.counts)
        if mode != 'auto' or code not in LOCAL_ERRORS:
            if report:
                report(dict(id=article['articleId'], status='stopped', error=code, **detail))
            raise
        detail.update(error=code)
        return ('rejected' if code in REJECTIONS else 'article_failed'), calls


def run(mode, *, feed=shelf, post=send, get=fetch_article.get_page, public=https,
        remaining=None, report=None, retry_id=None, compact=False):
    if mode not in ('audit', 'diagnose', 'check', 'once', 'auto'):
        raise Stopped('invalid-mode')
    if compact and not retry_id:
        raise Stopped('compact-target-required')
    if retry_id is not None and (mode != 'auto' or not BLOG_ID.fullmatch(retry_id)):
        raise Stopped('invalid-retry-target')
    recovery = 'compact' if compact else 'retry' if retry_id else None
    check = {}
    # Audit is read-only. All other paths must authenticate before fetching articles.
    if mode != 'audit':
        check = post('check', {'mode': mode})
        if check.get('mode') != mode:
            raise Stopped('mode-mismatch')
        if mode not in ('check', 'diagnose') and not check.get('enabled'):
            raise Stopped('generation-paused')
        if mode == 'diagnose' and check.get('codeVersion') not in (9, 10):
            raise Stopped('diagnosis-requires-v9')
        if compact and check.get('codeVersion') != 10:
            raise Stopped('compact-requires-v10')
        if retry_id and check.get('codeVersion') not in (9, 10):
            raise Stopped('retry-requires-v9')
    if mode == 'auto' and remaining is None:
        remaining = capacity(public(HOST, '/health'))
    stats = {}
    seen = set()
    for row in feed():
        if retry_id and (not isinstance(row, dict) or row.get('id') != retry_id):
            continue
        detail = {}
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
                else:
                    status, calls = handle_article(article, mode, count, calls, remaining, post, check,
                                                   recovery, detail, report)
                    if mode == 'auto':
                        if status == 'published':
                            remaining -= calls
                        elif calls and status in ('article_failed', 'rejected'):
                            remaining = remaining_after_failure(public, remaining, calls, detail)
                        detail['remainingCalls'] = remaining
        if record:
            seen.add(record['id'])
        if report:
            report(dict(id=record['id'] if record else None, status=status,
                        extraction=article['status'] if article else None,
                        paragraphs=len(article['body']) if article else 0, chunks=count,
                        requiredCalls=0 if status == 'cached' else calls, **detail))
        stats[status] = stats.get(status, 0) + 1
        if status == 'published' and mode == 'once':
            break
    if retry_id and retry_id not in seen:
        raise Stopped('target-not-on-shelf')
    return stats


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('mode', choices=['audit', 'diagnose', 'check', 'once', 'auto', 'retry', 'compact'])
    args = parser.parse_args()
    if args.mode != 'audit' and (os.environ.get('GITHUB_ACTIONS') != 'true' or os.environ.get('GITHUB_REF') != 'refs/heads/main'):
        print('Hosted main workflow required')
        return 1
    try:
        remaining = None
        retry_id = None
        compact = args.mode == 'compact'
        if args.mode in ('retry', 'compact'):
            retry_id = os.environ.get('BLOG_RETRY_ID', '').strip()
            if os.environ.get('GITHUB_EVENT_NAME') != 'workflow_dispatch' or not BLOG_ID.fullmatch(retry_id):
                raise Stopped('manual-article-id-required')
            args.mode = 'auto'
        if args.mode == 'auto':
            health = https(HOST, '/health')
            remaining = capacity(health)
            if not remaining:
                print('Generation paused. Check Worker mode, lock, pricing and budget.')
                return 0 if os.environ.get('GITHUB_EVENT_NAME') == 'schedule' else 1
        stats = run(args.mode, remaining=remaining, retry_id=retry_id, compact=compact,
                    report=lambda entry: print(json.dumps(entry), flush=True))
        print(json.dumps(stats))
        if retry_id and not (stats.get('published') or stats.get('cached')):
            return 1
        if any(stats.get(name) for name in ('rejected', 'retry-exhausted', 'article_failed')):
            print('::warning::Some articles were skipped. See article IDs and validation codes above.')
        return 0
    except Stopped as error:
        print('Stopped:', str(error))
    except Exception:
        print('Job failed')
    return 1


if __name__ == '__main__':
    raise SystemExit(main())
