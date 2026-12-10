// One-time owner tool: set the password on the existing pilot account without email.
// Asks for the password with hidden input, hashes it locally with bcrypt, and sends
// only the hash to the hosted Auth table through the signed-in Supabase CLI.
import { createRequire } from 'node:module';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import readline from 'node:readline';

const require = createRequire(import.meta.url);
const bcrypt = require('/tmp/aa041c1b-bcrypt/node_modules/bcryptjs');
const cli = '/private/tmp/catalog-hosted-20261204/supabase-cli/supabase';
const project = 'xwnyfpzepbwqnghsjqwm';
const email = 'cox.david.j@gmail.com';

function hidden(prompt) {
  return new Promise(resolve => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    rl._writeToOutput = text => { if (text.includes(prompt)) process.stdout.write(prompt); };
    rl.question(prompt, answer => { rl.close(); process.stdout.write('\n'); resolve(answer); });
  });
}

const first = await hidden('New password (8-72 characters): ');
const second = await hidden('Type it again: ');
if (first !== second) { console.error('The two entries did not match. Nothing changed.'); process.exit(1); }
if (first.length < 8 || Buffer.byteLength(first) > 72) { console.error('Use 8 to 72 characters. Nothing changed.'); process.exit(1); }
const hash = bcrypt.hashSync(first, 10);
if (!/^\$2a\$10\$[./A-Za-z0-9]{53}$/.test(hash)) { console.error('Unexpected hash format. Nothing changed.'); process.exit(1); }
const sql = `update auth.users set encrypted_password = '${hash}', updated_at = now() where email = '${email}' and is_anonymous = false returning id`;
const run = query => promisify(execFile)(cli, ['db', 'query', '--linked', '--project-ref', project, query], { maxBuffer: 1024 * 1024, cwd: new URL('../', import.meta.url).pathname });
await run(sql);
// The update does not reliably echo rows, so confirm with a separate read.
const { stdout } = await run(`select (updated_at > now() - interval '2 minutes' and encrypted_password like '$2a$10$%') as ok from auth.users where email = '${email}'`);
console.log(/"ok":\s*true/.test(stdout) ? `Password set for ${email}. Sign in with your email and this password.` : 'Could not confirm the change. Tell Claude what happened.');
