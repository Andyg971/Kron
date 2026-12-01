// Analyse des commandes « /skill » tapées dans la zone de saisie (fonctions pures, testées sans interface).
import type { ActiveSkill, SkillInfo } from '../shared/types';

export interface SlashResult {
  skills: ActiveSkill[];     // liste des skills actifs après la commande
  rest: string;              // message à envoyer après la commande (peut être vide)
  message: string;           // confirmation à afficher
}

/** Renvoie null si le texte n'est pas une commande de skill connue (ex. « /etc/hosts » reste un message normal). */
export function parseSlash(text: string, list: SkillInfo[], current: ActiveSkill[]): SlashResult | null {
  const m = text.trim().match(/^\/([a-z0-9][a-z0-9-]*)(?:\s+([\s\S]*))?$/i);
  if (!m) return null;
  const info = list.find((s) => s.id === m[1].toLowerCase());
  if (!info) return null;
  let rest = (m[2] || '').trim();
  let arg: string | undefined;
  if (info.args) {
    const first = rest.split(/\s+/)[0]?.toLowerCase();
    if (first && info.args.includes(first)) { arg = first; rest = rest.slice(first.length).trim(); }
  }
  const active = current.find((a) => a.id === info.id);
  const label = `${info.icon ? info.icon + ' ' : ''}${info.name}`;
  if (arg === 'off' || (!arg && !rest && active)) {
    return { skills: current.filter((a) => a.id !== info.id), rest, message: `${label} désactivé` };
  }
  const level = arg ?? (active?.arg && info.args?.includes(active.arg) ? active.arg : info.defaultArg);
  const entry: ActiveSkill = level ? { id: info.id, arg: level } : { id: info.id };
  return {
    skills: [...current.filter((a) => a.id !== info.id), entry],
    rest,
    message: `${label} activé${level ? ' · ' + level : ''}`,
  };
}

/** Prochain niveau d'un skill à niveaux (lite → full → ultra → lite), pour le clic sur la pastille. */
export function nextLevel(info: SkillInfo | undefined, arg?: string): string | undefined {
  const levels = info?.args?.filter((a) => a !== 'off');
  if (!levels?.length) return undefined;
  const i = levels.indexOf(arg || info!.defaultArg || levels[0]);
  return levels[(i + 1) % levels.length];
}

/** Propositions d'autocomplétion pour « /ca… » (vide dès que la commande est complète ou suivie d'un espace). */
export function slashSuggestions(text: string, list: SkillInfo[]): SkillInfo[] {
  const m = text.match(/^\/([a-z0-9-]*)$/i);
  if (!m) return [];
  const q = m[1].toLowerCase();
  if (list.some((s) => s.id === q)) return [];
  return list.filter((s) => s.id.startsWith(q));
}
