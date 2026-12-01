// Section Design : génère des maquettes web (HTML/CSS) et des visuels (SVG) avec le moteur choisi,
// local ou en ligne. Le modèle reçoit une consigne stricte et une charte imposée : c'est ce qui
// permet à un petit modèle local de rendre quelque chose de présentable.
import fs from 'node:fs';
import path from 'node:path';
import * as providers from './providers';
import type { DesignRequest, DesignStyle } from '../shared/types';

/** Chartes toutes faites : couleurs, polices et arrondis cohérents, imposés au modèle. */
export const STYLES: DesignStyle[] = [
  { id: 'sobre', label: 'Sobre et pro', colors: { bg: '#f8fafc', surface: '#ffffff', text: '#0f172a', muted: '#64748b', accent: '#2563eb', onAccent: '#ffffff' }, font: 'Inter, system-ui, sans-serif', radius: '10px', note: 'Clair, beaucoup de blanc, bleu discret. Convient aux sites vitrines et aux outils métier.' },
  { id: 'sombre', label: 'Sombre technique', colors: { bg: '#0b0e14', surface: '#151a23', text: '#e6edf3', muted: '#8b949e', accent: '#22d3ee', onAccent: '#04121a' }, font: 'Inter, system-ui, sans-serif', radius: '12px', note: 'Fond sombre, accent cyan. Convient aux outils de développement.' },
  { id: 'chaleureux', label: 'Chaleureux', colors: { bg: '#fffbf5', surface: '#ffffff', text: '#1c1917', muted: '#a8a29e', accent: '#ea580c', onAccent: '#ffffff' }, font: 'Georgia, serif', radius: '16px', note: 'Tons terre et orange, titres en serif. Convient aux marques artisanales.' },
  { id: 'contraste', label: 'Contrasté', colors: { bg: '#ffffff', surface: '#f5f5f5', text: '#000000', muted: '#737373', accent: '#ff3d00', onAccent: '#ffffff' }, font: '"Archivo", Helvetica, sans-serif', radius: '0px', note: 'Noir et blanc, rouge signal, angles droits. Convient aux affiches et aux portfolios.' },
  { id: 'pastel', label: 'Doux', colors: { bg: '#fdfdff', surface: '#ffffff', text: '#3f3d56', muted: '#9e9cb5', accent: '#6c63ff', onAccent: '#ffffff' }, font: '"Nunito", system-ui, sans-serif', radius: '20px', note: 'Violet et rose pâle, angles très arrondis. Convient aux applications grand public.' },
];

/** Les rôles sont nommés un par un : un modèle à qui on donne une liste de couleurs invente l'affectation. */
const styleBlock = (s: DesignStyle) => {
  const c = s.colors;
  return [
    "Palette imposée. N'utilise aucune autre couleur, et respecte exactement ces rôles :",
    `- fond de la page : ${c.bg}`,
    `- cartes, encadrés et barres : ${c.surface}`,
    `- texte principal et titres : ${c.text}`,
    `- texte secondaire, légendes : ${c.muted}`,
    `- couleur d'accent (boutons, liens, éléments mis en avant) : ${c.accent}`,
    `- texte posé sur la couleur d'accent : ${c.onAccent}`,
    `Déclare-les en variables CSS dans :root. Le fond du <body> doit être ${c.bg} et la couleur du texte ${c.text}.`,
    `Police : ${s.font}. Rayon des angles : ${s.radius}.`,
  ].join('\n');
};

const WEB_RULES = [
  'Produis UN SEUL fichier HTML complet, autonome, commençant par <!DOCTYPE html>.',
  'Tout le CSS va dans une balise <style> dans le <head>. Aucun fichier externe, aucune police distante, aucune bibliothèque, aucun CDN.',
  'Aucune image externe : pour les visuels, utilise des blocs colorés, des dégradés ou du SVG écrit à la main.',
  // Sans ces deux règles, un modèle local produit une colonne de texte géant qui déborde du cadre.
  'Compose la page pour une fenêtre de 1280px de large. Centre le contenu dans un conteneur de 1100px maximum, avec margin-inline:auto et 24px de marge latérale : rien ne doit toucher les bords.',
  'Échelle typographique : <h1> de 36 à 52px, <h2> de 24 à 32px, texte courant 16 à 17px, interligne 1.5. Jamais plus de 56px, jamais de texte qui dépasse la largeur de son conteneur.',
  'Reste responsive : au-dessous de 760px les colonnes passent les unes sous les autres (media query).',
  'Sauf si la demande porte sur un composant isolé, construis une page entière : en-tête avec nom et navigation, sections demandées, pied de page.',
  'Remplis l’espace : aucune grande zone vide. Si une illustration est prévue, dessine-la en CSS (dégradé, formes) ou en SVG.',
  'Texte en français, réaliste et concret ; jamais de « Lorem ipsum », jamais de « texte ici ». Chiffres plausibles, boutons libellés.',
  'Soigne la hiérarchie : un seul <h1>, des espacements réguliers (multiples de 8px), des contrastes suffisants.',
  'Pas de JavaScript, sauf si la demande en exige vraiment.',
].map((r) => '- ' + r).join('\n');

const SVG_RULES = [
  'Produis UN SEUL élément <svg> complet, autonome, avec un attribut viewBox.',
  'Aucune image externe, aucune police distante : convertis le texte en <text> avec une police générique (sans-serif, serif, monospace).',
  'Formes vectorielles uniquement : <path>, <rect>, <circle>, <polygon>, <linearGradient>.',
  'Pas de JavaScript, pas de <foreignObject>.',
  'Dimensions adaptées à l’usage demandé (logo carré, bannière large, affiche en portrait).',
  'Reste géométrique et net : un petit modèle réussit mieux des formes simples bien composées qu’un dessin détaillé raté.',
].map((r) => '- ' + r).join('\n');

export function buildPrompt(req: DesignRequest): { system: string; user: string } {
  const style = STYLES.find((s) => s.id === req.styleId) || STYLES[0];
  const web = req.kind === 'web';
  const system = [
    `Tu es un directeur artistique et intégrateur web. Tu produis du ${web ? 'HTML/CSS' : 'SVG'} fini, propre et élégant.`,
    '',
    'Règles absolues :',
    web ? WEB_RULES : SVG_RULES,
    '',
    styleBlock(style),
    '',
    `Réponds UNIQUEMENT par le code ${web ? 'HTML' : 'SVG'}, sans explication avant ou après, sans bloc Markdown.`,
  ].join('\n');
  const user = [
    req.prompt.trim(),
    req.format ? `\nFormat attendu : ${req.format}.` : '',
    req.previous ? `\n\nVoici la version actuelle, à modifier en gardant ce qui marche :\n\n${req.previous}` : '',
  ].join('');
  return { system, user };
}

/** Isole le code de la réponse : les modèles ajoutent souvent un bloc Markdown ou une phrase. */
export function extractCode(raw: string, kind: 'web' | 'svg'): string {
  let t = raw.trim();
  const fence = /```(?:html|svg|xml)?\s*\n([\s\S]*?)```/i.exec(t);
  if (fence) t = fence[1].trim();
  if (kind === 'web') {
    const i = t.search(/<!DOCTYPE html|<html[\s>]/i);
    if (i > 0) t = t.slice(i);
    const end = t.toLowerCase().lastIndexOf('</html>');
    if (end > 0) t = t.slice(0, end + 7);
    // Un modèle qui ne renvoie qu'un fragment : on l'enveloppe plutôt que d'afficher une page vide.
    if (!/<html[\s>]/i.test(t) && /<\w+[\s>]/.test(t)) {
      t = `<!DOCTYPE html>\n<html lang="fr">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width,initial-scale=1">\n<title>Maquette</title>\n</head>\n<body>\n${t}\n</body>\n</html>`;
    }
    return t.trim();
  }
  const s = t.search(/<svg[\s>]/i);
  const e = t.toLowerCase().lastIndexOf('</svg>');
  return s >= 0 && e > s ? t.slice(s, e + 6).trim() : t;
}

/** Retire ce qui pourrait sortir de l'aperçu : aucun aperçu ne doit appeler le réseau. */
export function sanitize(code: string): { code: string; removed: string[] } {
  const removed: string[] = [];
  let out = code;
  const strip = (rx: RegExp, label: string) => {
    if (rx.test(out)) { out = out.replace(rx, ''); removed.push(label); }
  };
  strip(/<script\b[^>]*\bsrc\s*=[^>]*>[\s\S]*?<\/script>/gi, 'scripts distants');
  strip(/<link\b[^>]*\bhref\s*=\s*["']?https?:[^>]*>/gi, 'feuilles de style distantes');
  strip(/@import\s+url\(["']?https?:[^)]*\)\s*;?/gi, 'polices ou styles importés');
  strip(/<iframe\b[\s\S]*?<\/iframe>/gi, 'cadres imbriqués');
  // Les images distantes sont remplacées par un bloc gris : vider l'attribut src
  // laisserait l'icône d'image cassée du navigateur au milieu de la maquette.
  if (/<img\b[^>]*\bsrc\s*=\s*["']https?:/i.test(out)) {
    out = out.replace(/<img\b([^>]*)>/gi, (tag, attrs) => {
      if (!/\bsrc\s*=\s*["']https?:/i.test(attrs)) return tag;
      const alt = /\balt\s*=\s*["']([^"']*)["']/i.exec(attrs)?.[1] || 'Image';
      const style = /\bstyle\s*=\s*["']([^"']*)["']/i.exec(attrs)?.[1] || '';
      return `<div role="img" aria-label="${alt}" style="${style};display:flex;align-items:center;justify-content:center;min-height:160px;width:100%;background:linear-gradient(135deg,#d4d4d8,#e4e4e7);color:#52525b;font:14px system-ui;border-radius:inherit">${alt}</div>`;
    });
    removed.push('images distantes (remplacées par un bloc)');
  }
  // Une feuille de style peut appeler le réseau sans balise : background-image: url(https://…).
  if (/url\(\s*["']?https?:/i.test(out)) {
    out = out.replace(/url\(\s*["']?https?:[^)]*\)/gi, 'none');
    removed.push('images de fond distantes');
  }
  return { code: out, removed };
}

export interface GenerateResult { code: string; removed: string[]; raw: string }

/** Génère et renvoie le code au fil de l'eau (événements) puis le résultat nettoyé. */
export async function generate(req: DesignRequest, signal: AbortSignal, onToken: (t: string) => void): Promise<GenerateResult> {
  const { system, user } = buildPrompt(req);
  let raw = '';
  for await (const chunk of providers.chat({
    providerId: req.providerId,
    model: req.model,
    messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
    signal,
    temperature: 0.7,
    maxTokens: 16000,
  })) {
    if (chunk.content) { raw += chunk.content; onToken(chunk.content); }
    if (chunk.done) break;
  }
  if (!raw.trim()) throw new Error('Le modèle n’a rien renvoyé.');
  const code = extractCode(raw, req.kind);
  const clean = sanitize(code);
  return { code: clean.code, removed: clean.removed, raw };
}

/** Enregistre la création. Le dossier est choisi par l'utilisateur, pas par le modèle. */
export function write(file: string, code: string): string {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, code, 'utf8');
  return file;
}
