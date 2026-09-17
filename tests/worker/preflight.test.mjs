import test from 'node:test';
import assert from 'node:assert/strict';
import { validateDeploymentConfig } from '../../worker/preflight.mjs';

function configuration() {
  return {
    main: 'worker/index.mjs',
    assets: { binding: 'ASSETS', directory: './dist', run_worker_first: true },
    vars: {
      ENVIRONMENT: 'production', APP_ORIGIN: 'https://catalog.example', PRIVACY_READY: 'true',
      SUPABASE_URL: 'https://project.supabase.co', SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test_only',
    },
    ratelimits: [{ name: 'AUTH_LIMITER', namespace_id: '1001', simple: { limit: 30, period: 60 } }],
  };
}

test('offline deployment preflight requires explicit production, Worker-first assets and a real binding declaration', () => {
  assert.deepEqual(validateDeploymentConfig(configuration()), { mode: 'live', authEnabled: true, githubEnabled: false });
  const changes = [
    config => { config.main = 'other.mjs'; },
    config => { config.assets.run_worker_first = false; },
    config => { config.assets.run_worker_first = ['/api/*']; },
    config => { config.assets.binding = 'PUBLIC'; },
    config => { config.assets.directory = '.'; },
    config => { config.vars.ENVIRONMENT = 'development'; },
    config => { config.vars.APP_ORIGIN = 'http://localhost:8787'; },
    config => { delete config.ratelimits; },
    config => { config.ratelimits.push(config.ratelimits[0]); },
    config => { config.ratelimits[0].simple.limit = 0; },
    config => { config.ratelimits[0].simple.period = 3600; },
    config => { config.ratelimits[0].namespace_id = 'unset'; },
    config => { config.vars.SUPABASE_PUBLISHABLE_KEY = 'sb_secret_wrong-key'; },
  ];
  for (const mutate of changes) {
    const config = configuration();
    mutate(config);
    assert.throws(() => validateDeploymentConfig(config));
  }
});

test('deployment cannot silently fall back to readonly because variables went missing', () => {
  const config = configuration();
  delete config.vars.SUPABASE_URL;
  delete config.vars.SUPABASE_PUBLISHABLE_KEY;
  assert.throws(() => validateDeploymentConfig(config), /requires Supabase configuration/);
  assert.deepEqual(validateDeploymentConfig(config, { allowReadonly: true }), { mode: 'readonly', authEnabled: false, githubEnabled: false });
  delete config.vars.APP_ORIGIN;
  assert.throws(() => validateDeploymentConfig(config, { allowReadonly: true }), /APP_ORIGIN/);
});

test('preflight evaluates supplied deployment variables without returning their values', () => {
  const config = configuration();
  delete config.vars.SUPABASE_PUBLISHABLE_KEY;
  const result = validateDeploymentConfig(config, { variables: { SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_ci_only' } });
  assert.deepEqual(result, { mode: 'live', authEnabled: true, githubEnabled: false });
  assert.equal(config.vars.SUPABASE_PUBLISHABLE_KEY, undefined);
});

test('live production deployment requires an explicit privacy launch gate', () => {
  const config = configuration();
  delete config.vars.PRIVACY_READY;
  assert.throws(() => validateDeploymentConfig(config), /PRIVACY_READY=true/);
  assert.deepEqual(validateDeploymentConfig(config, { allowReadonly: true }), { mode: 'readonly', authEnabled: false, githubEnabled: false });
});
