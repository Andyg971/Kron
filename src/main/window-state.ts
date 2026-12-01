// Mémorise la position, la taille et l'état « plein écran » de la fenêtre d'une session à l'autre.
// Fichier à part (pas dans settings.json) : il change à chaque déplacement de fenêtre
// et n'a pas à déclencher de rafraîchissement de l'interface.
import { screen } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { dataDir } from './store';

export interface WindowState { x?: number; y?: number; width: number; height: number; maximized?: boolean }

const DEFAULTS: WindowState = { width: 1440, height: 900 };
export const MIN = { width: 1000, height: 640 };
const file = () => path.join(dataDir(), 'window.json');

/** Une fenêtre enregistrée sur un écran débranché depuis doit revenir à une position visible. */
function visible(s: WindowState): boolean {
  if (s.x === undefined || s.y === undefined) return false;
  return screen.getAllDisplays().some(({ workArea: w }) =>
    s.x! + s.width > w.x + 60 && s.x! < w.x + w.width - 60 && s.y! >= w.y - 10 && s.y! < w.y + w.height - 40);
}

export function load(): WindowState {
  let saved: Partial<WindowState> = {};
  try { saved = JSON.parse(fs.readFileSync(file(), 'utf8')); } catch { /* premier lancement */ }
  const area = screen.getPrimaryDisplay().workArea;
  const s: WindowState = {
    width: Math.max(MIN.width, Math.min(Number(saved.width) || DEFAULTS.width, area.width)),
    height: Math.max(MIN.height, Math.min(Number(saved.height) || DEFAULTS.height, area.height)),
    x: Number.isFinite(saved.x as number) ? Number(saved.x) : undefined,
    y: Number.isFinite(saved.y as number) ? Number(saved.y) : undefined,
    maximized: !!saved.maximized,
  };
  if (!visible(s)) { delete s.x; delete s.y; } // position oubliée : Electron centre la fenêtre
  return s;
}

export function save(s: WindowState) {
  try {
    fs.mkdirSync(dataDir(), { recursive: true });
    fs.writeFileSync(file(), JSON.stringify(s, null, 2));
  } catch { /* disque plein ou dossier en lecture seule : sans effet sur l'application */ }
}
