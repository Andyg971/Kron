import { app } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import type { Conversation, ConversationHit, ConversationSummary, Settings } from '../shared/types';

export function dataDir(...p: string[]) {
  const dir = path.join(app.getPath('userData'), ...p);
  return dir;
}

function ensureDir(d: string) {
  fs.mkdirSync(d, { recursive: true });
  return d;
}

// Outils masqués par défaut : moins d'outils = prompt plus court = réponses plus rapides sur CPU.
const DEFAULT_DISABLED = ['get_config', 'get_usage_stats', 'get_recent_tool_calls', 'list_searches', 'kill_process', 'write_pdf',
  'read_multiple_files', 'stop_search', 'interact_with_process', 'list_sessions', 'list_processes'];

/** Commandes sans risque, auto-approuvées : dépendent du système (PowerShell sous Windows, zsh/bash ailleurs). */
const AUTO_APPROVE: Record<string, string[]> = {
  win32: ['ollama ps', 'ollama list', 'git status', 'git diff', 'git log', 'dir', 'Get-ChildItem', 'Get-Location', 'node -v', 'npm -v', 'python --version', 'systeminfo'],
  darwin: ['ollama ps', 'ollama list', 'git status', 'git diff', 'git log', 'ls', 'pwd', 'file', 'otool -L', 'node -v', 'npm -v', 'python3 --version', 'sw_vers', 'uname -a'],
  linux: ['ollama ps', 'ollama list', 'git status', 'git diff', 'git log', 'ls', 'pwd', 'file', 'node -v', 'npm -v', 'python3 --version', 'uname -a'],
};
export const autoApproveDefaults = () => AUTO_APPROVE[process.platform] ?? AUTO_APPROVE.linux;

/** Commandes dont rtk compresse la sortie : la même sous-commande, juste préfixée par « rtk ». */
export const RTK_DEFAULT_COMMANDS = [
  'git status', 'git log', 'git diff', 'git show', 'git branch',
  'docker ps', 'docker images', 'docker logs',
  'pytest', 'cargo test', 'cargo build', 'cargo clippy', 'go test', 'jest', 'vitest', 'ruff check',
  'gh pr list', 'gh issue list',
];

export const DEFAULT_SETTINGS: Settings = {
  ollamaUrl: 'http://127.0.0.1:11434',
  defaultModel: 'qwen2.5-coder:7b',
  accessMode: 'modify',
  allowedFolders: [path.join(os.homedir(), 'Documents'), path.join(os.homedir(), 'Desktop')],
  confirmWrites: true,
  autoApproveCommands: autoApproveDefaults(),
  numCtx: 8192,
  temperature: 0.4,
  unloadOnSwitch: true,
  keepAlive: '30m',
  maxAgentSteps: 25,
  mcpServers: [
    { id: 'desktop-commander', name: 'Desktop Commander', enabled: true, kind: 'bundled-desktop-commander' },
  ],
  // Outils désactivés par défaut : peu utiles pour un modèle 7B et ils alourdissent le prompt.
  disabledTools: [...DEFAULT_DISABLED],
  settingsVersion: 3,
  autoModel: true,
  modeModels: { fast: 'qwen2.5:3b', chat: 'qwen2.5-coder:7b', code: 'qwen2.5-coder:7b', reason: 'qwen3:8b', reverse: 'deepseek-coder:6.7b' },
  ghidraPath: '',
  ghidraMaxFunctions: 300,
  ghidraTimeoutSec: 900,
  useRtk: true,
  rtkCommands: [...RTK_DEFAULT_COMMANDS],
  embedModel: 'nomic-embed-text',
  quickShortcut: 'CommandOrControl+Shift+Space',
  visionModel: 'qwen2.5vl:3b',
  whisperPath: '',
  whisperModel: '',
  whisperLanguage: 'fr',
};

/** N'accepte qu'une URL Ollama locale : les fichiers ne doivent jamais partir vers un service externe. */
export function sanitizeOllamaUrl(url: string): string {
  try {
    const u = new URL(url);
    const host = u.hostname.replace(/^\[|\]$/g, '');
    if (!['localhost', '127.0.0.1', '::1'].includes(host)) return DEFAULT_SETTINGS.ollamaUrl;
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return DEFAULT_SETTINGS.ollamaUrl;
    return `${u.protocol}//${u.host}`;
  } catch {
    return DEFAULT_SETTINGS.ollamaUrl;
  }
}

let cached: Settings | null = null;

export function loadSettings(): Settings {
  if (cached) return cached;
  const file = path.join(ensureDir(dataDir()), 'settings.json');
  let s: Settings = { ...DEFAULT_SETTINGS };
  try {
    if (fs.existsSync(file)) {
      const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
      s = { ...DEFAULT_SETTINGS, ...saved, modeModels: { ...DEFAULT_SETTINGS.modeModels, ...(saved.modeModels || {}) } };
    }
  } catch (e) {
    console.error('settings.json illisible, valeurs par défaut utilisées', e);
  }
  s.ollamaUrl = sanitizeOllamaUrl(s.ollamaUrl);
  s.accessMode = 'modify'; // un ancien réglage « lecture seule » est ignoré
  // Migrations des réglages enregistrés par une version précédente.
  const from = s.settingsVersion || 1;
  if (from < 2) {
    // v1 → v2 (1.1) : réglages orientés vitesse.
    s.disabledTools = Array.from(new Set([...(s.disabledTools || []), ...DEFAULT_DISABLED]));
    if (s.keepAlive === '10m') s.keepAlive = '30m';
  }
  if (from < 3) {
    // v2 → v3 (1.3) : commandes propres au système et réglages Ghidra.
    s.autoApproveCommands = Array.from(new Set([...(s.autoApproveCommands || []), ...autoApproveDefaults()]));
    s.ghidraMaxFunctions = s.ghidraMaxFunctions || 300;
    s.ghidraTimeoutSec = s.ghidraTimeoutSec || 900;
  }
  if (from < 3) {
    s.settingsVersion = 3;
    try { fs.writeFileSync(file, JSON.stringify(s, null, 2)); } catch { /* disque en lecture seule */ }
  }
  if (!s.mcpServers?.some((m) => m.kind === 'bundled-desktop-commander')) {
    s.mcpServers = [...DEFAULT_SETTINGS.mcpServers, ...(s.mcpServers || [])];
  }
  cached = s;
  return s;
}

export function saveSettings(patch: Partial<Settings>): Settings {
  const s = { ...loadSettings(), ...patch };
  s.ollamaUrl = sanitizeOllamaUrl(s.ollamaUrl);
  s.allowedFolders = Array.from(new Set(s.allowedFolders.map((f) => path.resolve(f))));
  s.numCtx = Math.max(2048, Math.min(131072, Math.round(s.numCtx || 8192)));
  s.maxAgentSteps = Math.max(1, Math.min(100, Math.round(s.maxAgentSteps || 25)));
  s.ghidraMaxFunctions = Math.max(1, Math.min(2000, Math.round(s.ghidraMaxFunctions || 300)));
  s.ghidraTimeoutSec = Math.max(60, Math.min(7200, Math.round(s.ghidraTimeoutSec || 900)));
  s.rtkCommands = Array.from(new Set((s.rtkCommands || []).map((c) => String(c).trim()).filter(Boolean))).slice(0, 100);
  s.embedModel = String(s.embedModel || '').trim() || DEFAULT_SETTINGS.embedModel;
  s.quickShortcut = String(s.quickShortcut ?? '').trim().slice(0, 60);
  s.visionModel = String(s.visionModel || '').trim() || DEFAULT_SETTINGS.visionModel;
  s.whisperPath = String(s.whisperPath ?? '').trim();
  s.whisperModel = String(s.whisperModel ?? '').trim();
  s.whisperLanguage = /^([a-z]{2,3}|auto)$/.test(String(s.whisperLanguage ?? '').trim()) ? String(s.whisperLanguage).trim() : DEFAULT_SETTINGS.whisperLanguage;
  s.accessMode = 'modify'; // toujours en mode Modification (plus de lecture seule)
  cached = s;
  fs.writeFileSync(path.join(ensureDir(dataDir()), 'settings.json'), JSON.stringify(s, null, 2));
  return s;
}

// ---------- Conversations ----------
const convDir = () => ensureDir(dataDir('conversations'));
const safeId = (id: string) => id.replace(/[^a-zA-Z0-9_-]/g, '');

export function listConversations(): ConversationSummary[] {
  const out: ConversationSummary[] = [];
  for (const f of fs.readdirSync(convDir())) {
    if (!f.endsWith('.json')) continue;
    try {
      const c: Conversation = JSON.parse(fs.readFileSync(path.join(convDir(), f), 'utf8'));
      out.push({ id: c.id, title: c.title, mode: c.mode, model: c.model, updatedAt: c.updatedAt });
    } catch { /* fichier corrompu ignoré */ }
  }
  return out.sort((a, b) => b.updatedAt - a.updatedAt);
}

/** Minuscules et sans accents : « Écrire » trouve « ecrire ». Sur du texte NFC, la longueur ne change pas. */
const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

const SNIPPET_RADIUS = 60;
const MAX_HITS = 50;

/** Cherche dans les titres et le texte des messages (pas dans les sorties d'outils). */
export function searchConversations(query: string): ConversationHit[] {
  const q = fold(query.trim());
  if (q.length < 2) return [];
  const hits: ConversationHit[] = [];
  for (const f of fs.readdirSync(convDir())) {
    if (!f.endsWith('.json')) continue;
    let c: Conversation;
    try { c = JSON.parse(fs.readFileSync(path.join(convDir(), f), 'utf8')); } catch { continue; }
    let snippet = '';
    for (const m of c.messages) {
      if (m.role !== 'user' && m.role !== 'assistant') continue;
      const i = fold(m.content).indexOf(q);
      if (i < 0) continue;
      const start = Math.max(0, i - SNIPPET_RADIUS);
      const end = Math.min(m.content.length, i + q.length + SNIPPET_RADIUS);
      snippet = (start ? '…' : '') + m.content.slice(start, end).replace(/\s+/g, ' ') + (end < m.content.length ? '…' : '');
      break;
    }
    if (!snippet && !fold(c.title).includes(q)) continue;
    hits.push({ id: c.id, title: c.title, mode: c.mode, model: c.model, updatedAt: c.updatedAt, snippet });
  }
  return hits.sort((a, b) => b.updatedAt - a.updatedAt).slice(0, MAX_HITS);
}

export function getConversation(id: string): Conversation | null {
  const f = path.join(convDir(), safeId(id) + '.json');
  if (!fs.existsSync(f)) return null;
  return JSON.parse(fs.readFileSync(f, 'utf8'));
}

export function saveConversation(c: Conversation) {
  c.updatedAt = Date.now();
  fs.writeFileSync(path.join(convDir(), safeId(c.id) + '.json'), JSON.stringify(c, null, 2));
}

export function deleteConversation(id: string) {
  const f = path.join(convDir(), safeId(id) + '.json');
  if (fs.existsSync(f)) fs.unlinkSync(f);
}

export function uid(prefix = '') {
  return prefix + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}
