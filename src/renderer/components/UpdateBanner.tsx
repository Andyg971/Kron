import React, { useEffect, useState } from 'react';
import { kron } from '../api';
import type { UpdateInfo } from '../../shared/types';

const SKIP = 'kron.skipUpdate';

/** Bandeau discret : « Nouvelle version disponible ». Aucune installation automatique. */
export function UpdateBanner() {
  const [u, setU] = useState<UpdateInfo | null>(null);
  const [hidden, setHidden] = useState(false);

  useEffect(() => {
    // Un court délai : le démarrage de l'application passe avant la vérification réseau.
    const t = setTimeout(() => { kron.update.check().then(setU).catch(() => {}); }, 3000);
    return () => clearTimeout(t);
  }, []);

  if (!u?.available || !u.latest || hidden) return null;
  let skipped = '';
  try { skipped = localStorage.getItem(SKIP) || ''; } catch { /* stockage indisponible */ }
  if (skipped === u.latest) return null;

  const skip = () => { try { localStorage.setItem(SKIP, u.latest!); } catch { /* ignoré */ } setHidden(true); };
  return (
    <div style={{ padding: '10px 26px 0', maxWidth: 940, margin: '0 auto', width: '100%', boxSizing: 'border-box' }}>
      <div className="card" style={{ borderColor: 'var(--accent)', padding: '10px 14px' }}>
        <div className="row wrap">
          <span>🆕 <b>Nouvelle version disponible</b> : KronAi {u.latest} <span className="small muted">(vous avez la {u.current})</span></span>
          <div className="spacer" />
          <button className="btn primary sm" onClick={() => kron.update.open(u.download || u.url || '')}>⬇️ Télécharger</button>
          <button className="btn sm" onClick={() => kron.update.open(u.url || '')}>Nouveautés</button>
          <button className="btn ghost sm" title="Ne plus afficher pour cette version" onClick={skip}>✕</button>
        </div>
        <div className="small muted" style={{ marginTop: 4 }}>Installez la nouvelle version par-dessus l’ancienne : vos réglages et conversations sont conservés.</div>
      </div>
    </div>
  );
}
