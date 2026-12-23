"""Single-request SSH forced command. No shell commands or client-supplied paths."""
import hashlib
import json
import os
from pathlib import Path
import re
import sys
import tempfile

ROOT = Path('/var/www/minigallery')
KEY = re.compile(r'[0-9]{4}/(?:0[1-9]|1[0-2])/[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}\.(?:webp|svg)')
LIMIT = 16 * 1024 * 1024


SVG_LIMIT = 4 * 1024 * 1024
NS = 'http://www.w3.org/2000/svg'
TAGS = set(('svg g defs symbol title desc style path rect circle ellipse line polyline polygon '
            'text tspan textPath linearGradient radialGradient stop pattern marker clipPath mask '
            'use switch filter feGaussianBlur feOffset feColorMatrix feBlend feMerge feMergeNode '
            'feComposite feFlood feDropShadow').split())
ATTRS = set(('id class role style version viewBox preserveAspectRatio width height x y x1 y1 x2 y2 '
             'cx cy r rx ry fx fy fr d points transform opacity fill stroke color fill-rule fill-opacity '
             'stroke-width stroke-linecap stroke-linejoin stroke-miterlimit stroke-dasharray stroke-dashoffset '
             'stroke-opacity clip-path clip-rule mask filter marker-start marker-mid marker-end markerWidth '
             'markerHeight markerUnits refX refY orient gradientUnits gradientTransform offset spreadMethod '
             'stop-color stop-opacity patternUnits patternTransform patternContentUnits clipPathUnits maskUnits '
             'maskContentUnits font-family font-size font-weight font-style font-stretch font-variant text-anchor '
             'textLength lengthAdjust letter-spacing word-spacing dominant-baseline alignment-baseline baseline-shift '
             'dx dy rotate startOffset display visibility vector-effect shape-rendering text-rendering paint-order '
             'color-interpolation-filters in in2 result type values stdDeviation flood-color flood-opacity mode '
             'operator filterUnits primitiveUnits pathLength direction writing-mode aria-label aria-labelledby '
             'aria-describedby aria-hidden focusable href {http://www.w3.org/1999/xlink}href '
             '{http://www.w3.org/XML/1998/namespace}space').split())


def static_style(value):
    # Only local fragment references and media queries are supported.
    value = re.sub(r'url\(\s*["\x27]?#[\w:.-]+["\x27]?\s*\)', '', value, flags=re.I)
    if re.search(r'@(?!(?:media)\b)|url\s*\(|image(?:-set)?\s*\(|expression\s*\(|'
                 r'javascript\s*:|data\s*:|https?\s*:|//|/\*|\\|[<>]', value, re.I):
        raise ValueError()


def sanitize_svg(data):
    import xml.etree.ElementTree as ET
    if len(data) > SVG_LIMIT:
        raise ValueError()
    text = data.decode('utf-8-sig')
    text = re.sub(r'^\s*<\?xml\s+[^?]*\?>', '', text, count=1)
    if re.search(r'<!(?:DOCTYPE|ENTITY)|<\?|\x00', text, re.I):
        raise ValueError()
    try:
        root = ET.fromstring(text)
    except ET.ParseError:
        raise ValueError()
    if root.tag != '{%s}svg' % NS:
        raise ValueError()
    stack = [(root, 0)]
    count = 0
    while stack:
        node, level = stack.pop()
        count += 1
        tag = node.tag[len(NS)+2:]
        if count > 50000 or level > 80 or node.tag != '{%s}%s' % (NS, tag) or tag not in TAGS:
            raise ValueError()
        if tag == 'style':
            if len(node):
                raise ValueError()
            static_style(node.text or '')
        for attr, value in node.attrib.items():
            if attr not in ATTRS:
                raise ValueError()
            if attr.endswith('href') and not re.fullmatch(r'#[\w:.-]+', value):
                raise ValueError()
            static_style(value)
        for child in list(node):
            if child.tag == '{%s}metadata' % NS:
                node.remove(child)
            else:
                stack.append((child, level+1))
    ET.register_namespace('', NS)
    ET.register_namespace('xlink', 'http://www.w3.org/1999/xlink')
    output = ET.tostring(root, encoding='utf-8')
    if len(output) > SVG_LIMIT:
        raise ValueError()
    return output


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
        for path in public.glob('*/*/*'):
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
        if len(data) > LIMIT or digest(data) != msg['hash']:
            raise ValueError()
        if key.endswith('.svg'):
            sanitize_svg(data)
            if not data.startswith(b'<svg xmlns="http://www.w3.org/2000/svg"') or b'<?' in data:
                raise ValueError()
        elif (data[:4] != b'RIFF' or data[8:12] != b'WEBP'
              or int.from_bytes(data[4:8], 'little') + 8 != len(data)):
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
        if sys.argv[1:] == ['--sanitize-svg']:
            sys.stdout.buffer.write(sanitize_svg(sys.stdin.buffer.read(SVG_LIMIT + 1)))
            sys.exit(0)
        with (ROOT / 'staging/lock').open('a') as lock:
            fcntl.flock(lock, fcntl.LOCK_EX)
            print(json.dumps(receive(ROOT, sys.stdin.buffer)))
    except (OSError, ValueError, KeyError, TypeError):
        sys.exit(1)
