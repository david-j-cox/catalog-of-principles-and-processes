// Temporary loopback-only acceptance pilot. Uses the real Worker and hosted
// Supabase; never deploys, creates keys, prints credentials, or sends email itself.
import http from 'node:http';
import path from 'node:path';
import { readFile } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { createWorker } from '../worker/index.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const cli = '/private/tmp/catalog-hosted-20261204/supabase-cli/supabase';
const project = 'xwnyfpzepbwqnghsjqwm';
const recipient = 'cox.david.j@gmail.com';
const args = process.argv.slice(2);
if (args.length && (args.length !== 2 || args[0] !== '--port' || !/^\d+$/.test(args[1]) || Number(args[1]) < 1024 || Number(args[1]) > 65535)) throw new Error('Usage: pilot-local.mjs [--port 1024..65535]');
const port = args.length ? Number(args[1]) : 0;
const { stdout } = await promisify(execFile)(cli, ['projects', 'api-keys', '--project-ref', project, '--output', 'json'], { cwd: root, maxBuffer: 1024 * 1024 });
let listed;
try { listed = JSON.parse(stdout); } catch { throw new Error('Could not read project key metadata; no credentials logged.'); }
const rows = Array.isArray(listed) ? listed : listed.api_keys;
const keys = rows?.map(row => row.api_key ?? row.key).filter(value => typeof value === 'string' && /^sb_publishable_[A-Za-z0-9_-]+$/.test(value));
if (!keys?.length) throw new Error('An existing modern publishable key is required; no key was created.');
const manifest = JSON.parse(await readFile(path.join(root, 'dist/manifest.json'), 'utf8'));
const mime = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };
const assets = { async fetch(request) {
  const pathname = new URL(request.url).pathname;
  const filename = pathname === '/' ? 'index.html' : pathname.slice(1);
  if (!['GET', 'HEAD'].includes(request.method) || !Object.hasOwn(manifest.files, filename)) return new Response('Not found', { status: 404 });
  return new Response(await readFile(path.join(root, 'dist', filename)), { headers: { 'Content-Type': (mime[path.extname(filename)] || 'application/octet-stream') + '; charset=utf-8' } });
} };
const buckets = new Map();
const limiter = { async limit({ key }) {
  const minute = Math.floor(Date.now() / 60000);
  const bucket = buckets.get(key);
  const count = bucket?.minute === minute ? bucket.count + 1 : 1;
  if (buckets.size > 1000) buckets.clear();
  buckets.set(key, { minute, count });
  return { success: count <= 60 };
} };
const worker = createWorker({ rateLimiter: limiter });
let origin;
const server = http.createServer(async (incoming, outgoing) => {
  try {
    const url = new URL(incoming.url, origin);
    if (incoming.headers.host !== new URL(origin).host) { outgoing.writeHead(403); outgoing.end('Invalid host'); return; }
    const body = !['GET', 'HEAD'].includes(incoming.method) ? incoming : undefined;
    const request = new Request(url, { method: incoming.method, headers: incoming.headers, body, ...(body ? { duplex: 'half' } : {}) });
    if (['/api/auth/email', '/api/auth/verify', '/api/auth/password'].includes(url.pathname)) {
      let payload;
      try {
        const reader = request.clone().body.getReader(), chunks = []; let size = 0;
        const timeout = setTimeout(() => { void reader.cancel().catch(() => {}); }, 10000);
        try {
          while (true) { const { done, value } = await reader.read(); if (done) break; size += value.byteLength; if (size > 128 * 1024) { void reader.cancel().catch(() => {}); throw new Error('Body too large'); } chunks.push(value); }
          payload = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        } finally { clearTimeout(timeout); }
      } catch { payload = null; }
      if (payload?.email?.trim().toLowerCase() !== recipient) {
        outgoing.writeHead(403, { 'Content-Type': 'application/json' });
        outgoing.end(JSON.stringify({ error: { code: 'PILOT_ONLY', message: 'This local pilot is limited to the approved test address.' } })); return;
      }
    }
    const result = await worker.fetch(request, { ASSETS: assets, ENVIRONMENT: 'development', APP_ORIGIN: origin,
      SUPABASE_URL: `https://${project}.supabase.co`, SUPABASE_PUBLISHABLE_KEY: keys[0], ENABLE_GITHUB_AUTH: 'false', ENABLE_GOOGLE_AUTH: 'false',
      ENABLE_VALIDATION: 'true', ENABLE_CODING: 'false', PRIVACY_READY: 'false' }, {});
    result.headers.forEach((value, name) => { if (name !== 'set-cookie') outgoing.setHeader(name, value); });
    const cookies = result.headers.getSetCookie();
    if (cookies.length) outgoing.setHeader('Set-Cookie', cookies);
    outgoing.writeHead(result.status); outgoing.end(Buffer.from(await result.arrayBuffer()));
  } catch { outgoing.writeHead(500); outgoing.end('Local pilot request failed.'); }
});
await new Promise((resolve, reject) => { server.once('error', reject); server.listen(port, '127.0.0.1', resolve); });
origin = `http://127.0.0.1:${server.address().port}`;
console.log(JSON.stringify({ origin, pid: process.pid, project_ref: project, loopback_only: true, public_registration_changed: false,
  recipient_restricted: true, hosted_api: true, cloudflare_runtime_emulated: false, local_rate_limiter: true }));
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => server.close(() => process.exit(0)));
