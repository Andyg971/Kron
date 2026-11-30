import React, { useEffect, useRef, useState } from 'react';
import { kron, uid } from '../api';
import { useStore } from '../App';
import { Markdown } from '../components/Markdown';
import type { AgentEvent, ChatMessage, ChatMode, ModelRole, ToolCallRecord } from '../../shared/types';
import { pickModel } from '../modelPick';

interface Props {
  active: boolean;
  mode: 'chat' | 'code';
  conversationId: string | null;
  onConversation: (id: string) => void;
  pendingAttach: { name: string; path: string; text: string } | null;
  clearAttach: () => void;
}

type Attachment = { name: string; path: string; text: string };

const STATUS: Record<ToolCallRecord['status'], { label: string; cls: string }> = {
  pending: { label: 'en attente', cls: '' },
  'awaiting-confirmation': { label: 'confirmation…', cls: 'warn' },
  running: { label: 'en cours', cls: 'info' },
  done: { label: 'ok', cls: 'ok' },
  error: { label: 'erreur', cls: 'err' },
  denied: { label: 'refusé', cls: 'err' },
  blocked: { label: 'bloqué', cls: 'err' },
};

function argSummary(c: ToolCallRecord) {
  const a = c.args || {};
  return a.command || a.path || a.file_path || a.source || (a.paths && a.paths.join(', ')) || a.pattern || (a.pid ? `PID ${a.pid}` : '') || JSON.stringify(a).slice(0, 120);
}

function ToolCard({ c }: { c: ToolCallRecord }) {
  const [open, setOpen] = useState(false);
  const st = STATUS[c.status];
  return (
    <div className="tool">
      <div className="tool-head" onClick={() => setOpen(!open)}>
        <span>{c.status === 'running' || c.status === 'awaiting-confirmation' ? '⏳' : c.status === 'done' ? '✓' : c.status === 'pending' ? '·' : '✕'}</span>
        <span className="name">{c.name}</span>
        <span className="arg">{argSummary(c)}</span>
        <span className={`tag ${st.cls}`}>{st.label}</span>
        <span className="muted">{open ? '▾' : '▸'}</span>
      </div>
      {open && (
        <div className="tool-body">
          <div className="small muted">Arguments</div>
          <pre>{JSON.stringify(c.args, null, 2)}</pre>
          {(c.result || c.error) && <><div className="small muted">{c.error ? 'Erreur' : 'Résultat'}</div><pre>{c.error || c.result}</pre></>}
        </div>
      )}
    </div>
  );
}

function MessageView({ m, streaming }: { m: ChatMessage; streaming: boolean }) {
  if (m.role === 'tool' || m.role === 'system') return null;
  if (m.role === 'user') {
    return (
      <div className="msg user">
        <div className="avatar">Toi</div>
        <div className="msg-body">
          <div className="bubble"><Markdown text={m.content} /></div>
          {m.attachments?.length ? <div style={{ marginTop: 6 }}>{m.attachments.map((a) => <span key={a.path} className="attach-chip">📎 {a.name} <span className="muted">{Math.round(a.chars / 1000)}k car.</span></span>)}</div> : null}
        </div>
      </div>
    );
  }
  const empty = !m.content && !m.toolCalls?.length && !m.thinking && !m.error;
  return (
    <div className="msg assistant">
      <div className="avatar">K</div>
      <div className="msg-body">
        <div className="msg-head">{m.model || 'KronAi'}{m.aborted && <span className="tag warn">interrompu</span>}</div>
        {m.thinking && (
          <details className="thinking" open={streaming && !m.content}>
            <summary>Réflexion du modèle</summary>
            <pre>{m.thinking}</pre>
          </details>
        )}
        {streaming && empty && <Waiting />}
        {m.content && <Markdown text={m.content || ''} streaming={streaming && !m.toolCalls?.some((c) => c.status === 'running')} />}
        {m.toolCalls?.map((c) => <ToolCard key={c.id} c={c} />)}
        {m.error && <div className="err-box">⚠️ {m.error}</div>}
        {m.stats?.tokensPerSec && <div className="stats">{m.stats.evalCount} tokens · {m.stats.tokensPerSec} tok/s</div>}
      </div>
    </div>
  );
}

const SUGGEST_CHAT: { t: string; p: string; m?: ChatMode }[] = [
  { t: '⚡ Question rapide', p: 'Explique-moi la différence entre TCP et UDP en 5 points.', m: 'fast' },
  { t: '🛠 Explorer mon Bureau', p: 'Liste le contenu de mon Bureau et résume ce que tu y trouves.', m: 'chat' },
  { t: '🛠 Écrire un rapport', p: 'Crée un fichier Markdown « notes-kronai.md » dans Documents avec un modèle de rapport technique.', m: 'chat' },
  { t: '🧠 Raisonner', p: 'Un train part à 14h12 à 87 km/h, un autre à 14h40 à 112 km/h sur la même voie. Quand le second rattrape-t-il le premier ?', m: 'reason' },
];

const MODES: { id: ChatMode; label: string; title: string }[] = [
  { id: 'fast', label: '⚡ Rapide', title: 'Réponse directe, sans accès aux fichiers : démarre presque immédiatement' },
  { id: 'chat', label: '🛠 Agent', title: 'L’IA peut lire/écrire vos fichiers et lancer des commandes (plus lent au démarrage)' },
  { id: 'reason', label: '🧠 Raisonnement', title: 'Réflexion pas à pas, sans outils (qwen3 conseillé)' },
];

function savedMode(): ChatMode {
  try { const m = localStorage.getItem('kron.chatMode') as ChatMode; if (m === 'fast' || m === 'chat' || m === 'reason') return m; } catch { /* ignore */ }
  return 'fast';
}

function Waiting() {
  const [t, setT] = useState(0);
  useEffect(() => { const i = setInterval(() => setT((x) => x + 1), 1000); return () => clearInterval(i); }, []);
  return <div className="small muted">⏳ Le modèle lit votre demande… {t} s{t > 20 ? ' (sur processeur, le premier message d’une conversation est le plus long)' : ''}</div>;
}
const SUGGEST_CODE = [
  { t: 'Analyser l’architecture', p: 'Analyse ce projet : identifie son architecture, ses dépendances et ses points d’entrée, puis résume.' },
  { t: 'Corriger les erreurs', p: 'Lance le build ou les tests du projet, analyse les erreurs et propose un plan de corrections.' },
  { t: 'Rapport technique', p: 'Analyse ce projet, examine les fonctions principales et crée un rapport technique Markdown dans le dossier Documents.' },
  { t: 'Refactoriser', p: 'Identifie le code dupliqué ou trop complexe et propose un plan de refactorisation fichier par fichier.' },
];

export function ChatPage({ active, mode, conversationId, onConversation, pendingAttach, clearAttach }: Props) {
  const { model, models, ollama, refreshConversations, settings, toast, mcp, setModel } = useStore();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [convId, setConvId] = useState<string | null>(conversationId);
  const [chatMode, setChatModeState] = useState<ChatMode>(mode === 'code' ? 'code' : savedMode());
  const setChatMode = (m: ChatMode) => { setChatModeState(m); if (mode !== 'code') { try { localStorage.setItem('kron.chatMode', m); } catch { /* ignore */ } } };
  const [projectFolder, setProjectFolder] = useState<string | undefined>();
  const [input, setInput] = useState('');
  const [preview, setPreview] = useState(false);
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [runId, setRunId] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const taRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (conversationId) kron.conv.get(conversationId).then((c) => {
      if (!c) return;
      setMessages(c.messages);
      setProjectFolder(c.projectFolder);
      if (c.mode !== 'code') setChatMode(c.mode);
    });
  }, []);

  useEffect(() => {
    if (pendingAttach) { setAttachments((a) => [...a, pendingAttach]); clearAttach(); }
  }, [pendingAttach]);

  // Abonnement unique : la référence évite de rater les premiers événements d'un run.
  const runRef = useRef<string | null>(null);

  // Choix automatique du modèle selon le mode (⚡ → 3b, 🛠 → coder 7b, 🧠 → qwen3…).
  const role: ModelRole = mode === 'code' ? 'code' : (chatMode as ModelRole);
  useEffect(() => {
    if (!active || !settings?.autoModel || !models.length) return;
    setModel(pickModel(role, settings, models, model));
  }, [active, role, settings?.autoModel, JSON.stringify(settings?.modeModels), models.length]);
  // Les tokens arrivent par paquets toutes les 50 ms : un seul rendu Markdown par paquet, pas par token.
  const pend = useRef<Map<string, { content: string; thinking: string }>>(new Map());
  const flushTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const flushPending = () => {
    if (flushTimer.current) { clearTimeout(flushTimer.current); flushTimer.current = null; }
    if (!pend.current.size) return;
    const batch = pend.current;
    pend.current = new Map();
    setMessages((ms) => ms.map((m) => {
      const p = batch.get(m.id);
      return p ? { ...m, content: m.content + p.content, ...(p.thinking ? { thinking: (m.thinking || '') + p.thinking } : {}) } : m;
    }));
  };
  useEffect(() => {
    const off = kron.agent.onEvent((e: AgentEvent) => {
      if (!runRef.current || e.runId !== runRef.current) return;
      if (e.type === 'token' || e.type === 'thinking') {
        const p = pend.current.get(e.messageId) || { content: '', thinking: '' };
        if (e.type === 'token') p.content += e.content; else p.thinking += e.content;
        pend.current.set(e.messageId, p);
        if (!flushTimer.current) flushTimer.current = setTimeout(flushPending, 50);
        return;
      }
      flushPending(); // l'ordre des événements est conservé
      setMessages((ms) => {
        switch (e.type) {
          case 'message': return [...ms, e.message];
          case 'message-update': return ms.map((m) => (m.id === e.message.id ? { ...e.message } : m));
          case 'tool-update': return ms.map((m) => {
            if (m.id !== e.messageId) return m;
            const calls = m.toolCalls || [];
            const i = calls.findIndex((c) => c.id === e.call.id);
            return { ...m, toolCalls: i >= 0 ? calls.map((c) => (c.id === e.call.id ? e.call : c)) : [...calls, e.call] };
          });
          default: return ms;
        }
      });
      if (e.type === 'done') {
        runRef.current = null;
        setRunId(null);
        setConvId(e.conversation.id);
        onConversation(e.conversation.id);
        refreshConversations();
      }
    });
    return off;
  }, []);

  useEffect(() => {
    const el = scrollRef.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [messages]);

  useEffect(() => {
    const ta = taRef.current;
    if (ta) { ta.style.height = 'auto'; ta.style.height = Math.min(260, ta.scrollHeight) + 'px'; }
  }, [input, preview]);

  async function send(text = input, forcedMode?: ChatMode) {
    const t = text.trim();
    const runMode = forcedMode ?? chatMode;
    if (forcedMode && mode !== 'code') setChatMode(forcedMode);
    if (!t || runId) return;
    if (!ollama.connected) return toast('Ollama est hors ligne : lancez Ollama puis réessayez.', true);
    if (!models.some((m) => m.name === model)) return toast('Aucun modèle valide sélectionné.', true);
    const id = uid();
    stick.current = true;
    runRef.current = id;
    setRunId(id);
    setInput('');
    setPreview(false);
    const att = attachments;
    setAttachments([]);
    await kron.agent.run({ runId: id, conversationId: convId ?? undefined, text: t, model, mode: runMode, projectFolder, attachments: att });
  }

  async function attach() {
    const files: any[] = await kron.dialog.attach();
    for (const f of files) if (f.error) toast(`${f.name} : ${f.error}`, true);
    setAttachments((a) => [...a, ...files.filter((f) => !f.error)]);
  }

  async function pickFolder() {
    const f = await kron.dialog.folder();
    if (f) {
      setProjectFolder(f);
      if (settings && !settings.allowedFolders.some((a) => f.toLowerCase().startsWith(a.toLowerCase()))) {
        toast('Ce dossier n’est pas dans les dossiers autorisés : ajoutez-le dans Paramètres pour que l’IA puisse y accéder.', true);
      }
    }
  }

  const streamingId = runId ? [...messages].reverse().find((m) => m.role === 'assistant')?.id : null;
  const caps = models.find((m) => m.name === model)?.capabilities || [];
  const dcOk = mcp.find((m) => m.id === 'desktop-commander')?.state === 'connected';
  const suggestions = mode === 'code' ? SUGGEST_CODE : SUGGEST_CHAT;

  return (
    <div className="chat">
      <div className="chat-scroll" ref={scrollRef} onScroll={(e) => { const el = e.currentTarget; stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80; }}>
        {messages.length === 0 ? (
          <div className="welcome">
            <div className="brand-mark">K</div>
            <h2>{mode === 'code' ? 'Assistant de programmation' : 'Que fait-on aujourd’hui ?'}</h2>
            <p className="muted">
              {model ? <>Modèle : <b>{model}</b>. </> : null}
              {mode === 'chat' && chatMode === 'fast' ? 'Mode ⚡ Rapide : réponse directe sans accès aux fichiers. Passez en 🛠 Agent pour que l’IA agisse sur votre PC.' : mode === 'chat' && chatMode === 'reason' ? 'Mode 🧠 Raisonnement : réflexion pas à pas, sans accès aux fichiers.' : dcOk ? `L’IA peut agir sur vos fichiers en mode ${settings?.accessMode === 'modify' ? 'modification' : 'lecture seule'}, dans les dossiers autorisés.` : 'Desktop Commander n’est pas connecté : l’IA répondra sans accès à vos fichiers.'}
              {caps.length > 0 && !caps.includes('tools') && ' Ce modèle n’a pas de tool calling natif : KronAi utilise un protocole texte, moins fiable.'}
            </p>
            {mode === 'code' && (
              <div className="row" style={{ justifyContent: 'center', marginTop: 14 }}>
                <button className="btn primary" onClick={pickFolder}>📂 {projectFolder ? 'Changer de projet' : 'Choisir le dossier du projet'}</button>
                {projectFolder && <span className="pill mono">{projectFolder}</span>}
              </div>
            )}
            <div className="suggest">
              {suggestions.map((s: any) => <button key={s.t} onClick={() => send(s.p, s.m)}><b>{s.t}</b>{s.p}</button>)}
            </div>
          </div>
        ) : (
          <div className="chat-inner">
            {messages.map((m) => <MessageView key={m.id} m={m} streaming={m.id === streamingId} />)}
          </div>
        )}
      </div>
      <div className="composer-wrap">
        <div className="composer">
          {attachments.length > 0 && (
            <div>{attachments.map((a, i) => <span key={i} className="attach-chip">📎 {a.name}<button onClick={() => setAttachments(attachments.filter((_, k) => k !== i))}>✕</button></span>)}</div>
          )}
          {preview ? (
            <div className="preview" onClick={() => setPreview(false)}>{input ? <Markdown text={input} /> : <span className="muted">Rien à prévisualiser</span>}</div>
          ) : (
            <textarea
              ref={taRef}
              value={input}
              placeholder={mode === 'code' ? 'Décrivez la tâche sur le projet… (Markdown accepté)' : 'Demandez quelque chose à votre IA locale… (Markdown accepté)'}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(); } }}
              autoFocus
            />
          )}
          <div className="composer-bar">
            <button className="btn ghost sm" onClick={attach} title="Joindre des fichiers texte">📎 Joindre</button>
            <button className={`btn ghost sm`} onClick={() => setPreview(!preview)} title="Aperçu Markdown">{preview ? '✎ Éditer' : '👁 Aperçu'}</button>
            {mode === 'chat' ? (
              <div className="seg" style={{ marginLeft: 4 }}>
                {MODES.map((x) => <button key={x.id} className={chatMode === x.id ? 'on' : ''} title={x.title} onClick={() => setChatMode(x.id)}>{x.label}</button>)}
              </div>
            ) : (
              <button className="btn ghost sm mono" onClick={pickFolder} title={projectFolder}>📂 {projectFolder ? projectFolder.split(/[\\/]/).pop() : 'Projet…'}</button>
            )}
            <div className="spacer" />
            {runId ? (
              <button className="btn danger" onClick={() => kron.agent.abort(runId)}>■ Arrêter</button>
            ) : (
              <button className="btn primary" disabled={!input.trim() || !ollama.connected} onClick={() => send()}>Envoyer ↵</button>
            )}
          </div>
        </div>
        <div className="hint">Entrée pour envoyer · Maj+Entrée pour un saut de ligne · Les actions sensibles vous seront toujours soumises.</div>
      </div>
    </div>
  );
}
