// Question rapide : un raccourci clavier global ouvre une petite fenêtre au-dessus de toutes les applications,
// avec le texte copié à portée de main. Elle charge la même interface (route « #quick ») et le même pont sécurisé.
import { BrowserWindow, clipboard, globalShortcut, screen, shell } from 'electron';
import path from 'node:path';

const WIDTH = 680;
const HEIGHT = 460;
/** Au-delà, le texte copié n'est pas proposé : ce n'est sans doute pas une sélection de texte. */
const MAX_CLIPBOARD = 20_000;
const MAX_CLIPBOARD_IMAGE = 15_000_000;

let quickWin: BrowserWindow | null = null;
let current = '';
let lastError: string | undefined;
/** Dernier contenu proposé : la fenêtre le relit au démarrage si elle a raté l'événement « quick:open ». */
let pending = { clipboard: '', image: '' };

/** Capture d'écran copiée (Win+Maj+S, Cmd+Ctrl+Maj+4…) : PNG en base64, vide s'il n'y en a pas. */
async function clipboardImage(): Promise<string> {
  try {
    for (const item of await clipboard.read()) {
      if (!item.types.includes('image/png')) continue;
      const blob = await item.getType('image/png') as Blob;
      return blob.size <= MAX_CLIPBOARD_IMAGE ? Buffer.from(await blob.arrayBuffer()).toString('base64') : '';
    }
  } catch { /* presse-papiers illisible */ }
  return '';
}

function createQuickWindow(): BrowserWindow {
  const w = new BrowserWindow({
    width: WIDTH, height: HEIGHT, show: false, frame: false, resizable: true, minWidth: 420, minHeight: 260,
    alwaysOnTop: true, skipTaskbar: true, fullscreenable: false, backgroundColor: '#1b1a19', title: 'Kron — question rapide',
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true, webSecurity: true },
  });
  if (process.platform === 'darwin') w.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  w.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:\/\//.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  w.webContents.on('will-navigate', (e) => e.preventDefault());
  // Cliquer ailleurs referme la fenêtre, comme un lanceur ; la conversation reste dans l'historique.
  w.on('blur', () => { if (!w.webContents.isDevToolsOpened()) w.hide(); });
  w.on('closed', () => { quickWin = null; });
  if (process.env.KRONAI_DEV_URL) w.loadURL(process.env.KRONAI_DEV_URL + '#quick');
  else w.loadFile(path.join(__dirname, 'renderer', 'index.html'), { hash: 'quick' });
  return w;
}

/** Centre la fenêtre sur l'écran où se trouve la souris, un peu au-dessus du milieu. */
function place(w: BrowserWindow) {
  const { workArea } = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
  const [width, height] = w.getSize();
  w.setPosition(Math.round(workArea.x + (workArea.width - width) / 2), Math.round(workArea.y + (workArea.height - height) / 3));
}

export async function toggle() {
  if (quickWin?.isVisible() && quickWin.isFocused()) { quickWin.hide(); return; }
  const text = String(await clipboard.readText()).trim();
  const w = quickWin && !quickWin.isDestroyed() ? quickWin : (quickWin = createQuickWindow());
  pending = { clipboard: text.length <= MAX_CLIPBOARD ? text : '', image: text ? '' : await clipboardImage() };
  const open = () => {
    w.webContents.send('quick:open', pending);
    place(w);
    w.show();
    w.focus();
  };
  if (w.webContents.isLoading()) w.webContents.once('did-finish-load', open);
  else open();
}

export function hide() { quickWin?.hide(); }

export function pendingOpen() { return pending; }

/** (Ré)enregistre le raccourci global. Une chaîne vide le désactive. */
export function register(accelerator: string): { ok: boolean; error?: string } {
  if (current) { try { globalShortcut.unregister(current); } catch { /* déjà libéré */ } }
  current = '';
  lastError = undefined;
  const acc = accelerator.trim();
  if (!acc) return { ok: true };
  try {
    if (globalShortcut.register(acc, () => { void toggle(); })) current = acc;
    else lastError = `Le raccourci « ${acc} » est déjà pris par une autre application.`;
  } catch {
    lastError = `Raccourci « ${acc} » invalide. Exemple : CommandOrControl+Shift+Space.`;
  }
  return lastError ? { ok: false, error: lastError } : { ok: true };
}

export function shortcutStatus(): { active: string; error?: string } {
  return { active: current, error: lastError };
}

export function dispose() {
  globalShortcut.unregisterAll();
  if (quickWin && !quickWin.isDestroyed()) quickWin.destroy();
  quickWin = null;
}
