// Explorateur de fichiers (lecture seule, limité aux dossiers autorisés) + lecture des pièces jointes.
import fs from 'node:fs';
import path from 'node:path';
import { loadSettings } from './store';
import { isInsideAllowed, expandPath } from './security';
import type { FsEntry } from '../shared/types';

export function listDir(p: string): FsEntry[] {
  const dir = expandPath(p);
  if (!isInsideAllowed(dir, loadSettings().allowedFolders)) throw new Error('Dossier hors des dossiers autorisés');
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const out: FsEntry[] = [];
  for (const e of entries) {
    const full = path.join(dir, e.name);
    try {
      const st = fs.statSync(full);
      out.push({ name: e.name, path: full, isDir: st.isDirectory(), size: st.isFile() ? st.size : undefined, mtime: st.mtimeMs });
    } catch { /* fichier système inaccessible */ }
  }
  return out.sort((a, b) => (a.isDir === b.isDir ? a.name.localeCompare(b.name) : a.isDir ? -1 : 1));
}

function looksBinary(buf: Buffer) {
  const n = Math.min(buf.length, 8000);
  let zeros = 0;
  for (let i = 0; i < n; i++) if (buf[i] === 0) zeros++;
  return zeros > 0;
}

/** Lecture texte avec limite. `checkAllowed=false` pour une pièce jointe choisie explicitement par l'utilisateur. */
export function readText(p: string, maxChars = 200_000, checkAllowed = true): { text: string; truncated: boolean; binary: boolean; size: number } {
  const f = expandPath(p);
  if (checkAllowed && !isInsideAllowed(f, loadSettings().allowedFolders)) throw new Error('Fichier hors des dossiers autorisés');
  const st = fs.statSync(f);
  const fd = fs.openSync(f, 'r');
  const buf = Buffer.alloc(Math.min(st.size, maxChars * 4));
  try { fs.readSync(fd, buf, 0, buf.length, 0); } finally { fs.closeSync(fd); }
  if (looksBinary(buf)) return { text: '', truncated: false, binary: true, size: st.size };
  let text = buf.toString('utf8');
  const truncated = text.length > maxChars || st.size > buf.length;
  if (text.length > maxChars) text = text.slice(0, maxChars);
  return { text, truncated, binary: false, size: st.size };
}
