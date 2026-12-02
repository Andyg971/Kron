// Comparaison de modèles : la même question posée à plusieurs modèles, l'un après l'autre
// (un seul modèle en mémoire à la fois), avec le temps de réponse et la vitesse de chacun.
import * as ollama from './ollama';
import { loadSettings } from './store';
import type { CompareEvent, CompareStats } from '../shared/types';

const MAX_MODELS = 4;
const MAX_PROMPT = 20_000;
const SYSTEM = 'Answer in the user\'s language (French by default), in Markdown. Be concise.';

export async function compare(id: string, models: string[], prompt: string, emit: (e: CompareEvent) => void, signal: AbortSignal): Promise<void> {
  const list = Array.from(new Set(models.map(String).filter(Boolean))).slice(0, MAX_MODELS);
  const text = String(prompt ?? '').trim().slice(0, MAX_PROMPT);
  if (list.length < 2) throw new Error('Choisissez deux modèles différents.');
  if (!text) throw new Error('Écrivez une question.');
  for (let index = 0; index < list.length && !signal.aborted; index++) {
    const model = list[index];
    emit({ type: 'start', id, index, model });
    try {
      // La mémoire est partagée : le modèle précédent est déchargé pour que la mesure soit juste.
      if (loadSettings().unloadOnSwitch) {
        const others = (await ollama.running().catch(() => [])).filter((r) => r.name !== model);
        await Promise.all(others.map((r) => ollama.unload(r.name)));
      }
      const t0 = Date.now();
      const stats: CompareStats = { totalMs: 0 };
      for await (const ch of ollama.chat({ model, messages: [{ role: 'system', content: SYSTEM }, { role: 'user', content: text }], signal })) {
        if (ch.content) {
          if (stats.firstTokenMs === undefined) stats.firstTokenMs = Date.now() - t0;
          emit({ type: 'token', id, index, content: ch.content });
        }
        if (ch.done && ch.evalCount && ch.evalDuration) {
          stats.evalCount = ch.evalCount;
          stats.tokensPerSec = +(ch.evalCount / (ch.evalDuration / 1e9)).toFixed(1);
        }
      }
      stats.totalMs = Date.now() - t0;
      emit({ type: 'done', id, index, stats });
    } catch (e: any) {
      emit({ type: 'error', id, index, error: signal.aborted ? 'Comparaison arrêtée.' : String(e?.message || e) });
    }
  }
  emit({ type: 'end', id });
}
