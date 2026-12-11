// Tâches planifiées locales : une demande envoyée à l'IA à heure fixe (ex. « chaque matin, résume les
// changements git de mon projet »). Elles tournent tant que Kron est ouvert ; une tâche manquée
// (Kron fermé à l'heure prévue) est lancée dès la réouverture, une seule fois.
import fs from 'node:fs';
import { dataDir, uid } from './store';
import type { ScheduledTask } from '../shared/types';

const CHECK_MS = 30_000;
const MAX_TASKS = 50;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

export type TaskExec = (t: ScheduledTask) => Promise<{ conversationId?: string; error?: string }>;

const file = () => dataDir('tasks.json');

export function listTasks(): ScheduledTask[] {
  try {
    const list = JSON.parse(fs.readFileSync(file(), 'utf8'));
    return Array.isArray(list) ? list : [];
  } catch { return []; }
}

function write(list: ScheduledTask[]) {
  fs.mkdirSync(dataDir(), { recursive: true });
  fs.writeFileSync(file(), JSON.stringify(list, null, 2));
}

export function saveTask(t: Partial<ScheduledTask>): ScheduledTask[] {
  const name = String(t.name ?? '').trim().slice(0, 80);
  const prompt = String(t.prompt ?? '').trim().slice(0, 8000);
  const time = String(t.time ?? '').trim();
  const days = Array.from(new Set((Array.isArray(t.days) ? t.days : []).map(Number).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))).sort();
  if (!name) throw new Error('Donnez un nom à la tâche.');
  if (!prompt) throw new Error('Écrivez la demande à envoyer à l’IA.');
  if (!TIME_RE.test(time)) throw new Error('Heure invalide (format HH:MM).');
  if (!days.length) throw new Error('Choisissez au moins un jour.');
  const list = listTasks();
  const i = t.id ? list.findIndex((x) => x.id === t.id) : -1;
  const base = { name, prompt, time, days, mode: t.mode === 'chat' ? 'chat' as const : 'fast' as const, enabled: t.enabled !== false };
  if (i >= 0) {
    // lastRun est gardé : avancer l'heure d'une tâche déjà faite aujourd'hui ne la relance pas.
    list[i] = { ...list[i], ...base };
  } else {
    if (list.length >= MAX_TASKS) throw new Error(`${MAX_TASKS} tâches au maximum.`);
    // Une tâche créée après son heure du jour attend le prochain créneau.
    list.push({ id: uid('task_'), ...base, lastRun: Date.now() });
  }
  write(list);
  return list;
}

export function deleteTask(id: string): ScheduledTask[] {
  const list = listTasks().filter((t) => t.id !== id);
  write(list);
  return list;
}

/** Créneau du jour de `now` pour cette tâche, ou null si elle ne tourne pas ce jour-là. */
export function slotOn(t: ScheduledTask, now: Date): Date | null {
  if (!t.days.includes(now.getDay())) return null;
  const [h, m] = t.time.split(':').map(Number);
  const d = new Date(now);
  d.setHours(h, m, 0, 0);
  return d;
}

export function isDue(t: ScheduledTask, now: Date): boolean {
  if (!t.enabled) return false;
  const slot = slotOn(t, now);
  return !!slot && now >= slot && (!t.lastRun || t.lastRun < slot.getTime());
}

function patch(id: string, p: Partial<ScheduledTask>) {
  const list = listTasks();
  const i = list.findIndex((t) => t.id === id);
  if (i < 0) return;
  list[i] = { ...list[i], ...p };
  write(list);
}

let exec: TaskExec | null = null;
let onChange: () => void = () => {};
let timer: NodeJS.Timeout | null = null;
let catchUp: NodeJS.Timeout | null = null;
let busy = false;

/** Lance une tâche maintenant (bouton « Lancer » ou créneau atteint). */
export async function runTask(id: string): Promise<ScheduledTask | undefined> {
  const t = listTasks().find((x) => x.id === id);
  if (!t || !exec) return t;
  patch(id, { lastRun: Date.now(), running: true, lastError: undefined });
  onChange();
  let r: { conversationId?: string; error?: string };
  try { r = await exec(t); } catch (e: any) { r = { error: String(e?.message || e) }; }
  patch(id, { running: false, lastConversationId: r.conversationId ?? t.lastConversationId, lastError: r.error });
  onChange();
  return listTasks().find((x) => x.id === id);
}

/** Lance, l'une après l'autre, les tâches dont le créneau est passé. */
export async function runDue(now = new Date()): Promise<string[]> {
  if (busy || !exec) return [];
  busy = true;
  const ran: string[] = [];
  try {
    for (const t of listTasks().filter((x) => isDue(x, now))) { ran.push(t.id); await runTask(t.id); }
  } finally { busy = false; }
  return ran;
}

export function start(executor: TaskExec, changed: () => void = () => {}) {
  exec = executor;
  onChange = changed;
  // Une tâche restée « en cours » vient d'un arrêt brutal de Kron.
  for (const t of listTasks()) if (t.running) patch(t.id, { running: false, lastError: 'Interrompue (Kron a été fermé).' });
  if (timer) clearInterval(timer);
  timer = setInterval(() => { void runDue(); }, CHECK_MS);
  if (catchUp) clearTimeout(catchUp);
  catchUp = setTimeout(() => { void runDue(); }, 5_000); // rattrapage après le démarrage
}

export function stop() {
  if (timer) clearInterval(timer);
  if (catchUp) clearTimeout(catchUp);
  timer = null;
  catchUp = null;
}
