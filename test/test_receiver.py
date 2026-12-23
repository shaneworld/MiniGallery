from io import BytesIO
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

from deploy.receiver import receive, digest


class ReceiverTests(unittest.TestCase):
    def test_publish_and_archive(self):
        with TemporaryDirectory() as directory:
            root = Path(directory).resolve()
            (root / 'staging').mkdir()
            (root / 'gallery').mkdir()
            key = '2026/12/01010101-abcd-abcd-abcd-0123456789ab.webp'
            data = b'RIFF\x08\0\0\0WEBPtest'

            def request(op, path=key, sha=digest(data), payload=b'', previous=None):
                header = json.dumps(dict(op=op, key=path, hash=sha, previous=previous)).encode()
                return receive(root, BytesIO(header + b'\n' + payload))

            self.assertEqual(request('list'), {})
            with self.assertRaises(ValueError):
                request('put', '../invalid', payload=data)
            with self.assertRaises(ValueError):
                request('put', sha='invalid', payload=data)
            with self.assertRaises(ValueError):
                request('put', sha=digest(b'private'), payload=b'private')
            request('put', payload=data)
            self.assertEqual(request('list'), {key: digest(data)})
            with self.assertRaises(FileExistsError):
                request('put', payload=data)
            with self.assertRaises(ValueError):
                request('withdraw', sha='stale')
            request('withdraw')
            self.assertEqual(request('list'), {})
            self.assertEqual((root / 'withdrawn/gallery' / key).read_bytes(), data)
            request('put', payload=data)
            self.assertEqual(request('list'), {key: digest(data)})

            upgraded = data[:-4] + b'HDxx'
            with self.assertRaises(ValueError):
                request('replace', sha=digest(upgraded), payload=upgraded, previous='wrong')
            self.assertEqual(request('list'), {key: digest(data)})
            request('replace', sha=digest(upgraded), payload=upgraded, previous=digest(data))
            self.assertEqual(request('list'), {key: digest(upgraded)})

    def test_vectors(self):
        with TemporaryDirectory() as directory:
            root = Path(directory).resolve()
            (root / 'staging').mkdir()
            (root / 'gallery').mkdir()
            key = '2026/12/01010101-abcd-abcd-abcd-0123456789ab.svg'

            def put(body):
                data = b'<svg xmlns="http://www.w3.org/2000/svg">' + body + b'</svg>'
                header = json.dumps(dict(op='put', key=key, hash=digest(data))).encode()
                return receive(root, BytesIO(header + b'\n' + data))

            with self.assertRaises(ValueError):
                put(b'<script/>')
            with self.assertRaises(ValueError):
                put(b'<image href="https://example.org"/>')
            put(b'<rect width="1" height="1"/>')
            self.assertIn(key, receive(root, BytesIO(b'{"op":"list"}')))
