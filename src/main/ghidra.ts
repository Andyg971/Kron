// Intégration Ghidra : décompilation réelle d'un binaire via « analyzeHeadless »,
// l'analyseur en ligne de commande livré avec Ghidra (dossier support/).
// Aucune API n'est inventée : on lance l'outil officiel avec un script Ghidra fourni par Kron.
import { app } from 'electron';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, execFile } from 'node:child_process';
import { loadSettings } from './store';
import { expandPath, isInsideAllowed } from './security';
import type { GhidraAnalysis, GhidraEvent, GhidraFunction, GhidraStatus } from '../shared/types';

/** Script Ghidra (Java) écrit sur disque à chaque analyse. Ghidra le compile lui-même. */
const SCRIPT_NAME = 'KronExport.java';
export const SCRIPT_SOURCE = `// Généré par Kron — exporte fonctions, chaînes et décompilation d'un programme.
//@category Kron
import java.io.*;
import java.util.*;
import ghidra.app.script.GhidraScript;
import ghidra.app.decompiler.*;
import ghidra.program.model.listing.*;

public class KronExport extends GhidraScript {

  private static String esc(String s) {
    if (s == null) return "";
    return s.replace("\\\\", "\\\\\\\\").replace("\\r", "").replace("\\n", "\\\\n").replace("\\t", " ");
  }

  private static long size(Function f) {
    try { return f.getBody().getNumAddresses(); } catch (Exception e) { return 0; }
  }

  public void run() throws Exception {
    String[] a = getScriptArgs();
    String outPath = a.length > 0 ? a[0] : "kronai-out.txt";
    int maxFun = a.length > 1 ? Integer.parseInt(a[1]) : 300;
    int maxChars = a.length > 2 ? Integer.parseInt(a[2]) : 1500000;

    PrintWriter w = new PrintWriter(new OutputStreamWriter(new FileOutputStream(outPath), "UTF-8"));
    try {
      w.println("##KRONAI 1");
      w.println("##PROGRAM");
      w.println("name\\t" + esc(currentProgram.getName()));
      try { w.println("format\\t" + esc(currentProgram.getExecutableFormat())); } catch (Exception e) { }
      try { w.println("language\\t" + esc(String.valueOf(currentProgram.getLanguageID()))); } catch (Exception e) { }
      try { w.println("compiler\\t" + esc(String.valueOf(currentProgram.getCompilerSpec().getCompilerSpecID()))); } catch (Exception e) { }
      try { w.println("md5\\t" + esc(String.valueOf(currentProgram.getExecutableMD5()))); } catch (Exception e) { }
      try { w.println("base\\t" + esc(String.valueOf(currentProgram.getImageBase()))); } catch (Exception e) { }

      List<Function> funs = new ArrayList<Function>();
      FunctionIterator it = currentProgram.getFunctionManager().getFunctions(true);
      while (it.hasNext() && !monitor.isCancelled()) funs.add(it.next());
      w.println("##FUNCTIONS " + funs.size());
      for (int i = 0; i < funs.size(); i++) {
        Function f = funs.get(i);
        String kind = "-";
        try { if (f.isThunk()) kind = "thunk"; else if (f.isExternal()) kind = "external"; } catch (Exception e) { }
        w.println(String.valueOf(f.getEntryPoint()) + "\\t" + size(f) + "\\t" + kind + "\\t" + esc(f.getName()));
      }

      int nStr = 0;
      StringBuilder strs = new StringBuilder();
      try {
        DataIterator di = currentProgram.getListing().getDefinedData(true);
        while (di.hasNext() && nStr < 4000 && !monitor.isCancelled()) {
          Data d = di.next();
          try {
            Object v = d.getValue();
            if (v instanceof String) {
              String s = (String) v;
              if (s.trim().length() >= 4) {
                strs.append(String.valueOf(d.getAddress())).append("\\t").append(esc(s)).append("\\n");
                nStr++;
              }
            }
          } catch (Exception e) { }
        }
      } catch (Exception e) { }
      w.println("##STRINGS " + nStr);
      w.print(strs);

      List<Function> todo = new ArrayList<Function>();
      for (int i = 0; i < funs.size(); i++) {
        Function f = funs.get(i);
        boolean skip = false;
        try { skip = f.isThunk() || f.isExternal(); } catch (Exception e) { }
        if (!skip) todo.add(f);
      }
      Collections.sort(todo, new Comparator<Function>() {
        public int compare(Function x, Function y) { return Long.compare(size(y), size(x)); }
      });
      if (todo.size() > maxFun) todo = new ArrayList<Function>(todo.subList(0, maxFun));

      DecompInterface dec = new DecompInterface();
      dec.setOptions(new DecompileOptions());
      boolean opened = false;
      try { opened = dec.openProgram(currentProgram); } catch (Exception e) { }
      if (!opened) {
        w.println("##DECOMPILE 0");
        w.println("##NOTE Le décompilateur Ghidra n'a pas pu démarrer.");
      } else {
        StringBuilder code = new StringBuilder();
        int done = 0;
        println("KRONAI_TOTAL " + todo.size());
        for (int i = 0; i < todo.size(); i++) {
          if (monitor.isCancelled() || code.length() > maxChars) break;
          Function f = todo.get(i);
          try {
            DecompileResults r = dec.decompileFunction(f, 30, monitor);
            if (r != null && r.decompileCompleted() && r.getDecompiledFunction() != null) {
              code.append("//== ").append(f.getName()).append(" @ ").append(String.valueOf(f.getEntryPoint()));
              code.append(" (").append(size(f)).append(" octets)\\n");
              code.append(r.getDecompiledFunction().getC()).append("\\n");
              done++;
            }
          } catch (Exception e) { }
          if (i % 10 == 0) println("KRONAI_PROGRESS " + (i + 1) + "/" + todo.size());
        }
        try { dec.dispose(); } catch (Exception e) { }
        w.println("##DECOMPILE " + done);
        w.print(code);
      }
      w.println("##END");
    } finally {
      w.close();
    }
    println("KRONAI_DONE");
  }
}
`;

// ---------- Détection de l'installation ----------

const DIR_RX = /^ghidra[-_ ]?\d|^ghidra$/i;

function candidateRoots(): string[] {
  const home = os.homedir();
  const roots: string[] = [];
  const add = (...p: string[]) => roots.push(path.join(...p));
  if (process.platform === 'win32') {
    for (const d of ['C:\\', 'D:\\']) roots.push(d);
    add(process.env['ProgramFiles'] || 'C:\\Program Files');
    add(process.env['LOCALAPPDATA'] || path.join(home, 'AppData', 'Local'));
    add(home);
    add(home, 'Desktop');
    add(home, 'Desktop', 'Pentest');
    add(home, 'Documents');
    add(home, 'Downloads');
    add('C:\\tools');
  } else if (process.platform === 'darwin') {
    roots.push('/Applications', '/opt', '/opt/homebrew/Caskroom/ghidra', '/usr/local/Caskroom/ghidra');
    add(home);
    add(home, 'Applications');
    add(home, 'Desktop');
    add(home, 'Desktop', 'Pentest');
    add(home, 'Downloads');
  } else {
    roots.push('/opt', '/usr/share', '/usr/local');
    add(home);
    add(home, 'Desktop');
  }
  return roots;
}

export function headlessPath(dir: string): string {
  return path.join(dir, 'support', process.platform === 'win32' ? 'analyzeHeadless.bat' : 'analyzeHeadless');
}

function isGhidraDir(dir: string): boolean {
  try { return fs.statSync(headlessPath(dir)).isFile(); } catch { return false; }
}

function readVersion(dir: string): string | undefined {
  for (const rel of [['Ghidra', 'application.properties'], ['application.properties']]) {
    try {
      const txt = fs.readFileSync(path.join(dir, ...rel), 'utf8');
      const m = /application\.version\s*=\s*(.+)/.exec(txt);
      if (m) return m[1].trim();
    } catch { /* fichier absent */ }
  }
  return undefined;
}

/** Un dossier Ghidra peut être le dossier d'installation, son parent, ou le script analyzeHeadless. */
function resolveGiven(p: string): string | null {
  const full = expandPath(p);
  if (isGhidraDir(full)) return full;
  // chemin du script analyzeHeadless donné directement
  if (/analyzeHeadless(\.bat)?$/i.test(full)) {
    const dir = path.dirname(path.dirname(full));
    if (isGhidraDir(dir)) return dir;
  }
  // macOS : Caskroom/ghidra/<version>/ghidra_x_PUBLIC
  try {
    for (const e of fs.readdirSync(full, { withFileTypes: true })) {
      if (!e.isDirectory()) continue;
      const child = path.join(full, e.name);
      if (isGhidraDir(child)) return child;
      try {
        for (const g of fs.readdirSync(child, { withFileTypes: true })) {
          if (g.isDirectory() && DIR_RX.test(g.name) && isGhidraDir(path.join(child, g.name))) return path.join(child, g.name);
        }
      } catch { /* dossier illisible */ }
    }
  } catch { /* pas un dossier */ }
  return null;
}

/** Dossiers jamais explorés : systèmes, caches, bundles d'applications. */
const SKIP_RX = /^(node_modules|Library|System|Volumes|Applications|Windows|AppData|ProgramData|Program Files|\$|\.)|\.(app|framework|photoslibrary|bundle)$/i;

/**
 * Cherche une installation de Ghidra sous les dossiers donnés, jusqu'à 3 niveaux.
 * Beaucoup rangent Ghidra dans un sous-dossier de projet (« Bureau/Projets/Pentest/ghidra_11.4 »),
 * d'où la descente ; le budget de dossiers visités borne le temps de recherche.
 */
export function findInTree(roots: string[]): string | null {
  let budget = 800;
  const seen = new Set<string>();
  const queue: { dir: string; depth: number }[] = roots.map((d) => ({ dir: expandPath(d), depth: 0 }));
  while (queue.length && budget > 0) {
    const { dir, depth } = queue.shift()!;
    if (seen.has(dir)) continue;
    seen.add(dir);
    budget--;
    if (isGhidraDir(dir)) return dir;
    let entries: fs.Dirent[] = [];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { continue; }
    const dirs = entries.filter((e) => e.isDirectory() || e.isSymbolicLink()).map((e) => e.name);
    // Le plus récent d'abord : ghidra_11.4 avant ghidra_10.1.
    for (const n of dirs.filter((n) => DIR_RX.test(n)).sort().reverse()) {
      const found = resolveGiven(path.join(dir, n));
      if (found) return found;
    }
    if (depth < 2) {
      for (const n of dirs) {
        if (SKIP_RX.test(n)) continue;
        queue.push({ dir: path.join(dir, n), depth: depth + 1 });
      }
    }
  }
  return null;
}

let cachedStatus: GhidraStatus | null = null;

export async function detect(force = false): Promise<GhidraStatus> {
  if (cachedStatus && !force) return cachedStatus;
  const searched: string[] = [];
  const tryDir = (p: string | undefined | null): string | null => {
    if (!p) return null;
    searched.push(p);
    return resolveGiven(p);
  };

  let dir = tryDir(loadSettings().ghidraPath) || tryDir(process.env.GHIDRA_INSTALL_DIR);
  if (!dir) {
    const roots = candidateRoots();
    searched.push(...roots);
    dir = findInTree(roots);
  }

  const javaRequired = dir ? requiredJava(dir) : undefined;
  const { version: java, home: javaHome, ok: javaOk, jre: javaIsJre } = await findJava(javaRequired);
  if (!dir) {
    cachedStatus = { found: false, searched, java, javaHome, javaIsJre, error: 'Installation de Ghidra introuvable.' };
    return cachedStatus;
  }
  cachedStatus = { found: true, dir, headless: headlessPath(dir), version: readVersion(dir), java, javaHome, javaRequired, javaOk, javaIsJre, searched };
  return cachedStatus;
}

/** Explication précise quand Java manque ou est trop ancien pour cette version de Ghidra. */
export function javaHint(g: GhidraStatus): string {
  const need = g.javaRequired || 21;
  const seen = !g.java ? ' — aucun Java détecté sur cet ordinateur' : g.javaIsJre ? ` (Java ${g.java} détecté, mais c’est un JRE : il manque le kit de développement)` : ` (Java ${g.java} détecté)`;
  return `\n\nGhidra${g.version ? ' ' + g.version : ''} a besoin d’un JDK ${need} ou plus récent${seen}.`
    + (process.platform === 'darwin' ? `\nSur macOS : brew install openjdk@${need}` : process.platform === 'win32' ? `\nSous Windows : winget install EclipseAdoptium.Temurin.${need}.JDK` : '');
}

/** Dernier résultat de détection, sans relancer la recherche (utilisé pour exposer ou non les outils à l'IA). */
export function statusSync(): GhidraStatus | null { return cachedStatus; }

/** À appeler quand l'utilisateur change le chemin de Ghidra. */
export function invalidate() { cachedStatus = null; }

function javaVersion(bin: string): Promise<string | null> {
  return new Promise((resolve) => {
    execFile(bin, ['-version'], { timeout: 8000, windowsHide: true }, (err, stdout, stderr) => {
      if (err) return resolve(null);
      const m = /version "?([\d._]+)/.exec(String(stderr || stdout));
      resolve(m ? m[1] : String(stderr || stdout).split('\n')[0].trim() || null);
    });
  });
}

/** Dossiers d'installation habituels d'un JDK, quand « java » n'est pas dans le PATH. */
function javaHomes(): string[] {
  const home = os.homedir();
  const out: string[] = [];
  const expand = (base: string, suffix: string[] = []) => {
    try {
      for (const e of fs.readdirSync(base, { withFileTypes: true })) {
        if (e.isDirectory() || e.isSymbolicLink()) out.push(path.join(base, e.name, ...suffix));
      }
    } catch { /* dossier absent */ }
  };
  if (process.platform === 'darwin') {
    expand('/Library/Java/JavaVirtualMachines', ['Contents', 'Home']);
    expand(path.join(home, 'Library', 'Java', 'JavaVirtualMachines'), ['Contents', 'Home']);
    for (const b of ['/opt/homebrew/opt', '/usr/local/opt']) {
      try {
        for (const e of fs.readdirSync(b)) {
          if (/^(openjdk|temurin|java)/i.test(e)) out.push(path.join(b, e, 'libexec', 'openjdk.jdk', 'Contents', 'Home'), path.join(b, e));
        }
      } catch { /* Homebrew absent */ }
    }
  } else if (process.platform === 'win32') {
    for (const b of [path.join(process.env['ProgramFiles'] || 'C:\\Program Files', 'Java'),
      path.join(process.env['ProgramFiles'] || 'C:\\Program Files', 'Eclipse Adoptium'),
      path.join(process.env['ProgramFiles'] || 'C:\\Program Files', 'Microsoft')]) expand(b);
  } else {
    expand('/usr/lib/jvm');
  }
  // Les versions récentes d'abord (jdk-21 avant jdk-17).
  return out.sort().reverse();
}

const javaMajor = (v: string | null | undefined): number => {
  const m = /^(\d+)(?:\.(\d+))?/.exec(v || '');
  if (!m) return 0;
  return m[1] === '1' ? Number(m[2] || 0) : Number(m[1]); // « 1.8.0 » = Java 8
};

/** Version minimale de Java annoncée par la documentation de Ghidra (ex. « Java 25 64-bit Runtime… »). */
function requiredJava(dir: string): number | undefined {
  try {
    const doc = fs.readFileSync(path.join(dir, 'docs', 'GettingStarted.md'), 'utf8');
    const m = /Java\s+(\d+)\s+64-bit/i.exec(doc);
    if (m) return Number(m[1]);
  } catch { /* documentation absente */ }
  return undefined;
}

/** Dossier d'installation (java.home) du « java » du PATH. */
function javaHomeOf(bin: string): Promise<string | undefined> {
  return new Promise((resolve) => {
    execFile(bin, ['-XshowSettings:properties', '-version'], { timeout: 8000, windowsHide: true }, (err, stdout, stderr) => {
      if (err) return resolve(undefined);
      resolve(/^\s*java\.home = (.+)$/m.exec(String(stderr || stdout))?.[1].trim());
    });
  });
}

/** Un JDK contient javac ; un JRE non, et Ghidra le refuse (il attend alors qu'on tape un chemin de JDK). */
export function isJdk(home: string | undefined): boolean {
  return !!home && fs.existsSync(path.join(home, 'bin', process.platform === 'win32' ? 'javac.exe' : 'javac'));
}

/**
 * Choisit le Java à utiliser : le JDK le plus récent qui satisfait Ghidra (JAVA_HOME, PATH, puis dossiers habituels).
 * Si aucun ne convient, on renvoie le plus récent trouvé pour afficher un message précis.
 */
async function findJava(required?: number): Promise<{ version: string | null; home?: string; ok: boolean; jre?: boolean }> {
  const found: { version: string; home?: string; jdk: boolean }[] = [];
  if (process.env.JAVA_HOME) {
    const v = await javaVersion(path.join(process.env.JAVA_HOME, 'bin', 'java'));
    if (v) found.push({ version: v, home: process.env.JAVA_HOME, jdk: isJdk(process.env.JAVA_HOME) });
  }
  const onPath = await javaVersion('java');
  if (onPath) {
    const home = await javaHomeOf('java');
    found.push({ version: onPath, home, jdk: isJdk(home) });
  }
  for (const h of javaHomes()) {
    const bin = path.join(h, 'bin', process.platform === 'win32' ? 'java.exe' : 'java');
    if (!fs.existsSync(bin)) continue;
    const v = await javaVersion(bin);
    if (v) found.push({ version: v, home: h, jdk: isJdk(h) });
  }
  if (!found.length) return { version: null, ok: false };
  const need = required ?? 0;
  const good = found.filter((f) => f.jdk && javaMajor(f.version) >= need);
  // À version égale, on garde l'ordre de découverte (JAVA_HOME, puis PATH).
  const pick = good.length ? good.reduce((best, f) => (javaMajor(f.version) > javaMajor(best.version) ? f : best), good[0]) : found.sort((a, b) => javaMajor(b.version) - javaMajor(a.version))[0];
  return { version: pick.version, home: pick.home, ok: good.length > 0, jre: !pick.jdk };
}

// ---------- Analyse d'un binaire ----------

const jobs = new Map<string, { kill: () => void }>();
export function cancel(id: string) { jobs.get(id)?.kill(); }

const cache = new Map<string, GhidraAnalysis>();
const cacheKey = (p: string) => {
  try { const st = fs.statSync(p); return `${p}|${st.mtimeMs}|${st.size}`; } catch { return p; }
};
export function cached(binary: string): GhidraAnalysis | null {
  return cache.get(cacheKey(expandPath(binary))) ?? null;
}

export function parseOutput(binary: string, txt: string, ms: number): GhidraAnalysis {
  const unesc = (s: string) => s.replace(/\\n/g, '\n').replace(/\\\\/g, '\\');
  const program: Record<string, string> = {};
  const functions: GhidraFunction[] = [];
  const strings: { addr: string; text: string }[] = [];
  const decompiled: { name: string; addr: string; code: string }[] = [];
  const notes: string[] = [];
  let section = '';
  let current: { name: string; addr: string; code: string } | null = null;
  for (const raw of txt.split(/\r?\n/)) {
    if (raw.startsWith('##')) {
      const [tag] = raw.slice(2).split(' ', 1);
      if (tag === 'NOTE') notes.push(raw.slice(7).trim());
      else section = tag;
      if (current) { decompiled.push(current); current = null; }
      continue;
    }
    if (section === 'PROGRAM') {
      const i = raw.indexOf('\t');
      if (i > 0) program[raw.slice(0, i)] = unesc(raw.slice(i + 1));
    } else if (section === 'FUNCTIONS') {
      const p = raw.split('\t');
      if (p.length >= 4) functions.push({ addr: p[0], size: Number(p[1]) || 0, kind: p[2], name: unesc(p.slice(3).join('\t')) });
    } else if (section === 'STRINGS') {
      const i = raw.indexOf('\t');
      if (i > 0) strings.push({ addr: raw.slice(0, i), text: unesc(raw.slice(i + 1)) });
    } else if (section === 'DECOMPILE') {
      const m = /^\/\/== (.+) @ (\S+) \((\d+) octets\)$/.exec(raw);
      if (m) {
        if (current) decompiled.push(current);
        current = { name: m[1], addr: m[2], code: '' };
      } else if (current) current.code += raw + '\n';
    }
  }
  if (current) decompiled.push(current);
  return { binary, program, functions, strings, decompiled, notes, ms };
}

export interface AnalyzeOptions {
  id: string;
  binary: string;
  maxFunctions?: number;
  timeoutSec?: number;
  force?: boolean;
}

/** Lance Ghidra sur un binaire et renvoie fonctions, chaînes et pseudo-code C. */
/**
 * Sous Windows, analyzeHeadless est un .bat : depuis le correctif de sécurité de Node (CVE-2024-27980),
 * un .bat/.cmd ne peut plus être lancé directement (« spawn EINVAL »). On passe par cmd.exe,
 * chaque argument entre guillemets (les chemins peuvent contenir des espaces ou des & ).
 */
export function launcher(exe: string, args: string[], platform = process.platform): [string, string[], boolean] {
  if (platform !== 'win32' || !/\.(bat|cmd)$/i.test(exe)) return [exe, args, false];
  const all = [exe, ...args];
  if (all.some((a) => a.includes('"'))) throw new Error('Chemin invalide (guillemet) pour Ghidra.');
  const line = all.map((a) => `"${a}"`).join(' ');
  return [process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', `"${line}"`], true];
}

/** Caractères qui cassent les blocs `if (...)` des .bat de Ghidra, même entre guillemets (ex. « Program Files (x86) »). */
const BATCH_UNSAFE = /[()%!^&]/;

/**
 * Sous Windows, renvoie un chemin du binaire que les .bat de Ghidra acceptent :
 * le binaire lui-même, ou sinon une copie dans le dossier de travail (sous un nom sans caractère spécial).
 */
export function batchSafeBinary(binary: string, work: string, platform = process.platform): string {
  if (platform !== 'win32' || !BATCH_UNSAFE.test(binary)) return binary;
  const name = path.basename(binary).replace(new RegExp(BATCH_UNSAFE.source, 'g'), '_');
  const dir = path.join(work, 'bin');
  fs.mkdirSync(dir, { recursive: true });
  const copy = path.join(dir, name);
  fs.copyFileSync(binary, copy);
  return copy;
}

export async function analyze(opts: AnalyzeOptions, emit: (e: GhidraEvent) => void = () => {}): Promise<GhidraAnalysis> {
  const s = loadSettings();
  const binary = expandPath(opts.binary);
  const step = (text: string, pct?: number) => emit({ type: 'progress', jobId: opts.id, step: text, pct });

  if (!fs.existsSync(binary) || !fs.statSync(binary).isFile()) throw new Error(`Fichier introuvable : ${binary}`);
  if (!isInsideAllowed(binary, s.allowedFolders)) {
    throw new Error(`Ce binaire est hors des dossiers autorisés : ${binary}. Ajoutez son dossier dans Paramètres → Dossiers autorisés.`);
  }
  const sizeMb = fs.statSync(binary).size / 1e6;
  if (sizeMb > 400) throw new Error(`Binaire trop volumineux pour une analyse automatique (${sizeMb.toFixed(0)} Mo).`);

  if (!opts.force) {
    const hit = cache.get(cacheKey(binary));
    if (hit) { emit({ type: 'done', jobId: opts.id, analysis: hit }); return hit; }
  }

  const g = await detect();
  if (!g.found || !g.headless) throw new Error('Ghidra est introuvable. Indiquez son dossier d’installation dans Paramètres → Ghidra.');

  if (g.java && g.javaOk === false) throw new Error(`${g.javaIsJre ? `Java ${g.java} est un JRE, Ghidra demande un JDK.` : `Java ${g.java} est trop ancien pour cette version de Ghidra.`}${javaHint(g)}`);

  const work = fs.mkdtempSync(path.join(app.getPath('temp'), 'kronai-ghidra-'));
  const scriptDir = path.join(work, 'scripts');
  fs.mkdirSync(scriptDir, { recursive: true });
  fs.writeFileSync(path.join(scriptDir, SCRIPT_NAME), SCRIPT_SOURCE, 'utf8');
  const outFile = path.join(work, 'export.txt');
  const maxFun = Math.max(1, Math.min(2000, opts.maxFunctions ?? s.ghidraMaxFunctions ?? 300));
  const timeoutSec = Math.max(60, Math.min(7200, opts.timeoutSec ?? s.ghidraTimeoutSec ?? 900));

  const args = [
    work, 'KronTmp',
    '-import', batchSafeBinary(binary, work),
    '-scriptPath', scriptDir,
    '-postScript', SCRIPT_NAME, outFile, String(maxFun), '1500000',
    '-deleteProject',
    '-analysisTimeoutPerFile', String(Math.max(60, Math.round(timeoutSec * 0.8))),
    '-log', path.join(work, 'ghidra.log'),
    '-scriptlog', path.join(work, 'script.log'),
  ];

  const started = Date.now();
  step(`Lancement de Ghidra ${g.version || ''} sur ${path.basename(binary)}…`);

  const text = await new Promise<string>((resolve, reject) => {
    const [cmd, cmdArgs, verbatim] = launcher(g.headless!, args);
    const child = spawn(cmd, cmdArgs, {
      cwd: work,
      windowsVerbatimArguments: verbatim,
      // Sans JDK valide, Ghidra demande un chemin au clavier : entrée fermée pour qu'il échoue au lieu d'attendre.
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
      detached: process.platform !== 'win32',
      // Ghidra lit GHIDRA_INSTALL_DIR pour ses chemins internes, et JAVA_HOME pour trouver le JDK
      // (une app lancée depuis le Finder n'hérite pas du PATH du terminal).
      env: {
        ...process.env,
        GHIDRA_INSTALL_DIR: g.dir!,
        ...(g.javaHome ? { JAVA_HOME: g.javaHome, PATH: path.join(g.javaHome, 'bin') + path.delimiter + (process.env.PATH || '') } : {}),
      },
    });
    const tail: string[] = [];
    let total = maxFun;
    let killed = '';
    const kill = (why: string) => {
      killed = why;
      try {
        if (process.platform === 'win32') execFile('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true }, () => {});
        else if (child.pid) process.kill(-child.pid, 'SIGKILL');
      } catch { try { child.kill('SIGKILL'); } catch { /* déjà mort */ } }
    };
    const timer = setTimeout(() => kill(`délai de ${timeoutSec} s dépassé`), timeoutSec * 1000);
    jobs.set(opts.id, { kill: () => kill('analyse interrompue') });

    const onLine = (line: string) => {
      if (!line.trim()) return;
      tail.push(line);
      if (tail.length > 200) tail.shift();
      const prog = /KRONAI_PROGRESS (\d+)\/(\d+)/.exec(line);
      const tot = /KRONAI_TOTAL (\d+)/.exec(line);
      if (tot) total = Number(tot[1]) || total;
      if (prog) step(`Décompilation ${prog[1]}/${prog[2]} fonctions`, Number(prog[1]) / Math.max(1, Number(prog[2])));
      else if (/ANALYZING|Analyzing/.test(line)) step('Analyse du binaire par Ghidra (étape la plus longue)…');
      else if (/REPORT: Import succeeded|Packed database/i.test(line)) step('Binaire importé, analyse en cours…');
      else if (/Running script: KronExport/i.test(line)) step(`Décompilation (jusqu’à ${total} fonctions)…`);
    };
    let buf = '';
    const feed = (d: Buffer) => {
      buf += d.toString();
      const parts = buf.split(/\r?\n/);
      buf = parts.pop() || '';
      parts.forEach(onLine);
    };
    child.stdout.on('data', feed);
    child.stderr.on('data', feed);

    child.on('error', (e) => { clearTimeout(timer); jobs.delete(opts.id); reject(new Error(`Impossible de lancer analyzeHeadless : ${e.message}`)); });
    child.on('close', (code) => {
      clearTimeout(timer);
      jobs.delete(opts.id);
      if (buf.trim()) onLine(buf);
      const log = tail.join('\n');
      if (killed) return reject(new Error(`Ghidra arrêté : ${killed}.`));
      if (!fs.existsSync(outFile)) {
        const hint = /Unable to locate|JAVA_HOME|JDK|java version|jdk/i.test(log) || !g.java || g.javaOk === false ? javaHint(g) : '';
        return reject(new Error(`Ghidra n’a rien exporté (code ${code}).${hint}\n\nDernières lignes :\n${log.slice(-1500)}`));
      }
      resolve(fs.readFileSync(outFile, 'utf8'));
    });
  }).finally(() => {
    try { fs.rmSync(work, { recursive: true, force: true }); } catch { /* nettoyage au prochain démarrage */ }
  });

  const analysis = parseOutput(binary, text, Date.now() - started);
  if (!analysis.functions.length && !analysis.decompiled.length) {
    throw new Error('Ghidra n’a trouvé aucune fonction dans ce fichier. S’agit-il bien d’un exécutable ou d’une bibliothèque ?');
  }
  cache.set(cacheKey(binary), analysis);
  emit({ type: 'done', jobId: opts.id, analysis });
  return analysis;
}

/** Pseudo-code C des plus grosses fonctions, limité en caractères (contexte du modèle). */
export function codeOf(a: GhidraAnalysis, opts: { name?: string; maxChars?: number } = {}): string {
  const max = opts.maxChars ?? 60_000;
  const list = opts.name
    ? a.decompiled.filter((d) => d.name === opts.name || d.addr === opts.name)
    : a.decompiled;
  if (opts.name && !list.length) {
    const near = a.functions.filter((f) => f.name.toLowerCase().includes(String(opts.name).toLowerCase())).slice(0, 10).map((f) => f.name);
    throw new Error(`Fonction « ${opts.name} » non décompilée.${near.length ? ' Proches : ' + near.join(', ') : ''}`);
  }
  const head = `// ${path.basename(a.binary)} — ${a.program.format || '?'} / ${a.program.language || '?'}\n`
    + `// ${a.functions.length} fonctions détectées, ${a.decompiled.length} décompilées par Ghidra${a.program.md5 ? `, MD5 ${a.program.md5}` : ''}\n\n`;
  let out = '';
  let skipped = 0;
  for (const d of list) {
    const block = `//== ${d.name} @ ${d.addr}\n${d.code.trim()}\n\n`;
    if (out && out.length + block.length > max) { skipped++; continue; }
    out += block;
  }
  if (skipped) out += `// … ${skipped} fonction(s) non incluses (limite de taille). Demandez-les une par une.\n`;
  return head + out;
}
