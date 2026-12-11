// Comparer deux versions d'un binaire : Ghidra décompile les deux, puis on liste les fonctions
// ajoutées, supprimées et modifiées. Pratique pour comprendre ce que corrige une mise à jour.
import React, { useRef, useState } from 'react';
import { kron, uid } from '../api';
import { cleanError } from '../errors';
import { diffFunctions, diffReport, lineDiff, type BinDiff } from '../../shared/bindiff';
import type { GhidraAnalysis, GhidraEvent } from '../../shared/types';

type Bin = { path: string; name: string; size: number; allowed: boolean; folder: string };

interface Props {
  ghidraReady: boolean;
  toast: (msg: string, err?: boolean) => void;
  /** envoie le rapport de différences dans la zone d'analyse de l'IA */
  onExplain: (report: string, fileName: string) => void;
  onAllow: (folder: string) => Promise<void>;
}

export function BinaryDiff({ ghidraReady, toast, onExplain, onAllow }: Props) {
  const [bins, setBins] = useState<[Bin | null, Bin | null]>([null, null]);
  const [step, setStep] = useState<string | null>(null);
  const [result, setResult] = useState<{ diff: BinDiff; a: GhidraAnalysis; b: GhidraAnalysis } | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const job = useRef<string | null>(null);
  const stopped = useRef(false);

  async function choose(i: 0 | 1) {
    const b: Bin | null = await kron.dialog.binary();
    if (!b) return;
    setBins(i === 0 ? [b, bins[1]] : [bins[0], b]);
    setResult(null);
  }

  /** Analyse en cache si possible, sinon décompilation Ghidra (attendue jusqu'au bout). */
  async function analysis(b: Bin, label: string): Promise<GhidraAnalysis> {
    const hit: GhidraAnalysis | null = await kron.ghidra.cached(b.path);
    if (hit) return hit;
    const id = uid();
    job.current = id;
    return new Promise((resolve, reject) => {
      const off = kron.ghidra.onEvent((e: GhidraEvent) => {
        if (e.jobId !== id) return;
        if (e.type === 'progress') setStep(`${label} : ${e.step}`);
        else { off(); job.current = null; if (e.type === 'done') resolve(e.analysis); else reject(new Error(e.error)); }
      });
      setStep(`${label} : démarrage de Ghidra…`);
      kron.ghidra.analyze({ id, binary: b.path }).catch((err: any) => { off(); reject(err); });
    });
  }

  async function run() {
    const [ba, bb] = bins;
    if (!ba || !bb) return;
    stopped.current = false;
    setResult(null);
    setOpen(null);
    try {
      const a = await analysis(ba, 'Ancienne version');
      if (stopped.current) return;
      const b = await analysis(bb, 'Nouvelle version');
      if (stopped.current) return;
      setStep('Comparaison des fonctions…');
      await new Promise((r) => setTimeout(r, 0));
      const diff = diffFunctions(a.decompiled, b.decompiled);
      setResult({ diff, a, b });
      toast(`${diff.modified.length} fonction(s) modifiée(s), ${diff.added.length} ajoutée(s), ${diff.removed.length} supprimée(s).`);
    } catch (e: any) {
      if (!stopped.current) toast(cleanError(e), true);
    } finally { setStep(null); }
  }

  function stop() {
    stopped.current = true;
    if (job.current) kron.ghidra.cancel(job.current);
  }

  function explain() {
    if (!result || !bins[0] || !bins[1]) return;
    onExplain(diffReport(result.diff, result.a.decompiled, result.b.decompiled, bins[0].name, bins[1].name), `${bins[0].name} → ${bins[1].name}`);
  }

  const fnCode = (list: GhidraAnalysis['decompiled'], addr: string) => list.find((f) => f.addr === addr)?.code || '';

  return (
    <div className="card" style={{ marginBottom: 14 }}>
      <h3>Comparer deux versions d’un binaire</h3>
      <p className="small muted" style={{ marginTop: 0 }}>Ghidra décompile l’ancienne et la nouvelle version, puis Kron montre les fonctions ajoutées, supprimées et modifiées. Pratique pour comprendre ce que change un correctif.</p>
      <div className="grid g2">
        {([0, 1] as const).map((i) => {
          const b = bins[i];
          return (
            <div key={i} className="row wrap">
              <button className="btn" disabled={!!step} onClick={() => choose(i)}>{i === 0 ? 'Ancienne version…' : 'Nouvelle version…'}</button>
              {b && <span className="pill mono" title={b.path}>{b.name}</span>}
              {b && !b.allowed && <button className="btn sm" onClick={async () => { await onAllow(b.folder); setBins(i === 0 ? [{ ...b, allowed: true }, bins[1]] : [bins[0], { ...b, allowed: true }]); }}>Autoriser son dossier</button>}
            </div>
          );
        })}
      </div>
      <div className="row" style={{ marginTop: 10 }}>
        {step ? <><span className="tag info">{step}</span><div className="spacer" /><button className="btn danger" onClick={stop}>■ Arrêter</button></>
          : <><div className="spacer" /><button className="btn primary" disabled={!ghidraReady || !bins[0] || !bins[1] || !bins[0].allowed || !bins[1].allowed} onClick={run}>Comparer</button></>}
      </div>
      {result && (
        <div style={{ marginTop: 12 }}>
          <div className="row wrap small">
            <span className="pill">{result.diff.unchanged} inchangées</span>
            <span className="pill">{result.diff.modified.length} modifiées</span>
            <span className="pill">{result.diff.added.length} ajoutées</span>
            <span className="pill">{result.diff.removed.length} supprimées</span>
            <div className="spacer" />
            <button className="btn sm primary" disabled={!result.diff.modified.length && !result.diff.added.length && !result.diff.removed.length} onClick={explain}>Faire expliquer les changements par l’IA</button>
          </div>
          <p className="small muted">Seules les fonctions décompilées sont comparées ({result.a.decompiled.length} et {result.b.decompiled.length} ; maximum réglable dans Paramètres → Ghidra). Les adresses sont ignorées : une fonction qui a seulement bougé compte comme inchangée.</p>
          {result.diff.modified.map((c) => {
            const k = c.addrA + c.addrB;
            return (
              <div key={k} className="bindiff-fn">
                <button className="bindiff-head" onClick={() => setOpen(open === k ? null : k)}>
                  <span className="mono">{c.nameA}{c.nameB !== c.nameA ? ` → ${c.nameB}` : ''}</span>
                  <span className="small muted">{Math.round(c.similarity * 100)} % identique · +{c.added} −{c.removed}</span>
                  <span className="muted">{open === k ? '▾' : '▸'}</span>
                </button>
                {open === k && (
                  <pre className="bindiff-code">{lineDiff(fnCode(result.a.decompiled, c.addrA), fnCode(result.b.decompiled, c.addrB)).map((l, i) => (
                    <div key={i} className={l.op === '+' ? 'add' : l.op === '-' ? 'del' : ''}>{l.op} {l.text}</div>
                  ))}</pre>
                )}
              </div>
            );
          })}
          {result.diff.added.length > 0 && <p className="small"><b>Ajoutées :</b> <span className="mono">{result.diff.added.map((f) => f.name).join(', ')}</span></p>}
          {result.diff.removed.length > 0 && <p className="small"><b>Supprimées :</b> <span className="mono">{result.diff.removed.map((f) => f.name).join(', ')}</span></p>}
        </div>
      )}
    </div>
  );
}
