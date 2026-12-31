// Vérifie s'il existe une Release GitHub plus récente. L'installation est dans update-install.ts.
import { app, shell } from 'electron';
import type { UpdateInfo } from '../shared/types';

export const RELEASES_API = 'https://api.github.com/repos/Andyg971/Kron/releases/latest';
export const RELEASES_PAGE = 'https://github.com/Andyg971/Kron/releases/latest';

/** « 1.3.10 » > « 1.3.9 » : comparaison numérique, pas alphabétique. */
export function isNewer(latest: string, current: string): boolean {
  const n = (v: string) => v.replace(/^v/i, '').split('-')[0].split('.').map((x) => parseInt(x, 10) || 0);
  const a = n(latest), b = n(current);
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const d = (a[i] || 0) - (b[i] || 0);
    if (d) return d > 0;
  }
  return false;
}

/** Fichier d'installation adapté à cet ordinateur dans la Release. */
interface ReleaseAsset { name: string; browser_download_url: string; digest?: string }
export function pickAsset(assets: ReleaseAsset[]): ReleaseAsset | undefined {
  const rx = process.platform === 'darwin'
    ? (process.arch === 'arm64' ? /arm64\.dmg$/i : /^(?!.*arm64).*\.dmg$/i)
    : process.platform === 'win32' ? /(setup|install).*\.exe$/i : /\.AppImage$/i;
  return assets.find((a) => rx.test(a.name));
}

export async function check(api = RELEASES_API, current = app.getVersion()): Promise<UpdateInfo> {
  const base: UpdateInfo = { current, available: false };
  try {
    const res = await fetch(api, { headers: { 'User-Agent': 'Kron', Accept: 'application/vnd.github+json' }, signal: AbortSignal.timeout(8000) });
    if (!res.ok) return { ...base, error: res.status === 404 ? undefined : `GitHub a répondu ${res.status}` };
    const rel: any = await res.json();
    if (rel.draft || rel.prerelease) return base;
    const latest = String(rel.tag_name || '').replace(/^v/i, '');
    if (!latest) return base;
    const asset = pickAsset(rel.assets || []);
    const sha256 = /^sha256:([0-9a-f]{64})$/i.exec(asset?.digest || '')?.[1].toLowerCase();
    return { current, latest, available: isNewer(latest, current), url: rel.html_url || RELEASES_PAGE, download: asset?.browser_download_url, sha256, name: rel.name || undefined };
  } catch (e: any) {
    // Hors ligne : silencieux, Kron fonctionne sans Internet.
    return { ...base, error: String(e?.message || e) };
  }
}

/** N'ouvre que les pages du dépôt Kron (ancien nom : KronAi, GitHub redirige). */
export function isRepoUrl(url: string): boolean {
  return /^https:\/\/github\.com\/Andyg971\/(Kron|KronAi)\//i.test(url);
}

export function open(url: string) {
  if (isRepoUrl(url)) return shell.openExternal(url);
}
