"""Single-request SSH forced command. No shell commands or client-supplied paths."""
import hashlib
import json
import os
from pathlib import Path
import re
import sys
import tempfile

ROOT = Path('/var/www/minigallery')
KEY = re.compile(r'[0-9]{4}/(?:0[1-9]|1[0-2])/[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}\.webp')
LIMIT = 16 * 1024 * 1024


def digest(data):
    return hashlib.sha256(data).hexdigest()


def checked(root, key):
    if not isinstance(key, str) or not KEY.fullmatch(key):
        raise ValueError()
    path = root / key
    if path.resolve() != path:
        raise ValueError()
    return path


def receive(root, stream):
    msg = json.loads(stream.readline(1024))
    op = msg['op']
    public = root / 'gallery'
    if op == 'list':
        files = {}
        for path in public.glob('*/*/*.webp'):
            key = path.relative_to(public).as_posix()
            if KEY.fullmatch(key) and checked(public, key).is_file():
                files[key] = digest(path.read_bytes())
        return files
    key = msg['key']
    path = checked(public, key)
    archived = checked(root / 'withdrawn/gallery', key)
    if op == 'withdraw':
        if not path.is_file() or digest(path.read_bytes()) != msg['hash']:
            raise ValueError()
        archived.parent.mkdir(parents=True, exist_ok=True)
        os.replace(str(path), str(archived))
    elif op in ('put', 'replace'):
        data = stream.read(LIMIT + 1)
        if (len(data) > LIMIT or data[:4] != b'RIFF' or data[8:12] != b'WEBP'
                or int.from_bytes(data[4:8], 'little') + 8 != len(data)
                or digest(data) != msg['hash']):
            raise ValueError()
        path.parent.mkdir(parents=True, exist_ok=True)
        with tempfile.NamedTemporaryFile(dir=str(root / 'staging')) as tmp:
            tmp.write(data)
            tmp.flush()
            os.fchmod(tmp.fileno(), 0o644)
            if op == 'replace':
                if not path.is_file() or digest(path.read_bytes()) != msg['previous']:
                    raise ValueError()
                # Keep the old file visible until the new copy is ready.
                with tempfile.TemporaryDirectory(dir=str(root / 'staging')) as folder:
                    ready = os.path.join(folder, 'ready')
                    os.link(tmp.name, ready)
                    os.replace(ready, str(path))
            else:
                os.link(tmp.name, str(path))
    else:
        raise ValueError()
    return {'ok': True}


if __name__ == '__main__':
    import fcntl
    os.umask(0o022)
    try:
        with (ROOT / 'staging/lock').open('a') as lock:
            fcntl.flock(lock, fcntl.LOCK_EX)
            print(json.dumps(receive(ROOT, sys.stdin.buffer)))
    except (OSError, ValueError, KeyError, TypeError):
        sys.exit(1)
