import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Icon, type IconName } from '../components/Icon';
import { kron, uid } from '../api';
import { useStore } from '../App';
import { Markdown } from '../components/Markdown';
import type { ActiveSkill, AgentEvent, ChatMessage, ChatMode, IndexEvent, IndexStatus, ModelRole, QuotedPassage, RunUndoReport, SkillInfo, ToolCallRecord } from '../../shared/types';
import { cleanError } from '../errors';
import { pickModel } from '../modelPick';
import { SelectionMenu } from '../components/SelectionMenu';
import { PromptTemplates } from '../components/PromptTemplates';
import { MicButton } from '../components/MicButton';
import { nextLevel, parseSlash, slashSuggestions } from '../skillsUtil';

interface Props {
  active: boolean;
  mode: 'chat' | 'code' | 'reverse';
  conversationId: string | null;
  onConversation: (id: string) => void;
  pendingAttach: { name: string; path: string; text: string } | null;
  clearAttach: () => void;
}

/** `image` : capture en base64 (PNG/JPEG), lue par un modèle de vision avant la réponse. */
type Attachment = { name: string; path: string; text: string; image?: string };

const MAX_PASTED_IMAGE = 15_000_000;

/** Image collée (Ctrl+V d'une capture d'écran) → pièce jointe. */
function readPastedImage(file: File): Promise<Attachment> {
  return new Promise((resolve, reject) => {
    if (file.size > MAX_PASTED_IMAGE) return reject(new Error('Image trop lourde (15 Mo au plus).'));
    const r = new FileReader();
    r.onload = () => resolve({ name: file.name && file.name !== 'image.png' ? file.name : `Capture ${new Date().toLocaleTimeString('fr-FR')}.png`, path: '', text: '', image: String(r.result).replace(/^data:[^,]*,/, '') });
    r.onerror = () => reject(new Error('Image illisible.'));
    r.readAsDataURL(file);
  });
}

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
        <span>{c.status === 'running' || c.status === 'awaiting-confirmation' ? '…' : c.status === 'done' ? '✓' : c.status === 'pending' ? '·' : '✕'}</span>
        <span className="name">{c.name}</span>
        <span className="arg">{argSummary(c)}</span>
        {c.via && <span className="tag" title={`Sortie condensée par ${c.via} pour économiser des tokens`}>{c.via}</span>}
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

function MessageView({ m, streaming, onJump }: { m: ChatMessage; streaming: boolean; onJump: (id?: string) => void }) {
  if (m.role === 'tool' || m.role === 'system') return null;
  if (m.role === 'user') {
    return (
      <div className="msg user" data-mid={m.id} data-role="user">
        <div className="avatar">Toi</div>
        <div className="msg-body">
          {m.quotes?.length ? (
            <div className="quote-refs">
              {m.quotes.map((q, i) => (
                <button key={i} className="quote-ref" title="Aller au passage cité" onClick={() => onJump(q.messageId)}>
                  <span className="qa">↩</span><span className="qt">{q.text}</span>
                </button>
              ))}
            </div>
          ) : null}
          <div className="bubble"><Markdown text={m.content} /></div>
          {m.attachments?.length ? <div style={{ marginTop: 6 }}>{m.attachments.map((a, i) => <span key={i} className="attach-chip">{a.path === 'image' && <Icon name="image" size={13} />}{a.name} <span className="muted">{a.path === 'image' ? (a.chars ? 'lue' : 'lecture…') : `${Math.round(a.chars / 1000)}k car.`}</span></span>)}</div> : null}
        </div>
      </div>
    );
  }
  const empty = !m.content && !m.toolCalls?.length && !m.thinking && !m.error;
  return (
    <div className="msg assistant" data-mid={m.id} data-role="assistant">
      <div className="avatar">K</div>
      <div className="msg-body">
        <div className="msg-head">{m.model || 'Kron'}{m.aborted && <span className="tag warn">interrompu</span>}</div>
        {m.thinking && (
          <details className="thinking" open={streaming && !m.content}>
            <summary>Réflexion du modèle</summary>
            <pre>{m.thinking}</pre>
          </details>
        )}
        {streaming && empty && <Waiting />}
        {m.content && <Markdown text={m.content || ''} streaming={streaming && !m.toolCalls?.some((c) => c.status === 'running')} />}
        {m.toolCalls?.map((c) => <ToolCard key={c.id} c={c} />)}
        {m.error && <div className="err-box">{m.error}</div>}
        {m.contextNote && <div className="stats">⚠️ {m.contextNote} Vous pouvez agrandir le contexte dans Paramètres.</div>}
        {m.stats?.tokensPerSec && <div className="stats">{m.stats.evalCount} tokens · {m.stats.tokensPerSec} tok/s</div>}
      </div>
    </div>
  );
}

/** Outils qui changent quelque chose sur le disque : seule une tâche qui en a utilisé un propose « Annuler la tâche ». */
const CHANGING_TOOLS = new Set(['write_file', 'edit_block', 'create_directory', 'move_file', 'delete_path', 'write_pdf', 'start_process', 'interact_with_process']);

/** Dernier message de chaque tâche ayant modifié quelque chose → identifiant de la tâche. */
function undoableRuns(messages: ChatMessage[]): Map<string, string> {
  const out = new Map<string, string>();
  let run: string | undefined;
  let changed = false;
  let last = '';
  const close = () => { if (run && changed && last) out.set(last, run); };
  for (const m of messages) {
    if (m.role === 'user') { close(); run = m.runId; changed = false; last = ''; continue; }
    if (m.role === 'assistant') last = m.id;
    if (m.toolCalls?.some((c) => c.status === 'done' && CHANGING_TOOLS.has(c.name))) changed = true;
  }
  close();
  return out;
}

function reportText(r: RunUndoReport): string {
  const parts = [r.undone.length ? `${r.undone.length} action(s) annulée(s).` : 'Aucune modification de fichier à annuler.'];
  if (r.failed.length) parts.push(`Échecs : ${r.failed.join(' ; ')}`);
  if (r.manual.length) parts.push(`À restaurer depuis la Corbeille : ${r.manual.join(', ')}`);
  if (r.commands.length) parts.push(`Commandes non annulables : ${r.commands.join(' ; ')}`);
  return parts.join(' ');
}

function UndoRunButton({ runId }: { runId: string }) {
  const { toast } = useStore();
  const [state, setState] = useState<'idle' | 'busy' | 'done'>('idle');
  async function go() {
    if (!confirm('Annuler toutes les modifications de fichiers faites par cette tâche ? Les fichiers reviennent à leur état d’avant la tâche.')) return;
    setState('busy');
    try {
      const r: RunUndoReport = await kron.journal.undoRun(runId);
      setState('done');
      toast(reportText(r), r.failed.length > 0);
    } catch (e: any) { setState('idle'); toast(cleanError(e), true); }
  }
  if (state === 'done') return <div className="small muted undo-run">Tâche annulée.</div>;
  return (
    <div className="undo-run">
      <button className="btn sm ghost" disabled={state === 'busy'} onClick={go} title="Remet les fichiers créés, modifiés ou déplacés par cette tâche dans leur état d’avant. Les commandes lancées ne peuvent pas être annulées.">
        <Icon name="refresh" size={14} /> {state === 'busy' ? 'Annulation…' : 'Annuler toute la tâche'}
      </button>
    </div>
  );
}

const samePath = (a: string, b: string) => a.replace(/[\\/]+$/, '').toLowerCase() === b.replace(/[\\/]+$/, '').toLowerCase();

/** Index de recherche par le sens du projet : état, progression, bouton pour (ré)indexer. */
function IndexButton({ folder }: { folder: string }) {
  const { toast } = useStore();
  const [st, setSt] = useState<IndexStatus | null>(null);
  const [prog, setProg] = useState<IndexEvent | null>(null);
  useEffect(() => {
    let live = true;
    const refresh = () => kron.index.status(folder).then((s: IndexStatus) => { if (live) setSt(s); }).catch(() => {});
    setProg(null);
    refresh();
    // L'agent peut aussi indexer (outil search_project) : la progression s'affiche ici dans les deux cas.
    const off = kron.index.onEvent((e: IndexEvent) => {
      if (!live || !samePath(e.folder, folder)) return;
      if (e.phase === 'done' || e.phase === 'error') { setProg(null); refresh(); } else setProg(e);
    });
    return () => { live = false; off(); };
  }, [folder]);
  async function build() {
    try {
      setProg({ folder, phase: 'scan', done: 0, total: 0 });
      const s: IndexStatus = await kron.index.build(folder);
      toast(`Projet indexé : ${s.files} fichiers, ${s.chunks} passages.`);
    } catch (e: any) { setProg(null); toast(cleanError(e), true); }
  }
  if (prog) {
    return (
      <button className="btn ghost sm" onClick={() => kron.index.cancel()} title="Arrêter l’indexation">
        <Icon name="search" size={15} /> {prog.phase === 'scan' ? 'Lecture du projet…' : `Indexation ${prog.done}/${prog.total}`} ✕
      </button>
    );
  }
  const title = st?.indexed
    ? `Index du projet : ${st.files} fichiers, ${st.chunks} passages (${st.model}). L’IA retrouve seule le code utile. Cliquer met l’index à jour.`
    : 'Indexer le projet : l’IA pourra retrouver le code utile par le sens de la demande, sans pièce jointe. Nécessite un modèle d’embedding (Paramètres).';
  return <button className="btn ghost sm" onClick={build} title={title}><Icon name="search" size={15} /> {st?.indexed ? `Indexé (${st.files})` : 'Indexer'}</button>;
}

type Suggestion = { i?: IconName; t: string; p: string; m?: ChatMode };
const SUGGEST_CHAT: Suggestion[] = [
  { i: 'bolt', t: 'Question rapide', p: 'Explique-moi la différence entre TCP et UDP en 5 points.', m: 'fast' },
  { i: 'bolt', t: 'Expliquer simplement', p: 'Explique ce qu’est une API REST comme si j’avais 12 ans, avec un exemple concret.', m: 'fast' },
  { i: 'bolt', t: 'Commande utile', p: 'Donne-moi la commande (PowerShell sous Windows, Terminal sous macOS) pour trouver les 10 plus gros fichiers d’un dossier, et explique-la.', m: 'fast' },
  { i: 'bolt', t: 'Reformuler', p: 'Reformule cette phrase de façon plus professionnelle : « je peux pas venir demain, on décale ? »', m: 'fast' },
  { i: 'bolt', t: 'Comparer', p: 'Compare Git merge et Git rebase : quand utiliser l’un ou l’autre ? Réponse en tableau.', m: 'fast' },
  { i: 'wrench', t: 'Explorer mon Bureau', p: 'Liste le contenu de mon Bureau et résume ce que tu y trouves.', m: 'chat' },
  { i: 'wrench', t: 'Écrire un rapport', p: 'Crée un fichier Markdown « notes-kronai.md » dans Documents avec un modèle de rapport technique.', m: 'chat' },
  { i: 'wrench', t: 'Ranger mes téléchargements', p: 'Regarde mon dossier Téléchargements et propose un rangement par type de fichier, sans rien déplacer avant mon accord.', m: 'chat' },
  { i: 'wrench', t: 'Gros fichiers', p: 'Trouve les 10 fichiers les plus volumineux de mon dossier Documents et indique leur taille.', m: 'chat' },
  { i: 'wrench', t: 'État de la machine', p: 'Donne-moi l’espace disque libre, la mémoire utilisée et les 5 processus qui consomment le plus.', m: 'chat' },
  { i: 'bulb', t: 'Raisonner', p: 'Un train part à 14h12 à 87 km/h, un autre à 14h40 à 112 km/h sur la même voie. Quand le second rattrape-t-il le premier ?', m: 'reason' },
  { i: 'bulb', t: 'Énigme logique', p: 'Trois boîtes sont mal étiquetées « pommes », « oranges » et « mélange ». En tirant un seul fruit d’une seule boîte, comment les réétiqueter correctement ?', m: 'reason' },
  { i: 'bulb', t: 'Estimer', p: 'Estime combien de litres d’eau consomme une ville de 100 000 habitants par jour. Détaille ton raisonnement.', m: 'reason' },
  { i: 'bulb', t: 'Calcul de prêt', p: 'Pour un prêt de 200 000 € sur 20 ans à 3,5 %, calcule la mensualité et le coût total des intérêts, étape par étape.', m: 'reason' },
  { i: 'bulb', t: 'Décider', p: 'J’hésite entre un ordinateur portable léger et une tour plus puissante pour programmer. Pèse le pour et le contre selon mes usages probables.', m: 'reason' },
];

/** 4 suggestions au hasard : une par mode (Rapide, Agent, Raisonnement), plus une quatrième parmi les autres. */
function pickSuggestions(pool: Suggestion[]): Suggestion[] {
  const shuffled = [...pool].sort(() => Math.random() - 0.5);
  const picks = (['fast', 'chat', 'reason'] as ChatMode[]).map((m) => shuffled.find((s) => s.m === m)!);
  const extra = shuffled.find((s) => !picks.includes(s));
  return [...picks, ...(extra ? [extra] : [])].sort(() => Math.random() - 0.5);
}

const MODES: { id: ChatMode; i: IconName; label: string; title: string }[] = [
  { id: 'fast', i: 'bolt', label: 'Rapide', title: 'Réponse directe ; passe seul en Agent si la demande touche vos fichiers ou votre ordinateur' },
  { id: 'chat', i: 'wrench', label: 'Agent', title: 'L’IA peut lire/écrire vos fichiers et lancer des commandes (plus lent au démarrage)' },
  { id: 'reason', i: 'bulb', label: 'Raisonnement', title: 'Réflexion pas à pas, avec accès aux fichiers (qwen3 conseillé)' },
];

export function savedMode(): ChatMode {
  // Nouvelle clé : l'ancien choix par défaut (« Rapide », sans outils) donnait l'impression que Desktop Commander ne marchait pas.
  try { const m = localStorage.getItem('kron.chatMode2') as ChatMode; if (m === 'fast' || m === 'chat' || m === 'reason') return m; } catch { /* ignore */ }
  return 'chat';
}

function Waiting() {
  const [t, setT] = useState(0);
  useEffect(() => { const i = setInterval(() => setT((x) => x + 1), 1000); return () => clearInterval(i); }, []);
  return <div className="small muted">Le modèle lit votre demande… {t} s{t > 20 ? ' (sur processeur, le premier message d’une conversation est le plus long)' : ''}</div>;
}
const SUGGEST_REVERSE = [
  { t: 'Identifier un binaire', p: 'Dans mon dossier Téléchargements, trouve le dernier exécutable ou .app, puis identifie son format, son architecture et ses bibliothèques liées.' },
  { t: 'Chaînes intéressantes', p: 'Extrais les chaînes de caractères d’un binaire que je vais te donner (chemin complet) et repère URLs, clés, chemins et messages d’erreur.' },
  { t: 'Analyser une app macOS', p: 'Inspecte une application de /Applications que je vais nommer : Info.plist, exécutable principal, frameworks et droits (entitlements).' },
  { t: 'Rapport de reverse', p: 'Analyse le binaire dont je te donne le chemin, puis écris un rapport Markdown dans Documents avec tes observations et hypothèses.' },
];

const SUGGEST_CODE = [
  { t: 'Analyser l’architecture', p: 'Analyse ce projet : identifie son architecture, ses dépendances et ses points d’entrée, puis résume.' },
  { t: 'Corriger les erreurs', p: 'Lance le build ou les tests du projet, analyse les erreurs et propose un plan de corrections.' },
  { t: 'Rapport technique', p: 'Analyse ce projet, examine les fonctions principales et crée un rapport technique Markdown dans le dossier Documents.' },
  { t: 'Refactoriser', p: 'Identifie le code dupliqué ou trop complexe et propose un plan de refactorisation fichier par fichier.' },
];

export function ChatPage({ active, mode, conversationId, onConversation, pendingAttach, clearAttach }: Props) {
  const { model, models, ollama, refreshConversations, settings, saveSettings, toast, mcp, setModel } = useStore();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const contextPct = [...messages].reverse().find((m) => m.contextPct !== undefined)?.contextPct;
  const [convId, setConvId] = useState<string | null>(conversationId);
  const [chatMode, setChatModeState] = useState<ChatMode>(mode === 'code' ? 'code' : mode === 'reverse' ? 'reverse' : savedMode());
  const setChatMode = (m: ChatMode) => { setChatModeState(m); if (mode === 'chat') { try { localStorage.setItem('kron.chatMode2', m); } catch { /* ignore */ } } };
  const [projectFolder, setProjectFolder] = useState<string | undefined>();
  const [input, setInput] = useState('');
  const [preview, setPreview] = useState(false);
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [runId, setRunId] = useState<string | null>(null);
  const [quotes, setQuotes] = useState<QuotedPassage[]>([]);
  const [skills, setSkills] = useState<ActiveSkill[]>([]);
  const [skillList, setSkillList] = useState<SkillInfo[]>([]);
  const [slashIdx, setSlashIdx] = useState(0);
  const [slashOff, setSlashOff] = useState(false);
  const [showPrompts, setShowPrompts] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const taRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (conversationId) kron.conv.get(conversationId).then((c) => {
      if (!c) return;
      setMessages(c.messages);
      setProjectFolder(c.projectFolder);
      setSkills(c.skills || []);
      if (mode === 'chat' && c.mode !== 'code' && c.mode !== 'reverse') setChatMode(c.mode);
    });
  }, []);

  // Liste des skills (intégrés + dossier personnel), rafraîchie quand on revient sur le chat.
  useEffect(() => { if (active) kron.skills.list().then(setSkillList).catch(() => { /* liste indisponible */ }); }, [active]);

  useEffect(() => {
    if (pendingAttach) { setAttachments((a) => [...a, pendingAttach]); clearAttach(); }
  }, [pendingAttach]);

  // Abonnement unique : la référence évite de rater les premiers événements d'un run.
  const runRef = useRef<string | null>(null);

  // Choix automatique du modèle selon le mode (→ 3b, → coder 7b, → qwen3…).
  const role: ModelRole = mode === 'code' || mode === 'reverse' ? 'code' : (chatMode as ModelRole);
  // Changement de mode par l'utilisateur : on garde le modèle actuel et on propose celui du nouveau mode.
  const keepModel = useRef(false);
  const [modelOffer, setModelOffer] = useState<{ mode: string; name: string } | null>(null);
  function switchMode(m: ChatMode) {
    if (m === chatMode) return;
    const suggested = settings?.autoModel && models.length ? pickModel(m as ModelRole, settings, models, model) : model;
    keepModel.current = true;
    setModelOffer(suggested !== model ? { mode: MODES.find((x) => x.id === m)?.label || m, name: suggested } : null);
    setChatMode(m);
  }
  /** Le choix devient le modèle du mode (Paramètres → Modèle par mode) : il survit aux nouvelles conversations et au redémarrage. */
  function chooseModeModel(name: string) {
    setModelOffer(null);
    setModel(name);
    if (settings) saveSettings({ modeModels: { ...settings.modeModels, [chatMode]: name } });
  }
  useEffect(() => {
    if (keepModel.current) { keepModel.current = false; return; }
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

  function addQuote(q: QuotedPassage) {
    setQuotes((cur) => (cur.some((c) => c.text === q.text) ? cur : [...cur.slice(-4), q]));
    window.getSelection()?.removeAllRanges();
    setTimeout(() => taRef.current?.focus(), 0);
  }

  /** Faire défiler jusqu'au message d'où vient un passage cité, et le faire clignoter un instant. */
  function jumpTo(id?: string) {
    if (!id) return;
    const el = scrollRef.current?.querySelector<HTMLElement>(`[data-mid="${CSS.escape(id)}"]`);
    if (!el) return toast('Le message d’origine n’est plus dans cette conversation.', true);
    stick.current = false;
    el.scrollIntoView({ block: 'center', behavior: 'smooth' });
    el.classList.add('flash');
    setTimeout(() => el.classList.remove('flash'), 1500);
  }

  async function send(text = input, forcedMode?: ChatMode, opts: { quotes?: QuotedPassage[]; keepDraft?: boolean } = {}) {
    let t = text.trim();
    // « /caveman », « /caveman ultra », « /caveman explique X » : active un skill, puis envoie le reste s'il y en a un.
    let runSkills = skills;
    const slash = opts.quotes ? null : parseSlash(t, skillList, skills);
    if (slash) {
      runSkills = slash.skills;
      setSkills(slash.skills);
      toast(slash.message);
      if (!slash.rest) { setInput(''); setSlashOff(false); return; }
      t = slash.rest;
    }
    const runMode = forcedMode ?? chatMode;
    if (forcedMode && mode === 'chat') setChatMode(forcedMode);
    if (!t || runId) return;
    if (!ollama.connected) return toast('Ollama est hors ligne : lancez Ollama puis réessayez.', true);
    if (!models.some((m) => m.name === model)) return toast('Aucun modèle valide sélectionné.', true);
    const id = uid();
    stick.current = true;
    runRef.current = id;
    setRunId(id);
    if (!opts.keepDraft) { setInput(''); setPreview(false); }
    const att = opts.keepDraft ? [] : attachments;
    if (!opts.keepDraft) setAttachments([]);
    const q = opts.quotes ?? quotes;
    if (!opts.quotes) setQuotes([]);
    const images = att.filter((a) => a.image).map((a) => ({ name: a.name, data: a.image! }));
    const files = att.filter((a) => !a.image);
    await kron.agent.run({ runId: id, conversationId: convId ?? undefined, text: t, model, mode: runMode, projectFolder, attachments: files, images, quotes: q, skills: runSkills });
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
      // Le dossier choisi est ajouté aux dossiers autorisés : sinon l'IA ne pouvait rien y faire.
      if (settings && !settings.allowedFolders.some((a) => f.toLowerCase().startsWith(a.toLowerCase()))) {
        await saveSettings({ allowedFolders: [...settings.allowedFolders, f] });
        toast('Dossier ajouté aux dossiers autorisés : l’IA peut y travailler.');
      }
    }
  }

  const streamingId = runId ? [...messages].reverse().find((m) => m.role === 'assistant')?.id : null;
  const caps = models.find((m) => m.name === model)?.capabilities || [];
  const dcOk = mcp.find((m) => m.id === 'desktop-commander')?.state === 'connected';
  const chatSuggestions = useMemo(() => pickSuggestions(SUGGEST_CHAT), [convId]);
  const suggestions = mode === 'code' ? SUGGEST_CODE : mode === 'reverse' ? SUGGEST_REVERSE : chatSuggestions;
  const slashList = slashOff ? [] : slashSuggestions(input, skillList);
  const undoable = undoableRuns(messages);

  return (
    <div className="chat">
      <div className="chat-scroll" ref={scrollRef} onScroll={(e) => { const el = e.currentTarget; stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80; }}>
        {messages.length === 0 ? (
          <div className="welcome">
            <div className="brand-mark">K</div>
            <h2>{mode === 'code' ? 'Assistant de programmation' : mode === 'reverse' ? 'Agent Reverse Engineering' : 'Que fait-on aujourd’hui ?'}</h2>
            <p className="muted">
              {model ? <>Modèle : <b>{model}</b>. </> : null}
              {!dcOk ? 'Desktop Commander n’est pas connecté : l’IA répondra sans accès à vos fichiers.' : mode === 'chat' && chatMode === 'fast' ? 'Mode Rapide : réponse directe ; si la demande touche vos fichiers ou votre ordinateur, Kron passe seul en Agent (Desktop Commander).' : 'Desktop Commander est actif : l’IA agit sur vos fichiers dans les dossiers autorisés, les actions sensibles vous sont soumises.'}
              {caps.length > 0 && !caps.includes('tools') && ' Ce modèle n’a pas de tool calling natif : Kron utilise un protocole texte, moins fiable.'}
            </p>
            {mode === 'code' && (
              <div className="row" style={{ justifyContent: 'center', marginTop: 14 }}>
                <button className="btn primary" onClick={pickFolder}><Icon name="folder" size={16} /> {projectFolder ? 'Changer de projet' : 'Choisir le dossier du projet'}</button>
                {projectFolder && <span className="pill mono">{projectFolder}</span>}
              </div>
            )}
            <div className="suggest">
              {suggestions.map((s: any) => <button key={s.t} onClick={() => send(s.p, s.m)}><b>{s.i && <Icon name={s.i} size={15} />}{s.t}</b>{s.p}</button>)}
            </div>
          </div>
        ) : (
          <div className="chat-inner">
            {messages.map((m) => (
              <React.Fragment key={m.id}>
                <MessageView m={m} streaming={m.id === streamingId} onJump={jumpTo} />
                {!runId && undoable.has(m.id) && <UndoRunButton runId={undoable.get(m.id)!} />}
              </React.Fragment>
            ))}
          </div>
        )}
      </div>
      <SelectionMenu container={scrollRef} busy={!!runId} onQuote={addQuote} onAsk={(q, prompt) => send(prompt, undefined, { quotes: [q], keepDraft: true })} />
      <div className="composer-wrap">
        {contextPct !== undefined && (
          <div className="stats" title="Estimation de la place occupée dans le contexte du modèle. Au-delà, les anciens échanges sont résumés.">
            Contexte ≈ {contextPct} % <progress max={100} value={contextPct} />
          </div>
        )}
        <div className="composer">
          {showPrompts && (
            <PromptTemplates draft={input} toast={toast} onClose={() => setShowPrompts(false)}
              onUse={(t) => { setInput(t); setShowPrompts(false); setPreview(false); setTimeout(() => taRef.current?.focus(), 0); }} />
          )}
          {slashList.length > 0 && (
            <div className="slash-pop" role="listbox">
              {slashList.map((sk, i) => (
                <button key={sk.id} role="option" aria-selected={i === slashIdx} className={i === slashIdx ? 'on' : ''}
                  onMouseDown={(e) => { e.preventDefault(); setInput(`/${sk.id} `); setSlashIdx(0); taRef.current?.focus(); }}>
                  <b>{sk.icon} /{sk.id}</b><span className="muted">{sk.description}</span>
                </button>
              ))}
            </div>
          )}
          {skills.length > 0 && (
            <div className="skill-row">
              {skills.map((a) => {
                const info = skillList.find((k) => k.id === a.id);
                const nl = nextLevel(info, a.arg);
                return (
                  <span key={a.id} className="skill-chip" title={info?.description}>
                    <button className="skill-lvl" disabled={!nl} onClick={() => nl && setSkills(skills.map((x) => (x.id === a.id ? { ...x, arg: nl } : x)))}
                      title={nl ? `Niveau suivant : ${nl}` : undefined}>{info?.icon} {a.id}{a.arg ? ` · ${a.arg}` : ''}</button>
                    <button onClick={() => setSkills(skills.filter((x) => x.id !== a.id))} title="Désactiver">✕</button>
                  </span>
                );
              })}
            </div>
          )}
          {quotes.length > 0 && (
            <div className="quote-list">
              {quotes.map((q, i) => (
                <div key={i} className="quote-chip">
                  <span className="qa">↩</span>
                  <span className="qt" title={q.text} onClick={() => jumpTo(q.messageId)}>{q.text}</span>
                  <button onClick={() => setQuotes(quotes.filter((_, k) => k !== i))} title="Retirer ce passage">✕</button>
                </div>
              ))}
            </div>
          )}
          {modelOffer && modelOffer.name !== model && (
            <div className="row wrap small model-offer">
              <span>Mode {modelOffer.mode} : garder <b className="mono">{model}</b> ou passer à <b className="mono">{modelOffer.name}</b> ?</span>
              <button className="btn sm" onClick={() => chooseModeModel(model)}>Garder {model}</button>
              <button className="btn ghost sm" onClick={() => chooseModeModel(modelOffer.name)}>Passer à {modelOffer.name}</button>
            </div>
          )}
          {attachments.length > 0 && (
            <div>{attachments.map((a, i) => <span key={i} className="attach-chip" title={a.image ? 'Image : un modèle de vision lira son texte avant la réponse' : a.path}>{a.image && <Icon name="image" size={13} />}{a.name}<button onClick={() => setAttachments(attachments.filter((_, k) => k !== i))}>✕</button></span>)}</div>
          )}
          {preview ? (
            <div className="preview" onClick={() => setPreview(false)}>{input ? <Markdown text={input} /> : <span className="muted">Rien à prévisualiser</span>}</div>
          ) : (
            <textarea
              ref={taRef}
              value={input}
              placeholder={mode === 'code' ? 'Décrivez la tâche sur le projet… (Markdown accepté)' : mode === 'reverse' ? 'Donnez un binaire (chemin complet) et ce que vous cherchez…' : 'Écrivez à Kron… (Markdown accepté)'}
              onChange={(e) => { setInput(e.target.value); setSlashIdx(0); setSlashOff(false); }}
              onPaste={(e) => {
                const imgs = Array.from(e.clipboardData.files).filter((f) => /^image\/(png|jpeg)$/.test(f.type));
                if (!imgs.length) return;
                e.preventDefault();
                Promise.all(imgs.map(readPastedImage))
                  .then((list) => setAttachments((a) => [...a, ...list]))
                  .catch((err) => toast(cleanError(err), true));
              }}
              onKeyDown={(e) => {
                if (slashList.length) {
                  if (e.key === 'ArrowDown') { e.preventDefault(); setSlashIdx((i) => (i + 1) % slashList.length); return; }
                  if (e.key === 'ArrowUp') { e.preventDefault(); setSlashIdx((i) => (i - 1 + slashList.length) % slashList.length); return; }
                  if ((e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) || e.key === 'Tab') { e.preventDefault(); setInput(`/${slashList[slashIdx].id} `); setSlashIdx(0); return; }
                  if (e.key === 'Escape') { e.preventDefault(); setSlashOff(true); return; }
                }
                if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(); }
              }}
              autoFocus
            />
          )}
          <div className="composer-bar">
            <button className="btn ghost sm" onClick={attach} title="Joindre des fichiers texte ou des captures d’écran (PNG, JPEG). Vous pouvez aussi coller une capture avec Ctrl+V."><Icon name="clip" size={15} /> Joindre</button>
            <MicButton toast={toast} disabled={preview} onText={(t) => { setInput((cur) => (cur.trim() ? `${cur.replace(/\s+$/, '')} ${t}` : t)); setTimeout(() => taRef.current?.focus(), 0); }} />
            <button className={`btn ghost sm ${showPrompts ? 'on' : ''}`} onClick={() => setShowPrompts(!showPrompts)} title="Modèles de demandes réutilisables, avec des {variables} à remplir"><Icon name="file" size={15} /> Modèles</button>
            <button className={`btn ghost sm`} onClick={() => setPreview(!preview)} title="Aperçu Markdown">{preview ? <><Icon name="edit" size={15} /> Éditer</> : <><Icon name="eye" size={15} /> Aperçu</>}</button>
            {mode === 'chat' ? (
              <div className="seg" style={{ marginLeft: 4 }}>
                {MODES.map((x) => <button key={x.id} className={chatMode === x.id ? 'on' : ''} title={x.title} onClick={() => switchMode(x.id)}><Icon name={x.i} size={14} /> {x.label}</button>)}
              </div>
            ) : mode === 'reverse' ? null : (
              <>
                <button className="btn ghost sm mono" onClick={pickFolder} title={projectFolder}><Icon name="folder" size={15} /> {projectFolder ? projectFolder.split(/[\\/]/).pop() : 'Projet…'}</button>
                {projectFolder && <IndexButton folder={projectFolder} />}
              </>
            )}
            <div className="spacer" />
            {runId ? (
              <button className="btn danger" onClick={() => kron.agent.abort(runId)}>■ Arrêter</button>
            ) : (
              <button className="btn primary send" disabled={!input.trim() || !ollama.connected} onClick={() => send()} aria-label="Envoyer" title="Envoyer (Entrée)"><Icon name="arrowUp" size={18} /></button>
            )}
          </div>
        </div>
        <div className="hint">Entrée pour envoyer · Maj+Entrée pour un saut de ligne · Sélectionnez du texte d’une réponse puis clic droit pour y répondre · « / » pour les skills (ex. /caveman) · Les actions sensibles vous seront toujours soumises.</div>
      </div>
    </div>
  );
}
