// Recherche par le sens dans un dossier de projet : les fichiers texte sont découpés en morceaux,
// chaque morceau reçoit un vecteur (modèle d'embedding Ollama, local), et une question est comparée
// à tous les morceaux. L'index est incrémental : seuls les fichiers modifiés sont recalculés.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import * as ollama from './ollama';
import { dataDir, loadSettings } from './store';
import { expandPath, isInsideAllowed } from './security';
import type { IndexEvent, IndexStatus, SearchHit } from '../shared/types';

const INDEX_VERSION = 1;
const MAX_FILES = 2000;
const MAX_FILE_BYTES = 256 * 1024;
const MAX_CHUNKS = 6000;
const CHUNK_LINES = 40;
const CHUNK_STEP = 30;          // 10 lignes de recouvrement : une fonction coupée reste trouvable
const CHUNK_MAX_CHARS = 1500;
const EMBED_BATCH = 16;
const DEFAULT_HITS = 6;

const SKIP_DIRS = new Set(['node_modules', 'dist', 'build', 'out', 'release', 'target', 'bin', 'obj', 'coverage',
  'vendor', 'venv', 'env', '__pycache__', 'Pods', 'DerivedData']);
const TEXT_EXT = new Set(['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.json', '.md', '.mdx', '.txt', '.py', '.rb', '.go', '.rs',
  '.java', '.kt', '.kts', '.swift', '.c', '.h', '.cc', '.cpp', '.hpp', '.cs', '.php', '.lua', '.sh', '.ps1', '.psm1', '.bat', '.cmd',
  '.html', '.htm', '.css', '.scss', '.sass', '.less', '.vue', '.svelte', '.astro', '.sql', '.graphql', '.proto', '.yml', '.yaml',
  '.toml', '.ini', '.cfg', '.xml', '.gradle', '.cmake', '.r', '.dart', '.scala', '.ex', '.exs', '.erl', '.hs', '.ml', '.zig', '.asm', '.s']);
const TEXT_NAMES = new Set(['Dockerfile', 'Makefile', 'CMakeLists.txt', 'README', 'LICENSE']);

interface Chunk { start: number; end: number; text: string; vec: string }
interface FileEntry { mtime: number; size: number; chunks: Chunk[] }
interface IndexFile { version: number; folder: string; model: string; updatedAt: number; files: Record<string, FileEntry> }

let onProgress: (e: IndexEvent) => void = () => {};
export function setProgressListener(fn: (e: IndexEvent) => void) { onProgress = fn; }

const norm = (folder: string) => path.resolve(expandPath(folder));
const key = (folder: string) => crypto.createHash('sha1').update(process.platform === 'linux' ? folder : folder.toLowerCase()).digest('hex').slice(0, 16);
const indexPath = (folder: string) => path.join(dataDir('index'), key(folder) + '.json');

// ---------- Vecteurs : normalisés puis stockés en Float32 base64 (≈ 4× plus compact que du JSON) ----------
function packVec(v: number[]): string {
  let n = 0;
  for (const x of v) n += x * x;
  n = Math.sqrt(n) || 1;
  return Buffer.from(new Float32Array(v.map((x) => x / n)).buffer).toString('base64');
}
function unpackVec(s: string): Float32Array {
  const b = Buffer.from(s, 'base64');
  return new Float32Array(b.buffer, b.byteOffset, b.byteLength / 4);
}
function dot(a: Float32Array, b: Float32Array) {
  let s = 0;
  for (let i = 0; i < a.length && i < b.length; i++) s += a[i] * b[i];
  return s;
}

/** nomic-embed-text attend un préfixe de tâche ; les autres modèles s'en passent. */
const prefix = (model: string, kind: 'doc' | 'query') => (/nomic/i.test(model) ? (kind === 'doc' ? 'search_document: ' : 'search_query: ') : '');

// ---------- Lecture / écriture de l'index ----------
const memo = new Map<string, { mtime: number; idx: IndexFile }>();

function readIndex(folder: string): IndexFile | null {
  const f = indexPath(folder);
  try {
    const st = fs.statSync(f);
    const m = memo.get(f);
    if (m && m.mtime === st.mtimeMs) return m.idx;
    const idx = JSON.parse(fs.readFileSync(f, 'utf8')) as IndexFile;
    if (idx.version !== INDEX_VERSION) return null;
    memo.set(f, { mtime: st.mtimeMs, idx });
    return idx;
  } catch { return null; }
}

function writeIndex(idx: IndexFile) {
  fs.mkdirSync(dataDir('index'), { recursive: true });
  const f = indexPath(idx.folder);
  fs.writeFileSync(f, JSON.stringify(idx));
  memo.set(f, { mtime: fs.statSync(f).mtimeMs, idx });
}

export function status(folder: string): IndexStatus {
  const dir = norm(folder);
  const idx = readIndex(dir);
  if (!idx) return { folder: dir, indexed: false, files: 0, chunks: 0 };
  const files = Object.values(idx.files);
  return { folder: dir, indexed: true, files: files.length, chunks: files.reduce((n, f) => n + f.chunks.length, 0), model: idx.model, updatedAt: idx.updatedAt };
}

// ---------- Parcours et découpage ----------
function isText(name: string) {
  return TEXT_EXT.has(path.extname(name).toLowerCase()) || TEXT_NAMES.has(name);
}

function walk(root: string): { rel: string; full: string; mtime: number; size: number }[] {
  const out: { rel: string; full: string; mtime: number; size: number }[] = [];
  const stack = [root];
  while (stack.length && out.length < MAX_FILES) {
    const dir = stack.pop()!;
    let entries: fs.Dirent[];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { continue; }
    for (const e of entries) {
      if (e.name.startsWith('.')) continue; // .git, .venv, .next, fichiers cachés
      const full = path.join(dir, e.name);
      if (e.isDirectory()) { if (!SKIP_DIRS.has(e.name)) stack.push(full); continue; }
      if (!e.isFile() || !isText(e.name)) continue;
      try {
        const st = fs.statSync(full);
        if (st.size > 0 && st.size <= MAX_FILE_BYTES) out.push({ rel: path.relative(root, full), full, mtime: st.mtimeMs, size: st.size });
      } catch { /* fichier inaccessible */ }
      if (out.length >= MAX_FILES) break;
    }
  }
  return out;
}

export function chunkText(text: string): { start: number; end: number; text: string }[] {
  const lines = text.split(/\r?\n/);
  const out: { start: number; end: number; text: string }[] = [];
  for (let i = 0; i < lines.length; i += CHUNK_STEP) {
    const slice = lines.slice(i, i + CHUNK_LINES);
    const body = slice.join('\n').trim();
    if (body) out.push({ start: i + 1, end: i + slice.length, text: body.slice(0, CHUNK_MAX_CHARS) });
    if (i + CHUNK_LINES >= lines.length) break;
  }
  return out;
}

// ---------- Indexation ----------
const running = new Map<string, Promise<IndexStatus>>();

/** Indexe (ou met à jour) un dossier autorisé. Un seul calcul à la fois par dossier. */
export function indexFolder(folder: string, signal?: AbortSignal): Promise<IndexStatus> {
  const dir = norm(folder);
  const cur = running.get(dir);
  if (cur) return cur;
  const p = doIndex(dir, signal).finally(() => running.delete(dir));
  running.set(dir, p);
  return p;
}

async function doIndex(dir: string, signal?: AbortSignal): Promise<IndexStatus> {
  if (!isInsideAllowed(dir, loadSettings().allowedFolders)) throw new Error(`Dossier hors des dossiers autorisés : ${dir}`);
  if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) throw new Error(`Dossier introuvable : ${dir}`);
  const model = loadSettings().embedModel;
  const emit = (phase: IndexEvent['phase'], done: number, total: number, error?: string) => onProgress({ folder: dir, phase, done, total, error });
  try {
    emit('scan', 0, 0);
    const old = readIndex(dir);
    const reuse = old && old.model === model ? old.files : {};
    const files: Record<string, FileEntry> = {};
    const todo: { rel: string; chunk: { start: number; end: number; text: string } }[] = [];
    let count = 0;
    for (const f of walk(dir)) {
      const prev = reuse[f.rel];
      if (prev && prev.mtime === f.mtime && prev.size === f.size) { files[f.rel] = prev; count += prev.chunks.length; continue; }
      let text: string;
      try { text = fs.readFileSync(f.full, 'utf8'); } catch { continue; }
      if (text.includes('\u0000')) continue; // binaire avec une extension trompeuse
      files[f.rel] = { mtime: f.mtime, size: f.size, chunks: [] };
      for (const c of chunkText(text)) {
        if (count >= MAX_CHUNKS) break;
        todo.push({ rel: f.rel, chunk: c });
        count++;
      }
    }
    emit('embed', 0, todo.length);
    for (let i = 0; i < todo.length; i += EMBED_BATCH) {
      if (signal?.aborted) throw new Error('Indexation arrêtée.');
      const batch = todo.slice(i, i + EMBED_BATCH);
      const vecs = await ollama.embed(model, batch.map((t) => `${prefix(model, 'doc')}${t.rel}\n${t.chunk.text}`), signal);
      batch.forEach((t, k) => files[t.rel].chunks.push({ ...t.chunk, vec: packVec(vecs[k]) }));
      emit('embed', Math.min(i + EMBED_BATCH, todo.length), todo.length);
    }
    writeIndex({ version: INDEX_VERSION, folder: dir, model, updatedAt: Date.now(), files });
    const st = status(dir);
    emit('done', todo.length, todo.length);
    return st;
  } catch (e: any) {
    emit('error', 0, 0, String(e?.message || e));
    throw e;
  }
}

// ---------- Recherche ----------
export async function search(folder: string, query: string, limit = DEFAULT_HITS, under?: string): Promise<SearchHit[]> {
  const dir = norm(folder);
  const idx = readIndex(dir);
  if (!idx) throw new Error(`Le dossier n’est pas indexé : ${dir}`);
  const q = query.trim();
  if (!q) return [];
  const [qv] = await ollama.embed(idx.model, [prefix(idx.model, 'query') + q]);
  const qn = unpackVec(packVec(qv));
  const scope = under ? norm(under) : null;
  const hits: SearchHit[] = [];
  for (const [rel, f] of Object.entries(idx.files)) {
    const full = path.join(dir, rel);
    if (scope && !(full === scope || full.startsWith(scope + path.sep))) continue;
    for (const c of f.chunks) hits.push({ path: full, startLine: c.start, endLine: c.end, score: dot(qn, unpackVec(c.vec)), text: c.text });
  }
  return hits.sort((a, b) => b.score - a.score).slice(0, Math.max(1, Math.min(20, limit)));
}

/** Index existant qui couvre ce chemin (le dossier lui-même ou un dossier parent indexé). */
export function coveringIndex(p: string): string | null {
  let cur = norm(p);
  for (;;) {
    if (readIndex(cur)) return cur;
    const up = path.dirname(cur);
    if (up === cur) return null;
    cur = up;
  }
}

/** Outil « search_project » de l'agent : indexe à la volée si le dossier ne l'est pas encore. */
export async function toolSearch(args: any): Promise<string> {
  const target = String(args?.path ?? '').trim();
  const query = String(args?.query ?? '').trim();
  if (!target) throw new Error('Paramètre « path » manquant (dossier du projet).');
  if (!query) throw new Error('Paramètre « query » manquant.');
  const root = coveringIndex(target) ?? target;
  await indexFolder(root); // incrémental : rapide si rien n'a changé
  const hits = await search(root, query, Number(args?.limit) || DEFAULT_HITS, target);
  if (!hits.length) return `Aucun passage trouvé pour « ${query} ».`;
  return hits.map((h) => `${h.path}:${h.startLine}-${h.endLine} (score ${h.score.toFixed(2)})\n${h.text}`).join('\n\n---\n\n');
}

/** Contexte ajouté au message en mode Code quand le projet est indexé : les passages les plus proches de la demande. */
export async function contextFor(folder: string, query: string, limit = 3): Promise<string> {
  if (!readIndex(norm(folder))) return '';
  const hits = await search(folder, query, limit);
  if (!hits.length) return '';
  return [
    '<project_context>',
    'Passages of the project that look relevant to the request (found by semantic search; may be incomplete):',
    ...hits.map((h) => `<snippet path="${h.path}" lines="${h.startLine}-${h.endLine}">\n${h.text}\n</snippet>`),
    '</project_context>',
  ].join('\n');
}
