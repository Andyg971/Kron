import { GhidraSetup } from '../components/GhidraSetup';
import { SkillsSettings } from '../components/SkillsSettings';
import { TasksSettings } from '../components/TasksSettings';
import React, { useEffect, useState } from 'react';
import { kron } from '../api';
import { useStore } from '../App';
import type { GhidraStatus, McpServerConfig, ModelRole, WhisperStatus } from '../../shared/types';
import { ROLE_LABEL } from '../modelPick';

function Toggle({ checked, onChange }: { checked: boolean; onChange: (v: boolean) => void }) {
  return <label className="switch"><input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} /><span /></label>;
}

export function SettingsPage() {
  const { settings, saveSettings, toast, models } = useStore();
  const [cmds, setCmds] = useState('');
  const [info, setInfo] = useState<any>(null);
  const [newSrv, setNewSrv] = useState({ id: '', name: '', command: '', args: '' });
  const [gh, setGh] = useState<GhidraStatus | null>(null);
  const [ghPath, setGhPath] = useState('');
  const [ghBusy, setGhBusy] = useState(false);

  useEffect(() => { if (settings) setCmds(settings.autoApproveCommands.join('\n')); }, [settings?.autoApproveCommands.join()]);
  useEffect(() => { kron.app.info().then(setInfo); }, []);
  useEffect(() => { setGhPath(settings?.ghidraPath || ''); }, [settings?.ghidraPath]);
  useEffect(() => { kron.ghidra.status().then(setGh); }, []);
  const [shortcut, setShortcut] = useState<{ active: string; error?: string } | null>(null);
  useEffect(() => { kron.quick.shortcutStatus().then(setShortcut); }, []);
  const [whisperSt, setWhisperSt] = useState<WhisperStatus | null>(null);
  const refreshWhisper = () => kron.whisper.status().then(setWhisperSt).catch(() => {});
  useEffect(() => { refreshWhisper(); }, []);

  async function detectGhidra(path?: string) {
    setGhBusy(true);
    try {
      if (path !== undefined) await saveSettings({ ghidraPath: path });
      const st: GhidraStatus = await kron.ghidra.status(true);
      setGh(st);
      toast(st.found ? `Ghidra ${st.version || ''} trouvé : ${st.dir}` : 'Ghidra introuvable : indiquez le dossier qui contient support/analyzeHeadless.', !st.found);
    } finally {
      setGhBusy(false);
    }
  }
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
      <p className="lead">Enregistrés localement dans <span className="mono">{info?.userData}{info?.platform === 'win32' ? '\\' : '/'}settings.json</span></p>

      <div className="card" style={{ marginBottom: 14 }}>
        <h3>Accès aux fichiers</h3>
        <p className="small muted" style={{ marginTop: 0 }}>Kron peut lire et modifier vos fichiers dans les dossiers autorisés. Suppressions, déplacements et commandes restent confirmés.</p>
        <div className="row" style={{ marginBottom: 12 }}>
          <div style={{ flex: 1 }}><b>Confirmer chaque écriture de fichier</b><div className="small muted">Les suppressions, déplacements et commandes sont toujours confirmés. Les écritures sont sauvegardées et annulables même sans confirmation.</div></div>
          <Toggle checked={settings.confirmWrites} onChange={(v) => saveSettings({ confirmWrites: v })} />
        </div>
        <b>Dossiers autorisés</b>
        <div className="small muted" style={{ marginBottom: 6 }}>L’IA ne peut rien lire ni écrire en dehors de ces dossiers (liens symboliques résolus).</div>
        {settings.allowedFolders.map((f) => (
          <div key={f} className="row" style={{ padding: '5px 0' }}>
            <span className="mono small" style={{ flex: 1 }}>{f}</span>
            <button className="btn sm ghost" onClick={() => saveSettings({ allowedFolders: settings.allowedFolders.filter((x) => x !== f) })}>Retirer</button>
          </div>
        ))}
        <button className="btn sm" style={{ marginTop: 6 }} onClick={addFolder}>＋ Ajouter un dossier</button>

        <div style={{ marginTop: 16 }}>
          <b>Commandes auto-approuvées</b>
          <div className="small muted" style={{ marginBottom: 6 }}>Une par ligne. Une commande commençant exactement par l’un de ces préfixes s’exécute sans confirmation. Les commandes composées (; | & &gt;) et les commandes dangereuses demandent toujours confirmation.</div>
          <textarea className="textarea" rows={6} value={cmds} onChange={(e) => setCmds(e.target.value)} onBlur={() => saveSettings({ autoApproveCommands: cmds.split('\n').map((x) => x.trim()).filter(Boolean) })} />
        </div>
      </div>

      <div className="card" style={{ marginBottom: 14 }}>
        <h3>Mises à jour</h3>
        <div className="row">
          <div style={{ flex: 1 }}><b>Télécharger automatiquement les nouvelles versions</b><div className="small muted">En arrière-plan (environ 150 Mo). L’installation se fait au redémarrage de Kron ou quand vous le quittez.</div></div>
          <Toggle checked={settings.autoUpdate} onChange={(v) => saveSettings({ autoUpdate: v })} />
        </div>
      </div>

      <div className="card" style={{ marginBottom: 14 }}>
        <h3>Modèle par mode</h3>
        <div className="row" style={{ marginBottom: 10 }}>
          <div style={{ flex: 1 }}><b>Choisir automatiquement le modèle selon le mode</b><div className="small muted">Le bon modèle est chargé quand vous changez de mode. Si un modèle n’est pas installé, Kron prend le plus proche.</div></div>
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
        <h3>Modèles & génération</h3>
        <div className="grid g2">
          <label className="field">URL d’Ollama (localhost uniquement)
            <input className="input mono" defaultValue={settings.ollamaUrl} onBlur={(e) => saveSettings({ ollamaUrl: e.target.value })} />
            <span className="small muted">Adresse du serveur Ollama qui fait tourner les modèles. Par défaut : http://127.0.0.1:11434. Les serveurs distants sont refusés.</span>
          </label>
          <label className="field">Taille du contexte (num_ctx)
            <select className="select" value={settings.numCtx} onChange={(e) => saveSettings({ numCtx: +e.target.value })}>
              {[4096, 8192, 16384, 32768].map((n) => <option key={n} value={n}>{n.toLocaleString('fr-FR')} tokens{n === 8192 ? ' (recommandé)' : n >= 16384 ? ' (plus de RAM, plus lent)' : ''}</option>)}
            </select>
          </label>
          <label className="field">Température : {settings.temperature}
            <input type="range" min={0} max={1.2} step={0.1} value={settings.temperature} onChange={(e) => saveSettings({ temperature: +e.target.value })} />
            <span className="small muted">Niveau d’aléa des réponses. Bas (0–0.3) : précis et stable, idéal pour le code. Haut (0.8+) : plus créatif, mais plus d’erreurs.</span>
          </label>
          <label className="field">Modèle d’embedding (recherche dans un projet)
            <input className="input mono" defaultValue={settings.embedModel} onBlur={(e) => saveSettings({ embedModel: e.target.value })} />
            <span className="small muted">Transforme le code en vecteurs pour que l’IA retrouve les bons fichiers par le sens de la demande (bouton « Indexer » en mode Code). À télécharger dans Modèles, par exemple nomic-embed-text (~270 Mo).</span>
          </label>
          <label className="field">Modèle de vision (lecture des images)
            <input className="input mono" defaultValue={settings.visionModel} onBlur={(e) => saveSettings({ visionModel: e.target.value })} />
            <span className="small muted">Lit les captures d’écran collées ou jointes dans le chat (texte d’une erreur, d’une fenêtre…) quand le modèle choisi ne sait pas lire les images. À télécharger dans Modèles, par exemple qwen2.5vl:3b (~3,2 Go).</span>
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
        <h3>Question rapide</h3>
        <label className="field">Raccourci clavier global
          <input className="input mono" defaultValue={settings.quickShortcut} placeholder="vide = désactivé"
            onBlur={async (e) => { await saveSettings({ quickShortcut: e.target.value }); setShortcut(await kron.quick.shortcutStatus()); }} />
          <span className="small muted">Ouvre une petite fenêtre de question au-dessus de n’importe quelle application, avec le texte que vous venez de copier. Format : CommandOrControl+Shift+Space, Alt+K… Laissez vide pour désactiver.</span>
          {shortcut?.error ? <span className="small" style={{ color: 'var(--err-text)' }}>{shortcut.error}</span>
            : shortcut?.active ? <span className="small muted">Actif : {shortcut.active}</span> : null}
        </label>
      </div>

      <TasksSettings />

      <div className="card" style={{ marginBottom: 14 }}>
        <h3>Dictée vocale (Whisper)</h3>
        <p className="small muted" style={{ marginTop: 0 }}>
          Le bouton 🎤 Dicter du chat transcrit votre voix sur cet ordinateur avec whisper.cpp : rien n’est envoyé sur Internet.
          Installez whisper.cpp ({info?.platform === 'darwin' ? <code className="mono">brew install whisper-cpp</code> : <>archive <code className="mono">whisper-bin-x64.zip</code> des versions publiées sur github.com/ggml-org/whisper.cpp, puis indiquez <code className="mono">whisper-cli.exe</code> ci-dessous</>}),
          puis placez un modèle <code className="mono">ggml-base.bin</code> ou <code className="mono">ggml-small.bin</code> (huggingface.co/ggerganov/whisper.cpp) dans le dossier des modèles.
        </p>
        {whisperSt && (
          <div className="row wrap" style={{ marginBottom: 10 }}>
            {whisperSt.found ? <span className="tag ok">Prêt</span> : <span className="tag warn">{whisperSt.error}</span>}
            {whisperSt.binary && <span className="pill mono small" title="Programme">{whisperSt.binary}</span>}
            {whisperSt.model && <span className="pill mono small" title="Modèle">{whisperSt.model.split(/[\\/]/).pop()}</span>}
            <div className="spacer" />
            <button className="btn sm" onClick={() => kron.whisper.openFolder()}>Ouvrir le dossier des modèles</button>
            <button className="btn sm ghost" onClick={refreshWhisper}>⟳ Vérifier</button>
          </div>
        )}
        <div className="grid g2">
          <label className="field">Programme whisper.cpp
            <input className="input mono" defaultValue={settings.whisperPath} placeholder="vide = whisper-cli trouvé automatiquement" onBlur={async (e) => { await saveSettings({ whisperPath: e.target.value }); refreshWhisper(); }} />
          </label>
          <label className="field">Fichier du modèle
            <input className="input mono" defaultValue={settings.whisperModel} placeholder="vide = premier .bin du dossier des modèles" onBlur={async (e) => { await saveSettings({ whisperModel: e.target.value }); refreshWhisper(); }} />
          </label>
          <label className="field">Langue parlée
            <select className="select" value={settings.whisperLanguage} onChange={(e) => saveSettings({ whisperLanguage: e.target.value })}>
              {[['fr', 'Français'], ['en', 'Anglais'], ['es', 'Espagnol'], ['de', 'Allemand'], ['it', 'Italien'], ['auto', 'Détection automatique']].map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
          </label>
        </div>
      </div>

      <div className="card" style={{ marginBottom: 14 }}>
        <h3>Ghidra (reverse engineering)</h3>
        <div className="small muted" style={{ marginBottom: 10 }}>
          Kron décompile les binaires avec <span className="mono">support/analyzeHeadless</span>, l’outil en ligne de commande fourni avec Ghidra.
          Laissez le champ vide pour une détection automatique. Ghidra a besoin d’un <b>JDK récent</b> (JDK 25 pour Ghidra 12).
        </div>
        <GhidraSetup onDone={async () => { await saveSettings({}); setGh(await kron.ghidra.status(true)); }} />
        <div className="row" style={{ marginBottom: 8 }}>
          {gh?.found
            ? <span className="tag ok">Ghidra {gh.version || ''} détecté</span>
            : <span className="tag err">Introuvable</span>}
          {gh?.java ? <span className={gh.javaOk === false ? 'tag warn' : 'tag'} title={gh.javaOk === false ? `Ghidra demande Java ${gh.javaRequired} ou plus` : undefined}>Java {gh.java}{gh.javaOk === false ? (gh.javaIsJre ? ` — JRE, un JDK ${gh.javaRequired}+ est requis` : ` — trop ancien (${gh.javaRequired}+ requis)`) : ''}</span> : <span className="tag warn">Java non détecté</span>}
          {gh?.dir && <span className="small muted mono" style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis' }}>{gh.dir}</span>}
        </div>
        <div className="row wrap">
          <input className="input mono" style={{ flex: 1, minWidth: 260 }} placeholder={gh?.found ? gh.dir : 'Dossier d’installation de Ghidra (ex. C:\\ghidra_11.4_PUBLIC)'}
            value={ghPath} onChange={(e) => setGhPath(e.target.value)} />
          <button className="btn sm" disabled={ghBusy} onClick={async () => { const f = await kron.dialog.folder(); if (f) { setGhPath(f); await detectGhidra(f); } }}>Parcourir…</button>
          <button className="btn sm primary" disabled={ghBusy} onClick={() => detectGhidra(ghPath.trim())}>{ghBusy ? '…' : 'Enregistrer et détecter'}</button>
          {!!settings.ghidraPath && <button className="btn sm ghost" disabled={ghBusy} onClick={() => { setGhPath(''); detectGhidra(''); }}>Effacer</button>}
        </div>
        <div className="grid g2" style={{ marginTop: 12 }}>
          <label><b className="small">Fonctions décompilées au maximum</b>
            <input className="input" type="number" min={1} max={2000} value={settings.ghidraMaxFunctions}
              onChange={(e) => saveSettings({ ghidraMaxFunctions: Number(e.target.value) })} />
            <span className="small muted">Les plus grosses d’abord. 300 par défaut.</span>
          </label>
          <label><b className="small">Délai maximum d’une analyse (secondes)</b>
            <input className="input" type="number" min={60} max={7200} step={60} value={settings.ghidraTimeoutSec}
              onChange={(e) => saveSettings({ ghidraTimeoutSec: Number(e.target.value) })} />
            <span className="small muted">Au-delà, Ghidra est arrêté. 900 s par défaut.</span>
          </label>
        </div>
        {gh?.found && (
          <p className="small muted" style={{ marginBottom: 0 }}>
            Les outils <span className="mono">ghidra_analyze</span>, <span className="mono">ghidra_functions</span>, <span className="mono">ghidra_decompile</span> et{' '}
            <span className="mono">ghidra_strings</span> sont proposés à l’IA en lecture seule, limités à vos dossiers autorisés. Désactivables dans « Outils MCP ».
          </p>
        )}
        {!gh?.found && !!gh?.searched?.length && (
          <details style={{ marginTop: 8 }}>
            <summary className="small muted" style={{ cursor: 'pointer' }}>Emplacements examinés ({gh.searched.length})</summary>
            <div className="small muted mono" style={{ maxHeight: 140, overflow: 'auto', marginTop: 6 }}>{gh.searched.join('\n')}</div>
          </details>
        )}
      </div>

      <SkillsSettings />

      <div className="card" style={{ marginBottom: 14 }}>
        <h3>Serveurs MCP</h3>
        {settings.mcpServers.map((s) => (
          <div key={s.id} className="row" style={{ padding: '7px 0', borderBottom: '1px solid var(--line)' }}>
            <Toggle checked={s.enabled} onChange={(v) => saveSettings({ mcpServers: settings.mcpServers.map((x) => (x.id === s.id ? { ...x, enabled: v } : x)) })} />
            <div style={{ flex: 1 }}>
              <b>{s.name}</b> <span className="tag">{s.kind === 'bundled-desktop-commander' ? 'intégré' : 'personnalisé'}</span>
              <div className="small muted mono">{s.kind === 'bundled-desktop-commander' ? '@wonderwhy-er/desktop-commander (inclus dans Kron, télémétrie coupée)' : `${s.command} ${(s.args || []).join(' ')}`}</div>
              {s.kind === 'bundled-desktop-commander' && <div className="small muted">Donne à l’agent l’accès à ton ordinateur : lire et modifier des fichiers, lancer des commandes dans le terminal.</div>}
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
        <h3>À propos</h3>
        <div className="small muted">Kron {info?.version} · AppMaker Studio · Données : <span className="mono">{info?.userData}</span></div>
        <div className="small muted">Aucune donnée n’est envoyée hors de votre ordinateur. Ollama est forcé sur localhost, aucun serveur réseau n’est ouvert, et les serveurs MCP communiquent en stdio.</div>
      </div>
    </div>
  );
}
