import type { ModelRole, OllamaModel, Settings } from '../shared/types';

/** Un modèle d'embedding (ex. nomic-embed-text) ne sait pas discuter : il n'a pas sa place dans le choix du modèle du chat. */
export function isChatModel(m: { capabilities?: string[] }) {
  return !(m.capabilities?.includes('embedding') && !m.capabilities.includes('completion'));
}

/** Modèles de secours par rôle, si le modèle configuré n'est pas installé. */
const FALLBACK: Record<ModelRole, RegExp[]> = {
  fast: [/^qwen2\.5:3b/, /:(1\.5|1|3)b$/, /^qwen2\.5-coder:7b/],
  chat: [/^qwen2\.5-coder:7b/, /coder/, /^qwen3/],
  code: [/^qwen2\.5-coder:7b/, /coder/, /^qwen3/],
  reason: [/^qwen3/, /^qwen2\.5-coder:7b/],
  reverse: [/^deepseek-coder/, /coder/],
};

/** Choisit le modèle installé le plus adapté à un mode. Ne suppose jamais qu'un modèle est installé. */
export function pickModel(role: ModelRole, settings: Settings | null, models: OllamaModel[], current: string): string {
  if (!models.length) return current;
  const wanted = settings?.modeModels?.[role];
  if (wanted && models.some((m) => m.name === wanted)) return wanted;
  for (const re of FALLBACK[role]) {
    const m = models.find((x) => re.test(x.name) && (role === 'chat' || role === 'code' ? x.capabilities?.includes('tools') ?? true : true));
    if (m) return m.name;
  }
  const chat = models.filter(isChatModel);
  return chat.some((m) => m.name === current) || !chat.length ? current : chat[0].name;
}

export const ROLE_LABEL: Record<ModelRole, string> = {
  fast: '⚡ Rapide',
  chat: '🛠 Agent',
  code: '⌨️ Programmation',
  reason: '🧠 Raisonnement',
  reverse: '🔬 Reverse Engineering',
};
