import React, { useEffect, useState } from 'react';
import { kron } from '../api';
import { useStore } from '../App';
import { firstChatModel } from '../modelPick';
import { isCloudModel } from '../../shared/cloud';
import type { EngineChoice, ProviderInfo } from '../../shared/types';

/**
 * Choix du moteur : Ollama en local (par défaut) ou une API en ligne configurée dans Paramètres.
 * Affiche clairement quand la demande sortira de l'ordinateur.
 */
export function EngineSelect({ value, onChange }: { value: EngineChoice; onChange: (v: EngineChoice) => void }) {
  const { models } = useStore();
  const [provs, setProvs] = useState<ProviderInfo[]>([]);

  useEffect(() => { kron.providers.list().then(setProvs).catch(() => {}); }, []);

  const current = provs.find((p) => p.id === value.providerId);
  const local = !current || current.local;
  const choices = local ? models.map((m) => m.name) : (current?.models || []);

  const pick = (providerId: string) => {
    const p = provs.find((x) => x.id === providerId);
    const first = p?.local ? (firstChatModel(models)?.name || '') : (p?.defaultModel || p?.models?.[0] || '');
    onChange({ providerId, model: first });
  };

  return (
    <div className="row wrap" style={{ gap: 8 }}>
      <select className="input" style={{ maxWidth: 210 }} value={value.providerId} onChange={(e) => pick(e.target.value)}>
        {provs.filter((p) => p.local || p.hasKey).map((p) => (
          <option key={p.id} value={p.id}>{p.label}{p.local ? '' : ' (en ligne)'}</option>
        ))}
      </select>
      {choices.length ? (
        <select className="input mono" style={{ maxWidth: 260 }} value={value.model} onChange={(e) => onChange({ ...value, model: e.target.value })}>
          {!choices.includes(value.model) && value.model && <option value={value.model}>{value.model}</option>}
          {choices.map((m) => <option key={m} value={m}>{m}</option>)}
        </select>
      ) : (
        <input className="input mono" style={{ maxWidth: 260 }} placeholder="nom du modèle" value={value.model} onChange={(e) => onChange({ ...value, model: e.target.value })} />
      )}
      {(!local || isCloudModel(value.model)) && <span className="tag warn" title="La demande et le résultat passent par le service en ligne choisi.">sort de l’ordinateur</span>}
    </div>
  );
}
