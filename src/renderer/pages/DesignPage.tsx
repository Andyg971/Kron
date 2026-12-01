import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { kron } from '../api';
import { useStore } from '../App';
import { EngineSelect } from '../components/EngineSelect';
import type { DesignStyle, EngineChoice } from '../../shared/types';

type Kind = 'web' | 'svg';
type View = 'apercu' | 'code';

/** Largeurs d'écran réelles. La maquette est rendue à cette largeur, puis réduite pour tenir
 *  dans le cadre : c'est ce qui permet de juger la page telle qu'elle sera vraiment. */
const DEVICES = [
  { id: 'desk', label: '🖥️ Ordinateur', w: 1280 },
  { id: 'tablet', label: '📱 Tablette', w: 834 },
  { id: 'phone', label: '📲 Mobile', w: 390 },
] as const;
type DeviceId = (typeof DEVICES)[number]['id'];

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
  // Historique : chaque création s'ajoute à la suite, on peut revenir en arrière et repartir
  // d'une version précédente — une retouche ratée ne détruit plus le résultat précédent.
  const [versions, setVersions] = useState<Record<Kind, string[]>>({ web: [], svg: [] });
  const [vIdx, setVIdx] = useState<Record<Kind, number>>({ web: 0, svg: 0 });
  const [view, setView] = useState<View>('apercu');
  const [device, setDevice] = useState<DeviceId>('desk');
  const [keep, setKeep] = useState(false);
  const [editing, setEditing] = useState(true);
  const [pane, setPane] = useState({ w: 900, h: 560 });
  const streamRef = useRef<HTMLPreElement | null>(null);
  const roRef = useRef<ResizeObserver | null>(null);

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

  // Mesure le cadre d'aperçu pour calculer la réduction. Une ref de rappel suit le montage
  // et le démontage du cadre, qui n'existe que lorsqu'il y a un résultat à afficher.
  const paneRef = useCallback((el: HTMLDivElement | null) => {
    roRef.current?.disconnect();
    roRef.current = null;
    if (!el) return;
    const read = () => setPane({ w: el.clientWidth, h: el.clientHeight });
    const ro = new ResizeObserver(read);
    ro.observe(el);
    roRef.current = ro;
    read();
  }, []);
  useEffect(() => () => roRef.current?.disconnect(), []);

  const style = styles.find((s) => s.id === styleId);
  const list = versions[kind];
  const at = Math.min(vIdx[kind], Math.max(0, list.length - 1));
  const currentCode = list[at] || '';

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
      setVersions((v) => ({ ...v, [kind]: [...v[kind], r.code] }));
      setVIdx((i) => ({ ...i, [kind]: list.length }));
      setEditing(false); // la demande se replie : la maquette prend toute la place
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

  const dev = DEVICES.find((d) => d.id === device) || DEVICES[0];
  const PAD = 18;
  const availW = Math.max(240, pane.w - PAD * 2);
  const availH = Math.max(240, pane.h - PAD * 2);
  // Un SVG tient dans le cadre ; une page web est rendue à la largeur de l'écran choisi, puis réduite.
  const zoom = kind === 'svg' ? 1 : Math.min(1, availW / dev.w);
  const frameW = kind === 'svg' ? availW : dev.w;
  const frameH = Math.round(availH / zoom);
  const showComposer = editing || !currentCode;

  return (
    <div className="page design">
      <div className="page-head">
        <h2>Design</h2>
        <div className="row" style={{ gap: 6 }}>
          <button className={`btn sm ${kind === 'web' ? 'primary' : 'ghost'}`} onClick={() => setKind('web')}>🖼️ Maquette web</button>
          <button className={`btn sm ${kind === 'svg' ? 'primary' : 'ghost'}`} onClick={() => setKind('svg')}>✒️ Visuel SVG</button>
        </div>
      </div>

      {showComposer ? (
        <div className="card">
          <div className="row wrap" style={{ marginBottom: 8 }}>
            <EngineSelect value={engine} onChange={setEngine} />
            <div className="spacer" />
            <span className="small muted">Un modèle local de 7 à 9 milliards de paramètres donne un résultat correct mais simple ; une API en ligne fait nettement mieux en design.</span>
          </div>

          <textarea
            className="input"
            rows={3}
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
            {currentCode && !busy && <button className="btn sm ghost" onClick={() => setEditing(false)}>Replier</button>}
            {busy
              ? <button className="btn" onClick={() => kron.design.cancel()}>⏹ Arrêter</button>
              : <button className="btn primary" onClick={run}>✨ {currentCode && keep ? 'Retoucher' : 'Créer'}</button>}
          </div>
          {style && <p className="small muted" style={{ margin: '8px 0 0' }}>{style.note}</p>}
        </div>
      ) : (
        <div className="card row wrap" style={{ gap: 10, alignItems: 'center', padding: '10px 14px' }}>
          <span className="small" style={{ flex: 1, minWidth: 140, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={prompt}>« {prompt} »</span>
          <span className="small muted">{style?.label} · {engine.model || '—'}</span>
          <button className="btn sm" onClick={() => setEditing(true)}>✏️ Modifier la demande</button>
          {busy
            ? <button className="btn sm" onClick={() => kron.design.cancel()}>⏹ Arrêter</button>
            : <button className="btn sm primary" onClick={run}>✨ Recréer</button>}
        </div>
      )}

      {busy && (
        <div className="card">
          <div className="small muted" style={{ marginBottom: 6 }}>Génération en cours…</div>
          <pre ref={streamRef} className="mono" style={{ maxHeight: 120, overflow: 'auto', fontSize: 12, margin: 0 }}>{stream || '…'}</pre>
        </div>
      )}

      {currentCode ? (
        <div className="card design-canvas">
          <div className="row wrap" style={{ marginBottom: 8 }}>
            <button className={`btn sm ${view === 'apercu' ? 'primary' : 'ghost'}`} onClick={() => setView('apercu')}>Aperçu</button>
            <button className={`btn sm ${view === 'code' ? 'primary' : 'ghost'}`} onClick={() => setView('code')}>Code</button>
            {list.length > 1 && (
              <>
                <span className="sep" />
                <button className="btn sm ghost" disabled={at === 0} onClick={() => setVIdx((i) => ({ ...i, [kind]: at - 1 }))} title="Version précédente">‹</button>
                <span className="small muted" title="Chaque création s’ajoute à l’historique">v{at + 1}/{list.length}</span>
                <button className="btn sm ghost" disabled={at >= list.length - 1} onClick={() => setVIdx((i) => ({ ...i, [kind]: at + 1 }))} title="Version suivante">›</button>
              </>
            )}
            {kind === 'web' && view === 'apercu' && (
              <>
                <span className="sep" />
                {DEVICES.map((d) => (
                  <button key={d.id} className={`btn sm ${device === d.id ? '' : 'ghost'}`} onClick={() => setDevice(d.id)} title={`Rendu à ${d.w} pixels de large`}>{d.label}</button>
                ))}
                <span className="small muted" title="Réduction appliquée pour faire tenir l’écran dans le cadre">{Math.round(zoom * 100)} %</span>
              </>
            )}
            <div className="spacer" />
            {view === 'apercu' && <button className="btn sm" onClick={() => kron.design.open(preview, kind === 'web' ? dev.w : 1000)} title="Ouvre une fenêtre séparée à taille réelle">⤢ Ouvrir en grand</button>}
            <button className="btn sm" onClick={() => { navigator.clipboard.writeText(currentCode); toast('Code copié.'); }}>Copier</button>
            <button className="btn sm" onClick={saveFile}>💾 {kind === 'web' ? '.html' : '.svg'}</button>
            {kind === 'svg' && <button className="btn sm" onClick={savePng}>🖼️ PNG</button>}
          </div>

          {view === 'apercu' ? (
            <div className="design-pane" ref={paneRef}>
              <div style={{ margin: PAD, width: Math.round(frameW * zoom), height: availH, flex: 'none' }}>
                <iframe
                  title="Aperçu"
                  sandbox=""
                  srcDoc={preview}
                  className="design-frame"
                  style={{ width: frameW, height: frameH, transform: `scale(${zoom})`, transformOrigin: 'top left' }}
                />
              </div>
            </div>
          ) : (
            <pre className="mono design-pane" style={{ padding: 12, fontSize: 12, margin: 0, whiteSpace: 'pre-wrap' }}>{currentCode}</pre>
          )}
        </div>
      ) : !busy && (
        <div className="card design-canvas design-empty">
          <div>
            <p style={{ margin: 0, fontSize: 15 }}>Décrivez ce que vous voulez, puis cliquez sur <strong>Créer</strong>.</p>
            <p className="small muted" style={{ margin: '6px 0 0' }}>La maquette s’affiche ici, rendue à la largeur d’un vrai écran.</p>
          </div>
        </div>
      )}
    </div>
  );
}
