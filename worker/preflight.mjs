import { validateConfiguration } from './index.mjs';

// Pass the parsed, effective production Wrangler configuration after environment overrides.
// This checks deployment inputs only; it never creates clients or contacts either provider.
export function validateDeploymentConfig(wrangler, { variables = {}, allowReadonly = false } = {}) {
  if (!wrangler || typeof wrangler !== 'object') throw new Error('A parsed production Worker configuration is required.');
  if (typeof wrangler.main !== 'string' || !/(?:^|\/)worker\/index\.mjs$/.test(wrangler.main)) {
    throw new Error('The Worker entry point must be worker/index.mjs.');
  }
  if (wrangler.assets?.binding !== 'ASSETS' || wrangler.assets?.run_worker_first !== true) {
    throw new Error('ASSETS must use run_worker_first: true so API routes and security headers cannot be bypassed.');
  }
  if (!wrangler.assets.directory || ['.', './', '/', '..', '../'].includes(wrangler.assets.directory)) {
    throw new Error('Use a dedicated public build directory for ASSETS.');
  }
  const env = { ...wrangler.vars, ...variables };
  if (env.ENVIRONMENT !== 'production') throw new Error('Deployment requires ENVIRONMENT=production.');
  const bindings = (wrangler.ratelimits || []).filter(binding => binding.name === 'AUTH_LIMITER');
  if (bindings.length > 1) throw new Error('Configure AUTH_LIMITER exactly once.');
  const binding = bindings[0];
  if (binding) {
    if (!/^[1-9]\d*$/.test(String(binding.namespace_id || '')) ||
        !Number.isSafeInteger(binding.simple?.limit) || binding.simple.limit < 1 ||
        ![10, 60].includes(binding.simple?.period)) {
      throw new Error('AUTH_LIMITER requires a positive namespace, positive integer limit and 10- or 60-second period.');
    }
    // The runtime separately requires the real binding. Never return this shape as runtime env.
    env.AUTH_LIMITER = { limit() { throw new Error('Preflight does not execute rate limiting.'); } };
  } else {
    delete env.AUTH_LIMITER;
  }
  const config = validateConfiguration(env);
  if (!config.origin) throw new Error('A production APP_ORIGIN is required.');
  if (config.mode === 'readonly' && !allowReadonly) {
    if (config.privacyPending) throw new Error('Live deployment requires PRIVACY_READY=true after the operator, retention and contact details are finalized.');
    throw new Error('Live deployment requires Supabase configuration; approve readonly explicitly to deploy without authentication.');
  }
  return { mode: config.mode, authEnabled: config.authEnabled, githubEnabled: config.githubEnabled };
}
