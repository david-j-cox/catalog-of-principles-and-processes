import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorker, redirectTarget } from '../../worker/index.mjs';

const OLD = 'catalog-of-behavioral-principles-and-processes-pilot.behavioral-process-catalog.workers.dev';
const NEW = 'https://catalog-of-behavioral-principles-and-processes.org';

test('no redirect unless the old host is listed', () => {
  assert.equal(redirectTarget(new URL(`https://${OLD}/?terms=1`), { APP_ORIGIN: NEW }), null);
  assert.equal(redirectTarget(new URL(`https://${OLD}/?terms=1`), { APP_ORIGIN: `https://${OLD}`, REDIRECT_FROM_HOSTS: OLD }), null, 'never redirect to itself');
  assert.equal(redirectTarget(new URL('https://other.example/'), { APP_ORIGIN: NEW, REDIRECT_FROM_HOSTS: OLD }), null);
  assert.equal(redirectTarget(new URL(`https://${OLD}/`), { APP_ORIGIN: 'http://insecure.example', REDIRECT_FROM_HOSTS: OLD }), null);
});

test('listed old host keeps path and query', () => {
  assert.equal(redirectTarget(new URL(`https://${OLD}/?terms=1&term=Shaping`), { APP_ORIGIN: NEW, REDIRECT_FROM_HOSTS: ` ${OLD.toUpperCase()} , bpcatalog.org` }), `${NEW}/?terms=1&term=Shaping`);
});

test('worker answers 301 before any other handling', async () => {
  const response = await createWorker().fetch(new Request(`https://${OLD}/api/session`), { APP_ORIGIN: NEW, REDIRECT_FROM_HOSTS: OLD });
  assert.equal(response.status, 301);
  assert.equal(response.headers.get('Location'), `${NEW}/api/session`);
});
