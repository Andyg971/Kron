// Fenêtre « question rapide » (raccourci global) : une question, une réponse en mode Rapide,
// avec le texte copié joint si on le souhaite. La conversation rejoint l'historique de Kron.
import React, { useEffect, useRef, useState } from 'react';
import { kron, uid } from '../api';
import { Markdown } from './Markdown';
import { isChatModel, pickModel } from '../modelPick';
import { cleanError } from '../errors';
import type { AgentEvent, OllamaModel, Settings } from '../../shared/types';

const CLIP_PREVIEW = 90;

export function QuickAsk() {
  const [model, setModel] = useState('');
  const [clip, setClip] = useState('');
  const [useClip, setUseClip] = useState(true);
  const [image, setImage] = useState('');
  const [input, setInput] = useState('');
  const [question, setQuestion] = useState('');
  const [answer, setAnswer] = useState('');
  const [error, setError] = useState('');
  const [convId, setConvId] = useState<string | null>(null);
  const [runId, setRunId] = useState<string | null>(null);
  const runRef = useRef<string | null>(null);
  const taRef = useRef<HTMLTextAreaElement>(null);

  /** Chaque ouverture repart d'une question vierge, sauf si une réponse est en cours. */
  function reset(p: { clipboard: string; image?: string }) {
    if (runRef.current) return;
    setClip(p.clipboard);
    setImage(p.image || '');
    setUseClip(!!(p.clipboard || p.image));
    setInput('');
    setQuestion('');
    setAnswer('');
    setError('');
    setConvId(null);
    setTimeout(() => taRef.current?.focus(), 0);
  }

  useEffect(() => {
    (async () => {
      try {
        const [s, models]: [Settings, OllamaModel[]] = await Promise.all([kron.settings.get(), kron.ollama.models()]);
        const chat = models.filter(isChatModel);
        setModel(s.autoModel ? pickModel('fast', s, chat, s.defaultModel) : s.defaultModel);
      } catch { setError('Ollama est hors ligne : lancez Ollama puis réessayez.'); }
    })();
    kron.quick.pending().then(reset);
    const offOpen = kron.quick.onOpen(reset);
    const offEv = kron.agent.onEvent((e: AgentEvent) => {
      if (e.runId !== runRef.current) return;
      if (e.type === 'token') setAnswer((a) => a + e.content);
      else if (e.type === 'message' && e.message.role === 'assistant' && e.message.error) setError(e.message.error);
      else if (e.type === 'done') { runRef.current = null; setRunId(null); setConvId(e.conversation.id); }
    });
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') kron.quick.hide(); };
    window.addEventListener('keydown', onKey);
    return () => { offOpen(); offEv(); window.removeEventListener('keydown', onKey); };
  }, []);

  async function send() {
    const t = input.trim();
    if (!t || runRef.current) return;
    if (!model) { setError('Aucun modèle disponible : installez-en un depuis Kron → Modèles.'); return; }
    const id = uid();
    runRef.current = id;
    setRunId(id);
    setQuestion(t);
    setAnswer('');
    setError('');
    setInput('');
    const attachments = useClip && clip && !convId ? [{ name: 'Texte copié', path: 'presse-papiers', text: clip }] : [];
    const images = useClip && image && !convId ? [{ name: 'Image copiée.png', data: image }] : [];
    try {
      await kron.agent.run({ runId: id, conversationId: convId ?? undefined, text: t, model, mode: 'fast', attachments, images });
    } catch (e: any) { runRef.current = null; setRunId(null); setError(cleanError(e)); }
  }

  return (
    <div className="quick">
      <div className="quick-head">
        <span className="brand-mark">K</span>
        <b>Question rapide</b>
        <span className="muted small mono">{model}</span>
        <div className="spacer" />
        {convId && <button className="btn ghost sm" onClick={() => kron.quick.openInApp(convId)} title="Continuer cette conversation dans la fenêtre principale">Ouvrir dans Kron</button>}
        <button className="btn ghost sm" onClick={() => kron.quick.hide()} title="Fermer (Échap)" aria-label="Fermer">✕</button>
      </div>
      {clip && !convId && (
        <label className="quick-clip" title={clip.slice(0, 600)}>
          <input type="checkbox" checked={useClip} onChange={(e) => setUseClip(e.target.checked)} />
          <span>Joindre le texte copié : <span className="muted">« {clip.length > CLIP_PREVIEW ? clip.slice(0, CLIP_PREVIEW) + '…' : clip} »</span></span>
        </label>
      )}
      {image && !clip && !convId && (
        <label className="quick-clip">
          <input type="checkbox" checked={useClip} onChange={(e) => setUseClip(e.target.checked)} />
          <img src={`data:image/png;base64,${image}`} alt="" style={{ maxHeight: 54, maxWidth: 120, borderRadius: 4 }} />
          <span>Joindre l’image copiée <span className="muted">(un modèle de vision lira son texte)</span></span>
        </label>
      )}
      <div className="quick-body">
        {question && <div className="quick-q">{question}</div>}
        {answer && <Markdown text={answer} streaming={!!runId} />}
        {runId && !answer && <div className="small muted">{useClip && image ? 'Lecture de l’image puis réponse…' : 'Le modèle réfléchit…'}</div>}
        {error && <div className="err-box">{error}</div>}
      </div>
      <textarea
        ref={taRef}
        className="quick-input"
        value={input}
        placeholder={convId ? 'Une autre question sur le même sujet…' : (clip || image) && useClip ? (clip ? 'Que faire de ce texte ? (résumer, traduire, expliquer…)' : 'Que faire de cette image ? (lire l’erreur, expliquer…)') : 'Posez votre question…'}
        onChange={(e) => setInput(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(); } }}
        rows={2}
        autoFocus
      />
      <div className="hint">Entrée pour envoyer · Échap pour fermer · la conversation est gardée dans l’historique</div>
    </div>
  );
}
