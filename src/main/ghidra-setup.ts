// Installation guidée de Ghidra et du JDK qu'il exige. Rien ne démarre sans un clic ET une confirmation native.
// Les adresses et commandes sont des constantes de Kron : jamais fournies par un modèle ni par un fichier.
import { dialog } from 'electron';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile, spawn } from 'node:child_process';
import * as ghidra from './ghidra';
import { saveSettings } from './store';
import type { GhidraInstallPlan, SetupEvent } from '../shared/types';

export const GHIDRA_API = 'https://api.github.com/repos/NationalSecurityAgency/ghidra/releases/latest';
const ALLOWED_HOSTS = ['github.com', 'api.github.com', 'objects.githubusercontent.com', 'release-assets.githubusercontent.com'];
/** JDK demandé si on ne peut pas le lire (Ghidra 12 = 25). */
export const DEFAULT_JAVA = 25;

type Emit = (e: SetupEvent) => void;

function run(cmd: string, args: string[], timeout = 8000): Promise<boolean> {
  return new Promise((resolve) => execFile(cmd, args, { timeout, windowsHide: true }, (err) => resolve(!err)));
}

export const toolsDir = () => path.join(os.homedir(), 'Outils');

function javaInstaller(major: number): { kind: 'brew' | 'winget' | 'none'; command: string; args: string[]; label: string } {
  if (process.platform === 'darwin') return { kind: 'brew', command: `brew install openjdk@${major}`, args: ['brew', 'install', `openjdk@${major}`], label: 'Homebrew' };
  if (process.platform === 'win32') {
    const id = `EclipseAdoptium.Temurin.${major}.JDK`;
    return { kind: 'winget', command: `winget install --id ${id} --accept-package-agreements --accept-source-agreements`, args: ['winget', 'install', '--id', id, '--accept-package-agreements', '--accept-source-agreements'], label: 'winget (gestionnaire de paquets Windows)' };
  }
  return { kind: 'none', command: '', args: [], label: '' };
}

/** État actuel + ce que l'installation ferait. */
export async function plan(): Promise<GhidraInstallPlan> {
  const g = await ghidra.detect(true);
  const need = g.javaRequired || DEFAULT_JAVA;
  const j = javaInstaller(need);
  const javaNeeded = !g.java || g.javaOk === false;
  const available = j.kind === 'brew' ? await run('brew', ['--version'], 6000) : j.kind === 'winget' ? await run('winget', ['--version'], 6000) : false;
  return {
    ghidraFound: g.found,
    ghidraVersion: g.version,
    java: g.java ?? null,
    javaOk: g.java ? g.javaOk !== false : false,
    javaIsJre: !!g.javaIsJre,
    javaRequired: need,
    needGhidra: !g.found,
    needJava: javaNeeded,
    installDir: toolsDir(),
    javaInstaller: { kind: j.kind, command: j.command, label: j.label, available },
    platform: process.platform,
  };
}

interface Asset { name: string; url: string; size: number; sha256?: string }

let allowLocal = false;
/** Réservé aux tests : autorise un faux serveur sur 127.0.0.1. */
export function _allowLocalForTests(v = true) { allowLocal = v; }

function assertHost(u: string) {
  const url = new URL(u);
  const local = allowLocal && url.hostname === '127.0.0.1';
  if (url.protocol !== 'https:' && !local) throw new Error('Adresse refusée (HTTPS requis).');
  if (!ALLOWED_HOSTS.includes(url.hostname) && !local) throw new Error(`Hôte non autorisé : ${url.hostname}`);
}

/** Dernière version publique de Ghidra : archive « _PUBLIC_AAAAMMJJ.zip » et son empreinte SHA-256 si GitHub la fournit. */
export async function latestGhidra(apiUrl = GHIDRA_API): Promise<Asset> {
  assertHost(apiUrl);
  const res = await fetch(apiUrl, { headers: { 'User-Agent': 'Kron', Accept: 'application/vnd.github+json' }, signal: AbortSignal.timeout(15000) });
  if (!res.ok) throw new Error(`GitHub a répondu ${res.status} en cherchant la dernière version de Ghidra.`);
  const rel: any = await res.json();
  const a = (rel.assets || []).find((x: any) => /_PUBLIC_\d{8}\.zip$/.test(x.name));
  if (!a) throw new Error('Archive officielle de Ghidra introuvable dans la dernière version.');
  return { name: a.name, url: a.browser_download_url, size: a.size, sha256: typeof a.digest === 'string' && a.digest.startsWith('sha256:') ? a.digest.slice(7) : undefined };
}

/** Télécharge en flux (progression), vérifie l'empreinte, puis décompresse dans ~/Outils. Renvoie le dossier Ghidra. */
export async function downloadAndExtract(asset: Asset, destRoot: string, emit: Emit, signal?: AbortSignal): Promise<string> {
  assertHost(asset.url);
  fs.mkdirSync(destRoot, { recursive: true });
  const zip = path.join(destRoot, asset.name + '.part');
  emit({ type: 'log', text: `Téléchargement de ${asset.name} (${(asset.size / 1e6).toFixed(0)} Mo)…` });
  const res = await fetch(asset.url, { headers: { 'User-Agent': 'Kron' }, signal });
  if (!res.ok || !res.body) throw new Error(`Téléchargement refusé (HTTP ${res.status}).`);
  const total = Number(res.headers.get('content-length')) || asset.size || 0;
  const hash = crypto.createHash('sha256');
  const out = fs.createWriteStream(zip);
  let got = 0, lastPct = -1;
  try {
    const reader = res.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      hash.update(value);
      if (!out.write(value)) await new Promise((r) => out.once('drain', r));
      got += value.length;
      const pct = total ? Math.floor((got / total) * 100) : -1;
      if (pct >= lastPct + 5) { lastPct = pct; emit({ type: 'log', text: `  ${pct} % (${(got / 1e6).toFixed(0)} Mo)` }); emit({ type: 'progress', pct }); }
    }
    await new Promise<void>((r, j) => out.end((e?: Error | null) => (e ? j(e) : r())));
  } catch (e) {
    out.destroy();
    fs.rmSync(zip, { force: true });
    throw e;
  }
  const digest = hash.digest('hex');
  if (asset.sha256) {
    if (digest !== asset.sha256.toLowerCase()) { fs.rmSync(zip, { force: true }); throw new Error('L’empreinte SHA-256 de l’archive ne correspond pas : téléchargement supprimé par sécurité.'); }
    emit({ type: 'log', text: 'Empreinte SHA-256 vérifiée.' });
  } else {
    emit({ type: 'log', text: 'GitHub n’a pas fourni d’empreinte pour cette archive : vérification impossible.' });
  }

  emit({ type: 'log', text: 'Décompression…' });
  const before = new Set(fs.readdirSync(destRoot));
  const [cmd, args] = process.platform === 'win32' ? ['tar', ['-xf', zip, '-C', destRoot]] : ['unzip', ['-q', '-o', zip, '-d', destRoot]];
  const ok = await new Promise<boolean>((resolve) => {
    const c = spawn(cmd as string, args as string[], { windowsHide: true });
    c.on('error', () => resolve(false));
    c.on('close', (code) => resolve(code === 0));
  });
  fs.rmSync(zip, { force: true });
  if (!ok) throw new Error(`Décompression impossible (commande « ${cmd} »).`);
  const dir = fs.readdirSync(destRoot).filter((d) => !before.has(d) || /^ghidra_/.test(d)).map((d) => path.join(destRoot, d))
    .find((d) => fs.existsSync(ghidra.headlessPath(d)));
  if (!dir) throw new Error('Archive décompressée mais support/analyzeHeadless est introuvable.');
  if (process.platform !== 'win32') {
    for (const f of [ghidra.headlessPath(dir), path.join(dir, 'ghidraRun')]) { try { fs.chmodSync(f, 0o755); } catch { /* absent */ } }
  }
  return dir;
}

function installJdk(j: ReturnType<typeof javaInstaller>, emit: Emit): Promise<number> {
  emit({ type: 'log', text: `$ ${j.command}` });
  return new Promise((resolve) => {
    const [cmd, ...args] = j.args;
    const child = spawn(cmd, args, { windowsHide: true });
    const feed = (d: Buffer) => d.toString().split(/\r?\n/).forEach((l) => { if (l.trim()) emit({ type: 'log', text: l.trim() }); });
    child.stdout.on('data', feed);
    child.stderr.on('data', feed);
    child.on('error', (e) => { emit({ type: 'log', text: `Échec : ${e.message}` }); resolve(-1); });
    child.on('close', (c) => resolve(c ?? -1));
    setTimeout(() => { try { child.kill(); } catch { /* terminé */ } }, 20 * 60_000);
  });
}

let current: AbortController | null = null;
export function cancel() { current?.abort(); }

export async function install(emit: Emit): Promise<{ ok: boolean; detail: string }> {
  const p = await plan();
  if (!p.needGhidra && !p.needJava) return { ok: true, detail: 'Ghidra et Java sont déjà prêts.' };
  const j = javaInstaller(p.javaRequired);
  const steps: string[] = [];
  if (p.needGhidra) steps.push(`• Télécharger Ghidra depuis github.com/NationalSecurityAgency (≈ 540 Mo, vérifié par SHA-256) et le décompresser dans :\n   ${p.installDir}`);
  if (p.needJava) steps.push(j.kind !== 'none' && p.javaInstaller.available
    ? `• Installer le JDK ${p.javaRequired} avec ${j.label} :\n   ${j.command}`
    : `• Le JDK ${p.javaRequired} devra être installé à la main (${j.kind === 'none' ? 'Linux : gestionnaire de paquets' : j.label + ' introuvable'}) depuis https://adoptium.net`);
  const r = await dialog.showMessageBox({
    type: 'warning', buttons: ['Installer', 'Annuler'], defaultId: 0, cancelId: 1,
    title: 'Installer Ghidra et Java',
    message: 'Kron va installer les outils nécessaires au reverse engineering.',
    detail: steps.join('\n\n') + '\n\nRien d’autre ne sera modifié sur votre ordinateur.',
  });
  if (r.response !== 0) return { ok: false, detail: 'Installation annulée.' };

  current = new AbortController();
  try {
    if (p.needGhidra) {
      const asset = await latestGhidra();
      const dir = await downloadAndExtract(asset, p.installDir, emit, current.signal);
      saveSettings({ ghidraPath: dir });
      ghidra.invalidate();
      emit({ type: 'log', text: `Ghidra installé : ${dir}` });
    }
    // La version de Java exigée se lit dans la documentation de la version de Ghidra installée.
    const g = await ghidra.detect(true);
    if (!g.java || g.javaOk === false) {
      const need = g.javaRequired || p.javaRequired;
      const jj = javaInstaller(need);
      if (jj.kind === 'none' || !p.javaInstaller.available) return { ok: true, detail: `Ghidra est installé. Installez un JDK ${need} (https://adoptium.net) puis cliquez sur « Revérifier ».` };
      const code = await installJdk(jj, emit);
      if (code !== 0) return { ok: true, detail: `Ghidra est installé, mais l’installation du JDK ${need} a échoué (code ${code}). Installez-le depuis https://adoptium.net.` };
    }
    const fin = await ghidra.detect(true);
    return fin.found && fin.java && fin.javaOk !== false
      ? { ok: true, detail: `Ghidra ${fin.version || ''} et Java ${fin.java} sont prêts.` }
      : { ok: true, detail: 'Installation terminée, mais Java n’est pas encore détecté : relancez Kron puis cliquez sur « Revérifier ».' };
  } catch (e: any) {
    return { ok: false, detail: e?.name === 'AbortError' ? 'Installation annulée.' : `Échec : ${e?.message || e}` };
  } finally {
    current = null;
  }
}
