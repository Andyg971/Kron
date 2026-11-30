// Compile le processus principal et le preload avec esbuild.
import { build, context } from 'esbuild';
const watch = process.argv.includes('--watch');
const common = { bundle: true, platform: 'node', target: 'node20', format: 'cjs', minify: !watch, sourcemap: watch, external: ['electron', '@wonderwhy-er/desktop-commander'], logLevel: 'info' };
const entries = [
  { ...common, entryPoints: ['src/main/main.ts'], outfile: 'dist/main.cjs' },
  { ...common, entryPoints: ['src/preload/preload.ts'], outfile: 'dist/preload.cjs' },
];
if (watch) { for (const e of entries) (await context(e)).watch(); }
else await Promise.all(entries.map((e) => build(e)));
