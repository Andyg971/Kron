import React, { useEffect, useState } from 'react';
import { kron } from '../api';
import type { UpdateInfo, UpdateState } from '../../shared/types';

const SKIP = 'kron.skipUpdate';
const EVERY = 6 * 3600_000;
const skippedVersion = () => { try { return localStorage.getItem(SKIP) || ''; } catch { return ''; } };

/** Bandeau de mise à jour : télécharge en arrière-plan, puis propose de redémarrer. */
export function UpdateBanner() {
  const [u, setU] = useState<UpdateInfo | null>(null);
  const [st, setSt] = useState<UpdateState>({ phase: 'idle' });
  const [hidden, setHidden] = useState('');

  useEffect(() => {
    const off = kron.update.onEvent(setSt);
    kron.update.state().then(setSt).catch(() => {});
    const check = async () => {
      try {
        const cur: UpdateState = await kron.update.state();
        // Une version en cours de téléchargement ou prête ne change pas sous les yeux de l'utilisateur.
        const busy = cur.phase !== 'idle' && cur.phase !== 'error';
        const r: UpdateInfo = busy ? await kron.update.info() : await kron.update.check();
        setU(r);
        if (busy || !r?.available || r.blocked || r.failed || skippedVersion() === r.latest) return;
        if ((await kron.settings.get()).autoUpdate) kron.update.download();
      } catch { /* hors ligne : on réessaiera */ }
    };
    // Un court délai : le démarrage de l'application passe avant la vérification réseau.
    const t = setTimeout(check, 3000);
    const i = setInterval(check, EVERY);
    return () => { off(); clearTimeout(t); clearInterval(i); };
  }, []);

  if (!u?.available || !u.latest || hidden === u.latest || skippedVersion() === u.latest) return null;

  const skip = () => {
    try { localStorage.setItem(SKIP, u.latest!); } catch { /* ignoré */ }
    setHidden(u.latest!);
    kron.update.cancel();
  };
  const byHand = () => kron.update.open(u.download || u.url || '');
  const manual = !!u.blocked;
  const trouble = st.phase === 'error' || (u.failed && st.phase === 'idle');
  const busy = st.phase === 'downloading' || st.phase === 'preparing';
  const note = manual ? `${u.blocked} Installez la nouvelle version par-dessus l’ancienne : vos réglages et conversations sont conservés.`
    : st.phase === 'downloading' ? `Téléchargement… ${st.pct ?? 0} %`
    : st.phase === 'preparing' ? 'Vérification et préparation…'
    : st.phase === 'ready' ? 'Prête. Elle s’installe au redémarrage, ou quand vous quitterez Kron. Vos réglages et conversations sont conservés.'
    : st.phase === 'error' ? `La mise à jour a échoué : ${st.error}`
    : u.failed ? 'La dernière installation automatique n’a pas abouti. Réessayez, ou installez le fichier à la main.'
    : 'Kron la télécharge et l’installe pour vous. Vos réglages et conversations sont conservés.';

  return (
    <div style={{ padding: '10px 26px 0', maxWidth: 940, margin: '0 auto', width: '100%', boxSizing: 'border-box' }}>
      <div className="card" style={{ borderColor: 'var(--accent)', padding: '10px 14px' }}>
        <div className="row wrap">
          <span><b>{st.phase === 'ready' ? 'Mise à jour prête' : 'Nouvelle version disponible'}</b> : Kron {u.latest} <span className="small muted">(vous avez la {u.current})</span></span>
          <div className="spacer" />
          {manual && <button className="btn primary sm" onClick={byHand}>Télécharger</button>}
          {!manual && st.phase === 'ready' && <button className="btn primary sm" onClick={() => kron.update.restart()}>Redémarrer et installer</button>}
          {!manual && (st.phase === 'idle' || st.phase === 'error') && <button className="btn primary sm" onClick={() => kron.update.download()}>{trouble ? 'Réessayer' : 'Mettre à jour'}</button>}
          {!manual && trouble && <button className="btn sm" onClick={byHand}>Télécharger à la main</button>}
          <button className="btn sm" onClick={() => kron.update.open(u.url || '')}>Nouveautés</button>
          <button className="btn ghost sm" title="Ignorer cette version" onClick={skip}>✕</button>
        </div>
        <div className="small muted" style={{ marginTop: 4 }}>{note}</div>
        {busy && <div className="progress" style={{ marginTop: 8 }}><div style={{ width: `${st.phase === 'preparing' ? 100 : st.pct ?? 0}%` }} /></div>}
      </div>
    </div>
  );
}
