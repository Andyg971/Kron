// Section Design : génère des maquettes web (HTML/CSS) et des visuels (SVG) avec le moteur choisi,
// local ou en ligne. Le modèle reçoit une consigne stricte et une charte imposée : c'est ce qui
// permet à un petit modèle local de rendre quelque chose de présentable.
import fs from 'node:fs';
import path from 'node:path';
import * as providers from './providers';
import * as ollama from './ollama';
import type { DesignRequest, DesignStyle, MobilePlatform } from '../shared/types';
import { PHONES } from '../shared/phones';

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
  'Jamais d’URI « data: » ni de base64 : une image encodée est illisible et fait dérailler la génération. Le SVG s’écrit en clair, balise par balise.',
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

/** Codes propres à chaque système : sans ça, un modèle produit une page web dans un cadre étroit. */
const PLATFORM_RULES: Record<MobilePlatform, string[]> = {
  ios: [
    'Cible : iPhone, écran de 390 x 844 points.',
    'Police : -apple-system, "SF Pro Text", system-ui, sans-serif.',
    'Barre d\u2019état en haut, haute de 54px : l\u2019heure « 9:41 » à gauche, les icônes réseau/wifi/batterie dessinées en CSS ou en SVG à droite.',
    'Barre d\u2019onglets en bas, haute de 83px, fond translucide clair, 4 ou 5 onglets avec une icône dessinée et un libellé de 10px ; l\u2019onglet actif prend la couleur d\u2019accent.',
    'Au ras du bas, la barre d\u2019accueil : un trait arrondi de 134x5px, centré, gris foncé.',
    'Titre de l\u2019écran en gros et en gras sous la barre d\u2019état (style « Large Title » iOS, 32px).',
    'Angles des cartes arrondis à 12-16px, séparateurs fins, pas d\u2019ombres marquées.',
  ],
  android: [
    'Cible : téléphone Android, écran de 412 x 915 points.',
    'Police : Roboto, system-ui, sans-serif.',
    'Barre d\u2019état en haut, haute de 36px : l\u2019heure à gauche, les icônes réseau/wifi/batterie à droite, en petit.',
    'Barre de navigation basse (Material 3), haute de 72px : 3 à 5 destinations, icône dans une pastille arrondie colorée pour la destination active, libellé de 12px dessous.',
    'Au ras du bas, la barre de gestes : un trait arrondi de 108x4px, centré.',
    'Barre supérieure (top app bar) de 64px avec le titre à gauche, taille 22px.',
    'Si l\u2019écran s\u2019y prête, un bouton d\u2019action flottant arrondi (56px) posé au-dessus de la barre basse, à droite.',
    'Angles généreux (16 à 28px), élévations douces, pastilles (chips) arrondies.',
  ],
};

const mobileRules = (p: MobilePlatform) => [
  'Produis UN SEUL fichier HTML complet, autonome, commençant par <!DOCTYPE html>.',
  'Tout le CSS va dans une balise <style> dans le <head>. Aucun fichier externe, aucune police distante, aucune bibliothèque, aucun CDN.',
  'Aucune image externe : vignettes, photos et avatars sont des blocs en dégradé, des initiales ou du SVG écrit à la main.',
  'Jamais d’URI « data: » ni de base64 : une image encodée est illisible et fait dérailler la génération. Le SVG s’écrit en clair, balise par balise.',
  `Le <body> fait exactement ${PHONES[p].w}px sur ${PHONES[p].h}px, sans marge, sans défilement de la page : c\u2019est un écran d\u2019application, pas une page web.`,
  'Structure : barre d\u2019état, en-tête, zone de contenu qui défile seule (overflow-y:auto, flex:1), barre de navigation basse. Mets le tout dans un conteneur en flex colonne de la hauteur de l\u2019écran.',
  ...PLATFORM_RULES[p],
  'Icônes : écris chaque <svg> au trait (24px) directement dans le HTML, à sa place. Ne crée jamais une règle CSS par icône ni un background-image par bouton : c\u2019est le moyen le plus sûr de partir en boucle.',
  'Le CSS reste court : une centaine de lignes suffisent. Écris la feuille de style d\u2019abord, puis le corps de la page, et termine toujours par </style>, </body> et </html>.',
  'Remplis l\u2019écran de contenu réaliste en français : vrais libellés, chiffres plausibles, 4 à 8 éléments dans les listes. Jamais de « Lorem ipsum ».',
  'Tailles de texte adaptées au mobile : titres 20 à 32px, texte 15 à 17px, légendes 12 à 13px. Zones tactiles d\u2019au moins 44px de haut.',
  'Pas de JavaScript.',
].map((r) => '- ' + r).join('\n');

const SVG_RULES = [
  'Produis UN SEUL élément <svg> complet, autonome, avec un attribut viewBox.',
  'Aucune image externe, aucune police distante, jamais d’URI « data: » ni de base64 : convertis le texte en <text> avec une police générique (sans-serif, serif, monospace).',
  'Formes vectorielles uniquement : <path>, <rect>, <circle>, <polygon>, <linearGradient>.',
  'Pas de JavaScript, pas de <foreignObject>.',
  'Dimensions adaptées à l’usage demandé (logo carré, bannière large, affiche en portrait).',
  'Reste géométrique et net : un petit modèle réussit mieux des formes simples bien composées qu’un dessin détaillé raté.',
].map((r) => '- ' + r).join('\n');

export function buildPrompt(req: DesignRequest): { system: string; user: string } {
  const style = STYLES.find((s) => s.id === req.styleId) || STYLES[0];
  const mobile = req.kind === 'mobile';
  const platform: MobilePlatform = req.platform === 'android' ? 'android' : 'ios';
  const svg = req.kind === 'svg';
  const métier = mobile
    ? `Tu es designer d'applications mobiles. Tu produis une maquette d'écran ${PHONES[platform].label} finie, crédible, conforme aux usages du système.`
    : `Tu es un directeur artistique et intégrateur web. Tu produis du ${svg ? 'SVG' : 'HTML/CSS'} fini, propre et élégant.`;
  const system = [
    métier,
    '',
    'Règles absolues :',
    mobile ? mobileRules(platform) : svg ? SVG_RULES : WEB_RULES,
    '',
    styleBlock(style),
    '',
    `Réponds UNIQUEMENT par le code ${svg ? 'SVG' : 'HTML'}, sans explication avant ou après, sans bloc Markdown.`,
  ].join('\n');
  const user = [
    req.prompt.trim(),
    req.format ? `\nFormat attendu : ${req.format}.` : '',
    req.previous ? `\n\nVoici la version actuelle, à modifier en gardant ce qui marche :\n\n${req.previous}` : '',
  ].join('');
  return { system, user };
}

/** Isole le code de la réponse : les modèles ajoutent souvent un bloc Markdown ou une phrase. */
export function extractCode(raw: string, kind: DesignRequest['kind']): string {
  let t = raw.trim();
  const fence = /```(?:html|svg|xml)?\s*\n([\s\S]*?)```/i.exec(t);
  if (fence) t = fence[1].trim();
  if (kind !== 'svg') {
    const i = t.search(/<!DOCTYPE html|<html[\s>]/i);
    if (i > 0) t = t.slice(i);
    const end = t.toLowerCase().lastIndexOf('</html>');
    if (end > 0) t = t.slice(0, end + 7);
    // Une réponse coupée laisse des balises ouvertes : sans ça, tout ce qui suit un <style>
    // non refermé passe pour du CSS et l'aperçu est une page blanche.
    if ((t.match(/<style\b/gi) || []).length > (t.match(/<\/style>/gi) || []).length) t += '\n</style>';
    if (/<body[\s>]/i.test(t) && !/<\/body>/i.test(t)) t += '\n</body>';
    if (/<html[\s>]/i.test(t) && !/<\/html>/i.test(t)) t += '\n</html>';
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
  // Un petit modèle part parfois en boucle sur une image encodée en base64 : le bloc est illisible
  // et casse la mise en page. On le remplace par le même bloc gris que les images distantes.
  if (/<img\b[^>]*\bsrc\s*=\s*["']data:[^"']{600,}/i.test(out)) {
    out = out.replace(/<img\b([^>]*)>/gi, (tag, attrs) => {
      if (!/\bsrc\s*=\s*["']data:[^"']{600,}/i.test(attrs)) return tag;
      const alt = /\balt\s*=\s*["']([^"']*)["']/i.exec(attrs)?.[1] || 'Image';
      return `<div role="img" aria-label="${alt}" style="display:flex;align-items:center;justify-content:center;min-height:120px;width:100%;background:linear-gradient(135deg,#d4d4d8,#e4e4e7);color:#52525b;font:14px system-ui;border-radius:inherit">${alt}</div>`;
    });
    removed.push('images encodées en base64 (remplacées par un bloc)');
  }
  // Une feuille de style peut appeler le réseau sans balise : background-image: url(https://…).
  if (/url\(\s*["']?https?:/i.test(out)) {
    out = out.replace(/url\(\s*["']?https?:[^)]*\)/gi, 'none');
    removed.push('images de fond distantes');
  }
  return { code: out, removed };
}

/** Une page dont le corps est vide (modèle coupé en plein CSS) n'affiche qu'un cadre blanc. */
export function aDuContenu(html: string): boolean {
  const corps = /<body[^>]*>([\s\S]*)<\/body>/i.exec(html)?.[1] ?? html;
  const sansStyle = corps.replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, '');
  const texte = sansStyle.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
  const balises = (sansStyle.match(/<(div|section|header|footer|nav|main|ul|li|p|h[1-6]|button|a|span|img|svg)\b/gi) || []).length;
  return texte.length >= 20 || balises >= 4;
}

export interface GenerateResult { code: string; removed: string[]; raw: string; aborted?: boolean }

export interface GenerateEvents {
  onToken: (t: string) => void;
  /** Raisonnement d'un modèle comme qwen3 : affiché à part, jamais mélangé au code. */
  onThinking?: (t: string) => void;
}

/** Génère et renvoie le code au fil de l'eau (événements) puis le résultat nettoyé. */
/** Au-delà, la création ne converge plus : aucune page honnête ne dépasse cette taille. */
const MAX_CHARS = 90000;

/**
 * Détecte qu'un modèle tourne en rond. Un passage de 240 caractères qui réapparaît deux fois
 * plus loin dans la réponse n'arrive pas dans du code écrit normalement : c'est une boucle.
 */
export function boucle(raw: string): boolean {
  if (raw.length < 8000) return false;
  const queue = raw.slice(-240);
  if (!queue.trim()) return false;
  let depuis = 0, vus = 0;
  const avant = raw.slice(0, -240);
  for (;;) {
    const i = avant.indexOf(queue, depuis);
    if (i < 0) break;
    vus++; depuis = i + 1;
    if (vus >= 2) return true;
  }
  return false;
}

export async function generate(req: DesignRequest, signal: AbortSignal, ev: GenerateEvents | ((t: string) => void)): Promise<GenerateResult> {
  const onToken = typeof ev === 'function' ? ev : ev.onToken;
  const onThinking = typeof ev === 'function' ? undefined : ev.onThinking;
  const { system, user } = buildPrompt(req);
  let raw = '';
  let emballé = false;
  let arrêté = false;
  let vérifié = 0;
  // Un modèle qui raisonne (qwen3…) enverrait toute sa réflexion dans un champ séparé : ici on veut
  // du HTML, pas une réflexion. On coupe le raisonnement, mais seulement si le modèle le gère :
  // passer "think" à un modèle qui l'ignore fait échouer l'appel.
  let think: boolean | undefined;
  if (!req.providerId || req.providerId === 'ollama') {
    const caps = await ollama.capabilities(req.model).catch(() => [] as string[]);
    if (caps.includes('thinking')) think = false;
  }
  try {
  for await (const chunk of providers.chat({
    think,
    providerId: req.providerId,
    model: req.model,
    messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
    signal,
    temperature: 0.7,
    maxTokens: 16000,
  })) {
    if (chunk.thinking) onThinking?.(chunk.thinking);
    if (chunk.content) { raw += chunk.content; onToken(chunk.content); }
    // Un modèle qui boucle (base64, ou la même règle CSS répétée) produirait pendant vingt minutes
    // sans rien d'utilisable : on garde ce qui est déjà écrit plutôt que de laisser tourner.
    if (raw.length > MAX_CHARS) { emballé = true; break; }
    if (raw.length - vérifié > 1500) { vérifié = raw.length; if (boucle(raw)) { emballé = true; break; } }
    if (chunk.done) break;
  }
  } catch (e: any) {
    // « Arrêter » n'est pas une panne : on remonte ce qui est déjà écrit plutôt qu'une erreur technique.
    if (signal.aborted || /abort/i.test(String(e?.name || e?.message || ''))) arrêté = true;
    else throw e;
  }
  if (arrêté && !raw.trim()) return { code: '', removed: [], raw: '', aborted: true };
  if (!raw.trim()) throw new Error('Le modèle n’a rien renvoyé. S’il s’agit d’un modèle qui raisonne, relancez : KronAi coupe désormais le raisonnement pour le Design.');
  const code = extractCode(raw, req.kind);
  if (req.kind !== 'svg' && !aDuContenu(code)) {
    throw new Error(
      arrêté
        ? 'Arrêté avant que l’écran ne soit écrit : rien à afficher.'
        : emballé
          ? 'Le modèle s’est répété sans jamais écrire l’écran : rien à afficher. Relancez, ou prenez un modèle plus gros (ou un connecteur en ligne, dans la section Connecteurs IA).'
          : 'Le modèle n’a pas produit de contenu visible. Relancez, ou prenez un modèle plus gros.',
    );
  }
  const clean = sanitize(code);
  const removed = [...clean.removed];
  if (emballé) removed.push('création interrompue : le modèle ne s’arrêtait plus');
  if (arrêté) removed.push('arrêté par vous : la maquette est incomplète');
  return { code: clean.code, removed, raw, aborted: arrêté };
}

/** Enregistre la création. Le dossier est choisi par l'utilisateur, pas par le modèle. */
export function write(file: string, code: string): string {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, code, 'utf8');
  return file;
}
