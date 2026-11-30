import React, { useEffect, useState } from 'react';
import { kron, fmtDate } from '../api';
import { useStore } from '../App';
import type { JournalEntry, McpToolInfo } from '../../shared/types';

export function McpPage() {
  const { mcp, settings, saveSettings, toast } = useStore();
  const [tools, setTools] = useState<McpToolInfo[]>([]);
  const [journal, setJournal] = useState<JournalEntry[]>([]);
  const [tab, setTab] = useState<'tools' | 'journal' | 'test'>('tools');
  const [selTool, setSelTool] = useState('list_directory');
  const [args, setArgs] = useState('{\n  "path": ""\n}');
  const [out, setOut] = useState<{ ok: boolean; output: string } | null>(null);
  const [log, setLog] = useState('');

  const load = async () => { setTools(await kron.mcp.tools()); setJournal(await kron.journal.list()); };
  useEffect(() => { load(); }, [mcp, settings?.disabledTools?.join()]);

  async function toggle(t: McpToolInfo) {
    const dis = new Set(settings?.disabledTools || []);
    if (dis.has(t.name)) dis.delete(t.name); else dis.add(t.name);
    await saveSettings({ disabledTools: Array.from(dis) });
  }

  async function run() {
    let a: any;
    try { a = JSON.parse(args || '{}'); } catch { return toast('JSON invalide', true); }
    setOut(null);
    setOut(await kron.mcp.call(selTool, a));
    load();
  }

  function pickTool(n: string) {
    setSelTool(n);
    const t = tools.find((x) => x.name === n);
    const props = t?.inputSchema?.properties || {};
    const req: string[] = t?.inputSchema?.required || [];
    const tmpl: any = {};
    for (const k of Object.keys(props)) if (k !== 'origin' && (req.includes(k) || Object.keys(props).length <= 3)) tmpl[k] = props[k].type === 'number' || props[k].type === 'integer' ? 0 : props[k].type === 'boolean' ? false : props[k].type === 'array' ? [] : '';
    setArgs(JSON.stringify(tmpl, null, 2));
  }

  return (
    <div className="page">
      <h2>Outils MCP</h2>
      <p className="lead">KronAi lance lui-même les serveurs MCP en local (stdio, aucun port réseau ouvert), indépendamment de Claude Code.</p>

      <div className="grid g2" style={{ marginBottom: 14 }}>
        {mcp.map((s) => (
          <div className="card" key={s.id}>
            <h3><span className={`dot ${s.state === 'connected' ? 'ok' : s.state === 'connecting' ? 'warn' : 'err'}`} />{s.name}<span className="spacer" /><span className="tag">{s.state}</span></h3>
            <div className="small muted">{s.serverVersion || ''}{s.state === 'connected' ? ` · ${s.toolCount} outils` : ''}</div>
            {s.error && <pre className="out" style={{ marginTop: 8, borderColor: 'rgba(255,93,108,.5)' }}>{s.error}</pre>}
            <div className="row" style={{ marginTop: 10 }}>
              <button className="btn sm" onClick={() => kron.mcp.reconnect(s.id)}>⟳ Reconnecter</button>
              <button className="btn sm ghost" onClick={async () => setLog(await kron.mcp.log(s.id) || '(aucun message)')}>Journal du serveur</button>
            </div>
          </div>
        ))}
        <div className="card">
          <h3>🛡️ Protections actives</h3>
          <ul className="small" style={{ margin: 0, paddingLeft: 18, color: 'var(--text-2)' }}>
            <li>Mode : <b>{settings?.accessMode === 'modify' ? 'modification' : 'lecture seule'}</b></li>
            <li>{settings?.allowedFolders.length} dossier(s) autorisé(s), le reste est bloqué</li>
            <li>Confirmation : suppressions, commandes, déplacements{settings?.confirmWrites ? ', écritures' : ''}</li>
            <li>Télémétrie de Desktop Commander coupée, lecture d’URL bloquée</li>
            <li><code>set_config_value</code> masqué : votre config Desktop Commander n’est jamais modifiée</li>
          </ul>
        </div>
      </div>
      {log && <div className="card" style={{ marginBottom: 14 }}><div className="row"><b>Journal stderr</b><div className="spacer" /><button className="btn sm ghost" onClick={() => setLog('')}>✕</button></div><pre className="out">{log}</pre></div>}

      <div className="seg" style={{ marginBottom: 12 }}>
        <button className={tab === 'tools' ? 'on' : ''} onClick={() => setTab('tools')}>Outils ({tools.length})</button>
        <button className={tab === 'journal' ? 'on' : ''} onClick={() => setTab('journal')}>Journal des actions ({journal.length})</button>
        <button className={tab === 'test' ? 'on' : ''} onClick={() => setTab('test')}>Tester un outil</button>
      </div>

      {tab === 'tools' && (
        <div className="card">
          <p className="small muted" style={{ marginTop: 0 }}>Décochez un outil pour ne plus le proposer au modèle. Moins d’outils = prompts plus courts et choix plus fiables pour un modèle 7B.</p>
          <table className="table">
            <thead><tr><th>Exposé</th><th>Outil</th><th>Serveur</th><th>Type</th><th>Description</th></tr></thead>
            <tbody>
              {tools.map((t) => (
                <tr key={t.name}>
                  <td><label className="switch"><input type="checkbox" checked={t.exposed} onChange={() => toggle(t)} /><span /></label></td>
                  <td className="mono">{t.name}</td>
                  <td className="small muted">{t.native ? 'KronAi' : t.server}</td>
                  <td>{t.readOnly ? <span className="tag ok">lecture</span> : <span className="tag warn">modification</span>}</td>
                  <td className="small muted" style={{ maxWidth: 420 }}>{t.description.replace(/\s+/g, ' ').slice(0, 160)}{t.description.length > 160 ? '…' : ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {!tools.length && <div className="empty">Aucun outil : serveur MCP non connecté.</div>}
        </div>
      )}

      {tab === 'journal' && (
        <div className="card">
          <div className="row" style={{ marginBottom: 8 }}><span className="small muted">Toutes les actions de l’IA (exécutées, refusées, bloquées). Les écritures sont sauvegardées et peuvent être annulées.</span><div className="spacer" /><button className="btn sm" onClick={() => kron.journal.openFolder()}>Ouvrir le dossier des logs</button><button className="btn sm" onClick={load}>⟳</button></div>
          <table className="table">
            <thead><tr><th>Date</th><th>Action</th><th>Cible</th><th>Résultat</th><th /></tr></thead>
            <tbody>
              {journal.map((e) => (
                <tr key={e.id}>
                  <td className="small muted" style={{ whiteSpace: 'nowrap' }}>{fmtDate(e.ts)}</td>
                  <td className="mono small">{e.tool}</td>
                  <td className="mono small" style={{ maxWidth: 380, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={JSON.stringify(e.args)}>{e.args?.command || e.args?.path || e.args?.file_path || e.args?.source || JSON.stringify(e.args)}</td>
                  <td><span className={`tag ${e.outcome === 'ok' ? 'ok' : e.outcome === 'error' ? 'err' : 'warn'}`} title={e.detail}>{{ ok: 'exécuté', error: 'erreur', denied: 'refusé', blocked: 'bloqué' }[e.outcome]}</span></td>
                  <td>{e.undo && e.outcome === 'ok' && (e.undo.done ? <span className="small muted">annulé</span> : <button className="btn sm" onClick={async () => { try { toast(await kron.journal.undo(e.id)); } catch (x: any) { toast(String(x.message).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''), true); } load(); }}>↶ Annuler</button>)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {!journal.length && <div className="empty">Aucune action enregistrée.</div>}
        </div>
      )}

      {tab === 'test' && (
        <div className="card">
          <p className="small muted" style={{ marginTop: 0 }}>Appel manuel d’un outil : il passe par les mêmes règles de sécurité que l’IA (dossiers autorisés, confirmations, journal).</p>
          <div className="grid g2">
            <div>
              <label className="field">Outil
                <select className="select" value={selTool} onChange={(e) => pickTool(e.target.value)}>{tools.map((t) => <option key={t.name}>{t.name}</option>)}</select>
              </label>
              <label className="field" style={{ marginTop: 10 }}>Arguments (JSON)
                <textarea className="textarea" rows={10} value={args} onChange={(e) => setArgs(e.target.value)} />
              </label>
              <button className="btn primary" style={{ marginTop: 10 }} onClick={run}>▶ Exécuter</button>
            </div>
            <div>
              <div className="small muted" style={{ marginBottom: 5 }}>Résultat</div>
              <pre className="out" style={{ minHeight: 260, borderColor: out && !out.ok ? 'rgba(255,93,108,.5)' : undefined }}>{out ? out.output : '—'}</pre>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
