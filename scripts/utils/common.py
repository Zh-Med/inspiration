"""Private JSON storage and batch reporting for both command-line tools."""
import hashlib
import json
import os
import re
import tempfile
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path
from time import perf_counter

# Only the optional local CLI uses the private experiment files. Hosted jobs run in memory.
ROOT = Path(__file__).resolve().parents[2] / 'Prototype'
OUTPUT = ROOT / 'output'


def now():
    return datetime.now(timezone.utc).isoformat(timespec='milliseconds').replace('+00:00', 'Z')


def digest(value):
    data = json.dumps(value, sort_keys=True, ensure_ascii=False, separators=(',', ':'))
    return hashlib.sha256(data.encode()).hexdigest()


def valid_id(value):
    if not isinstance(value, str) or not re.fullmatch(r'[a-z0-9][a-z0-9_-]{0,95}', value):
        raise ValueError('invalid id')
    return value


def local(path):
    path = Path(path).resolve()
    if not path.is_relative_to(ROOT):
        raise ValueError('outside Prototype')
    return path


def write_json(path, obj):
    path = local(path)
    path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile('w', encoding='utf-8', dir=path.parent, delete=False) as f:
        try:
            json.dump(obj, f, ensure_ascii=False, indent=2, allow_nan=False)
            f.write('\n')
            f.close()
            os.replace(f.name, path)
        finally:
            Path(f.name).unlink(missing_ok=True)


def read_json(path):
    path = local(path)
    if path.suffix != '.json' or path.stat().st_size > 16_000_000:
        raise ValueError('invalid input')
    return json.loads(path.read_text(encoding='utf-8'))


def records(args, *, urls=False):
    for arg in args:
        if urls and arg.startswith('https://'):
            yield arg
            continue
        try:
            data = read_json(arg)
            if urls and isinstance(data, dict):
                data = data.get('bloggers', data)
                if isinstance(data, dict):
                    data = data.get('items', data)
            yield from data if isinstance(data, list) else [data]
        except (OSError, ValueError, RecursionError):
            yield None


def batch(inputs, process, success):
    """Only aggregate statistics reach stdout. A bad record cannot stop its peers."""
    start = perf_counter()
    counts = Counter()
    calls = hits = 0
    seen = set()
    for record in inputs:
        try:
            key = digest(record)
            if key in seen:
                counts['duplicate'] += 1
                continue
            result = process(record)
            seen.add(key)
            counts[result['status']] += 1
            calls += result.get('calls', 0)
            hits += int(result.get('cacheHit', False))
        except (ValueError, TypeError, AttributeError, KeyError, OSError, RecursionError, OverflowError):
            counts['invalid'] += 1
    print(json.dumps(dict(counts=counts, calls=calls, cacheHits=hits,
                          elapsedMs=round((perf_counter() - start) * 1000, 2))))
    if not counts:
        return 1
    return 0 if set(counts) <= {success, 'duplicate'} else 2
