import { build } from 'esbuild';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kron-test-'));
await build({ entryPoints: ['scripts/test/run.ts'], bundle: true, platform: 'node', format: 'cjs', outfile: path.join(dir, 'test.cjs'), alias: { electron: path.resolve('scripts/test/electron-stub.cjs') }, external: ['@wonderwhy-er/desktop-commander'], logLevel: 'warning' });
execFileSync(process.execPath, [path.join(dir, 'test.cjs')], { stdio: 'inherit', env: { ...process.env, KRON_TEST_DIR: dir } });
