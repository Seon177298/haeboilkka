import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('..', import.meta.url));
const type = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' };
const port = Number(process.env.PORT ?? 4173);
createServer(async (q, r) => {
  const p = normalize(decodeURIComponent(new URL(q.url, 'http://x').pathname));
  try {
    const b = await readFile(join(root, p.endsWith('/') ? p + 'index.html' : p));
    r.writeHead(200, { 'content-type': (type[extname(p)] ?? 'text/html') + '; charset=utf-8', 'cache-control': 'no-store' }).end(b);
  } catch { r.writeHead(404).end('없음'); }
}).listen(port, '127.0.0.1', () => console.log(`http://localhost:${port}`));
