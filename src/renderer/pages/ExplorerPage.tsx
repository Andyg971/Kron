import React, { useEffect, useState } from 'react';
import { Icon, type IconName } from '../components/Icon';
import { kron, fmtBytes, fmtDate } from '../api';
import { useStore } from '../App';
import { Markdown } from '../components/Markdown';
import type { FsEntry } from '../../shared/types';

const ICON = (e: FsEntry): IconName => (e.isDir ? 'folder' : /\.(c|cpp|h|hpp|cs|js|ts|tsx|py|swift|rs|go|java|kt|asm|s)$/i.test(e.name) ? 'code' : /\.(png|jpe?g|gif|webp|svg)$/i.test(e.name) ? 'image' : /\.(exe|dll|bin|so|dylib)$/i.test(e.name) ? 'cpu' : 'file');

export function ExplorerPage() {
  const { settings, go, toast } = useStore();
  const roots = settings?.allowedFolders || [];
  const [cwd, setCwd] = useState<string | null>(null);
  const [entries, setEntries] = useState<FsEntry[]>([]);
  const [sel, setSel] = useState<FsEntry | null>(null);
  const [content, setContent] = useState<{ text: string; truncated: boolean; binary: boolean; size: number } | null>(null);
  const [filter, setFilter] = useState('');
  const [err, setErr] = useState('');

  useEffect(() => { if (!cwd && roots.length) setCwd(roots[0]); }, [roots.join('|')]);
  useEffect(() => {
    if (!cwd) return;
    setErr('');
    kron.fs.list(cwd).then(setEntries).catch((e: any) => { setEntries([]); setErr(e.message); });
  }, [cwd]);

  async function open(e: FsEntry) {
    if (e.isDir) { setCwd(e.path); setSel(null); setContent(null); return; }
    setSel(e);
    try { setContent(await kron.fs.read(e.path)); } catch (x: any) { setContent(null); toast(x.message, true); }
  }

  const root = roots.find((r) => cwd?.toLowerCase().startsWith(r.toLowerCase()));
  const parts = cwd && root ? [root, ...cwd.slice(root.length).split(/[\\/]/).filter(Boolean)] : [];
  const sep = cwd?.includes('\\') ? '\\' : '/';
  const shown = entries.filter((e) => !filter || e.name.toLowerCase().includes(filter.toLowerCase()));
  const lang = sel?.name.split('.').pop()?.toLowerCase();

  if (!roots.length) return <div className="page"><div className="notice warn">Aucun dossier autorisé. Ajoutez-en dans <b>Paramètres</b>.</div></div>;

  return (
    <div className="page" style={{ maxWidth: 'none' }}>
      <div className="row wrap" style={{ marginBottom: 12 }}>
        <select className="select" style={{ width: 280 }} value={root || ''} onChange={(e) => { setCwd(e.target.value); setSel(null); setContent(null); }}>
          {roots.map((r) => <option key={r} value={r}>{r}</option>)}
        </select>
        <div className="crumbs">
          {parts.map((p, i) => (
            <React.Fragment key={i}>
              {i > 0 && <span className="muted">›</span>}
              <button onClick={() => setCwd(i === 0 ? root! : root + sep + parts.slice(1, i + 1).join(sep))}>{i === 0 ? <Icon name="folder" size={14} /> : p}</button>
            </React.Fragment>
          ))}
        </div>
        <div className="spacer" />
        <input className="input" style={{ width: 200 }} placeholder="Filtrer…" value={filter} onChange={(e) => setFilter(e.target.value)} />
        {cwd && <button className="btn sm" onClick={() => kron.fs.reveal(cwd)}>Ouvrir dans l’Explorateur</button>}
      </div>
      <div className="explorer">
        <div className="card fs-list" style={{ padding: 8 }}>
          {cwd && cwd.toLowerCase() !== root?.toLowerCase() && <div className="fs-item" onClick={() => setCwd(cwd.replace(/[\\/][^\\/]+$/, ''))}><span>↩</span><span className="n">..</span></div>}
          {err && <div className="err-box">{err}</div>}
          {shown.map((e) => (
            <div key={e.path} className={`fs-item ${sel?.path === e.path ? 'sel' : ''}`} onClick={() => open(e)} title={e.path}>
              <span style={{ display: 'grid', color: 'var(--muted)' }}><Icon name={ICON(e)} size={16} /></span><span className="n">{e.name}</span>{!e.isDir && <span className="small muted">{fmtBytes(e.size)}</span>}
            </div>
          ))}
          {!shown.length && !err && <div className="empty">Dossier vide</div>}
        </div>
        <div className="card" style={{ overflow: 'auto', display: 'flex', flexDirection: 'column' }}>
          {!sel ? <div className="empty">Sélectionnez un fichier pour l’afficher.<br /><span className="small">Lecture seule : les modifications passent par l’IA, avec confirmation et journal.</span></div> : (
            <>
              <div className="row" style={{ marginBottom: 10 }}>
                <b className="mono" style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{sel.name}</b>
                <span className="small muted">{fmtBytes(sel.size)} · {sel.mtime ? fmtDate(sel.mtime) : ''}</span>
                <div className="spacer" />
                {content && !content.binary && <button className="btn sm primary" onClick={() => go('chat', { attach: { name: sel.name, path: sel.path, text: content.text } })}>Joindre au chat</button>}
                <button className="btn sm" onClick={() => kron.fs.reveal(sel.path)}>Afficher</button>
              </div>
              {content?.binary ? (
                <div className="notice">Fichier binaire ({fmtBytes(content.size)}). Pour l’analyser, décompilez-le dans Ghidra puis importez le pseudo-code C dans <b>Reverse Engineering</b>.</div>
              ) : content ? (
                <>
                  {content.truncated && <div className="notice warn" style={{ marginBottom: 8 }}>Aperçu tronqué (fichier volumineux).</div>}
                  {lang === 'md' ? <Markdown text={content.text} /> : <Markdown text={'```' + (lang || '') + '\n' + content.text.replace(/```/g, '`​``') + '\n```'} />}
                </>
              ) : null}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
