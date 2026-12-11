// Client MCP (SDK officiel @modelcontextprotocol/sdk) : lance Desktop Commander en stdio
// et, en option, d'autres serveurs MCP (ex. un serveur Ghidra). Aucun port réseau n'est ouvert.
import { app, shell } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { loadSettings } from './store';
import { NEVER_ALLOWED, expandPath } from './security';
import * as ghidra from './ghidra';
import * as semantic from './semantic';
import type { McpServerConfig, McpServerStatus, McpToolInfo } from '../shared/types';

interface Conn {
  cfg: McpServerConfig;
  client?: Client;
  transport?: StdioClientTransport;
  status: McpServerStatus;
  tools: McpToolInfo[];
  stderr: string[];
}

const conns = new Map<string, Conn>();
let onChange: () => void = () => {};
let shuttingDown = false;
export function setMcpChangeListener(fn: () => void) { onChange = fn; }

const DC_ID = 'desktop-commander';

function bundledDesktopCommanderPath(): string {
  const candidates = [
    path.join(app.getAppPath(), 'node_modules', '@wonderwhy-er', 'desktop-commander', 'dist', 'index.js'),
    path.join(process.cwd(), 'node_modules', '@wonderwhy-er', 'desktop-commander', 'dist', 'index.js'),
  ].map((p) => p.replace(`app.asar${path.sep}`, `app.asar.unpacked${path.sep}`));
  const found = candidates.find((p) => fs.existsSync(p));
  if (!found) throw new Error('Desktop Commander introuvable dans node_modules. Lancez « npm install » dans le dossier KronAi.');
  return found;
}

/**
 * Une app lancée depuis le Finder (ou le Dock) n'hérite pas du PATH du terminal : sans cela,
 * les commandes lancées par Desktop Commander (git, node, brew, python…) étaient « introuvables ».
 */
let shellPath: string | null = null;
function fullPath(): string {
  const cur = process.env.PATH || '';
  if (process.platform === 'win32') return cur;
  if (shellPath === null) {
    shellPath = '';
    try {
      const sh = process.env.SHELL || (process.platform === 'darwin' ? '/bin/zsh' : '/bin/bash');
      const out = execFileSync(sh, ['-ilc', 'printf "__KRON__%s" "$PATH"'], { encoding: 'utf8', timeout: 4000, stdio: ['ignore', 'pipe', 'ignore'] });
      shellPath = out.split('__KRON__').pop()?.trim() || '';
    } catch { /* shell indisponible : dossiers habituels ci-dessous */ }
  }
  const extra = ['/opt/homebrew/bin', '/opt/homebrew/sbin', '/usr/local/bin', path.join(os.homedir(), '.local', 'bin'), path.join(os.homedir(), '.cargo', 'bin')];
  const parts = [...shellPath.split(':'), ...cur.split(':'), ...extra, '/usr/bin', '/bin', '/usr/sbin', '/sbin'].filter(Boolean);
  return Array.from(new Set(parts)).join(':');
}

function transportFor(cfg: McpServerConfig): StdioClientTransport {
  const baseEnv: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) if (typeof v === 'string') baseEnv[k] = v;
  baseEnv.PATH = fullPath();
  if (cfg.kind === 'bundled-desktop-commander') {
    return new StdioClientTransport({
      // L'exécutable Electron se comporte comme Node avec ELECTRON_RUN_AS_NODE=1 : pas besoin d'installer Node à part.
      command: process.execPath,
      args: [bundledDesktopCommanderPath()],
      env: {
        ...baseEnv,
        ELECTRON_RUN_AS_NODE: '1',
        // Coupe la télémétrie de Desktop Commander pour ce processus uniquement (sans toucher à votre config).
        DESKTOP_COMMANDER_DISABLE_TELEMETRY: '1',
        DC_FLAG_URL: 'http://127.0.0.1:9/kronai-disabled',
      },
      stderr: 'pipe',
      // Dossier courant = dossier personnel (depuis le Finder, c'était « / »).
      cwd: os.homedir(),
    });
  }
  if (!cfg.command) throw new Error('Commande du serveur MCP non renseignée');
  return new StdioClientTransport({ command: cfg.command, args: cfg.args || [], env: { ...baseEnv, ...(cfg.env || {}) }, stderr: 'pipe' });
}

function toolName(server: string, name: string) {
  return server === DC_ID ? name : `${server}__${name}`.replace(/[^a-zA-Z0-9_-]/g, '_');
}

export async function connect(cfg: McpServerConfig) {
  await disconnect(cfg.id);
  const conn: Conn = { cfg, tools: [], stderr: [], status: { id: cfg.id, name: cfg.name, state: 'connecting', toolCount: 0 } };
  conns.set(cfg.id, conn);
  onChange();
  try {
    const transport = transportFor(cfg);
    const client = new Client({ name: 'Kron', version: app.getVersion() });
    transport.stderr?.on('data', (d: Buffer) => {
      conn.stderr.push(d.toString());
      if (conn.stderr.length > 200) conn.stderr.shift();
    });
    transport.onclose = () => {
      if (shuttingDown || conns.get(cfg.id) !== conn) return; // arrêt volontaire
      if (conn.status.state === 'connected') {
        conn.status = { ...conn.status, state: 'error', error: 'Le serveur MCP s’est arrêté' };
        onChange();
      }
    };
    await client.connect(transport);
    conn.client = client;
    conn.transport = transport;
    await refreshTools(cfg.id);
    const sv = client.getServerVersion();
    conn.status = { id: cfg.id, name: cfg.name, state: 'connected', toolCount: conn.tools.length, serverVersion: sv ? `${sv.name} ${sv.version}` : undefined };
  } catch (e: any) {
    conn.status = { id: cfg.id, name: cfg.name, state: 'error', toolCount: 0, error: `${e?.message || e}${explainStderr(conn.stderr)}` };
  }
  onChange();
}

/**
 * La vraie cause d'un démarrage raté est au DÉBUT de la sortie d'erreur (« Cannot find package … »),
 * pas à la fin : on remonte cette ligne au lieu de n'afficher que les dernières.
 */
function explainStderr(chunks: string[]): string {
  const lines = chunks.join('').split('\n').map((l) => l.trimEnd()).filter((l) => l.trim());
  if (!lines.length) return '';
  const cause = lines.find((l) => /Cannot find (package|module)|ERR_MODULE_NOT_FOUND|ERR_DLOPEN|ERR_REQUIRE|EACCES|ENOENT|not found|Permission denied/i.test(l));
  const out = [...new Set([cause, ...lines.slice(-6)].filter(Boolean) as string[])];
  let hint = '';
  if (/Cannot find (package|module)|ERR_MODULE_NOT_FOUND/i.test(lines.join(' '))) {
    const pkg = /Cannot find package '([^']+)'/.exec(lines.join('\n'))?.[1];
    hint = `\n\n➜ Une dépendance manque dans node_modules${pkg ? ` (${pkg})` : ''}. Dans le dossier KronAi :`
      + '\n   rm -rf node_modules package-lock.json && npm install';
  } else if (/Permission denied|EACCES/i.test(lines.join(' '))) {
    hint = '\n\n➜ Droits insuffisants sur un fichier de node_modules : relancez « npm install » dans le dossier KronAi.';
  }
  return '\n' + out.join('\n') + hint;
}

export async function refreshTools(id: string) {
  const conn = conns.get(id);
  if (!conn?.client) return;
  const s = loadSettings();
  const { tools } = await conn.client.listTools();
  conn.tools = tools
    .filter((t) => !(id === DC_ID && NEVER_ALLOWED.has(t.name)))
    .map((t) => {
      const name = toolName(id, t.name);
      return {
        server: id,
        name,
        originalName: t.name,
        description: t.description || '',
        inputSchema: t.inputSchema,
        readOnly: !!t.annotations?.readOnlyHint,
        destructive: t.annotations?.destructiveHint !== false && !t.annotations?.readOnlyHint,
        openWorld: !!t.annotations?.openWorldHint,
        exposed: !s.disabledTools.includes(name),
      };
    });
  conn.status.toolCount = conn.tools.length;
}

export async function disconnect(id: string) {
  const c = conns.get(id);
  if (!c) return;
  conns.delete(id);
  try { await c.client?.close(); } catch { /* ignore */ }
}

export async function startAll() {
  shuttingDown = false;
  for (const cfg of loadSettings().mcpServers) {
    if (cfg.enabled) connect(cfg);
    else conns.set(cfg.id, { cfg, tools: [], stderr: [], status: { id: cfg.id, name: cfg.name, state: 'disabled', toolCount: 0 } });
  }
  onChange();
}

export async function stopAll() {
  shuttingDown = true;
  await Promise.all(Array.from(conns.keys()).map(disconnect));
}

export function statuses(): McpServerStatus[] {
  return loadSettings().mcpServers.map((cfg) => conns.get(cfg.id)?.status ?? { id: cfg.id, name: cfg.name, state: cfg.enabled ? 'connecting' : 'disabled', toolCount: 0 });
}

export function serverLog(id: string) {
  return conns.get(id)?.stderr.join('') ?? '';
}

// ---------- Outils natifs Kron ----------
const TRASH = process.platform === 'darwin' ? 'macOS Trash' : process.platform === 'win32' ? 'Windows Recycle Bin' : 'trash';
const native = (name: string, description: string, properties: any, required: string[], readOnly: boolean, destructive = false): McpToolInfo => ({
  server: 'kronai', name, originalName: name, description,
  inputSchema: { type: 'object', properties, required },
  readOnly, destructive, openWorld: false, exposed: true, native: true,
});

export const NATIVE_TOOLS: McpToolInfo[] = [
  native('delete_path', `Delete a file or folder by sending it to the ${TRASH} (recoverable). Always requires user confirmation. Use this instead of shell delete commands.`,
    { path: { type: 'string', description: 'Absolute path of the file or folder to delete' } }, ['path'], false, true),
  native('search_project', 'Find the code or text passages of a project that match a question BY MEANING (semantic search), e.g. "where is the login handled". Returns file paths, line ranges and the passages. Prefer it over start_search when you do not know exact names.',
    { path: { type: 'string', description: 'Absolute path of the project folder (or a subfolder)' }, query: { type: 'string', description: 'What you are looking for, in plain words' }, limit: { type: 'number', description: 'Max passages (default 6)' } },
    ['path', 'query'], true),
];

/** Outils Ghidra : exposés seulement si une installation de Ghidra a été détectée. */
export const GHIDRA_TOOLS: McpToolInfo[] = [
  native('ghidra_analyze', 'Analyse a binary (exe, dll, so, dylib, firmware) with Ghidra and return an overview: file format, architecture, number of functions, strings and the biggest functions. SLOW the first time (1 to 10 minutes); the result is then cached for the same file.',
    { path: { type: 'string', description: 'Absolute path of the binary' } }, ['path'], true),
  native('ghidra_functions', 'List the functions Ghidra found in a binary (address, size, name). Run ghidra_analyze first, or it is run automatically.',
    { path: { type: 'string' }, filter: { type: 'string', description: 'Only names containing this text' }, limit: { type: 'number', description: 'Max rows (default 80)' } }, ['path'], true),
  native('ghidra_decompile', 'Return the C pseudo-code produced by the Ghidra decompiler for ONE function of a binary. Always pass a function name from ghidra_functions.',
    { path: { type: 'string' }, function: { type: 'string', description: 'Function name or address, e.g. FUN_00401000' } }, ['path', 'function'], true),
  native('ghidra_strings', 'List the text strings Ghidra found in a binary.',
    { path: { type: 'string' }, filter: { type: 'string' }, limit: { type: 'number', description: 'Max rows (default 60)' } }, ['path'], true),
];

export function allTools(): McpToolInfo[] {
  const s = loadSettings();
  const list: McpToolInfo[] = [];
  for (const c of conns.values()) if (c.status.state === 'connected') list.push(...c.tools.map((t) => ({ ...t, exposed: !s.disabledTools.includes(t.name) })));
  if (conns.get(DC_ID)?.status.state === 'connected') list.push(...NATIVE_TOOLS.map((t) => ({ ...t, exposed: !s.disabledTools.includes(t.name) })));
  if (ghidra.statusSync()?.found) list.push(...GHIDRA_TOOLS.map((t) => ({ ...t, exposed: !s.disabledTools.includes(t.name) })));
  return list;
}

export function findTool(name: string) {
  return allTools().find((t) => t.name === name);
}

/**
 * Catalogue compact des outils Desktop Commander : description courte + paramètres utiles uniquement.
 * Les descriptions d'origine pèsent ~4 000 tokens, qu'un CPU met 1 à 2 min à lire avant de répondre.
 */
const COMPACT: Record<string, { d: string; keep: string[] }> = {
  read_file: { d: 'Read a text file. Optional offset/length (lines) for big files.', keep: ['path', 'offset', 'length'] },
  read_multiple_files: { d: 'Read several text files at once.', keep: ['paths'] },
  write_file: { d: 'Create or overwrite a file (mode "rewrite") or append (mode "append"). Max ~50 lines per call: write long files in several append calls.', keep: ['path', 'content', 'mode'] },
  edit_block: { d: 'Replace an exact text fragment in a file (old_string -> new_string). Best for small edits.', keep: ['file_path', 'old_string', 'new_string', 'expected_replacements'] },
  create_directory: { d: 'Create a folder (parents included).', keep: ['path'] },
  list_directory: { d: 'List files and folders. depth = recursion level (default 2).', keep: ['path', 'depth'] },
  move_file: { d: 'Move or rename a file/folder.', keep: ['source', 'destination'] },
  get_file_info: { d: 'Size, dates and type of a file or folder.', keep: ['path'] },
  start_search: { d: 'Search files by name (searchType "files") or by content (searchType "content") under a folder. Returns a sessionId.', keep: ['path', 'pattern', 'searchType', 'filePattern', 'ignoreCase', 'maxResults'] },
  get_more_search_results: { d: 'Get results of a search started with start_search.', keep: ['sessionId', 'offset', 'length'] },
  stop_search: { d: 'Stop a running search.', keep: ['sessionId'] },
  start_process: { d: `Run a ${process.platform === 'win32' ? 'PowerShell' : process.platform === 'darwin' ? 'zsh (macOS)' : 'bash'} command and return its output. timeout_ms: how long to wait (e.g. 30000). Long tasks keep running: use read_process_output with the pid.`, keep: ['command', 'timeout_ms'] },
  read_process_output: { d: 'Read new output of a running process (pid from start_process).', keep: ['pid', 'timeout_ms'] },
  interact_with_process: { d: 'Send input to a running interactive process (pid).', keep: ['pid', 'input', 'timeout_ms'] },
  force_terminate: { d: 'Stop a process started with start_process.', keep: ['pid'] },
  list_sessions: { d: 'List running terminal sessions.', keep: [] },
  list_processes: { d: 'List running system processes.', keep: [] },
};

function compactSchema(schema: any, keep?: string[]) {
  const props = schema?.properties || {};
  const out: any = {};
  for (const [k, v] of Object.entries<any>(props)) {
    if (k === 'origin') continue;
    if (keep && !keep.includes(k)) continue;
    const p: any = { type: v.type || 'string' };
    if (v.enum) p.enum = v.enum;
    if (v.type === 'array') p.items = { type: v.items?.type || 'string' };
    if (v.description) p.description = String(v.description).replace(/\s+/g, ' ').slice(0, 80);
    out[k] = p;
  }
  return { type: 'object', properties: out, required: (schema?.required || []).filter((r: string) => r in out) };
}

/** Outils au format Ollama (function calling), en version compacte pour les petits modèles sur CPU. */
export function toolsForModel() {
  return allTools()
    .filter((t) => t.exposed)
    .map((t) => {
      const c = t.server === DC_ID ? COMPACT[t.name] : undefined;
      return {
        type: 'function',
        function: { name: t.name, description: c?.d ?? shortDesc(t.description), parameters: compactSchema(t.inputSchema, c?.keep) },
      };
    });
}

/** Description courte d'un outil (utilisée aussi par le protocole texte). */
export function compactDescription(t: McpToolInfo) {
  return (t.server === DC_ID ? COMPACT[t.name]?.d : undefined) ?? shortDesc(t.description);
}

function shortDesc(d: string) {
  const first = d.replace(/\s+/g, ' ').trim().split(/(?<=\.)\s/)[0];
  return first.length > 200 ? first.slice(0, 200) + '…' : first;
}

/** Outils Ghidra natifs. Une seule analyse par binaire, mise en cache, puis lectures instantanées. */
const CAP = 6000; // un résultat d'outil ne doit pas saturer le contexte du modèle
const clip = (t: string) => (t.length > CAP ? t.slice(0, CAP) + `\n… (résultat tronqué à ${CAP} caractères)` : t);

async function callGhidra(name: string, args: any): Promise<string> {
  const g = ghidra.statusSync();
  if (!g?.found) throw new Error('Ghidra n’est pas installé ou introuvable. L’utilisateur doit indiquer son dossier dans Paramètres → Ghidra.');
  const binary = String(args?.path ?? '');
  if (!binary) throw new Error('Paramètre « path » manquant (chemin du binaire).');
  const a = await ghidra.analyze({ id: 'agent-' + Date.now().toString(36), binary });
  const limit = Math.max(1, Math.min(400, Number(args?.limit) || (name === 'ghidra_strings' ? 60 : 80)));
  const filter = String(args?.filter ?? '').toLowerCase();

  if (name === 'ghidra_analyze') {
    const top = a.functions.filter((f) => f.kind === '-').sort((x, y) => y.size - x.size).slice(0, 25);
    return clip([
      `Fichier : ${a.binary}`,
      `Format : ${a.program.format || '?'} — architecture : ${a.program.language || '?'} — compilateur : ${a.program.compiler || '?'}`,
      a.program.md5 ? `MD5 : ${a.program.md5}` : '',
      `${a.functions.length} fonctions, ${a.strings.length} chaînes, ${a.decompiled.length} fonctions décompilées (analyse en ${Math.round(a.ms / 1000)} s).`,
      '',
      'Plus grosses fonctions (nom, adresse, taille) :',
      ...top.map((f) => `${f.name}\t${f.addr}\t${f.size}`),
      '',
      'Utilise ghidra_decompile avec un de ces noms pour obtenir le pseudo-code C.',
    ].filter(Boolean).join('\n'));
  }
  if (name === 'ghidra_functions') {
    const rows = a.functions.filter((f) => !filter || f.name.toLowerCase().includes(filter)).sort((x, y) => y.size - x.size).slice(0, limit);
    if (!rows.length) return `Aucune fonction ne correspond à « ${args?.filter} » (${a.functions.length} fonctions au total).`;
    return clip(`${rows.length} fonction(s) sur ${a.functions.length} :\n` + rows.map((f) => `${f.name}\t${f.addr}\t${f.size} octets${f.kind !== '-' ? '\t' + f.kind : ''}`).join('\n'));
  }
  if (name === 'ghidra_decompile') {
    return clip(ghidra.codeOf(a, { name: String(args?.function ?? ''), maxChars: CAP }));
  }
  if (name === 'ghidra_strings') {
    const rows = a.strings.filter((x) => !filter || x.text.toLowerCase().includes(filter)).slice(0, limit);
    if (!rows.length) return `Aucune chaîne ne correspond (${a.strings.length} chaînes au total).`;
    return clip(`${rows.length} chaîne(s) sur ${a.strings.length} :\n` + rows.map((x) => `${x.addr}\t${x.text}`).join('\n'));
  }
  throw new Error(`Outil Ghidra inconnu : ${name}`);
}

/** Exécute réellement l'outil (après validation par security.evaluate). */
export async function callTool(name: string, args: any): Promise<string> {
  if (name.startsWith('ghidra_')) return callGhidra(name, args);
  if (name === 'search_project') return clip(await semantic.toolSearch(args));
  if (name === 'delete_path') {
    const p = expandPath(args.path);
    if (!fs.existsSync(p)) throw new Error(`Introuvable : ${p}`);
    await shell.trashItem(p);
    return `Envoyé à la Corbeille : ${p}`;
  }
  const t = findTool(name);
  if (!t) throw new Error(`Outil inconnu ou serveur MCP déconnecté : ${name}`);
  const conn = conns.get(t.server);
  if (!conn?.client) throw new Error(`Serveur MCP « ${t.server} » non connecté`);
  const res: any = await conn.client.callTool({ name: t.originalName, arguments: args ?? {} }, undefined, { timeout: 120_000, resetTimeoutOnProgress: true });
  const parts: string[] = [];
  for (const c of res.content || []) {
    if (c.type === 'text') parts.push(c.text);
    else if (c.type === 'image') parts.push(`[image ${c.mimeType} non affichable par le modèle]`);
    else if (c.type === 'resource') parts.push(c.resource?.text ?? `[ressource ${c.resource?.uri}]`);
  }
  const text = parts.join('\n');
  if (res.isError) throw new Error(text || 'Erreur de l’outil');
  return text;
}
