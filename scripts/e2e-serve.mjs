// Builds (unless E2E_SKIP_BUILD=1) and starts the API or web app for Playwright's webServer.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const which = process.argv[2];
const skip = process.env.E2E_SKIP_BUILD === '1';
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const run = (cmd, args, cwd = root) => spawnSync(cmd, args, { cwd, stdio: 'inherit', env: process.env, shell: process.platform === 'win32' });

if (which === 'api') {
  if (!skip || !existsSync(path.join(root, 'apps/api/dist/main.js'))) {
    // Apply migrations to the e2e database before the API boots.
    const m = run(npm, ['run', 'db:migrate:deploy']);
    if (m.status !== 0) process.exit(m.status ?? 1);
    const b = run(npm, ['run', 'build', '-w', 'api']);
    if (b.status !== 0) process.exit(b.status ?? 1);
  }
  const child = spawn(process.execPath, ['dist/main.js'], { cwd: path.join(root, 'apps/api'), stdio: 'inherit', env: process.env });
  child.on('exit', (c) => process.exit(c ?? 0));
} else if (which === 'web') {
  if (!skip || !existsSync(path.join(root, 'apps/web/.next-e2e/BUILD_ID'))) {
    const b = run(npm, ['run', 'build', '-w', 'web']);
    if (b.status !== 0) process.exit(b.status ?? 1);
  }
  const next = path.join(root, 'node_modules/next/dist/bin/next');
  const child = spawn(process.execPath, [next, 'start', '--port', process.env.PORT ?? '3100'], { cwd: path.join(root, 'apps/web'), stdio: 'inherit', env: process.env });
  child.on('exit', (c) => process.exit(c ?? 0));
} else {
  console.error('usage: e2e-serve.mjs api|web');
  process.exit(2);
}
