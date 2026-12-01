// Intégration de rtk (« Rust Token Killer », github.com/rtk-ai/rtk) : un petit programme en ligne de commande qui
// condense la sortie de certaines commandes (git, tests, docker…) avant qu'elle n'arrive dans le contexte du modèle.
// KronAi ne l'installe jamais et ne touche à aucune configuration d'agent (pas de « rtk init ») : il le détecte,
// puis préfixe par « rtk » uniquement les commandes simples de la liste des réglages.
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadSettings } from './store';
import type { RtkStatus } from '../shared/types';

const IS_WIN = process.platform === 'win32';
let cache: { at: number; st: RtkStatus } | null = null;
const TTL = 60_000;

function run(file: string, args: string[], timeout = 6000): Promise<{ ok: boolean; out: string }> {
  return new Promise((resolve) => {
    execFile(file, args, { timeout, windowsHide: true, maxBuffer: 1 << 20 }, (err, stdout, stderr) => {
      resolve({ ok: !err, out: `${stdout || ''}${stderr ? '\n' + stderr : ''}`.trim() });
    });
  });
}

function candidates(): string[] {
  const home = os.homedir();
  const exe = IS_WIN ? 'rtk.exe' : 'rtk';
  const dirs = (process.env.PATH || '').split(path.delimiter).filter(Boolean);
  // Une app lancée depuis le Finder/le menu Démarrer n'hérite pas toujours du PATH du terminal.
  const extra = IS_WIN
    ? [path.join(home, '.cargo', 'bin'), path.join(home, 'AppData', 'Local', 'Programs', 'rtk')]
    : ['/opt/homebrew/bin', '/usr/local/bin', path.join(home, '.cargo', 'bin'), path.join(home, '.local', 'bin')];
  return Array.from(new Set([...dirs, ...extra])).map((d) => path.join(d, exe));
}

/** Détecte rtk. « verified » exige que « rtk gain » réponde : un autre outil, « Rust Type Kit », porte le même nom. */
export async function status(force = false): Promise<RtkStatus> {
  if (!force && cache && Date.now() - cache.at < TTL) return cache.st;
  let st: RtkStatus = { found: false, verified: false };
  const file = candidates().find((c) => { try { return fs.statSync(c).isFile(); } catch { return false; } });
  if (file) {
    const v = await run(file, ['--version']);
    const g = v.ok ? await run(file, ['gain']) : { ok: false, out: '' };
    st = {
      found: true, path: file, version: v.ok ? v.out.split(/\r?\n/)[0].trim() : undefined, verified: v.ok && g.ok,
      note: !v.ok ? 'rtk ne répond pas.' : !g.ok ? 'Cet « rtk » ne répond pas à « rtk gain » : c’est probablement l’outil homonyme « Rust Type Kit ». KronAi ne l’utilisera pas.' : undefined,
    };
  }
  cache = { at: Date.now(), st };
  return st;
}

export const invalidate = () => { cache = null; };

/** Économies enregistrées par rtk (« rtk gain »). */
export async function gain(): Promise<{ ok: boolean; output: string }> {
  const st = await status();
  if (!st.found || !st.path) return { ok: false, output: 'rtk est introuvable sur cet ordinateur.' };
  if (!st.verified) return { ok: false, output: st.note || 'rtk non vérifié.' };
  const r = await run(st.path, ['gain'], 10000);
  return { ok: r.ok, output: r.out || '(aucune statistique pour le moment)' };
}

// Le caractère qui enchaîne, redirige ou substitue : on ne touche jamais à une commande composée.
const COMPLEX = /[;&|<>`$()\r\n{}\\]/;

/**
 * Réécrit une commande simple en « rtk <commande> » si elle commence par un préfixe de la liste.
 * Fonction pure : testable sans rtk installé. « exe » est le chemin de rtk (ou « rtk » s'il est dans le PATH du shell).
 */
export function rewriteCommand(cmd: string, prefixes: string[], exe = 'rtk', win = IS_WIN): string | null {
  const c = String(cmd ?? '').trim();
  if (!c || COMPLEX.test(c)) return null;
  const first = c.split(/\s+/)[0];
  if (/^(rtk|rtk\.exe)$/i.test(first)) return null; // déjà préfixée
  const low = c.toLowerCase();
  const hit = prefixes.some((p) => {
    const q = p.trim().toLowerCase();
    return q && (low === q || low.startsWith(q + ' '));
  });
  if (!hit) return null;
  if (exe === 'rtk') return `rtk ${c}`;
  return win ? `& '${exe.replace(/'/g, "''")}' ${c}` : `'${exe.replace(/'/g, `'\\''`)}' ${c}`;
}

export interface Rewrite { args: any; via?: string }

/** Pour un appel d'outil de l'agent : renvoie les arguments à exécuter (réécrits si rtk s'applique). */
export async function maybeRewrite(tool: string, args: any): Promise<Rewrite> {
  const s = loadSettings();
  if (!s.useRtk || tool !== 'start_process' || typeof args?.command !== 'string') return { args };
  const st = await status();
  if (!st.verified || !st.path) return { args };
  const out = rewriteCommand(args.command, s.rtkCommands || [], st.path);
  return out ? { args: { ...args, command: out }, via: 'rtk' } : { args };
}

/** Vrai si rtk sera utilisé : sert à prévenir le modèle que certaines sorties sont condensées. */
export async function active(): Promise<boolean> {
  return loadSettings().useRtk && (await status()).verified;
}
