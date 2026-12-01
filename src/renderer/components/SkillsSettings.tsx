import React, { useEffect, useState } from 'react';
import { kron } from '../api';
import { useStore } from '../App';
import type { RtkStatus, SkillInfo } from '../../shared/types';

function Toggle({ checked, onChange }: { checked: boolean; onChange: (v: boolean) => void }) {
  return <label className="switch"><input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} /><span /></label>;
}

const INSTALL = [
  { label: 'Homebrew (macOS, Linux)', cmd: 'brew install rtk' },
  { label: 'Cargo (Rust)', cmd: 'cargo install --git https://github.com/rtk-ai/rtk' },
];

export function SkillsSettings() {
  const { settings, saveSettings, toast } = useStore();
  const [skills, setSkills] = useState<SkillInfo[]>([]);
  const [rtk, setRtk] = useState<RtkStatus | null>(null);
  const [gain, setGain] = useState('');
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({ name: '', description: '', body: '' });
  const [cmds, setCmds] = useState('');

  const loadSkills = () => kron.skills.list().then(setSkills);
  useEffect(() => { loadSkills(); kron.rtk.status().then(setRtk); }, []);
  useEffect(() => { if (settings) setCmds(settings.rtkCommands.join('\n')); }, [settings?.rtkCommands.join('\n')]);
  if (!settings) return null;

  async function create() {
    const r = await kron.skills.save(form.name, form.description, form.body);
    if (!r.ok) return toast(r.error || 'Skill non créé', true);
    toast(`Skill /${form.name.trim().toLowerCase()} créé`);
    setForm({ name: '', description: '', body: '' });
    loadSkills();
  }

  async function recheck() {
    setBusy(true);
    try { setRtk(await kron.rtk.status(true)); } finally { setBusy(false); }
  }

  async function showGain() {
    setBusy(true);
    try { const r = await kron.rtk.gain(); setGain(r.output); } finally { setBusy(false); }
  }

  const copy = (t: string) => { navigator.clipboard?.writeText(t).then(() => toast('Commande copiée'), () => toast('Copie refusée', true)); };

  return (
    <>
      <div className="card" style={{ marginBottom: 14 }}>
        <h3>🪨 Skills (commandes « / »)</h3>
        <p className="small muted" style={{ marginTop: 0 }}>
          Tapez <span className="mono">/</span> dans le chat pour activer un skill. Il ajoute quelques lignes au prompt de la conversation, rien d’autre.
          Exemple : <span className="mono">/caveman ultra</span> ; <span className="mono">/caveman off</span> pour l’arrêter. Idée du mode caveman : projet JuliusBrussee/caveman (texte du prompt propre à KronAi).
        </p>
        {skills.map((s) => (
          <div key={s.id} className="row" style={{ padding: '7px 0', borderBottom: '1px solid var(--line)' }}>
            <div style={{ flex: 1 }}>
              <b className="mono">{s.icon} /{s.id}</b> <span className="tag">{s.builtin ? 'intégré' : 'perso'}</span>
              {s.args && <span className="small muted"> · {s.args.join(' | ')}</span>}
              <div className="small muted">{s.description}</div>
            </div>
            {!s.builtin && <button className="btn sm ghost" onClick={async () => { await kron.skills.remove(s.id); loadSkills(); }}>Supprimer</button>}
          </div>
        ))}
        <div style={{ marginTop: 12 }}>
          <b className="small">Créer un skill</b>
          <div className="grid g2" style={{ marginTop: 6 }}>
            <input className="input mono" placeholder="Nom (ex. revue-code)" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            <input className="input" placeholder="Description courte" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
          </div>
          <textarea className="input" style={{ width: '100%', marginTop: 8, minHeight: 90 }} placeholder="Instructions données au modèle quand le skill est actif (4000 caractères max)…" value={form.body} onChange={(e) => setForm({ ...form, body: e.target.value })} />
          <div className="row" style={{ marginTop: 8 }}>
            <button className="btn sm primary" disabled={!form.name.trim() || !form.body.trim()} onClick={create}>＋ Créer</button>
            <button className="btn sm ghost" onClick={() => kron.skills.openFolder()}>📁 Ouvrir le dossier des skills</button>
            <span className="small muted">Un skill = un dossier avec un fichier <span className="mono">SKILL.md</span>.</span>
          </div>
        </div>
      </div>

      <div className="card" style={{ marginBottom: 14 }}>
        <h3>⚡ rtk : sorties de commandes plus courtes</h3>
        <p className="small muted" style={{ marginTop: 0 }}>
          <b>rtk</b> (Rust Token Killer) condense la sortie de commandes comme <span className="mono">git status</span> ou les tests avant qu’elle n’entre dans le contexte du modèle.
          Utile avec un petit contexte local. KronAi ne l’installe pas et ne lance jamais <span className="mono">rtk init</span> (qui modifierait la configuration de vos autres agents).
        </p>
        <div className="row" style={{ flexWrap: 'wrap', gap: 8 }}>
          {rtk?.verified ? <span className="tag ok">rtk {rtk.version?.replace(/^rtk\s*/i, '') || ''} détecté</span>
            : rtk?.found ? <span className="tag warn">rtk trouvé mais non vérifié</span>
            : <span className="tag">rtk non installé</span>}
          {rtk?.path && <span className="small muted mono">{rtk.path}</span>}
          <div className="spacer" />
          <button className="btn sm" disabled={busy} onClick={recheck}>↻ Revérifier</button>
          <button className="btn sm" disabled={busy || !rtk?.verified} onClick={showGain}>📊 Voir les économies</button>
        </div>
        {rtk?.note && <div className="err-box" style={{ marginTop: 8 }}>{rtk.note}</div>}
        {gain && <pre className="mono small" style={{ marginTop: 8, maxHeight: 220, overflow: 'auto' }}>{gain}</pre>}

        <div className="row" style={{ marginTop: 12 }}>
          <Toggle checked={settings.useRtk} onChange={(v) => saveSettings({ useRtk: v })} />
          <div>
            <b>Utiliser rtk pour les commandes de la liste</b>
            <div className="small muted">Seulement les commandes simples (sans <span className="mono">| ; &amp; &gt;</span>). La sécurité et le journal voient toujours la commande d’origine.</div>
          </div>
        </div>
        <label className="field" style={{ marginTop: 10 }}>
          Commandes passées par rtk (une par ligne, préfixe)
          <textarea className="input mono" style={{ minHeight: 110 }} value={cmds} onChange={(e) => setCmds(e.target.value)} />
        </label>
        <button className="btn sm" style={{ marginTop: 6 }} onClick={() => saveSettings({ rtkCommands: cmds.split('\n').map((c) => c.trim()).filter(Boolean) })}>Enregistrer la liste</button>

        {!rtk?.found && (
          <div style={{ marginTop: 12 }}>
            <b className="small">Installer rtk</b> <span className="small muted">(à lancer vous-même dans un terminal, puis « Revérifier »)</span>
            {INSTALL.map((i) => (
              <div key={i.cmd} className="row" style={{ marginTop: 6 }}>
                <span className="small muted" style={{ width: 170 }}>{i.label}</span>
                <span className="mono small" style={{ flex: 1 }}>{i.cmd}</span>
                <button className="btn sm ghost" onClick={() => copy(i.cmd)}>Copier</button>
              </div>
            ))}
            <div className="small muted" style={{ marginTop: 6 }}>Un autre outil nommé « rtk » (Rust Type Kit) existe : KronAi vérifie que <span className="mono">rtk gain</span> répond avant de l’utiliser.</div>
          </div>
        )}
      </div>
    </>
  );
}
