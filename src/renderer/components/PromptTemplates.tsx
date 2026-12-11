import React, { useEffect, useState } from 'react';
import { kron } from '../api';
import { cleanError } from '../errors';
import { fillTemplate, templateVars } from '../../shared/templates';
import type { PromptTemplate } from '../../shared/types';

interface Props {
  /** demande en cours d'écriture : peut être enregistrée comme modèle */
  draft: string;
  onUse: (text: string) => void;
  onClose: () => void;
  toast: (msg: string, err?: boolean) => void;
}

/** Panneau du composeur : choisir un modèle de demande, remplir ses {variables}, ou enregistrer la demande actuelle. */
export function PromptTemplates({ draft, onUse, onClose, toast }: Props) {
  const [list, setList] = useState<PromptTemplate[]>([]);
  const [picked, setPicked] = useState<PromptTemplate | null>(null);
  const [values, setValues] = useState<Record<string, string>>({});
  const [title, setTitle] = useState('');

  useEffect(() => { kron.prompts.list().then(setList).catch((e: any) => toast(cleanError(e), true)); }, []);

  function choose(p: PromptTemplate) {
    if (!templateVars(p.text).length) { onUse(p.text); return; }
    setPicked(p);
    setValues({});
  }

  async function saveDraft() {
    try {
      setList(await kron.prompts.save({ title, text: draft }));
      setTitle('');
      toast('Modèle enregistré. Écrivez {nom} dans un modèle pour créer une variable à remplir.');
    } catch (e: any) { toast(cleanError(e), true); }
  }

  async function remove(p: PromptTemplate) {
    if (!confirm(`Supprimer le modèle « ${p.title} » ?`)) return;
    try { setList(await kron.prompts.remove(p.id)); } catch (e: any) { toast(cleanError(e), true); }
  }

  if (picked) {
    const vars = templateVars(picked.text);
    return (
      <form className="slash-pop prompt-pop" onSubmit={(e) => { e.preventDefault(); onUse(fillTemplate(picked.text, values)); }}>
        <div className="prompt-pop-head"><b>{picked.title}</b><button type="button" className="btn ghost sm" onClick={() => setPicked(null)}>← Retour</button></div>
        {vars.map((v, i) => (
          <label key={v} className="prompt-var">
            <span>{v}</span>
            <input className="input" autoFocus={i === 0} value={values[v] ?? ''} onChange={(e) => setValues({ ...values, [v]: e.target.value })}
              onKeyDown={(e) => { if (e.key === 'Escape') onClose(); }} />
          </label>
        ))}
        <div className="row" style={{ justifyContent: 'flex-end' }}><button className="btn primary sm" type="submit">Insérer dans la demande</button></div>
      </form>
    );
  }

  return (
    <div className="slash-pop prompt-pop" role="listbox" onKeyDown={(e) => { if (e.key === 'Escape') onClose(); }}>
      <div className="prompt-pop-head"><b>Modèles de demandes</b><button type="button" className="btn ghost sm" onClick={onClose} aria-label="Fermer">✕</button></div>
      {list.length === 0 && <div className="small muted" style={{ padding: '4px 9px' }}>Aucun modèle.</div>}
      {list.map((p) => (
        <div key={p.id} className="prompt-item">
          <button type="button" onClick={() => choose(p)} title={p.text}><b>{p.title}</b><span className="muted">{p.text}</span></button>
          <button type="button" className="x" title="Supprimer ce modèle" onClick={() => remove(p)}>✕</button>
        </div>
      ))}
      {draft.trim() && (
        <div className="row" style={{ padding: '6px 4px 2px' }}>
          <input className="input" placeholder="Nom du modèle" value={title} onChange={(e) => setTitle(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); saveDraft(); } }} />
          <button type="button" className="btn sm" disabled={!title.trim()} onClick={saveDraft} title="Enregistre le texte actuel de la demande comme modèle">Enregistrer la demande</button>
        </div>
      )}
    </div>
  );
}
