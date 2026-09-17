import { spawn } from 'node:child_process';
import { realpath } from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { validateDeploymentConfig } from '../../worker/preflight.mjs';
import { devBuild } from './dev-build.mjs';
import { ROOT, isMain, readRegularFile, runCli, sha256 } from './common.mjs';
import { verifySnapshot } from './verify-snapshot.mjs';

const VARIABLE_NAMES = ['ENVIRONMENT', 'APP_ORIGIN', 'SUPABASE_URL', 'SUPABASE_PUBLISHABLE_KEY', 'ENABLE_GITHUB_AUTH', 'PRIVACY_READY'];
export function deploymentVariables(environment = process.env) {
  return Object.fromEntries(VARIABLE_NAMES.filter((name) => environment[name] !== undefined).map((name) => [name, environment[name]]));
}

export async function deploymentPreflight({ root = ROOT, config, environment = '', variables = deploymentVariables(), allowReadonly = false } = {}) {
  const projectRoot = await realpath(root);
  const requestedConfig = path.resolve(config || path.join(projectRoot, 'wrangler.jsonc'));
  const configPath = path.join(await realpath(path.dirname(requestedConfig)), path.basename(requestedConfig));
  const relative = path.relative(projectRoot, configPath);
  if (relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) throw new Error('Deployment configuration must be inside the project root.');
  if (typeof environment !== 'string' || (environment && !/^[a-zA-Z0-9_-]+$/.test(environment))) throw new Error('Invalid Wrangler environment name.');
  if (Object.keys(variables).some((name) => !VARIABLE_NAMES.includes(name) || typeof variables[name] !== 'string')) throw new Error('Unsupported deployment variable or non-string value.');
  const configHash = sha256(await readRegularFile(configPath));
  const { unstable_readConfig, experimental_readRawConfig } = await import('wrangler');
  let effective;
  try {
    const { rawConfig } = experimental_readRawConfig({ config: configPath }, { useRedirectIfAvailable: false });
    if (environment && !Object.hasOwn(rawConfig.env || {}, environment)) throw new Error('Unknown environment.');
    effective = unstable_readConfig({ config: configPath, env: environment }, { hideWarnings: true, useRedirectIfAvailable: false });
  } catch { throw new Error('Wrangler configuration could not be parsed or the selected environment is not defined.'); }
  if (path.resolve(path.dirname(configPath), effective.main || '') !== path.join(projectRoot, 'worker', 'index.mjs')) throw new Error('Deployment must use this project\'s worker/index.mjs.');
  if (path.resolve(path.dirname(configPath), effective.assets?.directory || '') !== path.join(projectRoot, 'dist')) throw new Error('Deployment ASSETS must use this project\'s generated dist.');
  if (effective.build?.command) throw new Error('Remove the Wrangler custom build command; this wrapper builds and verifies assets itself.');
  const result = validateDeploymentConfig(effective, { variables, allowReadonly });
  if (sha256(await readRegularFile(configPath)) !== configHash) throw new Error('Deployment configuration changed during preflight.');
  return { root: projectRoot, configPath, configHash, environment, variables: { ...variables }, result };
}

function runCommand(command, args, { cwd }) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd, shell: false, stdio: 'inherit', env: { ...process.env, WRANGLER_SEND_METRICS: 'false' } });
    child.once('error', () => reject(new Error('The local Wrangler executable could not be started.')));
    child.once('close', (code) => code === 0 ? resolve() : reject(new Error(`Wrangler failed with exit code ${code ?? 'unknown'}.`)));
  });
}

export async function deploy(options = {}, { buildCandidate = devBuild, executeCommand = runCommand } = {}) {
  const checked = await deploymentPreflight(options);
  if (!options.execute) return { preflight_passed: true, deployment_executed: false, ...checked.result };
  const candidate = await buildCandidate({ root: checked.root });
  await verifySnapshot({ directory: candidate.out, expectedSha256: candidate.manifest_sha256, source: path.join(checked.root, 'data.json') });
  if (sha256(await readRegularFile(checked.configPath)) !== checked.configHash) throw new Error('Deployment configuration changed during the build; deployment stopped.');
  const executable = path.join(checked.root, 'node_modules', 'wrangler', 'bin', 'wrangler.js');
  await readRegularFile(executable);
  const args = [executable, 'deploy', '--config', checked.configPath, '--env', checked.environment];
  for (const [name, value] of Object.entries(checked.variables)) args.push('--var', `${name}:${value}`);
  // Every checked override is also sent to Wrangler; no shell or npx/network installation.
  await executeCommand(process.execPath, args, { cwd: checked.root });
  return { preflight_passed: true, deployment_executed: true, ...checked.result, snapshot_version: candidate.snapshot_version, manifest_sha256: candidate.manifest_sha256 };
}

if (isMain(import.meta.url)) runCli(async () => {
  const { values } = parseArgs({ options: {
    config: { type: 'string' }, env: { type: 'string' },
    'allow-readonly': { type: 'boolean', default: false },
    execute: { type: 'boolean', default: false }, check: { type: 'boolean', default: false },
  }, strict: true, allowPositionals: false });
  if (values.check && values.execute) throw new Error('Choose --check or --execute, not both.');
  console.log(JSON.stringify(await deploy({ config: values.config, environment: values.env || '', allowReadonly: values['allow-readonly'], execute: values.execute }), null, 2));
});
