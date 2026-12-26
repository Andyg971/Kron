// Couche de sécurité Kron : appliquée AVANT toute transmission d'un appel d'outil au serveur MCP.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { RiskLevel, Settings } from '../shared/types';

/** Outils jamais exposés ni exécutables : ils modifieraient la config de Desktop Commander ou contacteraient Internet. */
export const NEVER_ALLOWED = new Set(['set_config_value', 'give_feedback_to_desktop_commander']);

/** Arguments contenant des chemins, par outil (noms réels de Desktop Commander + outils natifs Kron). */
export const PATH_ARGS: Record<string, string[]> = {
  read_file: ['path'],
  read_multiple_files: ['paths'],
  write_file: ['path'],
  write_pdf: ['path', 'outputPath'],
  create_directory: ['path'],
  list_directory: ['path'],
  move_file: ['source', 'destination'],
  start_search: ['path'],
  get_file_info: ['path'],
  edit_block: ['file_path'],
  delete_path: ['path'],
  ghidra_analyze: ['path'],
  ghidra_functions: ['path'],
  ghidra_decompile: ['path'],
  ghidra_strings: ['path'],
  search_project: ['path'],
};

const READ_ONLY_TOOLS = new Set([
  'read_file', 'read_multiple_files', 'list_directory', 'start_search', 'get_more_search_results', 'stop_search',
  'list_searches', 'get_file_info', 'read_process_output', 'list_sessions', 'list_processes', 'get_config',
  'get_usage_stats', 'get_recent_tool_calls',
  // Outils Ghidra de Kron : ils lisent le binaire et écrivent seulement dans le dossier temporaire de Kron.
  'ghidra_analyze', 'ghidra_functions', 'ghidra_decompile', 'ghidra_strings',
  // Recherche par le sens : lit le projet et écrit seulement l'index dans le dossier de données de Kron.
  'search_project',
]);

const WRITE_TOOLS = new Set(['write_file', 'write_pdf', 'edit_block', 'create_directory']);

export function expandPath(p: string): string {
  if (!p) return p;
  let s = String(p).trim().replace(/^["']|["']$/g, '');
  if (s === '~' || s.startsWith('~/') || s.startsWith('~\\')) s = path.join(os.homedir(), s.slice(1));
  return path.resolve(os.homedir(), s);
}

/** Résout les liens symboliques (sur le chemin existant le plus proche) pour éviter les contournements. */
function realish(p: string): string {
  let cur = p;
  const rest: string[] = [];
  while (cur && !fs.existsSync(cur)) {
    const parent = path.dirname(cur);
    if (parent === cur) break;
    rest.unshift(path.basename(cur));
    cur = parent;
  }
  try {
    cur = fs.realpathSync.native(cur);
  } catch { /* garde tel quel */ }
  return path.join(cur, ...rest);
}

const norm = (p: string) => (process.platform === 'win32' ? p.toLowerCase() : p);

export function isInsideAllowed(p: string, allowed: string[]): boolean {
  const target = norm(realish(expandPath(p)));
  return allowed.some((a) => {
    const root = norm(realish(expandPath(a)));
    const rel = path.relative(root, target);
    return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
  });
}

export function extractPaths(tool: string, args: any): string[] {
  const keys = PATH_ARGS[tool] || [];
  const out: string[] = [];
  for (const k of keys) {
    const v = args?.[k];
    if (Array.isArray(v)) out.push(...v.map(String));
    else if (typeof v === 'string' && v) out.push(v);
  }
  return out;
}

const CHAINING = /[;&|`<>]|\$\(|\r|\n/;

const DESTRUCTIVE_CMD = [
  /\b(remove-item|rm|rmdir|rd|del|erase|ri)\b/i,
  /\bclear-content\b/i,
  /\bformat(-volume)?\b/i,
  /\bgit\s+(reset\s+--hard|clean\s+-[a-z]*f|push\s+.*--force|checkout\s+--\s)/i,
  /\bnpm\s+(uninstall|un|rm|remove)\b/i,
  /\bpip\s+uninstall\b/i,
  /\bstop-(process|computer)\b|\btaskkill\b|\bshutdown\b|\brestart-computer\b/i,
  /\bmove-item\b|\bmove\b|\bmv\b/i,
  /\bset-content\b|\bout-file\b/i,
  // macOS / Linux
  /\bdiskutil\b|\bhdiutil\s+(erase|create)\b/i,
  /\bdefaults\s+(write|delete)\b/i,
  /\bchflags\b|\bxattr\s+-d/i,
  /\btruncate\b|\b(dd)\s+.*of=/i,
  /\bkillall\b|\bpkill\b/i,
  /\bbrew\s+(uninstall|remove|rm)\b/i,
];

const ADMIN_CMD = [
  /-verb\s+runas/i, /\brunas\b/i, /\bsudo\b/i, /\bgsudo\b/i,
  /\breg(\.exe)?\s+(add|delete|import)\b/i, /\b(set|new|remove)-itemproperty\b.*hklm/i, /hklm:/i,
  /\bset-executionpolicy\b/i, /\bbcdedit\b/i, /\bdiskpart\b/i, /\bnetsh\b/i, /\bsc(\.exe)?\s+(create|delete|config|stop)\b/i,
  /\b(enable|disable)-windowsoptionalfeature\b/i, /\bset-mppreference\b/i, /\bnew-netfirewallrule\b/i,
  /\bicacls\b/i, /\btakeown\b/i, /\bwmic\b/i,
  // macOS / Linux
  /\bcsrutil\b/i, /\bspctl\b/i, /\bnvram\b/i, /\bdscl\b/i, /\bdseditgroup\b/i,
  /\blaunchctl\s+(load|unload|bootout|enable|disable|remove)\b/i,
  /\bsystemsetup\b/i, /\bchown\b/i, /\bchmod\s+[0-7]*[^0-7]*\b(\/|\$)/i,
  /\bsystemctl\b/i, /\bvisudo\b/i, /\bmount\b|\bumount\b/i,
];

const IRREVERSIBLE_CMD = [
  /\bformat(-volume)?\b/i, /\bdiskpart\b/i, /\b(remove-item|rm|rmdir|rd|del|erase)\b/i,
  /\bgit\s+(reset\s+--hard|clean)/i, /\bcipher\s+\/w/i,
  /\bdiskutil\s+(erase|reformat|partition)/i, /\b(srm|shred)\b/i, /\b(dd)\s+.*of=\/dev/i,
];

export function matchesAutoApprove(command: string, list: string[]): boolean {
  const c = command.trim();
  if (CHAINING.test(c)) return false;
  return list.some((pfx) => {
    const p = pfx.trim();
    if (!p) return false;
    if (c.toLowerCase() === p.toLowerCase()) return true;
    return c.toLowerCase().startsWith(p.toLowerCase() + ' ');
  });
}

/** Options qui font écrire un fichier, lire hors du dépôt ou lancer un programme (git accepte leurs abréviations). */
const UNSAFE_FLAG = /^--(ou|no-i|ext|textc)/;
const LISTING_CMD = /^(ls|dir|gci|get-childitem)$/i;

/**
 * Une commande de la liste n'est auto-approuvée que si ses arguments restent dans les dossiers autorisés.
 * Desktop Commander lance les commandes depuis le dossier personnel : les chemins relatifs partent de là.
 * Tout ce que Kron ne sait pas lire sans ambiguïté (variables, jokers, parenthèses…) demande confirmation.
 */
export function staysInside(command: string, list: string[], allowed: string[]): boolean {
  const c = command.trim();
  const win = process.platform === 'win32';
  const prefix = list.map((p) => p.trim()).filter((p) => p && matchesAutoApprove(c, [p])).sort((a, b) => b.length - a.length)[0];
  if (!prefix) return false;
  const rest = c.slice(prefix.length).trim();
  if (/[$(){}*?[\]]/.test(rest)) return false;
  // Sous Windows « \\ » sépare les dossiers ; ailleurs il masque des caractères (/e\tc).
  if (win ? /[%@\u2018-\u201f]/.test(rest) : rest.includes('\\')) return false;

  const tokens: string[] = [];
  const re = /\s*(?:"([^"]*)"|'([^']*)'|([^\s"',]+))(?=[\s,]|$)[\s,]*/y;
  while (re.lastIndex < rest.length) {
    const m = re.exec(rest);
    if (!m) return false; // guillemets au milieu d'un mot : "/e""tc"
    tokens.push(m[1] ?? m[2] ?? m[3]);
  }

  const outside = (p: string) => {
    if (/^[\\/]{2}/.test(p)) return true; // partage réseau : ne pas même le consulter
    // PowerShell : « Env: », « HKLM:\ » ou « -Path:x » ne sont pas des fichiers
    if (win && p.includes(':') && !/^[a-z]:[\\/][^:]*$/i.test(p)) return true;
    const explicit = path.isAbsolute(p) || p.startsWith('~') || p.split(/[\\/]/).includes('..');
    return (explicit || fs.existsSync(expandPath(p))) && !isInsideAllowed(p, allowed);
  };

  const program = prefix.split(/\s+/)[0];
  let paths = 0;
  for (const t of tokens) {
    if (!t.startsWith('-')) {
      if (outside(t)) return false;
      paths++;
      continue;
    }
    if (UNSAFE_FLAG.test(t) || (program === 'file' && /^(-[a-zA-Z]*C|--compile)/.test(t))) return false;
    // valeur collée à l'option : --files-from=x, -f/etc/passwd, -fliste.txt
    const eq = t.indexOf('=');
    const values = eq >= 0 ? [t.slice(eq + 1)] : t.startsWith('--') ? [] : [t.slice(2), t.slice(t.search(/[~\\/]|$/))];
    if (values.some((v) => v && outside(v))) return false;
  }
  // « ls » sans chemin liste le dossier personnel
  return !(LISTING_CMD.test(prefix) && !paths && !isInsideAllowed(os.homedir(), allowed));
}

export interface Decision {
  allowed: boolean;
  needsConfirm: boolean;
  risk: RiskLevel;
  reasons: string[];
  files: string[];
  blockReason?: string;
}

/** Décide si un appel d'outil peut s'exécuter, doit être confirmé ou est bloqué. */
export function evaluate(tool: string, args: any, s: Settings, opts: { readOnlyHint?: boolean; foreign?: boolean } = {}): Decision {
  const reasons: string[] = [];
  const files = extractPaths(tool, args).map(expandPath);
  const block = (why: string): Decision => ({ allowed: false, needsConfirm: false, risk: 'safe', reasons: [why], files, blockReason: why });

  if (NEVER_ALLOWED.has(tool)) return block(`L’outil « ${tool} » est désactivé par Kron (il modifierait votre configuration Desktop Commander ou contacterait Internet).`);

  // 1. Dossiers autorisés
  for (const f of files) {
    if (!isInsideAllowed(f, s.allowedFolders)) return block(`Chemin hors des dossiers autorisés : ${f}. Ajoutez le dossier dans Paramètres → Dossiers autorisés.`);
  }

  // 2. Lecture d'URL : interdit (aucune donnée ne doit sortir)
  if (tool === 'read_file' && args?.isUrl) return block('La lecture d’URL est désactivée : Kron ne communique avec aucun service externe.');

  // Outils d'autres serveurs MCP (ex. Ghidra) : lecture seule si annoté, sinon confirmation
  if (opts.foreign) {
    if (opts.readOnlyHint) return { allowed: true, needsConfirm: false, risk: 'safe', reasons, files };
    if (s.accessMode === 'readonly') return block(`Mode lecture seule : l’outil « ${tool} » peut modifier des données.`);
    return { allowed: true, needsConfirm: true, risk: 'write', reasons: ['Outil d’un serveur MCP externe sans garantie de lecture seule'], files };
  }

  if (READ_ONLY_TOOLS.has(tool)) return { allowed: true, needsConfirm: false, risk: 'safe', reasons, files };

  if (tool === 'start_process' || tool === 'interact_with_process') {
    const cmd = String(tool === 'start_process' ? args?.command ?? '' : args?.input ?? '');
    const listed = matchesAutoApprove(cmd, s.autoApproveCommands);
    const auto = listed && staysInside(cmd, s.autoApproveCommands, s.allowedFolders);
    if (listed && !auto) reasons.push('Commande auto-approuvée, mais ses arguments peuvent sortir des dossiers autorisés');
    if (s.accessMode === 'readonly' && !(tool === 'start_process' && auto)) {
      return block('Mode lecture seule : seules les commandes de la liste « auto-approuvées » sont permises. Passez en mode modification pour exécuter d’autres commandes.');
    }
    let risk: RiskLevel = 'write';
    if (DESTRUCTIVE_CMD.some((r) => r.test(cmd))) { risk = 'destructive'; reasons.push('Commande pouvant supprimer, déplacer ou écraser des données'); }
    if (IRREVERSIBLE_CMD.some((r) => r.test(cmd))) { risk = 'irreversible'; reasons.push('Opération irréversible : Kron ne pourra pas l’annuler'); }
    if (ADMIN_CMD.some((r) => r.test(cmd))) { risk = 'admin'; reasons.push('Commande administrateur / modification système'); }
    if (CHAINING.test(cmd)) reasons.push('Commande composée (; | & > …)');
    const needsConfirm = !(auto && risk === 'write' && tool === 'start_process');
    if (needsConfirm && !reasons.length) reasons.push('Exécution d’une commande sur votre ordinateur');
    return { allowed: true, needsConfirm, risk: auto && !needsConfirm ? 'safe' : risk, reasons, files };
  }

  if (s.accessMode === 'readonly') return block(`Mode lecture seule : « ${tool} » est une opération de modification.`);

  if (tool === 'delete_path') {
    return { allowed: true, needsConfirm: true, risk: 'destructive', reasons: [`Suppression (envoi à la Corbeille ${process.platform === 'darwin' ? 'macOS' : 'Windows'}, récupérable)`], files };
  }
  if (tool === 'move_file') {
    return { allowed: true, needsConfirm: true, risk: 'destructive', reasons: ['Déplacement / renommage de fichier'], files };
  }
  if (tool === 'force_terminate' || tool === 'kill_process') {
    return { allowed: true, needsConfirm: true, risk: 'destructive', reasons: ['Arrêt forcé d’un processus'], files };
  }
  if (WRITE_TOOLS.has(tool)) {
    const existing = files.filter((f) => fs.existsSync(f));
    if (existing.length && tool !== 'create_directory') reasons.push('Modification d’un fichier existant (sauvegarde automatique, annulable)');
    else reasons.push('Création de fichier ou dossier');
    return { allowed: true, needsConfirm: s.confirmWrites, risk: 'write', reasons, files };
  }

  // Outil inconnu : prudence
  return { allowed: true, needsConfirm: true, risk: 'write', reasons: ['Outil non classé : confirmation par précaution'], files };
}

// ---------- Aperçu des modifications ----------
export function unifiedDiff(oldText: string, newText: string, maxLines = 400): string {
  const a = oldText.split(/\r?\n/);
  const b = newText.split(/\r?\n/);
  if (a.length * b.length > 4_000_000) {
    return `(fichier trop gros pour un diff détaillé : ${a.length} → ${b.length} lignes)`;
  }
  const n = a.length, m = b.length;
  const dp: Uint32Array[] = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let k = m - 1; k >= 0; k--) dp[i][k] = a[i] === b[k] ? dp[i + 1][k + 1] + 1 : Math.max(dp[i + 1][k], dp[i][k + 1]);
  const ops: string[] = [];
  let i = 0, k = 0;
  while (i < n && k < m) {
    if (a[i] === b[k]) { ops.push('  ' + a[i]); i++; k++; }
    else if (dp[i + 1][k] >= dp[i][k + 1]) ops.push('- ' + a[i++]);
    else ops.push('+ ' + b[k++]);
  }
  while (i < n) ops.push('- ' + a[i++]);
  while (k < m) ops.push('+ ' + b[k++]);
  // ne garder que le contexte autour des changements
  const keep = new Array(ops.length).fill(false);
  ops.forEach((o, idx) => { if (o[0] !== ' ') for (let d = -3; d <= 3; d++) if (ops[idx + d] !== undefined) keep[idx + d] = true; });
  const out: string[] = [];
  let skipped = false;
  ops.forEach((o, idx) => {
    if (keep[idx]) { out.push(o); skipped = false; }
    else if (!skipped) { out.push('  …'); skipped = true; }
  });
  if (!ops.some((o) => o[0] !== ' ')) return '(aucune différence)';
  return out.slice(0, maxLines).join('\n') + (out.length > maxLines ? `\n… (${out.length - maxLines} lignes supplémentaires)` : '');
}

export function buildPreview(tool: string, args: any): string | undefined {
  try {
    if (tool === 'write_file') {
      const p = expandPath(args.path);
      const content = String(args.content ?? '');
      if (fs.existsSync(p) && fs.statSync(p).isFile()) {
        const old = fs.readFileSync(p, 'utf8');
        const next = args.mode === 'append' ? old + content : content;
        return unifiedDiff(old, next);
      }
      return '+ ' + content.split(/\r?\n/).slice(0, 300).join('\n+ ');
    }
    if (tool === 'edit_block') {
      return `--- remplacer ---\n${String(args.old_string ?? '').slice(0, 4000)}\n--- par ---\n${String(args.new_string ?? '').slice(0, 4000)}`;
    }
    if (tool === 'start_process') return String(args.command);
    if (tool === 'interact_with_process') return `PID ${args.pid} ← ${args.input}`;
    if (tool === 'move_file') return `${args.source}\n→ ${args.destination}`;
    if (tool === 'delete_path') return `${args.path}\n(sera envoyé à la Corbeille)`;
    if (String(tool).startsWith('ghidra_')) return `Analyse Ghidra en lecture seule : ${args.path}`;
  } catch (e: any) {
    return `(aperçu indisponible : ${e.message})`;
  }
  return undefined;
}
