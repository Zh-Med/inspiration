"""Hosted Bloggers job. Importable for offline tests, no local model or key files."""
import argparse
import http.client
import json
import os
import re
from urllib.parse import quote, urlsplit

if __package__:
    from . import blogger_feed, fetch_article, summarize
else:
    import blogger_feed
    import fetch_article, summarize

HOST = 'inspiration.landooomed.workers.dev'
ENDPOINT = '/v1/bloggers/'
MODEL = 'V4.1-Flash-1214'
BLOG_ID = re.compile(r'blog-[0-9a-f]{24}')
WORKER_VERSION = 12
DAILY_LIMIT = 10
REJECTIONS = {'invalid-output', 'output-incomplete', 'output-json', 'output-length', 'output-text',
              'output-coverage', 'output-refs', 'output-number', 'output-echo',
              'output-words', 'output-chars', 'output-both'}
LOCAL_ERRORS = REJECTIONS | {'step-unavailable', 'invalid-step', 'incomplete', 'too_long'}
WORKER_ERRORS = LOCAL_ERRORS | {'auth-failed', 'balance', 'rate-limit', 'provider-error', 'provider-response',
                               'storage-failed', 'not-reserved', 'locked', 'secret-unavailable', 'window-closed', 'article-budget'}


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
    try:
        data = https('zh-med.github.io', '/inspiration/data/content.json', limit=2_000_000)
    except (Stopped, OSError, http.client.HTTPException, ValueError):
        raise Stopped('shelf-unavailable') from None
    rows = data['bloggers']['items']
    if data['schemaVersion'] != 1 or not isinstance(rows, list) or len(rows) > 10:
        raise Stopped('invalid-feed')
    return rows


def selected(row):
    # Never accept injected HTML, excerpt, saved text or URL overrides from Pages.
    if (row.get('collection') != 'bloggers' or not BLOG_ID.fullmatch(row.get('id', ''))
            or not all(isinstance(row.get(k), str) for k in ('title', 'publishedAt', 'source', 'url'))
            or row.get('restricted') or fetch_article.checked(row['url']).hostname not in fetch_article.HOSTS
            or fetch_article.fetch_article({'url': row['url']})['articleId'] != row['id']):
        return None
    return {k: row[k] for k in ('id', 'url', 'title', 'source', 'publishedAt')}


def published_version(article, public, mode, detail):
    """A failed public lookup must never authorize a new charge."""
    try:
        lookup = public(HOST, '/summaries?id=' + article['articleId'])
        old = lookup['items']
        if not isinstance(old, list) or any(not isinstance(r, dict) for r in old):
            raise ValueError
    except (Stopped, OSError, http.client.HTTPException, ValueError, KeyError, TypeError):
        if mode == 'audit':
            return 'lookup_failed'
        raise Stopped('summary-lookup-unavailable') from None
    if any(r.get('version') == summarize.version_id(article, MODEL) or (
            r.get('rulesVersion') == 'en-blog-v2' and r.get('model') == MODEL and r.get('scope') == 'full'
            and r.get('articleId') == article['articleId'] and r.get('bodyHash') == article['legacyBodyHash'])
           for r in old):
        return 'cached'
    # The public flag has no version. Only diagnose can verify which step failed.
    if lookup.get('generationStatus') == 'rejected':
        detail['previousRejection'] = True
    if old and detail.get('feedStatus') != 'not_applicable':
        # A different representation can change links or embeds without an edit.
        # Keep an existing published summary instead of automatically paying twice.
        return 'source_version_changed'
    return None


def metadata(article, mode, recovery=None):
    base = dict(articleId=article['articleId'], bodyHash=article['bodyHash'], scope='full',
                version=summarize.version_id(article, MODEL), originalUrl=article['originalUrl'],
                rules=summarize.RULES, inputBytes=len(article['body'].encode()), mode=mode)
    if recovery in ('retry', 'compact'):
        base[recovery] = True
    return base


def process(article, mode, post=send, *, recovery=None, diagnostic=None):
    if article['scope'] != 'full' or article['status'] != 'ready':
        return 'no_full_text'
    base = metadata(article, mode, recovery)
    ticket = None
    failure = None

    def generate(messages):
        nonlocal ticket, failure
        if diagnostic is not None:
            diagnostic.update(stage='final')
        try:
            result = post('step', dict(base, system=messages[0]['content'], body=messages[1]['content']))
        except Stopped as exc:
            failure = exc
            raise
        ticket = result['ticket']
        return result['completion']

    result = summarize.summarize(article, model=MODEL, generate=generate)
    if failure is not None:
        raise failure
    if result['status'] != 'ready' or not ticket:
        raise Stopped(result['status'])
    if diagnostic is not None:
        diagnostic.update(stage='publish')
    receipt = post('publish', dict(base, ticket=ticket, summary=result['summary']))
    if receipt.get('status') != 'published':
        raise Stopped('publish-failed')
    return 'published'


def plan(article):
    return int(article['status'] == 'ready' and article['scope'] == 'full'
               and 0 < len(article['body'].encode()) <= summarize.MAX_BYTES)


def capacity(health):
    if (not isinstance(health, dict) or not isinstance(health.get('generation'), dict)
            or health.get('codeVersion') != WORKER_VERSION or health['generation'].get('mode') != 'auto'
            or health.get('enabled') is not True or health.get('priceReviewRequired') is not False):
        return 0
    budget = health.get('budget', {})
    keys = ('dailyLimit', 'daily', 'monthlyLimit', 'monthly')
    if not isinstance(budget, dict) or not all(type(budget.get(k)) is int and budget[k] >= 0 for k in keys):
        return 0
    return max(0, min(DAILY_LIMIT, budget['dailyLimit'] - budget['daily'], budget['monthlyLimit'] - budget['monthly']))


def remaining_after_failure(public, remaining, planned, detail):
    # A failed request may already have reserved the article cost.
    # Only the Worker knows which requests were cached and which were charged.
    try:
        available = capacity(public(HOST, '/health'))
    except (Stopped, OSError, http.client.HTTPException, ValueError):
        detail['budgetSource'] = 'conservative'
        return max(0, remaining - planned)
    detail['budgetSource'] = 'worker'
    return min(remaining, available)


def handle_article(article, mode, calls, remaining, post, recovery, detail, report):
    """Consult step history before reserving anything. Never retry a new version."""
    if mode in ('auto', 'diagnose'):
        info = post('plan', metadata(article, mode, recovery))
        status, needed = info.get('status'), info.get('calls')
        if type(needed) is not int or not 0 <= needed <= calls:
            raise Stopped('invalid-plan')
        reserved = info.get('reserveFen')
        if type(reserved) is int and 0 <= reserved <= 1499:
            detail['reserveFen'] = reserved
        if status in ('rejected', 'retry-exhausted'):
            index, code, extra = info.get('index'), info.get('error'), info.get('manualRetryCalls')
            if (type(index) is not int or not 1 <= index <= calls or code not in REJECTIONS
                    or type(extra) is not int or not 0 <= extra <= calls):
                raise Stopped('invalid-plan')
            detail.update(error=code, index=index, manualRetryCalls=extra,
                          stage='final')
            if info.get('manualCompactCalls') == 1:
                detail['manualCompactCalls'] = 1
            return status, 0
        if status == 'deferred_budget':
            detail['budgetSource'] = 'monthly_fen'
            return status, needed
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
        if code == 'article-budget':
            detail['budgetSource'] = 'monthly_fen'
            return 'deferred_budget', calls
        if mode != 'auto' or code not in LOCAL_ERRORS:
            if report:
                report(dict(id=article['articleId'], status='stopped', error=code, **detail))
            raise
        detail.update(error=code)
        return ('rejected' if code in REJECTIONS else 'article_failed'), calls


def run(mode, *, feed=shelf, post=send, get=fetch_article.get_page, get_feed=blogger_feed.get_feed, public=https,
        remaining=None, report=None, retry_id=None, compact=False, owner_id=None):
    if mode not in ('audit', 'diagnose', 'check', 'once', 'auto'):
        raise Stopped('invalid-mode')
    if compact and not retry_id:
        raise Stopped('compact-target-required')
    if retry_id is not None and (mode != 'auto' or not BLOG_ID.fullmatch(retry_id)):
        raise Stopped('invalid-retry-target')
    if owner_id is not None and (mode not in ('diagnose', 'auto') or not BLOG_ID.fullmatch(owner_id)
                                 or (retry_id and retry_id != owner_id)):
        raise Stopped('invalid-owner-target')
    target = owner_id or retry_id
    recovery = 'compact' if compact else 'retry' if retry_id else None
    check = {}
    # Audit is read-only. All other paths must authenticate before fetching articles.
    if mode != 'audit':
        check = post('check', {'mode': mode, **({'ownerSource': True} if owner_id else {})})
        if check.get('mode') != mode:
            raise Stopped('mode-mismatch')
        if mode not in ('check', 'diagnose') and not check.get('enabled'):
            raise Stopped('generation-paused')
        if mode != 'check' and check.get('codeVersion') != WORKER_VERSION:
            raise Stopped('full-text-requires-v12')
        if owner_id and not check.get('ownerSource'):
            raise Stopped('owner-source-unavailable')
    if mode == 'auto' and remaining is None:
        remaining = capacity(public(HOST, '/health'))
    stats = {}
    seen = set()
    snapshots = {}
    for row in feed():
        if target and (not isinstance(row, dict) or row.get('id') != target):
            continue
        detail = {}
        article = None
        calls = 0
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
            if owner_id:
                try:
                    article = blogger_feed.owner_article(record, check['ownerSource'])
                except (ValueError, TypeError, LookupError, RecursionError):
                    raise Stopped('invalid-owner-source') from None
                detail.update(feedStatus='verified_owner_copy', pageStatus='not_requested')
            else:
                article = blogger_feed.read(record, get=get, get_feed=get_feed, cache=snapshots, detail=detail)
            detail['sourceType'] = article['sourceType']
            calls = plan(article)
            detail['inputBytes'] = len(article['body'].encode())
            if article['status'] != 'ready' or article['scope'] != 'full':
                status = 'no_full_text'
            elif (found := published_version(article, public, mode, detail)):
                status, calls = found, 0
            else:
                if not calls:
                    status = 'too_large'
                elif mode == 'audit':
                    status = 'ready_to_summarize'
                else:
                    status, calls = handle_article(article, mode, calls, remaining, post,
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
                        paragraphs=article['paragraphs'] if article else 0,
                        requiredCalls=0 if status == 'cached' else calls, **detail))
        stats[status] = stats.get(status, 0) + 1
        if status == 'published' and mode == 'once':
            break
    if target and target not in seen:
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
        owner_id = None
        if os.environ.get('BLOG_OWNER_SOURCE') == 'true':
            owner_id = os.environ.get('BLOG_RETRY_ID', '').strip()
            if (os.environ.get('GITHUB_EVENT_NAME') != 'workflow_dispatch'
                    or args.mode not in ('diagnose', 'auto', 'retry', 'compact') or not BLOG_ID.fullmatch(owner_id)):
                raise Stopped('manual-owner-source-target-required')
        compact = args.mode == 'compact'
        if args.mode in ('retry', 'compact'):
            retry_id = os.environ.get('BLOG_RETRY_ID', '').strip()
            if os.environ.get('GITHUB_EVENT_NAME') != 'workflow_dispatch' or not BLOG_ID.fullmatch(retry_id):
                raise Stopped('manual-article-id-required')
            args.mode = 'auto'
        if args.mode == 'auto':
            health = https(HOST, '/health')
            if health.get('codeVersion') != WORKER_VERSION:
                raise Stopped('full-text-requires-v12')
            remaining = capacity(health)
            if not remaining:
                print('Generation paused. Check Worker mode, lock, pricing and budget.')
                return 0 if os.environ.get('GITHUB_EVENT_NAME') == 'schedule' else 1
        stats = run(args.mode, remaining=remaining, retry_id=retry_id, compact=compact, owner_id=owner_id,
                    report=lambda entry: print(json.dumps(entry), flush=True))
        print(json.dumps(stats))
        if (retry_id or (owner_id and args.mode == 'auto')) and not (stats.get('published') or stats.get('cached')):
            return 1
        if any(stats.get(name) for name in ('rejected', 'retry-exhausted', 'article_failed', 'no_full_text',
                                            'source_version_changed', 'lookup_failed', 'deferred_budget', 'too_large')):
            print('::warning::Some articles were skipped. See article IDs and validation codes above.')
        return 0
    except Stopped as error:
        print('Stopped:', str(error))
    except Exception:
        print('Job failed')
    return 1


if __name__ == '__main__':
    raise SystemExit(main())
