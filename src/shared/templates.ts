// Modèles de demandes : un texte avec des variables {nom} à remplir avant l'envoi.

const VAR_RE = /\{([\p{L}\p{N}_][\p{L}\p{N}_ -]{0,29})\}/gu;

/** Variables d'un modèle, dans l'ordre d'apparition, sans doublon. */
export function templateVars(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(VAR_RE)) {
    const v = m[1].trim();
    if (v && !out.includes(v)) out.push(v);
  }
  return out;
}

/** Remplace chaque {variable} par sa valeur ; une variable sans valeur reste telle quelle. */
export function fillTemplate(text: string, values: Record<string, string>): string {
  return text.replace(VAR_RE, (all, name: string) => {
    const v = values[name.trim()];
    return v === undefined || v === '' ? all : v;
  });
}
