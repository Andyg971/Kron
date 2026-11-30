import React, { useEffect, useState } from 'react';
import { kron } from '../api';
import { useStore } from '../App';
import type { McpServerConfig, ModelRole } from '../../shared/types';
import { ROLE_LABEL } from '../modelPick';

function Toggle({ checked, onChange }: { checked: boolean; onChange: (v: boolean) => void }) {
  return <label className="switch"><input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} /><span /></label>;
}

export function SettingsPage() {
  const { settings, saveSettings, toast, models } = useStore();
  const [cmds, setCmds] = useState('');
  const [info, setInfo] = useState<any>(null);
  const [newSrv, setNewSrv] = useState({ id: '', name: '', command: '', args: '' });

  useEffect(() => { if (settings) setCmds(settings.autoApproveCommands.join('\n')); }, [settings?.autoApproveCommands.join()]);
  useEffect(() => { kron.app.info().then(setInfo); }, []);
  if (!settings) return null;

  async function addFolder() {
    const f = await kron.dialog.folder();
    if (f) await saveSettings({ allowedFolders: [...settings!.allowedFolders, f] });
  }

  async function addServer() {
    const id = newSrv.id.trim().toLowerCase().replace(/[^a-z0-9-]/g, '-');
    if (!id || !newSrv.command.trim()) return toast('Identifiant et commande requis', true);
    if (settings!.mcpServers.some((s) => s.id === id)) return toast('Identifiant déjà utilisé', true);
    const srv: McpServerConfig = { id, name: newSrv.name || id, enabled: true, kind: 'custom', command: newSrv.command.trim(), args: newSrv.args.match(/"[^"]*"|\S+/g)?.map((a) => a.replace(/^"|"$/g, '')) || [] };
    await saveSettings({ mcpServers: [...settings!.mcpServers, srv] });
    setNewSrv({ id: '', name: '', command: '', args: '' });
    toast(`Serveur « ${srv.name} » ajouté`);
  }

  return (
    <div className="page" style={{ maxWidth: 900 }}>
      <h2>Paramètres</h2>
      <p className="lead">Enregistrés localement dans {info?.userData}\settings.json</p>

      <div className="card" style={{ marginBottom: 14 }}>
        <h3>🛡️ Accès aux fichiers</h3>
        <div className="row" style={{ marginBottom: 12 }}>
          <div style={{ flex: 1 }}><b>Mode d’accès</b><div className="small muted">Lecture seule : l’IA peut lire et lister, mais toute modification est bloquée.</div></div>
          <div className="seg">
            <button className={settings.accessMode === 'readonly' ? 'on ro' : ''} onClick={() => saveSettings({ accessMode: 'readonly' })}>🔒 Lecture seule</button>
            <button className={settings.accessMode === 'modify' ? 'on rw' : ''} onClick={() => saveSettings({ accessMode: 'modify' })}>✏️ Modification</button>
          </div>
        </div>
        <div className="row" style={{ marginBottom: 12 }}>
          <div style={{ flex: 1 }}><b>Confirmer chaque écriture de fichier</b><div className="small muted">Les suppressions, déplacements et commandes sont toujours confirmés. Les écritures sont sauvegardées et annulables même sans confirmation.</div></div>
          <Toggle checked={settings.confirmWrites} onChange={(v) => saveSettings({ confirmWrites: v })} />
        </div>
        <b>Dossiers autorisés</b>
        <div className="small muted" style={{ marginBottom: 6 }}>L’IA ne peut rien lire ni écrire en dehors de ces dossiers (liens symboliques résolus).</div>
        {settings.allowedFolders.map((f) => (
          <div key={f} className="row" style={{ padding: '5px 0' }}>
            <span className="mono small" style={{ flex: 1 }}>📁 {f}</span>
            <button className="btn sm ghost" onClick={() => saveSettings({ allowedFolders: settings.allowedFolders.filter((x) => x !== f) })}>Retirer</button>
          </div>
        ))}
        <button className="btn sm" style={{ marginTop: 6 }} onClick={addFolder}>＋ Ajouter un dossier</button>

        <div style={{ marginTop: 16 }}>
          <b>Commandes auto-approuvées</b>
          <div className="small muted" style={{ marginBottom: 6 }}>Une par ligne. Une commande commençant exactement par l’un de ces préfixes s’exécute sans confirmation. C’est la seule liste permise en lecture seule. Les commandes composées (; | & &gt;) et les commandes dangereuses demandent toujours confirmation.</div>
          <textarea className="textarea" rows={6} value={cmds} onChange={(e) => setCmds(e.target.value)} onBlur={() => saveSettings({ autoApproveCommands: cmds.split('\n').map((x) => x.trim()).filter(Boolean) })} />
        </div>
      </div>

      <div className="card" style={{ marginBottom: 14 }}>
        <h3>🎯 Modèle par mode</h3>
        <div className="row" style={{ marginBottom: 10 }}>
          <div style={{ flex: 1 }}><b>Choisir automatiquement le modèle selon le mode</b><div className="small muted">Le bon modèle est chargé quand vous changez de mode. Si un modèle n’est pas installé, KronAi prend le plus proche.</div></div>
          <Toggle checked={settings.autoModel} onChange={(v) => saveSettings({ autoModel: v })} />
        </div>
        <div className="grid g2" style={{ opacity: settings.autoModel ? 1 : 0.5 }}>
          {(Object.keys(ROLE_LABEL) as ModelRole[]).map((r) => (
            <label key={r} className="field">{ROLE_LABEL[r]}
              <select className="select" disabled={!settings.autoModel} value={settings.modeModels[r]} onChange={(e) => saveSettings({ modeModels: { ...settings.modeModels, [r]: e.target.value } })}>
                {!models.some((m) => m.name === settings.modeModels[r]) && <option value={settings.modeModels[r]}>{settings.modeModels[r]} (non installé)</option>}
                {models.map((m) => <option key={m.name} value={m.name}>{m.name}{r !== 'fast' && r !== 'reason' && r !== 'reverse' && !m.capabilities?.includes('tools') ? ' (outils : mode texte)' : ''}</option>)}
              </select>
            </label>
          ))}
        </div>
      </div>

      <div className="card" style={{ marginBottom: 14 }}>
        <h3>🧠 Modèles & génération</h3>
        <div className="grid g2">
          <label className="field">URL d’Ollama (localhost uniquement)
            <input className="input mono" defaultValue={settings.ollamaUrl} onBlur={(e) => saveSettings({ ollamaUrl: e.target.value })} />
          </label>
          <label className="field">Taille du contexte (num_ctx)
            <select className="select" value={settings.numCtx} onChange={(e) => saveSettings({ numCtx: +e.target.value })}>
              {[4096, 8192, 16384, 32768].map((n) => <option key={n} value={n}>{n.toLocaleString('fr-FR')} tokens{n === 8192 ? ' (recommandé)' : n >= 16384 ? ' (plus de RAM, plus lent)' : ''}</option>)}
            </select>
          </label>
          <label className="field">Température : {settings.temperature}
            <input type="range" min={0} max={1.2} step={0.1} value={settings.temperature} onChange={(e) => saveSettings({ temperature: +e.target.value })} />
          </label>
          <label className="field">Étapes max. de l’agent par demande
            <input className="input" type="number" min={1} max={100} defaultValue={settings.maxAgentSteps} onBlur={(e) => saveSettings({ maxAgentSteps: +e.target.value })} />
          </label>
          <label className="field">Garder le modèle en mémoire (keep_alive)
            <select className="select" value={settings.keepAlive} onChange={(e) => saveSettings({ keepAlive: e.target.value })}>
              {['2m', '5m', '10m', '30m', '1h'].map((k) => <option key={k}>{k}</option>)}
            </select>
          </label>
          <div className="row" style={{ alignSelf: 'end', paddingBottom: 6 }}>
            <Toggle checked={settings.unloadOnSwitch} onChange={(v) => saveSettings({ unloadOnSwitch: v })} />
            <span className="small">Décharger l’ancien modèle quand j’en change (un seul gros modèle en RAM)</span>
          </div>
        </div>
      </div>

      <div className="card" style={{ marginBottom: 14 }}>
        <h3>🔌 Serveurs MCP</h3>
        {settings.mcpServers.map((s) => (
          <div key={s.id} className="row" style={{ padding: '7px 0', borderBottom: '1px solid var(--line)' }}>
            <Toggle checked={s.enabled} onChange={(v) => saveSettings({ mcpServers: settings.mcpServers.map((x) => (x.id === s.id ? { ...x, enabled: v } : x)) })} />
            <div style={{ flex: 1 }}>
              <b>{s.name}</b> <span className="tag">{s.kind === 'bundled-desktop-commander' ? 'intégré' : 'personnalisé'}</span>
              <div className="small muted mono">{s.kind === 'bundled-desktop-commander' ? '@wonderwhy-er/desktop-commander (inclus dans KronAi, télémétrie coupée)' : `${s.command} ${(s.args || []).join(' ')}`}</div>
            </div>
            {s.kind === 'custom' && <button className="btn sm ghost" onClick={() => saveSettings({ mcpServers: settings.mcpServers.filter((x) => x.id !== s.id) })}>Retirer</button>}
          </div>
        ))}
        <div style={{ marginTop: 12 }}>
          <b className="small">Ajouter un serveur MCP (stdio) : Ghidra, etc.</b>
          <div className="grid g2" style={{ marginTop: 6 }}>
            <input className="input" placeholder="Identifiant (ex. ghidra)" value={newSrv.id} onChange={(e) => setNewSrv({ ...newSrv, id: e.target.value })} />
            <input className="input" placeholder="Nom affiché" value={newSrv.name} onChange={(e) => setNewSrv({ ...newSrv, name: e.target.value })} />
            <input className="input mono" placeholder="Commande (ex. python, node, npx)" value={newSrv.command} onChange={(e) => setNewSrv({ ...newSrv, command: e.target.value })} />
            <input className="input mono" placeholder='Arguments (ex. "C:\outils\bridge_mcp_ghidra.py")' value={newSrv.args} onChange={(e) => setNewSrv({ ...newSrv, args: e.target.value })} />
          </div>
          <button className="btn sm" style={{ marginTop: 8 }} onClick={addServer}>＋ Ajouter</button>
        </div>
      </div>

      <div className="card">
        <h3>ℹ️ À propos</h3>
        <div className="small muted">KronAi {info?.version} · AppMaker Studio · Données : <span className="mono">{info?.userData}</span></div>
        <div className="small muted">Aucune donnée n’est envoyée hors de votre ordinateur. Ollama est forcé sur localhost, aucun serveur réseau n’est ouvert, et les serveurs MCP communiquent en stdio.</div>
      </div>
    </div>
  );
}
