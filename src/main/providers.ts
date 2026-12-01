// Connecteur unique pour tous les fournisseurs d'IA : Ollama en local, et les API en ligne
// (Anthropic, OpenAI, Mistral, Groq, OpenRouter, DeepSeek ou tout service compatible OpenAI).
//
// Règles de sécurité, volontairement strictes :
//  - le local reste le mode par défaut ; aucune API en ligne n'est active tant que l'utilisateur
//    n'a pas ajouté une clé lui-même ;
//  - les clés sont chiffrées par le système (Keychain/DPAPI via safeStorage) et ne quittent
//    jamais le processus principal : l'interface ne reçoit qu'un booléen « clé enregistrée » ;
//  - chaque appel ne part que vers l'adresse du fournisseur choisi, en HTTPS.
import { safeStorage, shell } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { dataDir } from './store';
import * as ollama from './ollama';
import type { ChatChunk, OllamaChatMessage } from './ollama';
import type { ProviderInfo, ProviderKind, ProviderTemplate } from '../shared/types';

/** Fournisseurs proposés d'origine. « custom » permet n'importe quel service compatible OpenAI. */
export const TEMPLATES: ProviderTemplate[] = [
  { id: 'anthropic', label: 'Anthropic (Claude)', kind: 'anthropic', baseUrl: 'https://api.anthropic.com', keyUrl: 'https://console.anthropic.com/settings/keys', hint: 'Les meilleurs résultats en design. Clé de la forme sk-ant-…' },
  { id: 'openai', label: 'OpenAI', kind: 'openai', baseUrl: 'https://api.openai.com/v1', keyUrl: 'https://platform.openai.com/api-keys', hint: 'Clé de la forme sk-…' },
  { id: 'mistral', label: 'Mistral (France)', kind: 'openai', baseUrl: 'https://api.mistral.ai/v1', keyUrl: 'https://console.mistral.ai/api-keys', hint: 'Hébergement européen.' },
  { id: 'groq', label: 'Groq', kind: 'openai', baseUrl: 'https://api.groq.com/openai/v1', keyUrl: 'https://console.groq.com/keys', hint: 'Très rapide, modèles ouverts.' },
  { id: 'openrouter', label: 'OpenRouter', kind: 'openai', baseUrl: 'https://openrouter.ai/api/v1', keyUrl: 'https://openrouter.ai/keys', hint: 'Accès à de nombreux modèles avec une seule clé.' },
  { id: 'deepseek', label: 'DeepSeek', kind: 'openai', baseUrl: 'https://api.deepseek.com/v1', keyUrl: 'https://platform.deepseek.com/api_keys', hint: '' },
  { id: 'custom', label: 'Autre service compatible OpenAI', kind: 'openai', baseUrl: '', keyUrl: '', hint: 'Indiquez l’adresse de base, par exemple https://mon-service/v1' },
];

/** Modèles connus, pour ne pas laisser le champ vide quand l'API ne les liste pas. */
const FALLBACK_MODELS: Record<string, string[]> = {
  anthropic: ['claude-opus-4-6', 'claude-sonnet-4-6', 'claude-haiku-4-6'],
  deepseek: ['deepseek-chat', 'deepseek-reasoner'],
};

interface StoredProvider {
  id: string;
  label: string;
  kind: ProviderKind;
  baseUrl: string;
  key?: string;        // chiffré en base64 quand le système le permet
  plain?: boolean;     // true = chiffrement indisponible sur ce poste
  models?: string[];
  defaultModel?: string;
}

const file = () => path.join(dataDir(), 'providers.json');

function readAll(): StoredProvider[] {
  try {
    const list = JSON.parse(fs.readFileSync(file(), 'utf8'));
    return Array.isArray(list) ? list : [];
  } catch { return []; }
}

function writeAll(list: StoredProvider[]) {
  fs.mkdirSync(dataDir(), { recursive: true });
  fs.writeFileSync(file(), JSON.stringify(list, null, 2), { mode: 0o600 });
}

function encrypt(key: string): { key: string; plain?: boolean } {
  try {
    if (safeStorage.isEncryptionAvailable()) return { key: safeStorage.encryptString(key).toString('base64') };
  } catch { /* service de trousseau indisponible */ }
  return { key, plain: true };
}

function decrypt(p: StoredProvider): string {
  if (!p.key) return '';
  if (p.plain) return p.key;
  try { return safeStorage.decryptString(Buffer.from(p.key, 'base64')); } catch { return ''; }
}

/** Liste pour l'interface : sans les clés, jamais. */
export function list(): ProviderInfo[] {
  const local: ProviderInfo = { id: 'ollama', label: 'Ollama (local)', kind: 'ollama', baseUrl: '', hasKey: true, local: true, models: [], defaultModel: '' };
  return [local, ...readAll().map((p) => ({
    id: p.id, label: p.label, kind: p.kind, baseUrl: p.baseUrl,
    hasKey: !!p.key, keyInClear: !!p.plain, local: false,
    models: p.models || FALLBACK_MODELS[p.id] || [], defaultModel: p.defaultModel || '',
  }))];
}

/** N'ouvre que les pages de création de clé listées plus haut : pas d'adresse libre. */
export function openKeyPage(url: string): boolean {
  if (!TEMPLATES.some((t) => t.keyUrl && t.keyUrl === url)) return false;
  shell.openExternal(url);
  return true;
}

function assertHttps(url: string) {
  const u = new URL(url);
  if (u.protocol !== 'https:') throw new Error('Seules les adresses HTTPS sont acceptées.');
}

/** Ajoute ou met à jour un fournisseur. Une clé vide laisse la clé existante en place. */
export function save(p: { id: string; label: string; kind: ProviderKind; baseUrl: string; key?: string; defaultModel?: string }): ProviderInfo[] {
  if (p.id === 'ollama') throw new Error('Le fournisseur local ne se configure pas ici.');
  if (!p.baseUrl) throw new Error('Adresse du service manquante.');
  assertHttps(p.baseUrl);
  const all = readAll();
  const i = all.findIndex((x) => x.id === p.id);
  const prev = i >= 0 ? all[i] : undefined;
  const next: StoredProvider = {
    id: p.id, label: p.label, kind: p.kind, baseUrl: p.baseUrl.replace(/\/+$/, ''),
    models: prev?.models, defaultModel: p.defaultModel ?? prev?.defaultModel,
    ...(p.key ? encrypt(p.key) : { key: prev?.key, plain: prev?.plain }),
  };
  if (i >= 0) all[i] = next; else all.push(next);
  writeAll(all);
  return list();
}

export function remove(id: string): ProviderInfo[] {
  writeAll(readAll().filter((p) => p.id !== id));
  return list();
}

function find(id: string): StoredProvider {
  const p = readAll().find((x) => x.id === id);
  if (!p) throw new Error(`Fournisseur « ${id} » introuvable.`);
  if (!p.key) throw new Error(`Aucune clé enregistrée pour ${p.label}.`);
  return p;
}

function headers(p: StoredProvider): Record<string, string> {
  const key = decrypt(p);
  if (!key) throw new Error(`La clé de ${p.label} n’a pas pu être déchiffrée. Enregistrez-la à nouveau.`);
  return p.kind === 'anthropic'
    ? { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01' }
    : { 'content-type': 'application/json', authorization: `Bearer ${key}` };
}

/** Messages d'erreur utiles plutôt qu'un code HTTP brut. */
function explain(status: number, body: string, label: string): string {
  if (status === 401 || status === 403) return `${label} refuse la clé (HTTP ${status}). Vérifiez-la ou créez-en une nouvelle.`;
  if (status === 404) return `${label} : adresse ou modèle introuvable (HTTP 404). Vérifiez l’adresse de base et le nom du modèle.`;
  if (status === 429) return `${label} : quota atteint ou trop de requêtes (HTTP 429).`;
  if (status >= 500) return `${label} est indisponible (HTTP ${status}).`;
  const msg = (() => { try { const j = JSON.parse(body); return j.error?.message || j.message || ''; } catch { return ''; } })();
  return `${label} → HTTP ${status}${msg ? ` : ${msg}` : ''}`;
}

/** Vérifie la clé et récupère la liste des modèles. */
export async function test(id: string): Promise<{ ok: boolean; detail: string; models?: string[] }> {
  let p: StoredProvider;
  try { p = find(id); } catch (e: any) { return { ok: false, detail: e.message }; }
  const signal = AbortSignal.timeout(20000);
  try {
    if (p.kind === 'anthropic') {
      const r = await fetch(`${p.baseUrl}/v1/models`, { headers: headers(p), signal });
      if (!r.ok) return { ok: false, detail: explain(r.status, await r.text().catch(() => ''), p.label) };
      const j: any = await r.json();
      const models = (j.data || []).map((m: any) => m.id).filter(Boolean);
      remember(id, models);
      return { ok: true, detail: `Clé valide — ${models.length} modèles disponibles.`, models };
    }
    const r = await fetch(`${p.baseUrl}/models`, { headers: headers(p), signal });
    if (!r.ok) return { ok: false, detail: explain(r.status, await r.text().catch(() => ''), p.label) };
    const j: any = await r.json();
    const models = (j.data || j.models || []).map((m: any) => m.id || m.name).filter(Boolean).sort();
    remember(id, models);
    return { ok: true, detail: `Clé valide — ${models.length} modèles disponibles.`, models };
  } catch (e: any) {
    return { ok: false, detail: e?.name === 'TimeoutError' ? `${p.label} ne répond pas (20 s).` : `Connexion impossible : ${e?.message || e}` };
  }
}

function remember(id: string, models: string[]) {
  const all = readAll();
  const p = all.find((x) => x.id === id);
  if (!p) return;
  p.models = models.slice(0, 400);
  if (!p.defaultModel && models.length) p.defaultModel = models[0];
  writeAll(all);
}

/** Découpe un flux SSE en objets JSON (format commun à OpenAI et Anthropic). */
async function* sse(body: ReadableStream<Uint8Array>): AsyncGenerator<any> {
  const reader = body.getReader();
  const dec = new TextDecoder();
  let buf = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (!line.startsWith('data:')) continue;
      const data = line.slice(5).trim();
      if (!data || data === '[DONE]') continue;
      try { yield JSON.parse(data); } catch { /* fragment incomplet : ignoré */ }
    }
  }
}

export interface ChatOptions {
  providerId: string;
  model: string;
  messages: OllamaChatMessage[];
  signal: AbortSignal;
  temperature?: number;
  maxTokens?: number;
  /** Ollama : couper le raisonnement d'un modèle qui en produit (on veut du code, pas une réflexion). */
  think?: boolean;
}

/** Streaming unifié : même format de morceaux que le chat local, quel que soit le fournisseur. */
export async function* chat(opts: ChatOptions): AsyncGenerator<ChatChunk> {
  if (opts.providerId === 'ollama' || !opts.providerId) {
    yield* ollama.chat({ model: opts.model, messages: opts.messages, signal: opts.signal, think: opts.think });
    return;
  }
  const p = find(opts.providerId);
  const max = opts.maxTokens ?? 8192;
  const system = opts.messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n\n');
  const rest = opts.messages.filter((m) => m.role !== 'system').map((m) => ({ role: m.role === 'tool' ? 'user' : m.role, content: m.content }));

  const url = p.kind === 'anthropic' ? `${p.baseUrl}/v1/messages` : `${p.baseUrl}/chat/completions`;
  const body = p.kind === 'anthropic'
    ? { model: opts.model, max_tokens: max, stream: true, temperature: opts.temperature, ...(system ? { system } : {}), messages: rest }
    : { model: opts.model, max_tokens: max, stream: true, temperature: opts.temperature, messages: system ? [{ role: 'system', content: system }, ...rest] : rest };

  const r = await fetch(url, { method: 'POST', headers: headers(p), body: JSON.stringify(body), signal: opts.signal });
  if (!r.ok || !r.body) throw new Error(explain(r.status, await r.text().catch(() => ''), p.label));

  for await (const ev of sse(r.body)) {
    if (ev.error) throw new Error(ev.error.message || String(ev.error));
    if (p.kind === 'anthropic') {
      if (ev.type === 'content_block_delta') {
        const d = ev.delta || {};
        yield { content: d.text || '', thinking: d.thinking || '', toolCalls: [], done: false };
      } else if (ev.type === 'message_stop') {
        yield { content: '', thinking: '', toolCalls: [], done: true };
      }
      continue;
    }
    const d = ev.choices?.[0]?.delta;
    if (d) yield { content: d.content || '', thinking: d.reasoning_content || d.reasoning || '', toolCalls: [], done: false };
    if (ev.choices?.[0]?.finish_reason) yield { content: '', thinking: '', toolCalls: [], done: true };
  }
}
