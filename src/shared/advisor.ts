// Conseiller de modèle : à partir de la mémoire de l'ordinateur, estime quels modèles tiennent sans ralentir
// et quelle taille de contexte choisir. Estimations prudentes, pas des mesures.

const GB = 1e9;
/** mémoire laissée au système et aux autres applications */
const SYSTEM_RESERVE = (total: number) => Math.max(3 * GB, total * 0.2);
/** surcoût fixe d'Ollama pour un modèle chargé (runtime, tampons) */
const RUNTIME_OVERHEAD = 0.5 * GB;
/** cache du contexte (KV) : ≈ 8 Ko par token et par milliard de paramètres, pour les modèles récents (GQA) */
const KV_BYTES_PER_TOKEN_PER_B = 8e3;
/** en dessous de cette part de la mémoire utilisable, le modèle tourne à l'aise */
const COMFORT = 0.75;
export const CTX_STEPS = [4096, 8192, 16384, 32768];

export type Verdict = 'ok' | 'tight' | 'too-big';

export interface ModelLike { name: string; size: number; parameterSize?: string }

export interface Candidate { name: string; role: string; size: number; params: number }

/** Modèles proposés, par usage, du plus léger au plus capable. */
export const CANDIDATES: Candidate[] = [
  { name: 'qwen2.5:3b', role: 'Rapide', size: 1.9 * GB, params: 3.1 },
  { name: 'qwen2.5-coder:7b', role: 'Programmation', size: 4.7 * GB, params: 7.6 },
  { name: 'qwen2.5-coder:14b', role: 'Programmation', size: 9 * GB, params: 14.8 },
  { name: 'qwen2.5-coder:32b', role: 'Programmation', size: 20 * GB, params: 32.8 },
  { name: 'qwen3:8b', role: 'Raisonnement', size: 5.2 * GB, params: 8.2 },
  { name: 'qwen3:14b', role: 'Raisonnement', size: 9.3 * GB, params: 14.8 },
  { name: 'qwen3:32b', role: 'Raisonnement', size: 20 * GB, params: 32.8 },
  { name: 'qwen2.5vl:3b', role: 'Lecture d’images', size: 3.2 * GB, params: 3.8 },
  { name: 'qwen2.5vl:7b', role: 'Lecture d’images', size: 6 * GB, params: 8.3 },
];

/** Milliards de paramètres : lus dans « 7.6B » / « 500M », sinon déduits de la taille (≈ 0,6 octet par paramètre en Q4). */
export function paramsOf(m: ModelLike): number {
  const r = /([\d.]+)\s*([BM])/i.exec(m.parameterSize || '');
  if (r) return Number(r[1]) / (r[2].toUpperCase() === 'M' ? 1000 : 1);
  return m.size / (0.6 * GB);
}

/** Mémoire nécessaire pour faire tourner un modèle avec ce contexte, en octets. */
export function memoryNeed(size: number, params: number, numCtx: number): number {
  return size + numCtx * KV_BYTES_PER_TOKEN_PER_B * params + RUNTIME_OVERHEAD;
}

export function usableMemory(totalBytes: number): number {
  return Math.max(0, totalBytes - SYSTEM_RESERVE(totalBytes));
}

export function verdict(need: number, usable: number): Verdict {
  if (need <= usable * COMFORT) return 'ok';
  return need <= usable ? 'tight' : 'too-big';
}

/** Plus grand contexte avec lequel ce modèle reste à l'aise (au moins le plus petit palier). */
export function bestContext(size: number, params: number, totalBytes: number): number {
  const usable = usableMemory(totalBytes);
  let best = CTX_STEPS[0];
  for (const c of CTX_STEPS) if (verdict(memoryNeed(size, params, c), usable) === 'ok') best = c;
  return best;
}

export interface Advice {
  usable: number;
  installed: { name: string; need: number; verdict: Verdict }[];
  /** pour chaque usage, le modèle le plus capable qui tient à l'aise */
  suggested: (Candidate & { need: number })[];
  /** contexte conseillé pour le modèle actif (ou d'après la mémoire seule) */
  numCtx: number;
  gpuNote: string;
}

export function gpuNote(gpus: string[], platform: string): string {
  const all = gpus.join(' ');
  if (platform === 'darwin' && /apple|m\d/i.test(all)) return 'Puce Apple : le GPU partage la mémoire de l’ordinateur, Ollama l’utilise automatiquement.';
  if (/nvidia|geforce|rtx|quadro/i.test(all)) return 'Carte NVIDIA : Ollama l’utilise (CUDA). Un modèle qui tient dans sa mémoire vidéo est bien plus rapide.';
  if (/radeon|amd/i.test(all)) return 'Carte AMD Radeon : Ollama l’utilise si elle est prise en charge, sinon il calcule sur le processeur. La page Performances montre ce qui est utilisé.';
  if (/intel/i.test(all)) return 'GPU Intel : Ollama calcule en général sur le processeur. Préférez les modèles de 3 à 8 milliards de paramètres.';
  return 'Pas de carte graphique reconnue : Ollama calcule sur le processeur. Préférez les petits modèles.';
}

export function advise(totalBytes: number, installed: ModelLike[], active: string, gpus: string[], platform: string, numCtx: number): Advice {
  const usable = usableMemory(totalBytes);
  const inst = installed.map((m) => {
    const need = memoryNeed(m.size, paramsOf(m), numCtx);
    return { name: m.name, need, verdict: verdict(need, usable) };
  });
  const roles = Array.from(new Set(CANDIDATES.map((c) => c.role)));
  const suggested = roles.flatMap((role) => {
    const fits = CANDIDATES.filter((c) => c.role === role)
      .map((c) => ({ ...c, need: memoryNeed(c.size, c.params, numCtx) }))
      .filter((c) => verdict(c.need, usable) === 'ok');
    return fits.length ? [fits[fits.length - 1]] : [];
  });
  const act = installed.find((m) => m.name === active);
  const ctx = act ? bestContext(act.size, paramsOf(act), totalBytes)
    : totalBytes <= 8 * GB ? 4096 : totalBytes <= 16 * GB ? 8192 : totalBytes <= 32 * GB ? 16384 : 32768;
  return { usable, installed: inst, suggested, numCtx: ctx, gpuNote: gpuNote(gpus, platform) };
}
