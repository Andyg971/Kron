import React, { Suspense, lazy, createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { kron, modelRole } from './api';
import { applyTheme, loadTheme, type Theme } from './theme';
import type { ConversationSummary, McpServerStatus, OllamaModel, OllamaStatus, Settings } from '../shared/types';
import { ConfirmHost } from './components/ConfirmHost';
import { OllamaSetup } from './components/OllamaSetup';
import { UpdateBanner } from './components/UpdateBanner';
import { ChatPage } from './pages/ChatPage';

// Pages secondaires chargées à la demande : démarrage plus rapide.
const ModelsPage = lazy(() => import('./pages/ModelsPage').then((m) => ({ default: m.ModelsPage })));
const DesignPage = lazy(() => import('./pages/DesignPage').then((m) => ({ default: m.DesignPage })));
const ReversePage = lazy(() => import('./pages/ReversePage').then((m) => ({ default: m.ReversePage })));
const ExplorerPage = lazy(() => import('./pages/ExplorerPage').then((m) => ({ default: m.ExplorerPage })));
const McpPage = lazy(() => import('./pages/McpPage').then((m) => ({ default: m.McpPage })));
const PerformancePage = lazy(() => import('./pages/PerformancePage').then((m) => ({ default: m.PerformancePage })));
const ProvidersPage = lazy(() => import('./pages/ProvidersPage').then((m) => ({ default: m.ProvidersPage })));
const SettingsPage = lazy(() => import('./pages/SettingsPage').then((m) => ({ default: m.SettingsPage })));

export type Section = 'chat' | 'models' | 'code' | 'design' | 'reverse' | 'explorer' | 'mcp' | 'perf' | 'providers' | 'settings';

interface Store {
  settings: Settings | null;
  saveSettings: (p: Partial<Settings>) => Promise<void>;
  models: OllamaModel[];
  refreshModels: () => Promise<void>;
  ollama: OllamaStatus;
  mcp: McpServerStatus[];
  model: string;
  setModel: (m: string) => void;
  warm: 'idle' | 'loading' | 'ready';
  conversations: ConversationSummary[];
  refreshConversations: () => Promise<void>;
  go: (s: Section, opts?: { conversationId?: string | null; attach?: { name: string; path: string; text: string } }) => void;
  toast: (msg: string, err?: boolean) => void;
}

const Ctx = createContext<Store>(null as any);
export const useStore = () => useContext(Ctx);

const NAV: { id: Section; label: string; ico: string }[] = [
  { id: 'chat', label: 'Chat IA', ico: '💬' },
  { id: 'models', label: 'Gestion des modèles', ico: '🧠' },
  { id: 'code', label: 'Programmation', ico: '⌨️' },
  { id: 'design', label: 'Design', ico: '🎨' },
  { id: 'reverse', label: 'Reverse Engineering', ico: '🔬' },
  { id: 'explorer', label: 'Explorateur de fichiers', ico: '📁' },
  { id: 'mcp', label: 'Outils MCP', ico: '🔌' },
  { id: 'perf', label: 'Performances système', ico: '📊' },
  { id: 'providers', label: 'Connecteurs IA', ico: '🔗' },
  { id: 'settings', label: 'Paramètres', ico: '⚙️' },
];

export function App() {
  const [section, setSection] = useState<Section>('chat');
  const [settings, setSettings] = useState<Settings | null>(null);
  const [models, setModels] = useState<OllamaModel[]>([]);
  const [ollama, setOllama] = useState<OllamaStatus>({ connected: false });
  const [mcp, setMcp] = useState<McpServerStatus[]>([]);
  const [model, setModelState] = useState('');
  const [warm, setWarm] = useState<'idle' | 'loading' | 'ready'>('idle');
  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [activeConv, setActiveConv] = useState<Record<string, string | null>>({ chat: null, code: null });
  const [navKey, setNavKey] = useState<Record<string, number>>({ chat: 0, code: 0 }); // remonte la page de chat uniquement lors d'une navigation explicite
  const [pendingAttach, setPendingAttach] = useState<any>(null);
  const [toastMsg, setToastMsg] = useState<{ msg: string; err?: boolean } | null>(null);

  const toastTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const toast = useCallback((msg: string, err?: boolean) => {
    setToastMsg({ msg, err });
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToastMsg(null), 4500);
  }, []);

  const refreshModels = useCallback(async () => {
    const st = await kron.ollama.status();
    setOllama(st);
    if (!st.connected) { setModels([]); return; }
    try { setModels(await kron.ollama.models()); } catch (e: any) { toast(e.message, true); }
  }, [toast]);

  const refreshConversations = useCallback(async () => setConversations(await kron.conv.list()), []);

  useEffect(() => {
    kron.settings.get().then((s: Settings) => { setSettings(s); setModelState(s.defaultModel); });
    refreshModels();
    refreshConversations();
    kron.mcp.status().then(setMcp);
    const off = kron.mcp.onChanged((s) => { if (s) setMcp(s); else kron.mcp.status().then(setMcp); });
    const t = setInterval(async () => {
      const st = await kron.ollama.status();
      setOllama((prev) => {
        if (prev.connected !== st.connected) refreshModels();
        return JSON.stringify(prev) === JSON.stringify(st) ? prev : st;
      });
    }, 5000);
    return () => { off(); clearInterval(t); };
  }, []);

  // Ne jamais supposer qu'un modèle est installé : si le modèle choisi n'existe pas, on prend le premier disponible.
  useEffect(() => {
    if (models.length && !models.some((m) => m.name === model)) setModelState(models[0].name);
  }, [models]);

  // Préchargement du modèle sélectionné : la première question n'attend plus le chargement (~5 Go).
  useEffect(() => {
    if (!ollama.connected || !models.some((m) => m.name === model)) return;
    let cancelled = false;
    setWarm(models.find((m) => m.name === model)?.loaded ? 'ready' : 'loading');
    const t = setTimeout(async () => {
      await kron.ollama.warmup(model);
      if (cancelled) return;
      setWarm('ready');
      refreshModels();
    }, 400);
    return () => { cancelled = true; clearTimeout(t); };
  }, [model, ollama.connected, models.length]);

  const saveSettings = useCallback(async (p: Partial<Settings>) => {
    const s = await kron.settings.save(p);
    setSettings(s);
  }, []);

  const modelRef = React.useRef('');
  modelRef.current = model;
  const setModel = useCallback((m: string) => {
    if (!m || m === modelRef.current) return;
    setModelState(m);
    saveSettings({ defaultModel: m });
  }, [saveSettings]);

  const go: Store['go'] = (s, opts) => {
    if (opts && 'conversationId' in opts) { setActiveConv((a) => ({ ...a, [s]: opts.conversationId ?? null })); setNavKey((k) => ({ ...k, [s]: (k[s] || 0) + 1 })); }
    if (opts?.attach) setPendingAttach(opts.attach);
    setSection(s);
  };

  const store: Store = { settings, saveSettings, models, refreshModels, ollama, mcp, model, setModel, warm, conversations, refreshConversations, go, toast };
  const dc = mcp.find((m) => m.id === 'desktop-commander');
  const historyMode = section === 'code' ? 'code' : 'chat';
  const history = conversations.filter((c) => (historyMode === 'code' ? c.mode === 'code' : c.mode !== 'code'));

  return (
    <Ctx.Provider value={store}>
      <div className="app">
        <aside className="sidebar">
          <div className="brand">
            <div className="brand-mark">K</div>
            <div>
              <div className="brand-name">Kron<span>Ai</span></div>
              <div className="brand-sub">IA locale · Ollama + MCP</div>
            </div>
          </div>
          <nav className="nav">
            {NAV.map((n) => (
              <button key={n.id} className={section === n.id ? 'active' : ''} onClick={() => setSection(n.id)}>
                <span className="ico">{n.ico}</span>{n.label}
              </button>
            ))}
          </nav>
          {(section === 'chat' || section === 'code') && (
            <>
              <div className="side-section">
                <span>{section === 'code' ? 'Projets récents' : 'Historique'}</span>
                <button className="btn ghost sm" title="Nouvelle conversation" onClick={() => go(section, { conversationId: null })}>＋</button>
              </div>
              <div className="history">
                {history.length === 0 && <div className="muted small" style={{ padding: '4px 10px' }}>Aucune conversation</div>}
                {history.map((c) => (
                  <div key={c.id} className={`history-item ${activeConv[section] === c.id ? 'active' : ''}`} onClick={() => go(section, { conversationId: c.id })} title={c.title}>
                    <span className="t">{c.title}</span>
                    <button className="x" title="Supprimer" onClick={async (e) => {
                      e.stopPropagation();
                      if (!confirm(`Supprimer la conversation « ${c.title} » ?`)) return;
                      await kron.conv.delete(c.id);
                      if (activeConv[section] === c.id) go(section, { conversationId: null });
                      refreshConversations();
                    }}>✕</button>
                  </div>
                ))}
              </div>
            </>
          )}
          {!(section === 'chat' || section === 'code') && <div style={{ flex: 1 }} />}
          <div className="side-foot">
            <div className="row" title={ollama.error || ''}><span className={`dot ${ollama.connected ? 'ok' : 'err'}`} /> Ollama {ollama.connected ? <span className="muted">v{ollama.version}</span> : <span className="muted">hors ligne</span>}</div>
            <div className="row" title={dc?.error || ''}><span className={`dot ${dc?.state === 'connected' ? 'ok' : dc?.state === 'connecting' ? 'warn' : 'err'}`} /> MCP <span className="muted">{dc?.state === 'connected' ? `${dc.toolCount} outils` : dc?.state === 'connecting' ? 'connexion…' : dc?.state === 'disabled' ? 'désactivé' : 'erreur'}</span></div>
          </div>
        </aside>
        <main className="main">
          <TopBar section={section} />
          <div style={{ flexShrink: 0, maxHeight: '60vh', overflow: 'auto' }}><UpdateBanner /><OllamaSetup /></div>
          <div className="content">
            <div style={{ display: section === 'chat' ? 'contents' : 'none' }}><ChatPage key={'chat:' + navKey.chat} active={section === 'chat'} mode="chat" conversationId={activeConv.chat} onConversation={(id) => setActiveConv((a) => ({ ...a, chat: id }))} pendingAttach={pendingAttach} clearAttach={() => setPendingAttach(null)} /></div>
            <div style={{ display: section === 'code' ? 'contents' : 'none' }}><ChatPage key={'code:' + navKey.code} active={section === 'code'} mode="code" conversationId={activeConv.code} onConversation={(id) => setActiveConv((a) => ({ ...a, code: id }))} pendingAttach={null} clearAttach={() => {}} /></div>
            <Suspense fallback={null}>
            {section === 'models' && <ModelsPage />}
            {section === 'design' && <DesignPage />}
            {section === 'reverse' && <ReversePage />}
            {section === 'explorer' && <ExplorerPage />}
            {section === 'mcp' && <McpPage />}
            {section === 'perf' && <PerformancePage />}
            {section === 'providers' && <ProvidersPage />}
            {section === 'settings' && <SettingsPage />}
            </Suspense>
          </div>
        </main>
      </div>
      <ConfirmHost />
      {toastMsg && <div className={`toast ${toastMsg.err ? 'err' : ''}`}>{toastMsg.msg}</div>}
    </Ctx.Provider>
  );
}

function TopBar({ section }: { section: Section }) {
  const { models, model, setModel, ollama, settings, saveSettings, refreshModels, warm } = useStore();
  const title = NAV.find((n) => n.id === section)?.label;
  const [theme, setTheme] = useState<Theme>(loadTheme);
  useEffect(() => { applyTheme(theme); }, [theme]);
  return (
    <header className="topbar">
      <h1>{title}</h1>
      <div className="seg theme-seg" role="group" aria-label="Thème de l’interface">
        <button type="button" className={theme === 'light' ? 'on' : ''} aria-pressed={theme === 'light'} title="Thème clair" onClick={() => setTheme('light')}>
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></svg>
          Clair
        </button>
        <button type="button" className={theme === 'dark' ? 'on' : ''} aria-pressed={theme === 'dark'} title="Thème sombre" onClick={() => setTheme('dark')}>
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" /></svg>
          Sombre
        </button>
      </div>
      {settings && (
        <div className="seg" title="Mode d’accès de l’IA à vos fichiers">
          <button className={settings.accessMode === 'readonly' ? 'on ro' : ''} onClick={() => saveSettings({ accessMode: 'readonly' })}>🔒 Lecture seule</button>
          <button className={settings.accessMode === 'modify' ? 'on rw' : ''} onClick={() => saveSettings({ accessMode: 'modify' })}>✏️ Modification</button>
        </div>
      )}
      <div className="row" style={{ minWidth: 300 }}>
        <span className={`dot ${ollama.connected ? 'ok' : 'err'}`} title={ollama.connected ? 'Ollama connecté' : ollama.error} />
        {settings?.autoModel && <span className="tag info" title="KronAi choisit le modèle selon le mode (Paramètres → Modèle par mode). Vous pouvez quand même en choisir un autre ici.">auto</span>}
        <select className="select" value={model} onChange={(e) => setModel(e.target.value)} disabled={!models.length}>
          {!models.length && <option>{ollama.connected ? 'Aucun modèle installé' : 'Ollama hors ligne'}</option>}
          {models.map((m) => (
            <option key={m.name} value={m.name}>
              {m.loaded ? '● ' : '○ '}{m.name}{modelRole(m.name) ? ` — ${modelRole(m.name)}` : ''}{m.capabilities?.includes('tools') ? '' : ' (outils : mode texte)'}
            </option>
          ))}
        </select>
        {ollama.connected && model && <span className={`tag ${warm === 'ready' ? 'ok' : 'warn'}`} title="Le modèle est préchargé en mémoire pour répondre plus vite">{warm === 'ready' ? 'prêt' : 'chargement…'}</span>}
        <button className="btn ghost sm" title="Actualiser la liste des modèles" onClick={refreshModels}>⟳</button>
</div>
    </header>
  );
}
