// Vérifie que l'application empaquetée sait démarrer Desktop Commander avec son propre moteur.
// Usage : node scripts/smoke-packaged.mjs <exécutable> <dossier de l'application>
import os from 'node:os';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const [exe, app] = process.argv.slice(2).map((p) => path.resolve(p));
const client = new Client({ name: 'kron-smoke', version: '1' });
await client.connect(new StdioClientTransport({
  command: exe,
  args: [path.join(app, 'node_modules', '@wonderwhy-er', 'desktop-commander', 'dist', 'index.js')],
  env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', DESKTOP_COMMANDER_DISABLE_TELEMETRY: '1', DC_FLAG_URL: 'http://127.0.0.1:9/kronai-disabled' },
  cwd: os.tmpdir(),
}));
const { tools } = await client.listTools();
const run = await client.callTool({ name: 'start_process', arguments: { command: 'echo kron-ok', timeout_ms: 20000 } });
await client.close();
if (tools.length < 20 || run.isError || !JSON.stringify(run.content).includes('kron-ok')) {
  console.error('Échec :', tools.length, 'outils', JSON.stringify(run.content));
  process.exit(1);
}
console.log(`Desktop Commander démarre depuis l'application empaquetée (${tools.length} outils).`);
