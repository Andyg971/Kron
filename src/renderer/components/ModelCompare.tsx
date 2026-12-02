import React, { useEffect, useRef, useState } from 'react';
import { kron, uid } from '../api';
import { useStore } from '../App';
import { Markdown } from './Markdown';
import { isChatModel } from '../modelPick';
import type { CompareEvent, CompareStats } from '../../shared/types';

type Side = { model: string; text: string; state: 'idle' | 'waiting' | 'running' | 'done' | 'error'; stats?: CompareStats; error?: string };

const sec = (ms?: number) => (ms === undefined ? '—' : `${(ms / 1000).toFixed(1)} s`);

/** Même question à deux modèles, l'un après l'autre, réponses côte à côte avec leur vitesse. */
export function ModelCompare() {
  const { models, model, toast, ollama } = useStore();
  const chat = models.filter(isChatModel);
  const [picks, setPicks] = useState<[string, string]>(['', '']);
  const [prompt, setPrompt] = useState('');
  const [sides, setSides] = useState<Side[]>([]);
  const [runId, setRunId] = useState<string | null>(null);
  const runRef = useRef<string | null>(null);

  // Par défaut : le modèle actif contre un autre modèle installé.
  useEffect(() => {
    if (picks[0] || chat.length < 2) return;
    const a = chat.some((m) => m.name === model) ? model : chat[0].name;
    setPicks([a, chat.find((m) => m.name !== a)!.name]);
  }, [chat.length]);

  useEffect(() => kron.compare.onEvent((e: CompareEvent) => {
    if (e.id !== runRef.current) return;
    if (e.type === 'end') { runRef.current = null; setRunId(null); return; }
    if (e.index < 0) { if (e.type === 'error') toast(e.error, true); return; }
    setSides((ss) => ss.map((s, i) => {
      if (i !== e.index) return s;
      if (e.type === 'start') return { ...s, state: 'running' };
      if (e.type === 'token') return { ...s, text: s.text + e.content };
      if (e.type === 'done') return { ...s, state: 'done', stats: e.stats };
      return { ...s, state: 'error', error: e.error };
    }));
  }), []);

  async function start() {
    if (picks[0] === picks[1]) return toast('Choisissez deux modèles différents.', true);
    const id = uid();
    runRef.current = id;
    setRunId(id);
    setSides(picks.map((m) => ({ model: m, text: '', state: 'waiting' })));
    await kron.compare.run(id, picks, prompt);
  }

  const fastest = sides.length === 2 && sides.every((s) => s.stats?.tokensPerSec)
    ? (sides[0].stats!.tokensPerSec! >= sides[1].stats!.tokensPerSec! ? 0 : 1) : -1;

  return (
    <div className="card" style={{ marginBottom: 16 }}>
      <h3>Comparer deux modèles</h3>
      <p className="small muted" style={{ marginTop: 0 }}>La même question est posée aux deux modèles, l’un après l’autre pour qu’ils ne se partagent pas la mémoire. Utile pour choisir lequel garder.</p>
      {chat.length < 2 ? <div className="small muted">Installez au moins deux modèles pour les comparer.</div> : (
        <>
          <div className="row wrap" style={{ marginBottom: 8 }}>
            {[0, 1].map((i) => (
              <select key={i} className="select" value={picks[i]} disabled={!!runId} onChange={(e) => setPicks(i === 0 ? [e.target.value, picks[1]] : [picks[0], e.target.value])}>
                {chat.map((m) => <option key={m.name} value={m.name}>{m.name}</option>)}
              </select>
            ))}
          </div>
          <div className="row" style={{ alignItems: 'flex-end' }}>
            <textarea className="textarea" rows={2} style={{ fontFamily: 'var(--sans)' }} placeholder="Question à poser aux deux modèles, ex. « Écris une fonction Python qui inverse une liste chaînée »"
              value={prompt} onChange={(e) => setPrompt(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && prompt.trim() && !runId) start(); }} />
            {runId
              ? <button className="btn danger" onClick={() => kron.compare.cancel()}>■ Arrêter</button>
              : <button className="btn primary" disabled={!prompt.trim() || !ollama.connected} onClick={start} title="Ctrl+Entrée">Comparer</button>}
          </div>
          {sides.length > 0 && (
            <div className="grid g2" style={{ marginTop: 12, alignItems: 'start' }}>
              {sides.map((s, i) => (
                <div key={i} className="compare-col">
                  <div className="row small" style={{ marginBottom: 6 }}>
                    <b className="mono">{s.model}</b>
                    {i === fastest && <span className="tag ok">le plus rapide</span>}
                    <div className="spacer" />
                    {s.state === 'waiting' && <span className="tag">en attente</span>}
                    {s.state === 'running' && <span className="tag info">réponse en cours…</span>}
                    {s.state === 'error' && <span className="tag err">erreur</span>}
                  </div>
                  {s.stats && (
                    <div className="small muted" style={{ marginBottom: 6 }} title="Le premier mot inclut le chargement du modèle en mémoire">
                      Total {sec(s.stats.totalMs)} · premier mot {sec(s.stats.firstTokenMs)}{s.stats.evalCount ? ` · ${s.stats.evalCount} tokens · ${s.stats.tokensPerSec} tok/s` : ''}
                    </div>
                  )}
                  {s.error && <div className="err-box">{s.error}</div>}
                  {s.text ? <Markdown text={s.text} streaming={s.state === 'running'} /> : s.state !== 'error' && <div className="small muted">{s.state === 'waiting' ? 'Attend la fin du premier modèle.' : 'Chargement du modèle…'}</div>}
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}
