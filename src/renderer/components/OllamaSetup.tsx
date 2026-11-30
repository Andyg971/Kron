import React, { useEffect, useRef, useState } from 'react';
import { kron } from '../api';
import { useStore } from '../App';
import type { OllamaSetup as Setup } from '../../shared/types';

/**
 * Affiché quand Ollama ne répond pas : propose son installation (gestionnaire de paquets
 * ou page officielle) puis son démarrage. Aucune installation sans clic ET confirmation.
 */
export function OllamaSetup() {
  const { ollama, refreshModels, go, toast } = useStore();
  const [st, setSt] = useState<Setup | null>(null);
  const [log, setLog] = useState<string[]>([]);
  const [busy, setBusy] = useState<'' | 'install' | 'start' | 'check'>('');
  const [hidden, setHidden] = useState(false);
  const logRef = useRef<HTMLPreElement | null>(null);

  const check = async (quiet = false) => {
    if (!quiet) setBusy('check');
    try { setSt(await kron.setup.status()); } finally { setBusy(''); }
  };

  useEffect(() => { check(true); }, []);
  useEffect(() => kron.setup.onEvent((e: any) => {
    if (e?.type === 'log') setLog((l) => [...l.slice(-300), e.text]);
  }), []);
  useEffect(() => { logRef.current?.scrollTo({ top: logRef.current.scrollHeight }); }, [log]);

  if (ollama.connected || hidden) return null;

  const run = async (what: 'install' | 'start') => {
    setBusy(what);
    setLog([]);
    try {
      const r = what === 'install' ? await kron.setup.install() : await kron.setup.start();
      toast(r.detail, !r.ok);
      await check(true);
      await refreshModels();
    } catch (e: any) {
      toast(String(e?.message || e), true);
    } finally {
      setBusy('');
    }
  };

  const inst = st?.installer;
  const working = busy === 'install' || busy === 'start';

  return (
    <div style={{ padding: '14px 26px 0', maxWidth: 940, margin: '0 auto', width: '100%', boxSizing: 'border-box' }}>
      <div className="card" style={{ borderColor: 'var(--accent)' }}>
        <div className="row" style={{ marginBottom: 8 }}>
          <h3 style={{ margin: 0 }}>⚠️ Ollama n’est pas disponible</h3>
          <div className="spacer" />
          <button className="btn ghost sm" onClick={() => setHidden(true)} title="Masquer jusqu’au prochain démarrage">✕</button>
        </div>

        {!st && <p className="small muted">Vérification en cours…</p>}

        {st && !st.installed && (
          <>
            <p style={{ marginTop: 0 }}>
              KronAi a besoin d’<b>Ollama</b> pour faire tourner les modèles d’IA sur votre machine. Il est gratuit, fonctionne 100 % hors ligne,
              et c’est lui qui exécute les modèles ; KronAi ne télécharge rien d’autre.
            </p>
            <div className="row wrap">
              {inst?.available && (
                <button className="btn primary" disabled={working} onClick={() => run('install')}>
                  {busy === 'install' ? '⏳ Installation…' : `⬇️ Installer Ollama avec ${inst.kind}`}
                </button>
              )}
              <button className="btn" disabled={working} onClick={() => kron.setup.downloadPage()}>🌐 Télécharger depuis ollama.com</button>
              <button className="btn ghost sm" disabled={working} onClick={() => check()}>{busy === 'check' ? '…' : '⟳ Revérifier'}</button>
            </div>
            {inst && (
              <div className="row wrap" style={{ marginTop: 10 }}>
                <span className="small muted">Commande {inst.available ? 'exécutée' : 'à lancer vous-même'} :</span>
                <code className="pill mono" style={{ userSelect: 'all' }}>{inst.command}</code>
                <button className="btn ghost sm" onClick={() => { navigator.clipboard.writeText(inst.command); toast('Commande copiée.'); }}>Copier</button>
              </div>
            )}
            {!inst?.available && inst?.kind !== 'script' && (
              <p className="small muted">{inst?.kind === 'winget' ? 'winget' : 'Homebrew'} n’a pas été trouvé sur cet ordinateur : utilisez le bouton de téléchargement.</p>
            )}
            <p className="small muted" style={{ marginBottom: 0 }}>
              Une confirmation vous sera demandée avant toute installation, et la commande affichée est la seule exécutée.
            </p>
          </>
        )}

        {st && st.installed && !st.running && (
          <>
            <p style={{ marginTop: 0 }}>
              Ollama est bien installé{st.version ? ` (version ${st.version})` : ''}, mais son service ne répond pas sur <code className="mono">127.0.0.1:11434</code>.
              {st.error ? <> <span className="small muted">({st.error})</span></> : null}
            </p>
            <div className="row wrap">
              <button className="btn primary" disabled={working} onClick={() => run('start')}>{busy === 'start' ? '⏳ Démarrage…' : '▶️ Démarrer Ollama'}</button>
              <button className="btn ghost sm" disabled={working} onClick={() => check()}>{busy === 'check' ? '…' : '⟳ Revérifier'}</button>
              <div className="spacer" />
              <button className="btn sm" onClick={() => go('models')}>🧠 Gestion des modèles</button>
            </div>
            <p className="small muted" style={{ marginBottom: 0 }}>
              {st.platform === 'win32'
                ? 'KronAi lance l’application Ollama (icône près de l’horloge). Vous pouvez aussi la démarrer depuis le menu Démarrer.'
                : 'KronAi lance l’application Ollama. Vous pouvez aussi l’ouvrir depuis le Launchpad.'}
            </p>
          </>
        )}

        {!!log.length && (
          <pre ref={logRef} className="mono" style={{ marginTop: 12, maxHeight: 220, overflow: 'auto', fontSize: 12, background: 'rgba(0,0,0,.25)', padding: 10, borderRadius: 8 }}>
            {log.join('\n')}
          </pre>
        )}
      </div>
    </div>
  );
}
