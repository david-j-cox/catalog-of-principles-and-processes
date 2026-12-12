import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { deploy, deploymentPreflight, deploymentVariables } from './deploy.mjs';
import { devBuild } from './dev-build.mjs';
import { FRONTEND_FILES } from './common.mjs';

function config() {
  return {
    name: 'catalog-release-test', main: 'worker/index.mjs', compatibility_date: '2026-09-12',
    assets: { directory: './dist', binding: 'ASSETS', run_worker_first: true },
    vars: { ENVIRONMENT: 'production', APP_ORIGIN: 'https://catalog.example', PRIVACY_READY: 'true', SUPABASE_URL: 'https://project.supabase.co', SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test_only' },
    ratelimits: [{ name: 'AUTH_LIMITER', namespace_id: '1001', simple: { limit: 30, period: 60 } }],
  };
}

async function fixture(t, value = config()) {
  const root = await realpath(await mkdtemp(path.join(os.tmpdir(), 'catalog-deploy-test-')));
  t.after(() => rm(root, { recursive: true, force: true }));
  const configPath = path.join(root, 'wrangler.jsonc');
  await writeFile(configPath, `// Wrangler JSONC fixture\n${JSON.stringify(value)}`);
  await mkdir(path.join(root, 'worker'));
  await writeFile(path.join(root, 'worker', 'index.mjs'), '// fixture');
  await mkdir(path.join(root, 'node_modules', 'wrangler', 'bin'), { recursive: true });
  await writeFile(path.join(root, 'node_modules', 'wrangler', 'bin', 'wrangler.js'), '// never executed by tests');
  for (const name of FRONTEND_FILES) await writeFile(path.join(root, name), name.endsWith('.json') ? JSON.stringify({ fixture: name }) : name);
  await writeFile(path.join(root, 'data.json'), JSON.stringify([{ id: 'd6e9f1e7-4566-46d9-b9f4-3d01b721a44b', title: 'Fixture article', signoffs: [] }]));
  return { root, config: configPath, variables: {} };
}

test('default preflight is offline and never builds or deploys', async (t) => {
  const options = await fixture(t);
  const forbidden = async () => { throw new Error('Must not execute'); };
  const result = await deploy(options, { buildCandidate: forbidden, executeCommand: forbidden });
  assert.equal(result.preflight_passed, true);
  assert.equal(result.deployment_executed, false);
  assert.doesNotMatch(JSON.stringify(result), /publishable|project\.supabase/);
});

test('production and privacy gates stop before any build or deployment', async (t) => {
  const mutations = [
    (value) => { value.vars.PRIVACY_READY = 'false'; },
    (value) => { value.vars.ENVIRONMENT = 'development'; },
    (value) => { value.vars.APP_ORIGIN = 'http://localhost:8787'; },
    (value) => { value.assets.directory = '.'; },
    (value) => { value.assets.run_worker_first = false; },
    (value) => { delete value.ratelimits; },
  ];
  let called = false;
  for (const mutate of mutations) {
    const value = config();
    mutate(value);
    const options = await fixture(t, value);
    await assert.rejects(deploy({ ...options, execute: true }, { buildCandidate: async () => { called = true; }, executeCommand: async () => { called = true; } }));
  }
  assert.equal(called, false);
});

test('explicit execution verifies build and forwards every validated variable without a shell', async (t) => {
  const options = await fixture(t);
  const variables = { PRIVACY_READY: 'true', APP_ORIGIN: 'https://override.example' };
  let command;
  const result = await deploy({ ...options, variables, execute: true }, { executeCommand: async (...args) => { command = args; } });
  assert.equal(result.deployment_executed, true);
  assert.equal(command[0], process.execPath);
  assert.deepEqual(command[1].slice(1), ['deploy', '--config', options.config, '--env', '', '--var', 'PRIVACY_READY:true', '--var', 'APP_ORIGIN:https://override.example']);
  assert.match(await readFile(path.join(options.root, 'dist', 'manifest.json'), 'utf8'), /snapshot_version/);
});

test('named environments use Wrangler resolution and explicit readonly remains opt-in', async (t) => {
  const value = config();
  value.env = { preview: { vars: { ...value.vars, PRIVACY_READY: 'false' }, ratelimits: value.ratelimits } };
  const options = await fixture(t, value);
  await assert.rejects(deploymentPreflight({ ...options, environment: 'preview' }), /PRIVACY_READY/);
  const readonly = await deploy({ ...options, environment: 'preview', allowReadonly: true });
  assert.equal(readonly.mode, 'readonly');
  assert.equal(readonly.deployment_executed, false);
  await assert.rejects(deploymentPreflight({ ...options, environment: 'missing' }), /not defined/);
});

test('changed config or failed build prevents invoking Wrangler', async (t) => {
  const options = await fixture(t);
  let invoked = false;
  await assert.rejects(deploy({ ...options, execute: true }, {
    buildCandidate: async () => { throw new Error('Build failure'); },
    executeCommand: async () => { invoked = true; },
  }), /Build failure/);
  await assert.rejects(deploy({ ...options, execute: true }, {
    buildCandidate: async (args) => {
      const result = await devBuild(args);
      await writeFile(options.config, JSON.stringify(config()));
      return result;
    }, executeCommand: async () => { invoked = true; },
  }), /changed during the build/);
  assert.equal(invoked, false);
});

test('only application deployment variables are selected; provider credentials are not exposed', () => {
  assert.deepEqual(deploymentVariables({ APP_ORIGIN: 'https://catalog.example', CLOUDFLARE_API_TOKEN: 'secret', HOME: '/private', SUPABASE_SERVICE_ROLE_KEY: 'secret' }), { APP_ORIGIN: 'https://catalog.example' });
});
