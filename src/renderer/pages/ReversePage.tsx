import { GhidraSetup } from '../components/GhidraSetup';
import { BinaryDiff } from '../components/BinaryDiff';
import React, { useEffect, useRef, useState } from 'react';
import { fmtBytes, kron, uid } from '../api';
import { useStore } from '../App';
import { Markdown } from '../components/Markdown';
import type { GhidraAnalysis, GhidraEvent, GhidraStatus, ReEvent, ReJob } from '../../shared/types';
import { pickModel } from '../modelPick';
import { ChatPage } from './ChatPage';
import { Icon } from '../components/Icon';

const TASKS: { id: ReJob['task']; label: string; desc: string }[] = [
  { id: 'explain', label: 'Expliquer les fonctions', desc: 'Rôle de chaque fonction, entrées/sorties, noms suggérés' },
  { id: 'structures', label: 'Structures & variables', desc: 'Déduire les structs, globales et types' },
  { id: 'bugs', label: 'Erreurs & vulnérabilités', desc: 'Débordements, entiers, format strings…' },
  { id: 'reconstruct', label: 'Reconstruction du code', desc: 'Proposition de code source lisible (hypothèses marquées)' },
  { id: 'report', label: 'Rapport d’analyse complet', desc: 'Documenter le fonctionnement du programme' },
  { id: 'custom', label: 'Question libre', desc: 'Votre propre consigne' },
];

type Bin = { path: string; name: string; size: number; allowed: boolean; folder: string };

/** Pseudo-code C d'une analyse Ghidra, prêt à être donné au modèle. */
function buildCode(a: GhidraAnalysis, pick: string, maxChars: number): string {
  const head = `// ${a.program.name || a.binary}\n`
    + `// Format : ${a.program.format || '?'} — architecture : ${a.program.language || '?'}`
    + `${a.program.compiler ? ` — compilateur : ${a.program.compiler}` : ''}\n`
    + `// ${a.functions.length} fonctions détectées, ${a.decompiled.length} décompilées par Ghidra${a.program.md5 ? `\n// MD5 : ${a.program.md5}` : ''}\n\n`;
  const list = pick === '*' ? a.decompiled : a.decompiled.filter((d) => d.name === pick);
  let out = '';
  let skipped = 0;
  for (const d of list) {
    const block = `//== ${d.name} @ ${d.addr}\n${d.code.trim()}\n\n`;
    if (out.length + block.length > maxChars) { skipped++; continue; }
    out += block;
  }
  if (skipped) out += `// … ${skipped} fonction(s) non incluses pour tenir dans la fenêtre de contexte.\n// Analysez-les une par une en les choisissant dans la liste.\n`;
  return head + out;
}

function buildStrings(a: GhidraAnalysis, max = 1200): string {
  return `// Chaînes de caractères trouvées par Ghidra dans ${a.program.name || a.binary}\n`
    + `// ${a.strings.length} au total${a.strings.length > max ? `, ${max} affichées` : ''}\n\n`
    + a.strings.slice(0, max).map((s) => `${s.addr}  ${s.text}`).join('\n');
}

export function ReversePage({ active }: { active: boolean }) {
  const { models, toast, model, setModel, settings, saveSettings, go } = useStore();
  // Deux façons de travailler : analyser du pseudo-code collé, ou laisser l'agent inspecter les fichiers (Desktop Commander).
  const [tab, setTab] = useState<'analyse' | 'agent'>('analyse');
  const [agentConv, setAgentConv] = useState<string | null>(null);
  // Modèle partagé avec la barre du haut : un seul modèle chargé en RAM à la fois.
  useEffect(() => {
    if (active && tab === 'analyse' && settings?.autoModel && models.length) setModel(pickModel('reverse', settings, models, model));
  }, [active, tab, settings?.autoModel, settings?.modeModels?.reverse, models.length]);

  const [task, setTask] = useState<ReJob['task']>('explain');
  const [language, setLanguage] = useState<ReJob['language']>('auto');
  const [code, setCode] = useState('');
  const [fileName, setFileName] = useState<string | undefined>();
  const [custom, setCustom] = useState('');
  const [out, setOut] = useState('');
  const [job, setJob] = useState<string | null>(null);
  const [progress, setProgress] = useState<{ step: string; index: number; total: number } | null>(null);
  const jobRef = useRef<string | null>(null);

  // --- Ghidra
  const [gh, setGh] = useState<GhidraStatus | null>(null);
  const [bin, setBin] = useState<Bin | null>(null);
  const [analysis, setAnalysis] = useState<GhidraAnalysis | null>(null);
  const [gjob, setGjob] = useState<string | null>(null);
  const [gstep, setGstep] = useState<{ step: string; pct?: number } | null>(null);
  const [pick, setPick] = useState('*');
  const gjobRef = useRef<string | null>(null);

  const detect = async (force = false) => setGh(await kron.ghidra.status(force));
  useEffect(() => { detect(); }, []);

  useEffect(() => kron.re.onEvent((e: ReEvent) => {
    if (e.jobId !== jobRef.current) return;
    if (e.type === 'token') setOut((o) => o + e.content);
    if (e.type === 'progress') setProgress(e);
    if (e.type === 'done' || e.type === 'error') {
      if (e.type === 'error') toast(e.error, true);
      jobRef.current = null; setJob(null); setProgress(null);
    }
  }), []);

  useEffect(() => kron.ghidra.onEvent((e: GhidraEvent) => {
    if (e.jobId !== gjobRef.current) return;
    if (e.type === 'progress') setGstep(e);
    if (e.type === 'done') {
      setAnalysis(e.analysis);
      setPick('*');
      gjobRef.current = null; setGjob(null); setGstep(null);
      const n = e.analysis.decompiled.length;
      toast(`Ghidra : ${e.analysis.functions.length} fonctions, ${n} décompilées en ${Math.round(e.analysis.ms / 1000)} s.`);
      setCode(buildCode(e.analysis, '*', 60_000));
      setFileName(e.analysis.program.name || undefined);
      setLanguage('c');
    }
    if (e.type === 'error') { toast(e.error, true); gjobRef.current = null; setGjob(null); setGstep(null); }
  }), []);

  async function chooseBinary() {
    const b: Bin | null = await kron.dialog.binary();
    if (!b) return;
    setBin(b);
    setAnalysis(null);
    const hit = await kron.ghidra.cached(b.path);
    if (hit) { setAnalysis(hit); toast('Analyse déjà en cache : aucune relance nécessaire.'); }
  }

  async function allowFolder() {
    if (!bin || !settings) return;
    await saveSettings({ allowedFolders: [...settings.allowedFolders, bin.folder] });
    setBin({ ...bin, allowed: true });
    toast(`Dossier autorisé : ${bin.folder}`);
  }

  async function runGhidra(force = false) {
    if (!bin) return;
    const id = uid();
    gjobRef.current = id;
    setGjob(id);
    setGstep({ step: 'Démarrage de Ghidra…' });
    await kron.ghidra.analyze({ id, binary: bin.path, force });
  }

  async function importFile() {
    const files: any[] = await kron.dialog.attach();
    const f = files[0];
    if (!f) return;
    if (f.error) return toast(f.error, true);
    if (f.image) return toast('Image : collez-la plutôt dans le Chat, un modèle de vision lira son texte.', true);
    setCode(f.text);
    setFileName(f.name);
    if (/\.(asm|s)$/i.test(f.name)) setLanguage('asm'); else if (/\.(cpp|cc|hpp)$/i.test(f.name)) setLanguage('cpp'); else if (/\.(c|h)$/i.test(f.name)) setLanguage('c');
  }

  async function start() {
    if (!code.trim()) return toast('Collez du code, importez un fichier ou décompilez un binaire.', true);
    const id = uid();
    jobRef.current = id;
    setJob(id);
    setOut('');
    await kron.re.analyze({ id, model, task, language, code, fileName, customPrompt: custom });
  }

  async function save() {
    const name = `analyse-${(fileName || 'code').replace(/\.[^.]+$/, '')}-${task}.md`;
    const header = `# Analyse reverse engineering — ${fileName || 'code collé'}\n\n- Modèle : ${model}\n- Tâche : ${TASKS.find((t) => t.id === task)?.label}\n- Date : ${new Date().toLocaleString('fr-FR')}\n`
      + (analysis ? `- Binaire : ${analysis.binary}\n- Format : ${analysis.program.format || '?'} / ${analysis.program.language || '?'}${analysis.program.md5 ? `\n- MD5 : ${analysis.program.md5}` : ''}\n- Décompilation : Ghidra ${gh?.version || ''} (${analysis.decompiled.length}/${analysis.functions.length} fonctions)\n` : '')
      + `\n> Analyse générée par un modèle local à partir de code décompilé. Les noms, types et intentions sont des hypothèses : le code source original ne peut pas être reconstitué à l’identique.\n\n---\n\n`;
    const p = await kron.dialog.save(name, header + out);
    if (p) toast(`Rapport enregistré : ${p}`);
  }

  const lines = code ? code.split('\n').length : 0;
  const busy = !!gjob;

  const tabs = (
    <div className="seg" role="tablist" aria-label="Mode de travail">
      <button type="button" className={tab === 'analyse' ? 'on' : ''} onClick={() => setTab('analyse')}><Icon name="search" size={14} /> Analyse de code</button>
      <button type="button" className={tab === 'agent' ? 'on' : ''} onClick={() => setTab('agent')} title="L’IA inspecte vos binaires et fichiers avec Desktop Commander"><Icon name="wrench" size={14} /> Agent (Desktop Commander)</button>
    </div>
  );
  if (tab === 'agent') {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 }}>
        <div className="row" style={{ padding: '14px 26px 0', flexShrink: 0 }}>{tabs}</div>
        <div style={{ flex: 1, minHeight: 0 }}>
          <ChatPage active={active} mode="reverse" conversationId={agentConv} onConversation={setAgentConv} pendingAttach={null} clearAttach={() => {}} />
        </div>
      </div>
    );
  }

  return (
    <div className="page" style={{ maxWidth: 1400 }}>
      <div className="row wrap" style={{ justifyContent: 'space-between', gap: 12 }}>
        <h2 style={{ margin: 0 }}>Reverse Engineering</h2>
        {tabs}
      </div>
      <p className="lead">Décompilation d’un binaire avec Ghidra, puis analyse du pseudo-code par un modèle local. Rien ne quitte votre machine.</p>

      {/* ---------- Ghidra ---------- */}
      <div className="card" style={{ marginBottom: 14 }}>
        <div className="row wrap" style={{ marginBottom: 10 }}>
          <h3 style={{ margin: 0 }}>Décompiler un binaire avec Ghidra</h3>
          {gh && (gh.found
            ? <span className="tag ok" title={gh.dir}>Ghidra {gh.version || ''} détecté</span>
            : <span className="tag err">Ghidra introuvable</span>)}
          {gh?.found && gh.java === null && <span className="tag warn" title="analyzeHeadless a besoin d’un JDK">Java non détecté</span>}
          <div className="spacer" />
          <button className="btn ghost sm" onClick={() => detect(true)}>⟳ Redétecter</button>
        </div>

        <GhidraSetup onDone={() => detect(true)} />
        {gh && !gh.found && (
          <p className="small muted" style={{ marginTop: 0 }}>
            Déjà installé ailleurs ? Indiquez son dossier dans <a href="#" onClick={(e) => { e.preventDefault(); go('settings'); }}>Paramètres → Ghidra</a> (celui qui contient <code className="mono">support/analyzeHeadless</code>).
          </p>
        )}

        <div className="row wrap">
          <button className="btn" disabled={busy} onClick={chooseBinary}>Choisir un binaire…</button>
          {bin && <span className="pill mono" title={bin.path}>{bin.name} · {fmtBytes(bin.size)}</span>}
          {bin && !bin.allowed && <button className="btn sm" onClick={allowFolder}>Autoriser son dossier</button>}
          <div className="spacer" />
          {busy
            ? <button className="btn danger" onClick={() => kron.ghidra.cancel(gjob!)}>■ Arrêter Ghidra</button>
            : <button className="btn primary" disabled={!bin || !bin.allowed || !gh?.found} onClick={() => runGhidra(!!analysis)}>
              {analysis ? '↻ Relancer la décompilation' : 'Décompiler'}
            </button>}
        </div>

        {bin && !bin.allowed && (
          <p className="small muted">Ce fichier est hors des dossiers autorisés. Kron ne lit rien en dehors : autorisez son dossier pour continuer.</p>
        )}

        {gstep && (
          <>
            <div className="row" style={{ marginTop: 10 }}><span className="tag info">{gstep.step}</span></div>
            <div className="progress" style={{ marginTop: 8 }}><div style={{ width: `${Math.round((gstep.pct ?? 0.15) * 100)}%` }} /></div>
            <p className="small muted">L’analyse d’un binaire prend de 1 à 10 minutes selon sa taille. Vous pouvez continuer à utiliser Kron pendant ce temps.</p>
          </>
        )}

        {analysis && !busy && (
          <div style={{ marginTop: 12 }}>
            <div className="row wrap small">
              <span className="pill">{analysis.program.format || 'format ?'}</span>
              <span className="pill">{analysis.program.language || 'architecture ?'}</span>
              <span className="pill">{analysis.functions.length} fonctions</span>
              <span className="pill">{analysis.decompiled.length} décompilées</span>
              <span className="pill">{analysis.strings.length} chaînes</span>
              {analysis.program.md5 && <span className="pill mono" title="Empreinte du fichier">MD5 {analysis.program.md5.slice(0, 12)}…</span>}
            </div>
            {!!analysis.notes.length && <p className="small muted">{analysis.notes.join(' · ')}</p>}
            <div className="row wrap" style={{ marginTop: 10 }}>
              <select className="select" style={{ maxWidth: 420 }} value={pick} onChange={(e) => setPick(e.target.value)}>
                <option value="*">Toutes les fonctions décompilées ({analysis.decompiled.length})</option>
                {analysis.decompiled.map((d) => (
                  <option key={d.addr} value={d.name}>{d.name} — {d.code.split('\n').length} lignes</option>
                ))}
              </select>
              <button className="btn sm primary" onClick={() => {
                setCode(buildCode(analysis, pick, pick === '*' ? 60_000 : 200_000));
                setFileName(analysis.program.name || bin?.name);
                setLanguage('c');
              }}>Mettre dans la zone d’analyse</button>
              <button className="btn sm" disabled={!analysis.strings.length} onClick={() => { setCode(buildStrings(analysis)); setFileName((analysis.program.name || 'binaire') + '-chaines'); }}>Voir les chaînes</button>
              <button className="btn sm" onClick={async () => {
                const p = await kron.dialog.save(`${(analysis.program.name || 'binaire').replace(/\.[^.]+$/, '')}-ghidra.txt`, buildCode(analysis, '*', 4_000_000));
                if (p) toast(`Pseudo-code enregistré : ${p}`);
              }}>Exporter le pseudo-code</button>
            </div>
            <p className="small muted" style={{ marginBottom: 0 }}>
              L’IA peut aussi interroger ce binaire elle-même depuis le Chat : les outils <code className="mono">ghidra_analyze</code>,{' '}
              <code className="mono">ghidra_functions</code>, <code className="mono">ghidra_decompile</code> et <code className="mono">ghidra_strings</code> sont
              exposés dès que Ghidra est détecté (lecture seule).
            </p>
          </div>
        )}
      </div>

      <BinaryDiff ghidraReady={!!gh?.found} toast={toast}
        onAllow={async (folder) => { if (settings) { await saveSettings({ allowedFolders: [...settings.allowedFolders, folder] }); toast(`Dossier autorisé : ${folder}`); } }}
        onExplain={(report, name) => {
          setCode(report);
          setFileName(name);
          setLanguage('c');
          setTask('custom');
          setCustom('Compare l’ancienne et la nouvelle version de ce binaire : pour chaque fonction modifiée ou ajoutée, explique ce qui change et pourquoi (correctif de bug, faille de sécurité corrigée, nouvelle fonctionnalité…). Termine par un résumé de ce que corrige la mise à jour.');
          toast('Différences placées dans la zone d’analyse : lancez « Analyser ».');
        }} />

      <div className="notice warn" style={{ marginBottom: 14 }}>
        La décompilation perd les noms, les types et les commentaires d’origine. Kron propose des <b>hypothèses</b> et une reconstruction <b>plausible</b>, jamais le code source original exact.
      </div>

      <div className="grid g2" style={{ alignItems: 'start' }}>
        <div className="card">
          <div className="row wrap" style={{ marginBottom: 10 }}>
            <button className="btn" onClick={importFile}>Importer un fichier texte</button>
            {fileName && <span className="pill mono">{fileName}</span>}
            <span className="small muted">{lines ? `${lines} lignes · ${(code.length / 1000).toFixed(1)}k car.` : ''}</span>
            <div className="spacer" />
            <select className="select" style={{ width: 130 }} value={language} onChange={(e) => setLanguage(e.target.value as any)}>
              <option value="auto">Auto</option><option value="c">C</option><option value="cpp">C++</option><option value="asm">Assembleur</option>
            </select>
          </div>
          <textarea className="textarea" rows={18} placeholder={'Décompilez un binaire ci-dessus, ou collez ici du pseudo-code Ghidra / IDA…\n\nundefined4 FUN_00401000(int param_1)\n{\n  ...'} value={code} onChange={(e) => { setCode(e.target.value); if (!e.target.value) setFileName(undefined); }} />
          <div className="grid g2" style={{ marginTop: 12 }}>
            {TASKS.map((t) => (
              <label key={t.id} className="row" style={{ alignItems: 'flex-start', cursor: 'pointer', padding: 8, borderRadius: 8, border: `1px solid ${task === t.id ? 'var(--accent)' : 'var(--line)'}`, background: task === t.id ? 'color-mix(in srgb, var(--accent) 8%, transparent)' : 'transparent' }}>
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
            {job ? <button className="btn danger" onClick={() => kron.re.cancel(job)}>■ Arrêter</button> : <button className="btn primary" disabled={!model || !code.trim()} onClick={start}>Analyser</button>}
          </div>
          {!models.some((m) => m.name.startsWith('deepseek-coder')) && <p className="small muted">deepseek-coder:6.7b n’est pas installé : téléchargez-le depuis « Gestion des modèles », ou utilisez qwen2.5-coder.</p>}
        </div>
        <div className="card" style={{ minHeight: 400 }}>
          <div className="row" style={{ marginBottom: 8 }}>
            <h3 style={{ margin: 0 }}>Résultat</h3>
            {progress && <span className="tag info">{progress.step}</span>}
            <div className="spacer" />
            <button className="btn sm" disabled={!out || !!job} onClick={() => navigator.clipboard.writeText(out)}>Copier</button>
            <button className="btn sm primary" disabled={!out || !!job} onClick={save}>Enregistrer le rapport</button>
          </div>
          {progress && <div className="progress" style={{ marginBottom: 10 }}><div style={{ width: `${(progress.index / progress.total) * 100}%` }} /></div>}
          {out ? <Markdown text={out} streaming={!!job} /> : <div className="empty">Le résultat s’affichera ici en temps réel.<br /><span className="small">Les fichiers volumineux sont découpés par fonctions puis synthétisés.</span></div>}
        </div>
      </div>
    </div>
  );
}
