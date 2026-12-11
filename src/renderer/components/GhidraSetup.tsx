import React, { useEffect, useRef, useState } from 'react';
import { kron } from '../api';
import { useStore } from '../App';
import type { GhidraInstallPlan } from '../../shared/types';

/**
 * Bandeau « Ghidra / Java manquent » : propose de tout installer en un clic.
 * Rien ne démarre sans clic ET confirmation native (la commande exacte y est affichée).
 */
export function GhidraSetup({ onDone }: { onDone?: () => void }) {
  const { toast } = useStore();
  const [plan, setPlan] = useState<GhidraInstallPlan | null>(null);
  const [log, setLog] = useState<string[]>([]);
  const [pct, setPct] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const logRef = useRef<HTMLPreElement | null>(null);

  const check = async () => { try { setPlan(await kron.ghsetup.plan()); } catch { /* hors ligne : on ne dit rien */ } };
  useEffect(() => { check(); }, []);
  useEffect(() => kron.ghsetup.onEvent((e: any) => {
    if (e?.type === 'log') setLog((l) => [...l.slice(-300), e.text]);
    if (e?.type === 'progress') setPct(e.pct);
  }), []);
  useEffect(() => { logRef.current?.scrollTo({ top: logRef.current.scrollHeight }); }, [log]);

  if (!plan || (!plan.needGhidra && !plan.needJava)) return null;

  const run = async () => {
    setBusy(true); setLog([]); setPct(null);
    try {
      const r = await kron.ghsetup.install();
      toast(r.detail, !r.ok);
      await check();
      onDone?.();
    } catch (e: any) {
      toast(String(e?.message || e), true);
    } finally {
      setBusy(false); setPct(null);
    }
  };

  const what = plan.needGhidra && plan.needJava ? 'Ghidra et Java' : plan.needGhidra ? 'Ghidra' : `Java ${plan.javaRequired}`;
  const manualJava = plan.needJava && !plan.javaInstaller.available;

  return (
    <div className="notice warn" style={{ marginBottom: 12 }}>
      <div style={{ fontWeight: 600, marginBottom: 6 }}>{what} {plan.needGhidra && plan.needJava ? 'ne sont pas installés' : 'n’est pas installé'}</div>
      <div className="small" style={{ marginBottom: 8 }}>
        {plan.needGhidra && <>Ghidra (outil gratuit de la NSA) décompile les binaires. </>}
        {plan.needJava && <>Il demande un <b>JDK {plan.javaRequired}</b>{plan.java ? <> — Java {plan.java} détecté, {plan.javaIsJre ? 'mais c’est un JRE' : 'trop ancien'}</> : <> — aucun Java détecté</>}. </>}
        L’installation télécharge {plan.needGhidra ? <>≈ 540 Mo dans <span className="mono">{plan.installDir}</span></> : 'le JDK'}
        {plan.needJava && !manualJava ? <> puis lance <span className="mono">{plan.javaInstaller.command}</span></> : null}. Une confirmation vous sera demandée.
      </div>
      <div className="row wrap">
        <button className="btn primary" disabled={busy} onClick={run}>{busy ? `Installation…${pct !== null && pct >= 0 ? ` ${pct} %` : ''}` : `Installer ${what}`}</button>
        {busy && <button className="btn ghost sm" onClick={() => kron.ghsetup.cancel()}>Annuler</button>}
        <button className="btn ghost sm" disabled={busy} onClick={check}>⟳ Revérifier</button>
      </div>
      {manualJava && <p className="small muted" style={{ marginBottom: 0 }}>{plan.javaInstaller.kind === 'none' ? 'Sous Linux, installez' : `${plan.javaInstaller.label} est introuvable : installez`} le JDK {plan.javaRequired} depuis adoptium.net, puis cliquez sur « Revérifier ».</p>}
      {!!log.length && (
        <pre ref={logRef} className="mono" style={{ marginTop: 10, maxHeight: 200, overflow: 'auto', fontSize: 12, background: 'rgba(0,0,0,.25)', padding: 10, borderRadius: 8 }}>{log.join('\n')}</pre>
      )}
    </div>
  );
}
