import React, { useEffect, useState } from 'react';
import { kron, fmtBytes, fmtDate, modelRole } from '../api';
import { useStore } from '../App';
import type { PullProgress, SystemStats } from '../../shared/types';

// « needGo » : mémoire à prévoir pour faire tourner le modèle confortablement.
const RECOMMENDED = [
  { name: 'qwen2.5:3b', role: 'Mode Rapide', size: '≈ 1,9 Go', needGo: 6 },
  { name: 'qwen2.5-coder:7b', role: 'Programmation', size: '≈ 4,7 Go', needGo: 10 },
  { name: 'qwen3:8b', role: 'Raisonnement et calcul', size: '≈ 5,2 Go', needGo: 10 },
  { name: 'deepseek-coder:6.7b', role: 'Reverse engineering', size: '≈ 3,8 Go', needGo: 8 },
  { name: 'devstral:24b', role: 'Design et code, le plus capable en local', size: '≈ 14 Go', needGo: 24 },
];

export function ModelsPage() {
  const { models, refreshModels, ollama, model, setModel, toast } = useStore();
  const [sys, setSys] = useState<SystemStats | null>(null);
  useEffect(() => { kron.system.stats().then(setSys).catch(() => {}); }, []);
  const ramGo = sys ? Math.round(sys.mem.total / 1e9) : 0;
  const [pulls, setPulls] = useState<Record<string, PullProgress>>({});
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    refreshModels();
    return kron.ollama.onPullProgress((p: PullProgress) => {
      setPulls((x) => ({ ...x, [p.model]: p }));
      if (p.done) {
        if (p.error) toast(`${p.model} : ${p.error}`, true); else toast(`${p.model} téléchargé ✔`);
        refreshModels();
        setTimeout(() => setPulls((x) => { const y = { ...x }; delete y[p.model]; return y; }), 1500);
      }
    });
  }, []);

  async function pull(m: string) {
    const n = m.trim();
    if (!n) return;
    if (!/^[\w.\-/:]+$/.test(n)) return toast('Nom de modèle invalide (ex. llama3.2:3b)', true);
    setPulls((x) => ({ ...x, [n]: { model: n, status: 'démarrage…' } }));
    await kron.ollama.pull(n);
    setName('');
  }

  async function del(m: string) {
    if (!confirm(`Supprimer définitivement le modèle « ${m} » d’Ollama ?\nIl faudra le retélécharger pour l’utiliser à nouveau.`)) return;
    setBusy(true);
    try { await kron.ollama.delete(m); toast(`${m} supprimé`); await refreshModels(); } catch (e: any) { toast(e.message, true); }
    setBusy(false);
  }

  const installed = new Set(models.map((m) => m.name));

  return (
    <div className="page">
      <div className="row" style={{ marginBottom: 18 }}>
        <div>
          <h2>Gestion des modèles</h2>
          <p className="lead" style={{ margin: 0 }}>Modèles réellement installés dans Ollama, détectés via l’API locale.</p>
        </div>
        <div className="spacer" />
        <span className="pill"><span className={`dot ${ollama.connected ? 'ok' : 'err'}`} />{ollama.connected ? `Ollama v${ollama.version} connecté` : 'Ollama hors ligne'}</span>
        <button className="btn" onClick={refreshModels}>⟳ Actualiser</button>
      </div>

      {!ollama.connected && (
        <div className="notice err" style={{ marginBottom: 16 }}>
          <strong>Ollama est injoignable sur localhost:11434.</strong> {ollama.error} Lancez l’application Ollama ou exécutez <code>ollama serve</code> dans un terminal.
        </div>
      )}

      <div className="card" style={{ marginBottom: 16 }}>
        <h3>Modèles installés <span className="tag">{models.length}</span></h3>
        {models.length === 0 ? <div className="empty">Aucun modèle détecté.</div> : (
          <table className="table">
            <thead><tr><th>Modèle</th><th>Usage</th><th>Taille</th><th>Détails</th><th>État</th><th>Outils</th><th /></tr></thead>
            <tbody>
              {models.map((m) => (
                <tr key={m.name}>
                  <td className="mono">{m.name} {m.name === model && <span className="tag info">actif</span>}</td>
                  <td>{modelRole(m.name) || <span className="muted">—</span>}</td>
                  <td>{fmtBytes(m.size)}</td>
                  <td className="small muted">{[m.parameterSize, m.quantization, m.family].filter(Boolean).join(' · ')}<br />modifié {fmtDate(m.modifiedAt)}</td>
                  <td>{m.loaded ? <span className="tag ok">chargé</span> : <span className="tag">installé · non chargé</span>}</td>
                  <td>{m.capabilities?.includes('tools') ? <span className="tag ok" title="Tool calling natif d’Ollama">natif</span> : <span className="tag warn" title="KronAi utilise un protocole texte de secours">texte</span>}{m.capabilities?.includes('thinking') && <span className="tag info" style={{ marginLeft: 4 }}>réflexion</span>}</td>
                  <td>
                    <div className="row" style={{ justifyContent: 'flex-end' }}>
                      {m.name !== model && <button className="btn sm" onClick={() => setModel(m.name)}>Utiliser</button>}
                      {m.loaded && <button className="btn sm ghost" onClick={async () => { await kron.ollama.unload(m.name); refreshModels(); }} title="Libérer la mémoire">Décharger</button>}
                      <button className="btn sm danger" disabled={busy} onClick={() => del(m.name)}>Supprimer</button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <div className="grid g2">
        <div className="card">
          <h3>Modèles prévus pour KronAi</h3>
          {RECOMMENDED.map((r) => (
            <div key={r.name} className="row" style={{ padding: '8px 0', borderBottom: '1px solid var(--line)' }}>
              <div style={{ flex: 1 }}>
                <div className="mono">{r.name}</div>
                <div className="small muted">{r.role} · {r.size}</div>
              </div>
              {installed.has(r.name) ? <span className="tag ok">installé</span> : pulls[r.name] ? null : (
                <button
                  className={ramGo && r.needGo > ramGo ? 'btn sm' : 'btn sm primary'}
                  disabled={!ollama.connected}
                  title={ramGo && r.needGo > ramGo ? `Ce modèle demande environ ${r.needGo} Go ; cet ordinateur en a ${ramGo}. Il tournera très lentement, voire pas du tout.` : undefined}
                  onClick={() => {
                    if (ramGo && r.needGo > ramGo && !window.confirm(`${r.name} demande environ ${r.needGo} Go de mémoire, cet ordinateur en a ${ramGo}.\n\nLe téléchargement fait ${r.size.replace('≈ ', '')} et le modèle risque d’être inutilisable ici.\n\nTélécharger quand même ?`)) return;
                    pull(r.name);
                  }}
                >Télécharger</button>
              )}
            </div>
          ))}
          <p className="small muted" style={{ marginBottom: 0 }}>
            {ramGo ? `Cet ordinateur dispose de ${ramGo} Go de mémoire : comptez environ le double de la taille du modèle pour qu’il tourne à l’aise. ` : ''}
            KronAi décharge automatiquement l’ancien modèle quand vous en changez (réglable dans Paramètres).
          </p>
        </div>
        <div className="card">
          <h3>Télécharger un autre modèle</h3>
          <div className="row">
            <input className="input mono" placeholder="ex. llama3.2:3b, mistral:7b, phi4…" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && pull(name)} />
            <button className="btn primary" disabled={!ollama.connected || !name.trim()} onClick={() => pull(name)}>Télécharger</button>
          </div>
          <p className="small muted">Noms disponibles sur ollama.com/library. Le téléchargement est fait par Ollama lui-même.</p>
          {Object.values(pulls).map((p) => (
            <div key={p.model} style={{ marginTop: 10 }}>
              <div className="row small"><span className="mono">{p.model}</span><span className="muted">{p.status}</span><div className="spacer" />{p.total ? `${fmtBytes(p.completed)} / ${fmtBytes(p.total)}` : ''}<button className="btn sm ghost" onClick={() => kron.ollama.pullCancel(p.model)}>Annuler</button></div>
              <div className="progress" style={{ marginTop: 4 }}><div style={{ width: p.total ? `${((p.completed || 0) / p.total) * 100}%` : '5%' }} /></div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
