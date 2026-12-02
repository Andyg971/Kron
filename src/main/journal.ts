// Journal des actions + sauvegardes pour l'annulation.
import fs from 'node:fs';
import path from 'node:path';
import { shell } from 'electron';
import { dataDir, uid } from './store';
import { expandPath } from './security';
import type { JournalEntry, RunUndoReport } from '../shared/types';

const journalFile = () => {
  fs.mkdirSync(dataDir('logs'), { recursive: true });
  return path.join(dataDir('logs'), 'journal.jsonl');
};

const MAX_JOURNAL = 5 * 1024 * 1024;
const BACKUP_DAYS = 30;

/** À appeler au démarrage : archive un journal trop gros et supprime les vieilles sauvegardes d'annulation. */
export function housekeeping(days = BACKUP_DAYS) {
  try {
    const f = journalFile();
    if (fs.existsSync(f) && fs.statSync(f).size > MAX_JOURNAL) fs.renameSync(f, f.replace(/\.jsonl$/, '.1.jsonl'));
  } catch { /* le journal reste utilisable */ }
  try {
    const root = dataDir('backups');
    if (!fs.existsSync(root)) return;
    const limit = Date.now() - days * 86_400_000;
    for (const d of fs.readdirSync(root)) {
      const p = path.join(root, d);
      try { if (fs.statSync(p).mtimeMs < limit) fs.rmSync(p, { recursive: true, force: true }); } catch { /* ignoré */ }
    }
  } catch { /* ignoré */ }
}

export function appendJournal(e: Omit<JournalEntry, 'id' | 'ts'> & { id?: string }): JournalEntry {
  const entry: JournalEntry = { id: e.id || uid('j_'), ts: Date.now(), ...e } as JournalEntry;
  // On tronque les gros contenus dans le journal (le fichier complet est dans la sauvegarde).
  const slim = { ...entry, args: slimArgs(entry.args) };
  fs.appendFileSync(journalFile(), JSON.stringify(slim) + '\n');
  return entry;
}

function slimArgs(a: any) {
  if (!a || typeof a !== 'object') return a;
  const out: any = {};
  for (const [k, v] of Object.entries(a)) out[k] = typeof v === 'string' && v.length > 2000 ? v.slice(0, 2000) + `… (${v.length} caractères)` : v;
  return out;
}

export function readJournal(limit = 300): JournalEntry[] {
  const f = journalFile();
  if (!fs.existsSync(f)) return [];
  const lines = fs.readFileSync(f, 'utf8').trim().split('\n').filter(Boolean);
  const all: JournalEntry[] = [];
  for (const l of lines) { try { all.push(JSON.parse(l)); } catch { /* ligne corrompue */ } }
  // fusion : la dernière version d'une entrée (même id) l'emporte (ex. undo.done)
  const map = new Map<string, JournalEntry>();
  for (const e of all) map.set(e.id, e);
  return Array.from(map.values()).sort((a, b) => b.ts - a.ts).slice(0, limit);
}

/** Prépare l'annulation AVANT l'exécution d'un outil d'écriture. */
export function prepareUndo(tool: string, args: any): JournalEntry['undo'] | undefined {
  const backupDir = dataDir('backups', uid('b_'));
  const backup = (file: string) => {
    fs.mkdirSync(backupDir, { recursive: true });
    const dest = path.join(backupDir, Buffer.from(file).toString('base64url'));
    fs.copyFileSync(file, dest);
  };
  if (tool === 'write_file' || tool === 'edit_block' || tool === 'write_pdf') {
    const f = expandPath(tool === 'edit_block' ? args.file_path : tool === 'write_pdf' ? (args.outputPath || args.path) : args.path);
    if (fs.existsSync(f) && fs.statSync(f).isFile()) {
      backup(f);
      return { kind: 'restore-file', files: [f], backupDir };
    }
    return { kind: 'delete-created', files: [f] };
  }
  if (tool === 'create_directory') {
    const d = expandPath(args.path);
    if (!fs.existsSync(d)) return { kind: 'delete-created', files: [d] };
    return undefined;
  }
  if (tool === 'move_file') {
    return { kind: 'move-back', files: [expandPath(args.source), expandPath(args.destination)], from: expandPath(args.source), to: expandPath(args.destination) };
  }
  if (tool === 'delete_path') {
    return { kind: 'trash', files: [expandPath(args.path)] };
  }
  return undefined;
}

export async function undo(id: string): Promise<string> {
  const e = readJournal(5000).find((x) => x.id === id);
  if (!e?.undo) throw new Error('Cette action ne peut pas être annulée.');
  if (e.undo.done) throw new Error('Action déjà annulée.');
  return undoEntry(e);
}

const COMMAND_TOOLS = new Set(['start_process', 'interact_with_process']);

/**
 * Annule toutes les actions d'une tâche de l'agent, de la plus récente à la plus ancienne :
 * un fichier modifié trois fois revient ainsi à son état d'avant la tâche.
 * Une erreur n'arrête pas le reste ; le bilan dit ce qui reste à faire à la main.
 */
export async function undoRun(runId: string): Promise<RunUndoReport> {
  const report: RunUndoReport = { undone: [], failed: [], manual: [], commands: [] };
  if (!runId) return report;
  const entries = readJournal(Number.MAX_SAFE_INTEGER).filter((e) => e.runId === runId && e.outcome === 'ok'); // déjà du plus récent au plus ancien
  for (const e of entries) {
    if (COMMAND_TOOLS.has(e.tool)) { report.commands.push(String(e.args?.command ?? e.args?.input ?? e.tool)); continue; }
    if (!e.undo || e.undo.done) continue;
    if (e.undo.kind === 'trash') { report.manual.push(e.undo.files[0]); continue; }
    try { report.undone.push(await undoEntry(e)); } catch (err: any) { report.failed.push(String(err?.message || err)); }
  }
  return report;
}

async function undoEntry(e: JournalEntry): Promise<string> {
  const u = e.undo!;
  let msg = '';
  switch (u.kind) {
    case 'restore-file': {
      const f = u.files[0];
      const src = path.join(u.backupDir!, Buffer.from(f).toString('base64url'));
      if (!fs.existsSync(src)) throw new Error('Sauvegarde introuvable.');
      fs.copyFileSync(src, f);
      msg = `Fichier restauré : ${f}`;
      break;
    }
    case 'delete-created': {
      const f = u.files[0];
      if (!fs.existsSync(f)) { msg = 'Déjà absent.'; break; }
      await shell.trashItem(f); // jamais de suppression définitive : Corbeille
      msg = `Élément créé envoyé à la Corbeille : ${f}`;
      break;
    }
    case 'move-back': {
      if (!fs.existsSync(u.to!)) throw new Error(`Introuvable : ${u.to}`);
      if (fs.existsSync(u.from!)) throw new Error(`Un élément existe déjà à l’emplacement d’origine : ${u.from}`);
      fs.renameSync(u.to!, u.from!);
      msg = `Replacé : ${u.from}`;
      break;
    }
    case 'trash':
      throw new Error(`Restaurez « ${path.basename(u.files[0])} » depuis la Corbeille (clic droit → ${process.platform === 'darwin' ? 'Remettre' : 'Restaurer'}).`);
  }
  appendJournal({ ...e, undo: { ...u, done: true } });
  appendJournal({ tool: 'undo', args: { of: e.id }, outcome: 'ok', detail: msg });
  return msg;
}
