import React, { useEffect, useMemo, useRef, useState } from 'react';
import { kron } from '../api';
import { useStore } from '../App';
import { EngineSelect } from '../components/EngineSelect';
import type { DesignStyle, EngineChoice } from '../../shared/types';

type Kind = 'web' | 'svg';
type View = 'apercu' | 'code';

const EXAMPLES: Record<Kind, { label: string; prompt: string; format: string }[]> = {
  web: [
    { label: 'Page d’accueil', prompt: 'Page d’accueil pour un studio d’applications mobiles : titre accrocheur, trois arguments, une grille de réalisations, un formulaire de contact et un pied de page.', format: 'page d’accueil complète' },
    { label: 'Page tarifs', prompt: 'Page de tarifs avec trois formules, une mise en avant de la formule du milieu, un tableau comparatif et une section de questions fréquentes.', format: 'page de tarifs' },
    { label: 'Tableau de bord', prompt: 'Tableau de bord d’administration : barre latérale, quatre indicateurs chiffrés, un graphique en barres dessiné en CSS et un tableau des dernières commandes.', format: 'écran d’application' },
    { label: 'Carte produit', prompt: 'Un composant isolé : carte de produit avec image de remplacement, titre, note en étoiles, prix et bouton d’achat.', format: 'composant seul, centré sur la page' },
  ],
  svg: [
    { label: 'Logo', prompt: 'Logo géométrique pour un studio nommé AppMaker : un monogramme « A » construit à partir de formes simples, avec le nom en dessous.', format: 'logo carré 512x512' },
    { label: 'Jeu d’icônes', prompt: 'Six icônes au trait dans le même style : maison, dossier, bouclier, graphique, engrenage, utilisateur, alignées sur une grille.', format: 'planche 768x256' },
    { label: 'Bannière', prompt: 'Bannière de réseau social : un titre court, une forme abstraite en dégradé à droite, beaucoup d’espace vide.', format: 'bannière 1200x400' },
    { label: 'Affiche', prompt: 'Affiche typographique pour une conférence sur la sécurité informatique : grand titre, date, lieu, une forme graphique forte.', format: 'affiche portrait 800x1200' },
  ],
};

export function DesignPage() {
  const { toast, model, models } = useStore();
  const [kind, setKind] = useState<Kind>('web');
  const [styles, setStyles] = useState<DesignStyle[]>([]);
  const [styleId, setStyleId] = useState('sobre');
  const [prompt, setPrompt] = useState('');
  const [format, setFormat] = useState('');
  const [engine, setEngine] = useState<EngineChoice>({ providerId: 'ollama', model: '' });
  const [busy, setBusy] = useState(false);
  const [stream, setStream] = useState('');
  const [code, setCode] = useState<Record<Kind, string>>({ web: '', svg: '' });
  const [view, setView] = useState<View>('apercu');
  const [wide, setWide] = useState(true);
  const [keep, setKeep] = useState(false);
  const streamRef = useRef<HTMLPreElement | null>(null);

  useEffect(() => { kron.design.styles().then(setStyles).catch(() => {}); }, []);
  // Le design profite du plus gros modèle installé : celui du chat est souvent le modèle « Rapide ».
  useEffect(() => {
    if (engine.providerId !== 'ollama' || engine.model) return;
    const biggest = [...models].sort((a, b) => b.size - a.size)[0]?.name;
    const pick = biggest || model;
    if (pick) setEngine((e) => (e.model ? e : { ...e, model: pick }));
  }, [models, model]);
  useEffect(() => kron.design.onToken((t: string) => setStream((s) => (s + t).slice(-60000))), []);
  useEffect(() => { streamRef.current?.scrollTo({ top: streamRef.current.scrollHeight }); }, [stream]);

  const style = styles.find((s) => s.id === styleId);
  const currentCode = code[kind];

  async function run() {
    if (!prompt.trim()) { toast('Décrivez ce que vous voulez obtenir.', true); return; }
    if (!engine.model) { toast('Choisissez un modèle.', true); return; }
    setBusy(true); setStream(''); setView('apercu');
    try {
      const r = await kron.design.generate({
        kind, prompt, styleId, format: format.trim() || undefined,
        previous: keep && currentCode ? currentCode : undefined,
        providerId: engine.providerId, model: engine.model,
      });
      setCode((c) => ({ ...c, [kind]: r.code }));
      if (r.removed?.length) toast(`Créé. Éléments retirés par sécurité : ${r.removed.join(', ')}.`);
      else toast('Création terminée.');
    } catch (e: any) {
      toast(String(e?.message || e), true);
    } finally {
      setBusy(false); setStream('');
    }
  }

  async function saveFile() {
    const name = kind === 'web' ? 'maquette.html' : 'visuel.svg';
    const p = await kron.design.save(name, currentCode);
    if (p) toast(`Enregistré : ${p}`);
  }

  async function savePng() {
    try {
      const p = await kron.design.png(currentCode, 1600);
      if (p) toast(`Image enregistrée : ${p}`);
    } catch (e: any) { toast(String(e?.message || e), true); }
  }

  // L'aperçu est isolé : cadre bac à sable, sans scripts ni accès à l'application.
  const preview = useMemo(() => {
    if (!currentCode) return '';
    if (kind === 'web') return currentCode;
    return `<!DOCTYPE html><html><head><meta charset="utf-8"><style>html,body{margin:0;height:100%;display:grid;place-items:center;background:#ffffff}svg{max-width:96%;max-height:96%}</style></head><body>${currentCode}</body></html>`;
  }, [currentCode, kind]);

  return (
    <div className="page">
      <div className="page-head">
        <h2>Design</h2>
        <div className="row" style={{ gap: 6 }}>
          <button className={`btn sm ${kind === 'web' ? 'primary' : 'ghost'}`} onClick={() => setKind('web')}>🖼️ Maquette web</button>
          <button className={`btn sm ${kind === 'svg' ? 'primary' : 'ghost'}`} onClick={() => setKind('svg')}>✒️ Visuel SVG</button>
        </div>
      </div>

      <div className="card">
        <div className="row wrap" style={{ marginBottom: 8 }}>
          <EngineSelect value={engine} onChange={setEngine} />
          <div className="spacer" />
          <span className="small muted">Un modèle local de 7 à 9 milliards de paramètres donne un résultat correct mais simple ; une API en ligne fait nettement mieux en design.</span>
        </div>

        <textarea
          className="input"
          rows={4}
          placeholder={kind === 'web' ? 'Décrivez la page : à qui elle s’adresse, les sections, le ton…' : 'Décrivez le visuel : logo, icônes, affiche, et ce qu’il doit évoquer…'}
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
        />

        <div className="row wrap" style={{ marginTop: 8 }}>
          {EXAMPLES[kind].map((ex) => (
            <button key={ex.label} className="btn ghost sm" disabled={busy} onClick={() => { setPrompt(ex.prompt); setFormat(ex.format); }}>{ex.label}</button>
          ))}
        </div>

        <div className="row wrap" style={{ marginTop: 10 }}>
          <select className="input" style={{ maxWidth: 220 }} value={styleId} onChange={(e) => setStyleId(e.target.value)}>
            {styles.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
          </select>
          {style && (
            <span className="row" style={{ gap: 4 }} title={style.note}>
              {[style.colors.bg, style.colors.surface, style.colors.text, style.colors.muted, style.colors.accent].map((c, i) => <span key={i} style={{ width: 18, height: 18, borderRadius: 4, background: c, border: '1px solid var(--line)' }} />)}
            </span>
          )}
          <input className="input" style={{ maxWidth: 240 }} placeholder="format (ex. logo 512x512)" value={format} onChange={(e) => setFormat(e.target.value)} />
          <div className="spacer" />
          {currentCode && (
            <label className="row small" style={{ gap: 6 }} title="Repart du résultat actuel au lieu de recommencer de zéro.">
              <input type="checkbox" checked={keep} onChange={(e) => setKeep(e.target.checked)} /> retoucher l’existant
            </label>
          )}
          {busy
            ? <button className="btn" onClick={() => kron.design.cancel()}>⏹ Arrêter</button>
            : <button className="btn primary" onClick={run}>✨ {currentCode && keep ? 'Retoucher' : 'Créer'}</button>}
        </div>
        {style && <p className="small muted" style={{ margin: '8px 0 0' }}>{style.note}</p>}
      </div>

      {busy && (
        <div className="card">
          <div className="small muted" style={{ marginBottom: 6 }}>Génération en cours…</div>
          <pre ref={streamRef} className="mono" style={{ maxHeight: 200, overflow: 'auto', fontSize: 12, margin: 0 }}>{stream || '…'}</pre>
        </div>
      )}

      {currentCode && (
        <div className="card" style={{ flex: 1, display: 'flex', flexDirection: 'column', minHeight: 420 }}>
          <div className="row wrap" style={{ marginBottom: 8 }}>
            <button className={`btn sm ${view === 'apercu' ? 'primary' : 'ghost'}`} onClick={() => setView('apercu')}>Aperçu</button>
            <button className={`btn sm ${view === 'code' ? 'primary' : 'ghost'}`} onClick={() => setView('code')}>Code</button>
            {kind === 'web' && view === 'apercu' && (
              <button className="btn ghost sm" onClick={() => setWide((w) => !w)}>{wide ? '📱 Mobile' : '🖥️ Ordinateur'}</button>
            )}
            <div className="spacer" />
            <button className="btn sm" onClick={() => { navigator.clipboard.writeText(currentCode); toast('Code copié.'); }}>Copier</button>
            <button className="btn sm" onClick={saveFile}>💾 Enregistrer {kind === 'web' ? '.html' : '.svg'}</button>
            {kind === 'svg' && <button className="btn sm" onClick={savePng}>🖼️ Exporter en PNG</button>}
          </div>

          {view === 'apercu' ? (
            <div style={{ flex: 1, display: 'grid', placeItems: 'start center', overflow: 'auto', background: '#ffffff', borderRadius: 8 }}>
              <iframe
                title="Aperçu"
                sandbox=""
                srcDoc={preview}
                style={{ width: wide ? '100%' : 390, height: '100%', minHeight: 400, border: 0, background: '#fff' }}
              />
            </div>
          ) : (
            <pre className="mono" style={{ flex: 1, overflow: 'auto', fontSize: 12, margin: 0 }}>{currentCode}</pre>
          )}
        </div>
      )}
    </div>
  );
}
