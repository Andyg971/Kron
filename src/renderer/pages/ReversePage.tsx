import React, { useEffect, useRef, useState } from 'react';
import { kron, uid } from '../api';
import { useStore } from '../App';
import { Markdown } from '../components/Markdown';
import type { ReEvent, ReJob } from '../../shared/types';
import { pickModel } from '../modelPick';

const TASKS: { id: ReJob['task']; label: string; desc: string }[] = [
  { id: 'explain', label: 'Expliquer les fonctions', desc: 'Rôle de chaque fonction, entrées/sorties, noms suggérés' },
  { id: 'structures', label: 'Structures & variables', desc: 'Déduire les structs, globales et types' },
  { id: 'bugs', label: 'Erreurs & vulnérabilités', desc: 'Débordements, entiers, format strings…' },
  { id: 'reconstruct', label: 'Reconstruction du code', desc: 'Proposition de code source lisible (hypothèses marquées)' },
  { id: 'report', label: 'Rapport d’analyse complet', desc: 'Documenter le fonctionnement du programme' },
  { id: 'custom', label: 'Question libre', desc: 'Votre propre consigne' },
];

export function ReversePage() {
  const { models, toast, model, setModel, settings } = useStore();
  // Modèle partagé avec la barre du haut : un seul modèle chargé en RAM à la fois.
  useEffect(() => {
    if (settings?.autoModel && models.length) setModel(pickModel('reverse', settings, models, model));
  }, [settings?.autoModel, settings?.modeModels?.reverse, models.length]);
  const [task, setTask] = useState<ReJob['task']>('explain');
  const [language, setLanguage] = useState<ReJob['language']>('auto');
  const [code, setCode] = useState('');
  const [fileName, setFileName] = useState<string | undefined>();
  const [custom, setCustom] = useState('');
  const [out, setOut] = useState('');
  const [job, setJob] = useState<string | null>(null);
  const [progress, setProgress] = useState<{ step: string; index: number; total: number } | null>(null);
  const jobRef = useRef<string | null>(null);

  useEffect(() => kron.re.onEvent((e: ReEvent) => {
    if (e.jobId !== jobRef.current) return;
    if (e.type === 'token') setOut((o) => o + e.content);
    if (e.type === 'progress') setProgress(e);
    if (e.type === 'done' || e.type === 'error') {
      if (e.type === 'error') toast(e.error, true);
      jobRef.current = null; setJob(null); setProgress(null);
    }
  }), []);

  async function importFile() {
    const files: any[] = await kron.dialog.attach();
    const f = files[0];
    if (!f) return;
    if (f.error) return toast(f.error, true);
    setCode(f.text);
    setFileName(f.name);
    if (/\.(asm|s)$/i.test(f.name)) setLanguage('asm'); else if (/\.(cpp|cc|hpp)$/i.test(f.name)) setLanguage('cpp'); else if (/\.(c|h)$/i.test(f.name)) setLanguage('c');
  }

  async function start() {
    if (!code.trim()) return toast('Collez ou importez du code à analyser.', true);
    const id = uid();
    jobRef.current = id;
    setJob(id);
    setOut('');
    await kron.re.analyze({ id, model, task, language, code, fileName, customPrompt: custom });
  }

  async function save() {
    const name = `analyse-${(fileName || 'code').replace(/\.[^.]+$/, '')}-${task}.md`;
    const header = `# Analyse reverse engineering — ${fileName || 'code collé'}\n\n- Modèle : ${model}\n- Tâche : ${TASKS.find((t) => t.id === task)?.label}\n- Date : ${new Date().toLocaleString('fr-FR')}\n\n> Analyse générée par un modèle local à partir de code décompilé. Les noms, types et intentions sont des hypothèses : le code source original ne peut pas être reconstitué à l’identique.\n\n---\n\n`;
    const p = await kron.dialog.save(name, header + out);
    if (p) toast(`Rapport enregistré : ${p}`);
  }

  const lines = code ? code.split('\n').length : 0;
  return (
    <div className="page" style={{ maxWidth: 1400 }}>
      <h2>Reverse Engineering</h2>
      <p className="lead">Analyse de pseudo-code Ghidra/IDA, de C/C++ ou d’assembleur par un modèle local. Rien ne quitte votre machine.</p>
      <div className="notice warn" style={{ marginBottom: 14 }}>
        La décompilation perd les noms, les types et les commentaires d’origine. KronAi propose des <b>hypothèses</b> et une reconstruction <b>plausible</b>, jamais le code source original exact.
      </div>
      <div className="grid g2" style={{ alignItems: 'start' }}>
        <div className="card">
          <div className="row wrap" style={{ marginBottom: 10 }}>
            <button className="btn" onClick={importFile}>📥 Importer un fichier</button>
            {fileName && <span className="pill mono">{fileName}</span>}
            <span className="small muted">{lines ? `${lines} lignes · ${(code.length / 1000).toFixed(1)}k car.` : ''}</span>
            <div className="spacer" />
            <select className="select" style={{ width: 130 }} value={language} onChange={(e) => setLanguage(e.target.value as any)}>
              <option value="auto">Auto</option><option value="c">C</option><option value="cpp">C++</option><option value="asm">Assembleur</option>
            </select>
          </div>
          <textarea className="textarea" rows={18} placeholder={'Collez ici le pseudo-code exporté depuis Ghidra (Fenêtre Decompile → Export, ou File → Export Program → C/C++)…\n\nundefined4 FUN_00401000(int param_1)\n{\n  ...'} value={code} onChange={(e) => { setCode(e.target.value); if (!e.target.value) setFileName(undefined); }} />
          <div className="grid g2" style={{ marginTop: 12 }}>
            {TASKS.map((t) => (
              <label key={t.id} className="row" style={{ alignItems: 'flex-start', cursor: 'pointer', padding: 8, borderRadius: 8, border: `1px solid ${task === t.id ? 'var(--accent)' : 'var(--line)'}`, background: task === t.id ? 'rgba(245,165,36,.06)' : 'transparent' }}>
                <input type="radio" checked={task === t.id} onChange={() => setTask(t.id)} style={{ marginTop: 3 }} />
                <span><b style={{ fontSize: 13 }}>{t.label}</b><br /><span className="small muted">{t.desc}</span></span>
              </label>
            ))}
          </div>
          {task === 'custom' && <textarea className="textarea" style={{ marginTop: 10, fontFamily: 'var(--sans)' }} rows={3} placeholder="Ex. : Quel algorithme de chiffrement cette fonction implémente-t-elle ?" value={custom} onChange={(e) => setCustom(e.target.value)} />}
          <div className="row" style={{ marginTop: 12 }}>
            <select className="select" value={model} onChange={(e) => setModel(e.target.value)}>
              {models.map((m) => <option key={m.name}>{m.name}</option>)}
            </select>
            {job ? <button className="btn danger" onClick={() => kron.re.cancel(job)}>■ Arrêter</button> : <button className="btn primary" disabled={!model || !code.trim()} onClick={start}>🔬 Analyser</button>}
          </div>
          {!models.some((m) => m.name.startsWith('deepseek-coder')) && <p className="small muted">deepseek-coder:6.7b n’est pas installé : téléchargez-le depuis « Gestion des modèles », ou utilisez qwen2.5-coder.</p>}
        </div>
        <div className="card" style={{ minHeight: 400 }}>
          <div className="row" style={{ marginBottom: 8 }}>
            <h3 style={{ margin: 0 }}>Résultat</h3>
            {progress && <span className="tag info">{progress.step}</span>}
            <div className="spacer" />
            <button className="btn sm" disabled={!out || !!job} onClick={() => navigator.clipboard.writeText(out)}>Copier</button>
            <button className="btn sm primary" disabled={!out || !!job} onClick={save}>💾 Enregistrer le rapport</button>
          </div>
          {progress && <div className="progress" style={{ marginBottom: 10 }}><div style={{ width: `${(progress.index / progress.total) * 100}%` }} /></div>}
          {out ? <Markdown text={out} streaming={!!job} /> : <div className="empty">Le résultat s’affichera ici en temps réel.<br /><span className="small">Les fichiers volumineux sont découpés par fonctions puis synthétisés.</span></div>}
        </div>
      </div>
      <div className="card" style={{ marginTop: 14 }}>
        <h3>🔗 Intégration Ghidra</h3>
        <p className="small muted" style={{ margin: 0 }}>
          Aujourd’hui : exportez le pseudo-code depuis Ghidra et importez-le ici. Pour une intégration directe, KronAi est déjà un client MCP générique. Ajoutez un serveur MCP Ghidra (par exemple GhidraMCP, ou votre propre serveur) dans <b>Paramètres → Serveurs MCP supplémentaires</b> : ses outils seront exposés à l’IA, avec confirmation pour toute action qui n’est pas annoncée comme lecture seule.
        </p>
      </div>
    </div>
  );
}
