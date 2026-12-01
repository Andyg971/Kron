import React, { useEffect, useState } from 'react';
import { kron } from '../api';
import { useStore } from '../App';
import type { ProviderInfo, ProviderTemplate } from '../../shared/types';

/**
 * Section « Connecteurs IA » : d'un coup d'œil, ce qui tourne en local et ce qui part en ligne.
 * KronAi reste local tant qu'aucune clé n'est enregistrée ici.
 */
export function ProvidersPage() {
  const { toast, models, ollama } = useStore();
  const [tpl, setTpl] = useState<ProviderTemplate[]>([]);
  const [list, setList] = useState<ProviderInfo[]>([]);
  const [open, setOpen] = useState<string | null>(null);
  const [key, setKey] = useState('');
  const [url, setUrl] = useState('');
  const [label, setLabel] = useState('');
  const [busy, setBusy] = useState(false);

  const refresh = () => kron.providers.list().then(setList).catch(() => {});
  useEffect(() => { kron.providers.templates().then(setTpl).catch(() => {}); refresh(); }, []);

  const configured = list.filter((p) => !p.local);
  const start = (t: ProviderTemplate) => { setOpen(t.id); setKey(''); setUrl(t.baseUrl); setLabel(t.label); };

  async function save(t: ProviderTemplate) {
    const existing = list.find((p) => p.id === t.id);
    if (!key.trim() && !existing?.hasKey) { toast('Collez votre clé pour continuer.', true); return; }
    setBusy(true);
    try {
      setList(await kron.providers.save({ id: t.id, label: label || t.label, kind: t.kind, baseUrl: url.trim(), key: key.trim() || undefined }));
      setKey(''); setOpen(null);
      const r = await kron.providers.test(t.id);
      toast(r.detail, !r.ok);
      await refresh();
    } catch (e: any) { toast(String(e?.message || e), true); } finally { setBusy(false); }
  }

  async function check(id: string) {
    setBusy(true);
    try { const r = await kron.providers.test(id); toast(r.detail, !r.ok); await refresh(); } finally { setBusy(false); }
  }

  async function del(p: ProviderInfo) {
    if (!window.confirm(`Supprimer ${p.label} et sa clé enregistrée ?`)) return;
    setList(await kron.providers.remove(p.id));
    toast('Connecteur supprimé.');
  }

  return (
    <div className="page">
      <div className="page-head">
        <h2>Connecteurs IA</h2>
        <span className="small muted">{configured.length ? `${configured.length} service${configured.length > 1 ? 's' : ''} en ligne · ` : ''}Ollama en local</span>
      </div>

      <div className="grid g2">
        <div className="card">
          <h3>🖥️ Sur votre ordinateur</h3>
          <div className="row" style={{ marginBottom: 6 }}>
            {ollama.connected ? <span className="tag ok">Ollama connecté</span> : <span className="tag err">Ollama non connecté</span>}
            <span className="tag">{models.length} modèle{models.length > 1 ? 's' : ''}</span>
          </div>
          <p className="small muted" style={{ marginBottom: 0 }}>
            Mode par défaut. Rien ne sort de la machine : ni vos fichiers, ni vos questions.
            Gratuit et utilisable hors connexion, mais limité par la mémoire de l’ordinateur.
          </p>
        </div>

        <div className="card">
          <h3>☁️ Services en ligne</h3>
          <p className="small muted">
            Optionnels, utiles surtout dans la section <b>Design</b> : les gros modèles y font une vraie différence.
          </p>
          <p className="small" style={{ marginBottom: 0 }}>
            <b>Ce que vous leur envoyez quitte votre ordinateur</b> et suit les conditions du service.
            KronAi l’indique à chaque fois que le moteur choisi n’est pas local.
          </p>
        </div>
      </div>

      {configured.length > 0 && (
        <div className="card">
          <h3>Services ajoutés</h3>
          {configured.map((p) => (
            <div key={p.id} className="row" style={{ padding: '10px 0', borderBottom: '1px solid var(--line)' }}>
              <div style={{ flex: 1 }}>
                <div>{p.label} {p.hasKey ? <span className="tag ok">clé enregistrée</span> : <span className="tag warn">sans clé</span>}</div>
                <div className="small muted mono">{p.baseUrl}{p.models.length ? ` · ${p.models.length} modèles` : ''}</div>
                {p.keyInClear && <div className="small" style={{ color: 'var(--warn)' }}>Ce système ne propose pas de chiffrement : la clé est stockée en clair dans votre dossier de données.</div>}
              </div>
              <button className="btn ghost sm" disabled={busy} onClick={() => check(p.id)}>Vérifier</button>
              <button className="btn ghost sm" disabled={busy} onClick={() => start(tpl.find((t) => t.id === p.id) || ({ ...p, keyUrl: '', hint: '' } as ProviderTemplate))}>Modifier</button>
              <button className="btn ghost sm" disabled={busy} onClick={() => del(p)}>Supprimer</button>
            </div>
          ))}
        </div>
      )}

      <div className="card">
        <h3>Ajouter un service</h3>
        <div className="row wrap">
          {tpl.filter((t) => !configured.some((p) => p.id === t.id)).map((t) => (
            <button key={t.id} className="btn ghost sm" onClick={() => start(t)}>＋ {t.label}</button>
          ))}
          {!tpl.some((t) => !configured.some((p) => p.id === t.id)) && <span className="small muted">Tous les services proposés sont déjà configurés.</span>}
        </div>

        {open && (() => {
          const t = tpl.find((x) => x.id === open) || ({ id: open, label: open, kind: 'openai', baseUrl: url, keyUrl: '', hint: '' } as ProviderTemplate);
          return (
            <div style={{ marginTop: 14, paddingTop: 14, borderTop: '1px solid var(--line)' }}>
              <div className="row wrap" style={{ marginBottom: 6 }}>
                <b>{t.label}</b>
                {t.keyUrl && <button className="btn ghost sm" onClick={() => kron.providers.keyPage(t.keyUrl)}>Obtenir une clé ↗</button>}
              </div>
              {t.hint && <p className="small muted" style={{ marginTop: 0 }}>{t.hint}</p>}
              {t.id === 'custom' && <input className="input" style={{ marginBottom: 6 }} placeholder="nom affiché" value={label} onChange={(e) => setLabel(e.target.value)} />}
              <input className="input mono" style={{ marginBottom: 6 }} placeholder="https://… adresse de base" value={url} onChange={(e) => setUrl(e.target.value)} />
              <input className="input mono" type="password" placeholder="clé d’API" value={key} onChange={(e) => setKey(e.target.value)} autoComplete="off" />
              <p className="small muted" style={{ margin: '8px 0 0' }}>
                La clé est chiffrée par votre système, reste sur cet ordinateur et n’est jamais transmise à un modèle.
              </p>
              <div className="row" style={{ marginTop: 8 }}>
                <div className="spacer" />
                <button className="btn ghost sm" onClick={() => { setOpen(null); setKey(''); }}>Annuler</button>
                <button className="btn primary sm" disabled={busy} onClick={() => save(t)}>Enregistrer et vérifier</button>
              </div>
            </div>
          );
        })()}
      </div>
    </div>
  );
}
