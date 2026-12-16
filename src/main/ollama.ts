// Client de l'API locale d'Ollama (https://github.com/ollama/ollama/blob/main/docs/api.md)
import { execFile } from 'node:child_process';
import { loadSettings } from './store';
import { isCloudModel } from '../shared/cloud';
import type { OllamaModel, OllamaRunning, OllamaStatus, PullProgress } from '../shared/types';

const base = () => loadSettings().ollamaUrl;

async function j<T>(path: string, init?: RequestInit, timeoutMs = 8000): Promise<T> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const r = await fetch(base() + path, { ...init, signal: ctrl.signal, headers: { 'Content-Type': 'application/json' } });
    if (!r.ok) throw new Error(`Ollama ${path} → HTTP ${r.status} ${await r.text().catch(() => '')}`.trim());
    return (await r.json()) as T;
  } finally {
    clearTimeout(t);
  }
}

/** Lit un flux NDJSON (une ligne JSON par événement). */
export async function* ndjson(body: ReadableStream<Uint8Array>): AsyncGenerator<any> {
  const reader = body.getReader();
  const dec = new TextDecoder();
  let buf = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let i: number;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (line) yield JSON.parse(line);
    }
  }
  if (buf.trim()) yield JSON.parse(buf.trim());
}

export async function status(): Promise<OllamaStatus> {
  try {
    const v = await j<{ version: string }>('/api/version', undefined, 3000);
    return { connected: true, version: v.version };
  } catch (e: any) {
    return { connected: false, error: e?.cause?.code === 'ECONNREFUSED' ? 'Serveur Ollama injoignable (ollama serve n’est pas lancé ?)' : String(e?.message || e) };
  }
}

function processorLabel(size: number, vram: number) {
  if (!size) return 'inconnu';
  if (vram <= 0) return '100% CPU';
  if (vram >= size) return '100% GPU';
  const gpu = Math.round((vram / size) * 100);
  return `${100 - gpu}%/${gpu}% CPU/GPU`;
}

export async function running(): Promise<OllamaRunning[]> {
  const r = await j<{ models: any[] }>('/api/ps');
  return (r.models || []).map((m) => ({
    name: m.name,
    size: m.size,
    sizeVram: m.size_vram ?? 0,
    expiresAt: m.expires_at,
    processor: processorLabel(m.size, m.size_vram ?? 0),
  }));
}

const capCache = new Map<string, string[]>();

export async function capabilities(model: string): Promise<string[]> {
  if (capCache.has(model)) return capCache.get(model)!;
  try {
    const r = await j<any>('/api/show', { method: 'POST', body: JSON.stringify({ model }) });
    let caps: string[] = Array.isArray(r.capabilities) ? r.capabilities : [];
    // Anciennes versions d'Ollama sans champ "capabilities" : on regarde le template.
    if (!caps.length && typeof r.template === 'string') {
      caps = ['completion'];
      if (/\.Tools\b/.test(r.template)) caps.push('tools');
    }
    capCache.set(model, caps);
    return caps;
  } catch {
    return [];
  }
}

export async function listModels(): Promise<OllamaModel[]> {
  const [tags, ps] = await Promise.all([j<{ models: any[] }>('/api/tags'), running().catch(() => [] as OllamaRunning[])]);
  const models = await Promise.all(
    (tags.models || []).map(async (m) => {
      const r = ps.find((p) => p.name === m.name);
      return {
        name: m.name,
        size: m.size,
        modifiedAt: m.modified_at,
        family: m.details?.family,
        parameterSize: m.details?.parameter_size,
        quantization: m.details?.quantization_level,
        loaded: !!r,
        sizeVram: r?.sizeVram,
        capabilities: await capabilities(m.name),
        parentModel: m.details?.parent_model || undefined,
      } as OllamaModel;
    }),
  );
  return models.sort((a, b) => a.name.localeCompare(b.name));
}

export async function deleteModel(model: string) {
  const r = await fetch(base() + '/api/delete', { method: 'DELETE', body: JSON.stringify({ model }), headers: { 'Content-Type': 'application/json' } });
  if (!r.ok) throw new Error(`Suppression impossible : HTTP ${r.status} ${await r.text()}`);
  capCache.delete(model);
}

/** Décharge un modèle de la mémoire (keep_alive: 0). */
export async function unload(model: string) {
  await j('/api/generate', { method: 'POST', body: JSON.stringify({ model, keep_alive: 0 }) }, 15000).catch(() => {});
}

/** Précharge un modèle en mémoire (requête vide) pour que la première question n'attende pas le chargement. */
const preloading = new Set<string>();
export async function preload(model: string) {
  // Un modèle en ligne n'occupe pas la mémoire : rien à précharger.
  if (isCloudModel(model) || preloading.has(model)) return;
  preloading.add(model);
  try {
    await j('/api/generate', { method: 'POST', body: JSON.stringify({ model, keep_alive: loadSettings().keepAlive }) }, 180000);
  } catch { /* modèle absent ou Ollama hors ligne : sans gravité */ } finally { preloading.delete(model); }
}

const pulls = new Map<string, AbortController>();

export async function pull(model: string, onProgress: (p: PullProgress) => void) {
  const ctrl = new AbortController();
  pulls.set(model, ctrl);
  try {
    const r = await fetch(base() + '/api/pull', { method: 'POST', body: JSON.stringify({ model, stream: true }), signal: ctrl.signal, headers: { 'Content-Type': 'application/json' } });
    if (!r.ok || !r.body) throw new Error(`HTTP ${r.status} ${await r.text()}`);
    for await (const ev of ndjson(r.body)) {
      if (ev.error) throw new Error(ev.error);
      onProgress({ model, status: ev.status, completed: ev.completed, total: ev.total });
    }
    onProgress({ model, status: 'success', done: true });
  } catch (e: any) {
    onProgress({ model, status: 'error', done: true, error: ctrl.signal.aborted ? 'Téléchargement annulé' : String(e?.message || e) });
  } finally {
    pulls.delete(model);
  }
}

export function cancelPull(model: string) {
  pulls.get(model)?.abort();
}

export interface OllamaChatMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string;
  tool_calls?: { function: { name: string; arguments: any } }[];
  tool_name?: string;
  /** images en base64 (modèles de vision) */
  images?: string[];
}

export interface ChatChunk {
  content: string;
  thinking: string;
  toolCalls: { function: { name: string; arguments: any } }[];
  done: boolean;
  evalCount?: number;
  evalDuration?: number;
}

/** Appel /api/chat en streaming. */
export async function* chat(opts: {
  model: string;
  messages: OllamaChatMessage[];
  tools?: any[];
  signal: AbortSignal;
  think?: boolean;
}): AsyncGenerator<ChatChunk> {
  const s = loadSettings();
  const body: any = {
    model: opts.model,
    messages: opts.messages,
    stream: true,
    keep_alive: s.keepAlive,
    options: { num_ctx: s.numCtx, temperature: s.temperature },
  };
  if (opts.tools?.length) body.tools = opts.tools;
  if (opts.think !== undefined) body.think = opts.think;
  const r = await fetch(base() + '/api/chat', { method: 'POST', body: JSON.stringify(body), signal: opts.signal, headers: { 'Content-Type': 'application/json' } });
  if (!r.ok || !r.body) {
    const txt = await r.text().catch(() => '');
    if (isCloudModel(opts.model) && r.status === 401) throw new Error('Ce modèle tourne sur Ollama Cloud : connectez votre compte avec « ollama signin » dans un terminal, puis réessayez.');
    if (isCloudModel(opts.model) && r.status === 402) throw new Error('Ollama Cloud demande des crédits ou un abonnement pour ce modèle : voir ollama.com/plans. Sinon, choisissez un modèle local en haut de la fenêtre.');
    throw new Error(`Ollama /api/chat → HTTP ${r.status} ${txt}`);
  }
  for await (const ev of ndjson(r.body)) {
    if (ev.error) throw new Error(ev.error);
    yield {
      content: ev.message?.content ?? '',
      thinking: ev.message?.thinking ?? '',
      toolCalls: ev.message?.tool_calls ?? [],
      done: !!ev.done,
      evalCount: ev.eval_count,
      evalDuration: ev.eval_duration,
    };
  }
}

/** Vecteurs d'embedding (POST /api/embed), un par texte, dans l'ordre. */
export async function embed(model: string, input: string[], signal?: AbortSignal): Promise<number[][]> {
  const r = await fetch(base() + '/api/embed', {
    method: 'POST', signal, headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model, input, keep_alive: loadSettings().keepAlive }),
  });
  if (!r.ok) {
    const txt = await r.text().catch(() => '');
    if (r.status === 404 || /not found/i.test(txt)) throw new Error(`Modèle d’embedding « ${model} » absent : téléchargez-le dans Modèles (ollama pull ${model}).`);
    throw new Error(`Ollama /api/embed → HTTP ${r.status} ${txt}`.trim());
  }
  const j = await r.json() as { embeddings?: number[][] };
  if (!Array.isArray(j.embeddings) || j.embeddings.length !== input.length) throw new Error('Réponse /api/embed inattendue.');
  return j.embeddings;
}

/** Exécute réellement la commande `ollama ps` (CLI). */
export function ollamaPsCli(): Promise<{ ok: boolean; output: string }> {
  return new Promise((resolve) => {
    execFile('ollama', ['ps'], { timeout: 15000, windowsHide: true }, (err, stdout, stderr) => {
      if (err) {
        const notFound = (err as any).code === 'ENOENT';
        resolve({ ok: false, output: notFound ? 'La commande « ollama » est introuvable dans le PATH.\nVérifiez l’installation d’Ollama (ollama.com/download) puis relancez Kron.' : (stderr || err.message) });
      } else resolve({ ok: true, output: stdout.trim() || '(aucun modèle chargé en mémoire)' });
    });
  });
}
