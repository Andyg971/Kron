import React, { useEffect, useState } from 'react';
import { Icon, type IconName } from '../components/Icon';
import { kron } from '../api';
import type { ConfirmRequest } from '../../shared/types';

const RISK: Record<string, { ico: string; title: string; cls: string }> = {
  safe: { ico: 'check', title: 'Action à valider', cls: 'info' },
  write: { ico: 'edit', title: 'Modification de fichiers', cls: 'warn' },
  destructive: { ico: 'alert', title: 'Action destructive', cls: 'warn' },
  admin: { ico: 'shield', title: 'Commande administrateur', cls: 'err' },
  irreversible: { ico: 'alert', title: 'Opération irréversible', cls: 'err' },
};

const TOOL_FR: Record<string, string> = {
  write_file: 'Écrire un fichier', edit_block: 'Modifier un fichier', create_directory: 'Créer un dossier', move_file: 'Déplacer / renommer',
  delete_path: 'Supprimer (Corbeille)', start_process: 'Exécuter une commande', interact_with_process: 'Envoyer une entrée à un processus',
  force_terminate: 'Arrêter un processus', kill_process: 'Tuer un processus', write_pdf: 'Écrire un PDF',
};

export function DiffView({ text }: { text: string }) {
  return (
    <div className="diff">
      {text.split('\n').map((l, i) => <div key={i} className={l.startsWith('+ ') ? 'add' : l.startsWith('- ') ? 'del' : ''}>{l || ' '}</div>)}
    </div>
  );
}

/** File d'attente des demandes de confirmation envoyées par la couche de sécurité. */
export function ConfirmHost() {
  const [queue, setQueue] = useState<ConfirmRequest[]>([]);
  useEffect(() => {
    const a = kron.confirm.onRequest((r: ConfirmRequest) => setQueue((q) => [...q, r]));
    const b = kron.confirm.onCancel((id: string) => setQueue((q) => q.filter((x) => x.id !== id)));
    return () => { a(); b(); };
  }, []);
  const req = queue[0];
  useEffect(() => {
    if (!req) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') answer(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [req?.id]);
  if (!req) return null;
  const r = RISK[req.risk] || RISK.write;
  const dangerous = req.risk === 'admin' || req.risk === 'irreversible';
  function answer(ok: boolean) {
    kron.confirm.respond(req.id, ok);
    setQueue((q) => q.slice(1));
  }
  return (
    <div className="modal-back">
      <div className={`modal risk-${req.risk}`}>
        <div className="modal-head">
          <div className="big"><Icon name={r.ico as IconName} size={22} /></div>
          <div style={{ flex: 1 }}>
            <h3>{r.title} — {TOOL_FR[req.tool] || req.tool}</h3>
            <div className="muted small">L’IA demande votre autorisation. Rien n’a encore été exécuté.{queue.length > 1 ? ` (${queue.length - 1} autre(s) en attente)` : ''}</div>
          </div>
          <span className={`tag ${r.cls}`}>{req.risk}</span>
        </div>
        <div className="modal-body">
          <ul style={{ margin: '4px 0 10px', paddingLeft: 18 }}>{req.reasons.map((x, i) => <li key={i}>{x}</li>)}</ul>
          {req.files.length > 0 && (
            <>
              <div className="small muted" style={{ marginBottom: 4 }}>Fichiers concernés :</div>
              <pre className="out" style={{ maxHeight: 120 }}>{req.files.join('\n')}</pre>
            </>
          )}
          {req.preview && (
            <>
              <div className="small muted" style={{ margin: '10px 0 4px' }}>{req.tool === 'start_process' ? 'Commande :' : 'Aperçu :'}</div>
              {req.tool === 'write_file' ? <DiffView text={req.preview} /> : <pre className="out">{req.preview}</pre>}
            </>
          )}
          <details style={{ marginTop: 10 }}>
            <summary className="small muted" style={{ cursor: 'pointer' }}>Arguments bruts</summary>
            <pre className="out">{JSON.stringify(req.args, null, 2)}</pre>
          </details>
        </div>
        <div className="modal-foot">
          <button className="btn" onClick={() => answer(false)} autoFocus>Refuser</button>
          <button className={`btn ${dangerous ? 'danger' : 'primary'}`} onClick={() => answer(true)}>{dangerous ? 'J’ai compris, exécuter' : 'Autoriser'}</button>
        </div>
      </div>
    </div>
  );
}
