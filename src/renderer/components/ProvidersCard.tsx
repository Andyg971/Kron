import React, { useEffect, useState } from 'react';
import { kron } from '../api';
import { useStore } from '../App';
import type { ProviderInfo, ProviderTemplate } from '../../shared/types';

/**
 * Réglages des connecteurs IA. KronAi reste local par défaut :
 * tant qu'aucune clé n'est enregistrée ici, rien ne sort de l'ordinateur.
 */
export function ProvidersCard() {
  const { toast } = useStore();
  const [tpl, setTpl] = useState<ProviderTemplate[]>([]);
  const [list, setList] = useState<ProviderInfo[]>([]);
  const [open, setOpen] = useState<string | null>(null);
  const [key, setKey] = useState('');
  const [url, setUrl] = useState('');
  const [label, setLabel] = useState('');
  const [busy, setBusy] = useState(false);

  const refresh = () => kron.providers.list().then(setList).catch(() => {});
  useEffect(() => { kron.providers.templates().then(setTpl).catch(() => {}); refresh(); }, []);

  const start = (t: ProviderTemplate) => {
    setOpen(t.id); setKey(''); setUrl(t.baseUrl); setLabel(t.label);
  };

  async function save(t: ProviderTemplate) {
    if (!key.trim() && !list.find((p) => p.id === t.id)?.hasKey) { toast('Collez votre clé.', true); return; }
    setBusy(true);
    try {
      setList(await kron.providers.save({ id: t.id, label: label || t.label, kind: t.kind, baseUrl: url.trim(), key: key.trim() || undefined }));
      setKey(''); setOpen(null);
      const r = await kron.providers.test(t.id);
      toast(r.detail, !r.ok);
      await refresh();
    } catch (e: any) {
      toast(String(e?.message || e), true);
    } finally { setBusy(false); }
  }

  async function check(id: string) {
    setBusy(true);
    try { const r = await kron.providers.test(id); toast(r.detail, !r.ok); await refresh(); }
    finally { setBusy(false); }
  }

  async function del(p: ProviderInfo) {
    if (!window.confirm(`Supprimer ${p.label} et sa clé ?`)) return;
    setList(await kron.providers.remove(p.id));
    toast('Connecteur supprimé.');
  }

  const configured = list.filter((p) => !p.local);

  return (
    <div className="card">
      <h3>Connecteurs IA</h3>
      <p className="small muted">
        KronAi fonctionne en local avec Ollama. Vous pouvez ajouter ici des services en ligne, utiles surtout pour le design,
        où les gros modèles font une vraie différence. <b>Ce que vous envoyez à un service en ligne quitte votre ordinateur</b> et
        suit les conditions de ce service. Les clés sont chiffrées par votre système et ne sont jamais envoyées à un modèle.
      </p>

      {configured.map((p) => (
        <div key={p.id} className="row" style={{ padding: '8px 0', borderBottom: '1px solid var(--line)' }}>
          <div style={{ flex: 1 }}>
            <div>{p.label} {p.hasKey ? <span className="tag ok">clé enregistrée</span> : <span className="tag warn">sans clé</span>}</div>
            <div className="small muted mono">{p.baseUrl}{p.models.length ? ` · ${p.models.length} modèles` : ''}</div>
            {p.keyInClear && <div className="small" style={{ color: 'var(--warn)' }}>Ce système ne propose pas de chiffrement : la clé est stockée en clair dans votre dossier de données.</div>}
          </div>
          <button className="btn ghost sm" disabled={busy} onClick={() => check(p.id)}>Vérifier</button>
          <button className="btn ghost sm" disabled={busy} onClick={() => start(tpl.find((t) => t.id === p.id) || { ...p, keyUrl: '', hint: '' } as ProviderTemplate)}>Modifier</button>
          <button className="btn ghost sm" disabled={busy} onClick={() => del(p)}>Supprimer</button>
        </div>
      ))}

      <div className="row wrap" style={{ marginTop: 10 }}>
        {tpl.filter((t) => !configured.some((p) => p.id === t.id)).map((t) => (
          <button key={t.id} className="btn ghost sm" onClick={() => start(t)}>＋ {t.label}</button>
        ))}
      </div>

      {open && (() => {
        const t = tpl.find((x) => x.id === open)!;
        return (
          <div style={{ marginTop: 12, paddingTop: 12, borderTop: '1px solid var(--line)' }}>
            <div className="row wrap" style={{ marginBottom: 6 }}>
              <b>{t.label}</b>
              {t.keyUrl && <button className="btn ghost sm" onClick={() => kron.providers.keyPage(t.keyUrl)}>Obtenir une clé ↗</button>}
            </div>
            {t.hint && <p className="small muted" style={{ marginTop: 0 }}>{t.hint}</p>}
            {t.id === 'custom' && <input className="input" style={{ marginBottom: 6 }} placeholder="nom affiché" value={label} onChange={(e) => setLabel(e.target.value)} />}
            <input className="input mono" style={{ marginBottom: 6 }} placeholder="https://… adresse de base" value={url} onChange={(e) => setUrl(e.target.value)} />
            <input className="input mono" type="password" placeholder="clé d’API" value={key} onChange={(e) => setKey(e.target.value)} autoComplete="off" />
            <div className="row" style={{ marginTop: 8 }}>
              <div className="spacer" />
              <button className="btn ghost sm" onClick={() => { setOpen(null); setKey(''); }}>Annuler</button>
              <button className="btn primary sm" disabled={busy} onClick={() => save(t)}>Enregistrer et vérifier</button>
            </div>
          </div>
        );
      })()}
    </div>
  );
}
