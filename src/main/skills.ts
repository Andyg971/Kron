// Skills : consignes courtes qu'on active dans une conversation avec « /nom » (ex. /caveman full).
// Un skill ajoute un bloc au prompt système ; rien d'autre n'est modifié. Les skills personnalisés sont
// de simples dossiers « <nom>/SKILL.md » dans le dossier de données de KronAi (jamais dans ~/.claude).
import fs from 'node:fs';
import path from 'node:path';
import { dataDir } from './store';
import type { ActiveSkill, SkillInfo } from '../shared/types';

const MAX_CUSTOM_CHARS = 4000; // un prompt trop long ralentit le premier token sur CPU

/** Style « caveman » : réponses télégraphiques, donc moins de tokens à générer. Texte propre à KronAi.
 *  Formulations choisies d'après une mesure sur qwen2.5-coder:7b (scripts/bench-caveman.mjs) :
 *  — sans la règle de langue, le modèle glissait vers l'anglais ;
 *  — « réponse, puis raison, puis étape suivante » le poussait à écrire des sections « Pourquoi / Suivant »,
 *    donc des réponses PLUS longues : règle retirée au profit de « la raison seulement si elle n'est pas évidente ». */
const CAVEMAN_COMMON = [
  'Answer in the user\'s language.',
  'Never drop a negation, a number, a unit, a file name or an identifier: shortening must not change the meaning.',
  'Code, commands, paths, URLs and error messages: EXACT, never shortened.',
  'No decoration and no caveman imitation: plain, terse, professional writing.',
].join('\n');

const CAVEMAN_SAFETY = 'Never compress these, write them as full sentences: security warnings, destructive or irreversible actions, confirmations, the order of steps, and any question you ask the user.';

const CAVEMAN_FULL = [
  'STYLE (caveman full): shortest useful answer. Short fragments, not full sentences.',
  'No greeting, no filler, no hedging, no transition, no restating of the question, no closing offer (in French too: no « Bien sûr », « Voici », « N\'hésitez pas »).',
  'Give the answer. Add the reason only if it is not obvious, in one line. No section headings.',
].join('\n');

const CAVEMAN: Record<string, string> = {
  lite: [
    'STYLE (caveman lite): be concise.',
    'No greeting, no filler, no apology, no restating of the question, no closing offer. Short complete sentences, explanation only where it helps.',
  ].join('\n'),
  full: CAVEMAN_FULL,
  ultra: CAVEMAN_FULL + '\nSTYLE (caveman ultra): stricter. Outside code blocks, 3 short lines maximum in the whole answer. No example unless asked.',
};

export const BUILTIN_SKILLS: SkillInfo[] = [
  {
    id: 'caveman',
    name: 'caveman',
    icon: '🪨',
    description: 'Réponses télégraphiques : moins de tokens à générer, donc plus rapide sur CPU. Le code et les commandes restent exacts.',
    builtin: true,
    args: ['lite', 'full', 'ultra', 'off'],
    defaultArg: 'full',
  },
];

// ---------- Skills personnalisés (SKILL.md) ----------
const SLUG = /^[a-z0-9][a-z0-9-]{0,39}$/;
export const isValidSkillName = (n: string) => SLUG.test(n) && !BUILTIN_SKILLS.some((b) => b.id === n);

const skillsDir = () => dataDir('skills');

/** Lit l'en-tête « --- name: … description: … --- » d'un SKILL.md ; tolère l'absence d'en-tête. */
export function parseSkillMd(raw: string): { name?: string; description?: string; body: string } {
  const m = raw.replace(/^﻿/, '').match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (!m) return { body: raw.trim() };
  const meta: Record<string, string> = {};
  for (const line of m[1].split(/\r?\n/)) {
    const k = line.match(/^([A-Za-z_-]+)\s*:\s*(.*)$/);
    if (k) meta[k[1].toLowerCase()] = k[2].trim().replace(/^["']|["']$/g, '');
  }
  return { name: meta.name, description: meta.description, body: m[2].trim() };
}

function readCustom(): { info: SkillInfo; body: string }[] {
  const dir = skillsDir();
  let names: string[] = [];
  try { names = fs.readdirSync(dir); } catch { return []; }
  const out: { info: SkillInfo; body: string }[] = [];
  for (const n of names) {
    if (!isValidSkillName(n)) continue;
    try {
      const raw = fs.readFileSync(path.join(dir, n, 'SKILL.md'), 'utf8');
      const p = parseSkillMd(raw);
      if (!p.body) continue;
      out.push({ info: { id: n, name: n, icon: '🧩', description: p.description || 'Skill personnalisé', builtin: false }, body: p.body.slice(0, MAX_CUSTOM_CHARS) });
    } catch { /* dossier sans SKILL.md : ignoré */ }
  }
  return out.sort((a, b) => a.info.id.localeCompare(b.info.id));
}

export function listSkills(): SkillInfo[] {
  return [...BUILTIN_SKILLS, ...readCustom().map((c) => c.info)];
}

export function saveCustomSkill(name: string, description: string, body: string): { ok: boolean; error?: string } {
  name = String(name || '').trim().toLowerCase();
  if (!isValidSkillName(name)) return { ok: false, error: 'Nom invalide : lettres minuscules, chiffres et tirets (40 max), et pas le nom d’un skill intégré.' };
  body = String(body || '').trim();
  if (!body) return { ok: false, error: 'Les instructions sont vides.' };
  if (body.length > MAX_CUSTOM_CHARS) return { ok: false, error: `Instructions trop longues (${MAX_CUSTOM_CHARS} caractères max) : un prompt long ralentit le modèle.` };
  const desc = String(description || '').replace(/[\r\n]+/g, ' ').trim().slice(0, 160);
  const dir = path.join(skillsDir(), name);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'SKILL.md'), `---\nname: ${name}\ndescription: ${desc}\n---\n\n${body}\n`);
  return { ok: true };
}

export function deleteCustomSkill(name: string): boolean {
  if (!isValidSkillName(name)) return false;
  const dir = path.join(skillsDir(), name);
  if (!fs.existsSync(path.join(dir, 'SKILL.md'))) return false;
  fs.rmSync(dir, { recursive: true, force: true });
  return true;
}

export const skillsFolder = () => { const d = skillsDir(); fs.mkdirSync(d, { recursive: true }); return d; };

/** Bloc de prompt des skills actifs (vide si aucun). Les identifiants inconnus sont ignorés. */
export function skillPrompt(active: ActiveSkill[] | undefined): string {
  if (!active?.length) return '';
  const custom = readCustom();
  const parts: string[] = [];
  for (const a of active) {
    if (a.id === 'caveman') {
      const level = a.arg && CAVEMAN[a.arg] ? a.arg : 'full';
      parts.push(CAVEMAN[level], CAVEMAN_COMMON, CAVEMAN_SAFETY);
      continue;
    }
    const c = custom.find((x) => x.info.id === a.id);
    if (c) parts.push(`SKILL « ${c.info.id} »:\n${c.body}`);
  }
  return parts.join('\n');
}

/** Nettoie la liste reçue de l'interface : identifiants connus, arguments valides, sans doublon. */
export function sanitizeActive(list: unknown): ActiveSkill[] {
  if (!Array.isArray(list)) return [];
  const known = listSkills();
  const out: ActiveSkill[] = [];
  for (const a of list) {
    const id = String(a?.id ?? '');
    const info = known.find((k) => k.id === id);
    if (!info || out.some((o) => o.id === id)) continue;
    let arg: string | undefined;
    if (info.args) arg = info.args.includes(a?.arg) && a.arg !== 'off' ? a.arg : info.defaultArg;
    out.push(arg ? { id, arg } : { id });
  }
  return out;
}
