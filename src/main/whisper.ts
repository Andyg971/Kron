// Dictée vocale 100 % locale avec whisper.cpp : l'interface enregistre le micro en WAV 16 kHz,
// Kron lance « whisper-cli » sur ce fichier et récupère le texte. Rien ne part sur Internet.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { dataDir, loadSettings, uid } from './store';
import type { WhisperStatus } from '../shared/types';

/** ≈ 15 minutes de parole en WAV 16 kHz 16 bits */
const MAX_WAV_BYTES = 30_000_000;
const TIMEOUT_MS = 300_000;
const BINARIES = ['whisper-cli', 'whisper-cpp', 'whisper'];

export const modelsFolder = () => dataDir('whisper');

function onPath(name: string): string | null {
  const exts = process.platform === 'win32' ? ['.exe', ''] : [''];
  for (const dir of (process.env.PATH || '').split(path.delimiter)) {
    if (!dir) continue;
    for (const ext of exts) {
      const p = path.join(dir, name + ext);
      try { if (fs.statSync(p).isFile()) return p; } catch { /* absent */ }
    }
  }
  return null;
}

function findBinary(): string | null {
  const given = loadSettings().whisperPath?.trim();
  if (given) return fs.existsSync(given) ? given : null;
  for (const b of BINARIES) { const p = onPath(b); if (p) return p; }
  return null;
}

/** Modèle ggml choisi, sinon le premier « .bin » du dossier des modèles de Kron. */
function findModel(): string | null {
  const given = loadSettings().whisperModel?.trim();
  if (given) return fs.existsSync(given) ? given : null;
  try {
    const f = fs.readdirSync(modelsFolder()).filter((n) => /\.bin$/i.test(n)).sort()[0];
    return f ? path.join(modelsFolder(), f) : null;
  } catch { return null; }
}

export function status(): WhisperStatus {
  fs.mkdirSync(modelsFolder(), { recursive: true });
  const binary = findBinary();
  const model = findModel();
  const s = loadSettings();
  let error: string | undefined;
  if (!binary) error = s.whisperPath?.trim() ? `Programme introuvable : ${s.whisperPath}` : 'whisper.cpp n’est pas installé (commande « whisper-cli » introuvable).';
  else if (!model) error = s.whisperModel?.trim() ? `Modèle introuvable : ${s.whisperModel}` : 'Aucun modèle Whisper : placez un fichier ggml-*.bin dans le dossier des modèles.';
  return { found: !!binary && !!model, binary: binary ?? undefined, model: model ?? undefined, modelsFolder: modelsFolder(), error };
}

export function whisperArgs(model: string, wav: string, language: string): string[] {
  const lang = /^[a-z]{2,3}$|^auto$/.test(language) ? language : 'auto';
  return ['-m', model, '-f', wav, '-l', lang, '-nt', '-np'];
}

/** Nettoie la sortie : lignes vides, marqueurs « [BLANK_AUDIO] », « (musique) »… */
export function cleanTranscript(out: string): string {
  return out.split(/\r?\n/)
    .map((l) => l.replace(/\[[^\]]*\]|\([^)]*\)/g, '').trim())
    .filter(Boolean)
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export async function transcribe(wav: Uint8Array): Promise<string> {
  const st = status();
  if (!st.found) throw new Error(`Dictée indisponible : ${st.error} Voir Paramètres → Dictée vocale.`);
  const bytes = Buffer.from(wav);
  if (bytes.length < 44 || bytes.toString('ascii', 0, 4) !== 'RIFF') throw new Error('Enregistrement audio invalide.');
  if (bytes.length > MAX_WAV_BYTES) throw new Error('Enregistrement trop long (15 minutes au plus).');
  const file = path.join(os.tmpdir(), `kron-dictee-${uid()}.wav`);
  fs.writeFileSync(file, bytes);
  try {
    const out = await new Promise<string>((resolve, reject) => {
      execFile(st.binary!, whisperArgs(st.model!, file, loadSettings().whisperLanguage || 'fr'), { timeout: TIMEOUT_MS, windowsHide: true, maxBuffer: 10_000_000 }, (err, stdout, stderr) => {
        if (err) reject(new Error(`whisper.cpp a échoué : ${(String(stderr).trim().split('\n').pop() || err.message).slice(0, 300)}`));
        else resolve(String(stdout));
      });
    });
    return cleanTranscript(out);
  } finally {
    fs.rmSync(file, { force: true });
  }
}
