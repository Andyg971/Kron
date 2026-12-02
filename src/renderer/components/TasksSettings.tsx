// Tâches planifiées : une demande envoyée à l'IA à heure fixe, dont le résultat arrive dans l'historique.
import React, { useEffect, useState } from 'react';
import { kron, fmtDate } from '../api';
import { useStore } from '../App';
import { cleanError } from '../errors';
import type { ScheduledTask } from '../../shared/types';

const DAYS = [['1', 'Lun'], ['2', 'Mar'], ['3', 'Mer'], ['4', 'Jeu'], ['5', 'Ven'], ['6', 'Sam'], ['0', 'Dim']] as const;
const WEEKDAYS = [1, 2, 3, 4, 5];
const EMPTY: Partial<ScheduledTask> = { name: '', prompt: '', time: '09:00', days: WEEKDAYS, mode: 'fast', enabled: true };

const daysLabel = (d: number[]) => (d.length === 7 ? 'tous les jours' : d.join() === WEEKDAYS.join() ? 'du lundi au vendredi' : DAYS.filter(([v]) => d.includes(+v)).map(([, l]) => l).join(' '));

export function TasksSettings() {
  const { toast, go } = useStore();
  const [list, setList] = useState<ScheduledTask[]>([]);
  const [edit, setEdit] = useState<Partial<ScheduledTask> | null>(null);

  const refresh = () => kron.tasks.list().then(setList).catch(() => {});
  useEffect(() => { refresh(); return kron.tasks.onChanged(refresh); }, []);

  async function save() {
    try { setList(await kron.tasks.save(edit)); setEdit(null); toast('Tâche enregistrée.'); } catch (e: any) { toast(cleanError(e), true); }
  }
  async function toggle(t: ScheduledTask) {
    try { setList(await kron.tasks.save({ ...t, enabled: !t.enabled })); } catch (e: any) { toast(cleanError(e), true); }
  }
  async function remove(t: ScheduledTask) {
    if (!confirm(`Supprimer la tâche « ${t.name} » ?`)) return;
    setList(await kron.tasks.remove(t.id));
  }

  return (
    <div className="card" style={{ marginBottom: 14 }}>
      <div className="row" style={{ marginBottom: 6 }}>
        <h3 style={{ margin: 0 }}>Tâches planifiées</h3>
        <div className="spacer" />
        {!edit && <button className="btn sm primary" onClick={() => setEdit({ ...EMPTY })}>+ Nouvelle tâche</button>}
      </div>
      <p className="small muted" style={{ marginTop: 0 }}>
        Une demande envoyée à l’IA à heure fixe, par exemple chaque matin « Résume les changements git de mon projet ». Le résultat arrive dans l’historique avec une notification.
        Les tâches tournent quand Kron est ouvert ; une tâche manquée est lancée à la réouverture.
      </p>

      {edit && (
        <div className="task-edit">
          <div className="grid g2">
            <label className="field">Nom<input className="input" value={edit.name} placeholder="ex. Bilan git du matin" onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></label>
            <label className="field">Mode
              <select className="select" value={edit.mode} onChange={(e) => setEdit({ ...edit, mode: e.target.value as ScheduledTask['mode'] })}>
                <option value="fast">Rapide : réponse seule, sans fichiers</option>
                <option value="chat">Agent : peut lire vos fichiers et lancer des commandes</option>
              </select>
            </label>
          </div>
          <label className="field">Demande
            <textarea className="textarea" rows={3} style={{ fontFamily: 'var(--sans)' }} value={edit.prompt}
              placeholder="ex. Lance git log --since=yesterday dans D:\Projets\monapp et résume les changements en 5 points." onChange={(e) => setEdit({ ...edit, prompt: e.target.value })} />
          </label>
          <div className="row wrap">
            <input className="input" type="time" style={{ width: 110 }} value={edit.time} onChange={(e) => setEdit({ ...edit, time: e.target.value })} />
            <div className="seg">
              {DAYS.map(([v, l]) => {
                const on = edit.days?.includes(+v);
                return <button key={v} type="button" className={on ? 'on' : ''} onClick={() => setEdit({ ...edit, days: on ? edit.days!.filter((d) => d !== +v) : [...(edit.days || []), +v] })}>{l}</button>;
              })}
            </div>
            <div className="spacer" />
            <button className="btn sm ghost" onClick={() => setEdit(null)}>Annuler</button>
            <button className="btn sm primary" onClick={save}>Enregistrer</button>
          </div>
          {edit.mode === 'chat' && <p className="small muted" style={{ marginBottom: 0 }}>En mode Agent, les actions sensibles (écriture, commandes non autorisées d’office) attendent toujours votre accord : la tâche patiente jusqu’à votre réponse.</p>}
        </div>
      )}

      {list.length === 0 && !edit && <div className="small muted">Aucune tâche.</div>}
      {list.map((t) => (
        <div key={t.id} className="task-row">
          <label className="switch" title={t.enabled ? 'Active' : 'En pause'}><input type="checkbox" checked={t.enabled} onChange={() => toggle(t)} /><span /></label>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div><b>{t.name}</b> <span className="small muted">· {t.time}, {daysLabel(t.days)} · {t.mode === 'chat' ? 'Agent' : 'Rapide'}</span></div>
            <div className="small muted" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={t.prompt}>{t.prompt}</div>
            <div className="small">
              {t.running ? <span className="tag info">en cours…</span>
                : t.lastError ? <span style={{ color: 'var(--err-text)' }}>Dernier essai : {t.lastError}</span>
                : t.lastConversationId ? <a href="#" onClick={(e) => { e.preventDefault(); go('chat', { conversationId: t.lastConversationId }); }}>Voir le dernier résultat{t.lastRun ? ` (${fmtDate(t.lastRun)})` : ''}</a> : null}
            </div>
          </div>
          <button className="btn sm" disabled={t.running} onClick={() => kron.tasks.run(t.id)} title="Lancer la tâche maintenant">Lancer</button>
          <button className="btn sm ghost" onClick={() => setEdit({ ...t })}>Modifier</button>
          <button className="btn sm ghost" onClick={() => remove(t)} aria-label="Supprimer">✕</button>
        </div>
      ))}
    </div>
  );
}
