// Mise à jour intégrée : télécharge la Release, vérifie son empreinte, puis remplace Kron à la fermeture.
//
// Pourquoi pas electron-updater : sur macOS il exige une application signée avec un certificat Apple,
// ce que Kron n'a pas. Ici, l'application est remplacée par un petit script lancé quand Kron se ferme :
// l'ancienne version est mise de côté et remise en place si le remplacement échoue.
import { app } from 'electron';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { execFile, spawn } from 'node:child_process';
import { dataDir } from './store';
import { check, isNewer, isRepoUrl } from './update';
import type { UpdateInfo, UpdateState } from '../shared/types';

const dir = () => dataDir('updates');
/** Version dont l'installation a été lancée : encore présente au démarrage suivant = l'installation a échoué. */
const attemptFile = () => path.join(dir(), 'tentative.json');

/** Kron.app qui contient l'exécutable en cours, ou null hors d'une application empaquetée. */
export function bundleOf(exe: string): string | null {
  return /^(.+?\.app)\/Contents\/MacOS\/[^/]+$/.exec(exe)?.[1] ?? null;
}
const stagedOf = (bundle: string) => path.join(path.dirname(bundle), '.Kron-nouvelle.app');
const backupOf = (bundle: string) => path.join(path.dirname(bundle), '.Kron-ancienne.app');

function writable(d: string) {
  try { fs.accessSync(d, fs.constants.W_OK); return true; } catch { return false; }
}

/** Raison pour laquelle Kron ne peut pas se remplacer lui-même ici ; undefined si tout va bien. */
export function blocker(): string | undefined {
  if (!app.isPackaged) return 'Kron est lancé depuis les sources.';
  if (process.platform === 'win32') return process.env.PORTABLE_EXECUTABLE_FILE ? 'La version portable se remplace à la main.' : undefined;
  if (process.platform !== 'darwin') return 'Installation automatique indisponible sur ce système.';
  const b = bundleOf(process.execPath);
  if (!b || b.startsWith('/Volumes/') || b.includes('/AppTranslocation/')) return 'Glissez Kron dans le dossier Applications pour activer les mises à jour automatiques.';
  if (!writable(path.dirname(b)) || !writable(b)) return 'Kron n’a pas le droit de modifier son dossier d’installation.';
  return undefined;
}

let info: UpdateInfo | null = null;
let state: UpdateState = { phase: 'idle' };
let job: AbortController | null = null;
let ready: { version: string; file: string } | null = null;
let relaunch = false;
let listener: (s: UpdateState) => void = () => {};
export function setListener(fn: (s: UpdateState) => void) { listener = fn; }
export function getInfo() { return info; }
export function getState() { return state; }
function set(s: UpdateState) { state = s; listener(s); }

/** Vérifie la dernière Release et dit si Kron peut l'installer tout seul. */
export async function checkForUpdate(): Promise<UpdateInfo> {
  const r = await check();
  let failed = false;
  try {
    const tried = String(JSON.parse(fs.readFileSync(attemptFile(), 'utf8')).version);
    if (isNewer(tried, r.current)) failed = tried === r.latest;
    else fs.rmSync(dir(), { recursive: true, force: true }); // installation réussie : on libère la place
  } catch { /* aucune tentative */ }
  const blocked = blocker() ?? (r.available && !(r.download && r.sha256) ? 'Fichier vérifiable introuvable dans cette Release.' : undefined);
  info = { ...r, blocked, failed };
  return info;
}

const sha256 = (file: string) => new Promise<string>((resolve, reject) => {
  const h = crypto.createHash('sha256');
  fs.createReadStream(file).on('data', (d) => h.update(d)).on('error', reject).on('end', () => resolve(h.digest('hex')));
});

/** Télécharge vers `dest`. Le fichier n'y apparaît que complet et avec la bonne empreinte. */
export async function fetchVerified(url: string, sha: string, dest: string, onPct: (pct: number) => void, signal?: AbortSignal) {
  if (fs.existsSync(dest) && (await sha256(dest)) === sha) return; // déjà téléchargé lors d'une session précédente
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  const part = dest + '.part';
  try {
    const res = await fetch(url, { headers: { 'User-Agent': 'Kron' }, signal });
    if (!res.ok || !res.body) throw new Error(`Téléchargement refusé (HTTP ${res.status}).`);
    const total = Number(res.headers.get('content-length')) || 0;
    const hash = crypto.createHash('sha256');
    const out = await fs.promises.open(part, 'w');
    let got = 0, last = -1;
    try {
      const reader = res.body.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        hash.update(value);
        await out.writeFile(value);
        got += value.length;
        const pct = total ? Math.floor((got / total) * 100) : 0;
        if (pct > last) { last = pct; onPct(pct); }
      }
    } finally {
      await out.close();
    }
    if (hash.digest('hex') !== sha) throw new Error('Le fichier téléchargé est abîmé (empreinte SHA-256 différente) : il a été supprimé.');
    fs.renameSync(part, dest);
  } finally {
    fs.rmSync(part, { force: true });
  }
}

function run(cmd: string, args: string[]): Promise<void> {
  return new Promise((resolve, reject) => execFile(cmd, args, { timeout: 5 * 60_000 }, (err, _out, stderr) =>
    err ? reject(new Error(`${path.basename(cmd)} : ${String(stderr || err.message).trim()}`)) : resolve()));
}

/** macOS : copie Kron.app depuis le .dmg à côté de la version actuelle, puis contrôle signature et version. */
export async function stageFromDmg(dmg: string, staged: string, version: string) {
  const mount = fs.mkdtempSync(path.join(app.getPath('temp'), 'kron-maj-'));
  fs.rmSync(staged, { recursive: true, force: true });
  try {
    await run('/usr/bin/hdiutil', ['attach', dmg, '-nobrowse', '-readonly', '-noautoopen', '-mountpoint', mount]);
    try {
      await run('/usr/bin/ditto', [path.join(mount, 'Kron.app'), staged]);
    } finally {
      await run('/usr/bin/hdiutil', ['detach', mount, '-force']).catch(() => {});
    }
    await run('/usr/bin/codesign', ['--verify', '--deep', staged]);
    const found = JSON.parse(fs.readFileSync(path.join(staged, 'Contents', 'Resources', 'app', 'package.json'), 'utf8')).version;
    if (found !== version) throw new Error(`Version inattendue dans le fichier téléchargé (${found}).`);
  } catch (e) {
    fs.rmSync(staged, { recursive: true, force: true });
    throw e;
  } finally {
    try { fs.rmdirSync(mount); } catch { /* encore monté */ }
  }
}

/** Télécharge et prépare la mise à jour. L'installation a lieu à la fermeture de Kron. */
export async function download(): Promise<void> {
  if (job || ready) return;
  const u = info;
  if (!u?.available || !u.latest || !u.download || !u.sha256 || u.blocked || !isRepoUrl(u.download)) return;
  const ctrl = job = new AbortController();
  try {
    set({ phase: 'downloading', pct: 0 });
    const file = path.join(dir(), process.platform === 'win32' ? 'Installer-Kron.exe' : 'Kron.dmg');
    await fetchVerified(u.download, u.sha256, file, (pct) => { if (!ctrl.signal.aborted) set({ phase: 'downloading', pct }); }, ctrl.signal);
    ctrl.signal.throwIfAborted();
    if (process.platform === 'darwin') {
      set({ phase: 'preparing' });
      const staged = stagedOf(bundleOf(process.execPath)!);
      await stageFromDmg(file, staged, u.latest);
      if (ctrl.signal.aborted) fs.rmSync(staged, { recursive: true, force: true });
      ctrl.signal.throwIfAborted();
    }
    ready = { version: u.latest, file };
    set({ phase: 'ready' });
  } catch (e: any) {
    set(ctrl.signal.aborted ? { phase: 'idle' } : { phase: 'error', error: String(e?.message || e) });
  } finally {
    job = null;
  }
}

/** « Ignorer cette version » : arrête le téléchargement ou renonce à l'installation prête. */
export function cancel() {
  job?.abort();
  ready = null;
  const b = process.platform === 'darwin' ? bundleOf(process.execPath) : null;
  if (b && !job) fs.rmSync(stagedOf(b), { recursive: true, force: true });
  if (!job) fs.rmSync(dir(), { recursive: true, force: true });
  set({ phase: 'idle' });
}

export function restart() {
  if (!ready) return;
  relaunch = true;
  app.quit();
}

/**
 * Remplace l'application une fois Kron fermé. Les renommages se font dans un même dossier, donc d'un seul coup :
 * il n'y a jamais d'application à moitié copiée. Arguments : pid, application, nouvelle, sauvegarde, relancer (1/0).
 */
export const SWAP_SCRIPT = `
pid=$1; app=$2; new=$3; old=$4
i=0
while kill -0 "$pid" 2>/dev/null; do
  i=$((i+1)); [ $i -gt 120 ] && exit 1
  sleep 0.5
done
rm -rf "$old"
if mv "$app" "$old"; then
  if mv "$new" "$app"; then rm -rf "$old"; else mv "$old" "$app"; fi
fi
rm -rf "$new"
[ "$5" = 1 ] && open "$app"
exit 0
`;

/** Appelé tout à la fin de la fermeture : lance l'installation préparée, s'il y en a une. */
export function applyOnQuit() {
  if (!ready) return;
  const detached = { detached: true, stdio: 'ignore' as const };
  const record = () => fs.writeFileSync(attemptFile(), JSON.stringify({ version: ready!.version }));
  try {
    if (process.platform === 'win32') {
      // Installé pour tous les utilisateurs : Windows doit demander l'autorisation, donc pas de mode silencieux.
      const silent = writableWindows(path.dirname(process.execPath));
      if (!silent && !relaunch) return;
      record();
      spawn(ready.file, ['--updated', ...(silent ? ['/S'] : []), ...(relaunch ? ['--force-run'] : [])], detached).unref();
    } else if (process.platform === 'darwin') {
      const b = bundleOf(process.execPath)!;
      record();
      spawn('/bin/sh', ['-c', SWAP_SCRIPT, 'kron-maj', String(process.pid), b, stagedOf(b), backupOf(b), relaunch ? '1' : '0'], { ...detached, cwd: '/' }).unref();
    }
  } catch (e) {
    console.error('Mise à jour non lancée', e);
  }
}

/** Sous Windows, accessSync ignore les droits du dossier : seule une vraie écriture renseigne. */
function writableWindows(d: string) {
  const f = path.join(d, `.kron-${process.pid}`);
  try { fs.writeFileSync(f, ''); fs.rmSync(f, { force: true }); return true; } catch { return false; }
}
