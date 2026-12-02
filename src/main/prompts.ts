// Modèles de demandes réutilisables (« Revue de {fichier} »), enregistrés dans le dossier de données de Kron.
import fs from 'node:fs';
import { dataDir, uid } from './store';
import type { PromptTemplate } from '../shared/types';

const MAX_TEMPLATES = 200;
const MAX_TITLE = 80;
const MAX_TEXT = 8000;

const DEFAULTS: PromptTemplate[] = [
  { id: 'p_review', title: 'Revue de code', text: 'Fais la revue du fichier {fichier} : bugs, cas limites oubliés, lisibilité. Classe les remarques de la plus grave à la moins grave.' },
  { id: 'p_tests', title: 'Écrire des tests', text: 'Écris des tests pour {fichier} avec {framework}. Couvre les cas normaux, les cas limites et les erreurs.' },
  { id: 'p_translate', title: 'Traduire', text: 'Traduis ce texte en {langue}, en gardant le ton et la mise en forme :\n\n{texte}' },
  { id: 'p_mail', title: 'Rédiger un e-mail', text: 'Rédige un e-mail {ton} à {destinataire} pour {objet}. Court, clair, avec un objet.' },
  { id: 'p_explain', title: 'Expliquer une erreur', text: 'Explique cette erreur et donne la correction la plus probable :\n\n{erreur}' },
];

const file = () => dataDir('prompts.json');

export function listPrompts(): PromptTemplate[] {
  try {
    if (!fs.existsSync(file())) return DEFAULTS.map((p) => ({ ...p }));
    const list = JSON.parse(fs.readFileSync(file(), 'utf8'));
    return Array.isArray(list) ? list.filter((p) => p && typeof p.id === 'string' && typeof p.text === 'string') : [];
  } catch {
    return DEFAULTS.map((p) => ({ ...p }));
  }
}

function write(list: PromptTemplate[]) {
  fs.mkdirSync(dataDir(), { recursive: true });
  fs.writeFileSync(file(), JSON.stringify(list, null, 2));
}

/** Crée (sans id) ou remplace (avec id) un modèle. */
export function savePrompt(p: Partial<PromptTemplate>): PromptTemplate[] {
  const title = String(p.title ?? '').trim().slice(0, MAX_TITLE);
  const text = String(p.text ?? '').trim().slice(0, MAX_TEXT);
  if (!title) throw new Error('Donnez un nom au modèle.');
  if (!text) throw new Error('Le modèle est vide.');
  const list = listPrompts();
  const i = p.id ? list.findIndex((x) => x.id === p.id) : -1;
  if (i >= 0) list[i] = { id: list[i].id, title, text };
  else {
    if (list.length >= MAX_TEMPLATES) throw new Error(`${MAX_TEMPLATES} modèles au maximum.`);
    list.push({ id: uid('p_'), title, text });
  }
  write(list);
  return list;
}

export function deletePrompt(id: string): PromptTemplate[] {
  const list = listPrompts().filter((p) => p.id !== id);
  write(list);
  return list;
}
