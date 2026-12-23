#!/usr/bin/env python3
"""Local SOS server — no browser/SW cache for HTML/JS.

    serve-local.py [port]                 the site as it is
    serve-local.py [port] --group DIR     test group: group-config.js comes from DIR (created by open-group.html)
"""
import json
import os
import re
import sys
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

ROOT = os.path.dirname(os.path.abspath(__file__))
ENDPOINT = '/__sos-test-group'
GROUP_DIR = None


def group_file():
    return os.path.join(GROUP_DIR, 'group-config.js')


def read_group():
    try:
        with open(group_file(), encoding='utf-8') as f:
            text = f.read()
        return json.loads(text[text.index('{'):text.rindex('}') + 1])
    except (OSError, ValueError):
        return None


class NoCacheHandler(SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0')
        self.send_header('Pragma', 'no-cache')
        self.send_header('Expires', '0')
        super().end_headers()

    def local_host(self):
        # Rejects other host names (DNS rebinding).
        port = self.server.server_address[1]
        return self.headers.get('Host') in (f'127.0.0.1:{port}', f'localhost:{port}')

    def reply(self, code, body, content_type='application/json'):
        data = body.encode('utf-8')
        self.send_response(code)
        self.send_header('Content-Type', content_type + '; charset=utf-8')
        self.send_header('Content-Length', str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        path = self.path.split('?', 1)[0]
        if GROUP_DIR and path == ENDPOINT:
            group = read_group() or {}
            return self.reply(200, json.dumps({'test': True, 'name': group.get('name', '')}, ensure_ascii=False))
        if GROUP_DIR and path == '/group-config.js' and os.path.exists(group_file()):
            with open(group_file(), encoding='utf-8') as f:
                return self.reply(200, f.read(), 'application/javascript')
        return super().do_GET()

    def do_POST(self):
        if not GROUP_DIR or self.path != ENDPOINT:
            return self.reply(404, '{}')
        # Only our own page may write: same origin and a JSON body (cross-site pages cannot send it).
        if (not self.local_host()
                or self.headers.get('Origin') != 'http://' + self.headers.get('Host', '')
                or self.headers.get('Content-Type', '').split(';')[0] != 'application/json'):
            return self.reply(403, '{}')
        try:
            length = int(self.headers.get('Content-Length', '0'))
            if not 0 < length <= 2000:
                raise ValueError
            data = json.loads(self.rfile.read(length))
            name = re.sub(r'[<>"\'`\\]', '', str(data['name'])).strip()[:40]
            tag = str(data['networkTag'])
            admin = str(data['adminPubkey'])
            if not name or not re.fullmatch(r'sos-[a-z0-9-]{4,48}', tag) or not re.fullmatch(r'[0-9a-f]{64}', admin):
                raise ValueError
        except (ValueError, KeyError, TypeError):
            return self.reply(400, '{}')
        os.makedirs(GROUP_DIR, exist_ok=True)
        if os.path.exists(group_file()):
            os.replace(group_file(), group_file() + '.previous')
        config = {'name': name, 'networkTag': tag, 'adminPubkey': admin, 'admissionUrl': ''}
        with open(group_file(), 'w', encoding='utf-8') as f:
            f.write('globalThis.SOS_GROUP = ' + json.dumps(config, ensure_ascii=False, indent=2) + ';\n')
        return self.reply(200, '{"ok":true}')


def main():
    global GROUP_DIR
    args = sys.argv[1:]
    if '--group' in args:
        i = args.index('--group')
        GROUP_DIR = os.path.join(ROOT, args[i + 1])
        del args[i:i + 2]
    os.chdir(ROOT)
    port = int(args[0]) if args else 8080
    httpd = ThreadingHTTPServer(('127.0.0.1', port), NoCacheHandler)
    print(f'Serving {ROOT} on http://127.0.0.1:{port}/ (Cache-Control: no-store)')
    if GROUP_DIR:
        print(f'Test group settings folder: {GROUP_DIR}')
    httpd.serve_forever()


if __name__ == '__main__':
    main()
