import http from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import worker from '../worker/index.mjs';

// A loopback-only read-only adapter for UI tests; it does not emulate Cloudflare.
export async function startPreview({ port = 0, directory = new URL('../dist/', import.meta.url) } = {}) {
  const root = fileURLToPath(directory);
  const manifest = JSON.parse(await readFile(path.join(root, 'manifest.json'), 'utf8'));
  const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };
  const assets = { async fetch(request) {
    const pathname = new URL(request.url).pathname;
    const filename = pathname === '/' ? 'index.html' : pathname.slice(1);
    if (!['GET', 'HEAD'].includes(request.method) || !Object.hasOwn(manifest.files, filename)) return new Response('Not found', { status: 404 });
    try {
      return new Response(await readFile(path.join(root, filename)), { headers: { 'Content-Type': (types[path.extname(filename)] || 'application/octet-stream') + '; charset=utf-8' } });
    } catch { return new Response('Not found', { status: 404 }); }
  } };
  let origin;
  const server = http.createServer(async (incoming, outgoing) => {
    try {
      const body = !['GET', 'HEAD'].includes(incoming.method) ? incoming : undefined;
      const request = new Request(new URL(incoming.url, origin), { method: incoming.method, headers: incoming.headers, body, ...(body ? { duplex: 'half' } : {}) });
      const result = await worker.fetch(request, { ASSETS: assets, ENVIRONMENT: 'development', APP_ORIGIN: origin }, {});
      outgoing.writeHead(result.status, Object.fromEntries(result.headers));
      outgoing.end(Buffer.from(await result.arrayBuffer()));
    } catch { outgoing.writeHead(500); outgoing.end('Preview request failed.'); }
  });
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(port, '127.0.0.1', resolve); });
  origin = `http://127.0.0.1:${server.address().port}`;
  return { origin, close: () => new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve())) };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const preview = await startPreview({ port: Number(process.env.PORT || 8788) });
  console.log(`Read-only preview: ${preview.origin}`);
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, async () => { await preview.close(); process.exit(0); });
}
