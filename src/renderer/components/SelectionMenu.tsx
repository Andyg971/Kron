import React, { useEffect, useState } from 'react';
import type { QuotedPassage } from '../../shared/types';

export type QuickAsk = 'explain' | 'expand' | 'simplify' | 'verify';

export const QUICK_ASKS: { id: QuickAsk; label: string; prompt: string }[] = [
  { id: 'explain', label: '🔍 Expliquer ce passage', prompt: 'Explique ce passage plus en détail.' },
  { id: 'expand', label: '➕ Développer', prompt: 'Développe ce passage avec plus de précisions.' },
  { id: 'simplify', label: '🧹 Reformuler plus simplement', prompt: 'Reformule ce passage plus simplement.' },
  { id: 'verify', label: '✅ Vérifier ce passage', prompt: 'Ce passage est-il exact ? Vérifie-le et corrige-le si besoin.' },
];

/** Lit le texte sélectionné dans un message (assistant ou utilisateur) et le message d'où il vient. */
export function readSelection(container: HTMLElement): QuotedPassage | null {
  const sel = window.getSelection();
  if (!sel || sel.isCollapsed || sel.rangeCount === 0) return null;
  const text = sel.toString().replace(/ /g, ' ').trim();
  if (!text) return null;
  const el = (n: Node | null): Element | null => (n && n.nodeType === 3 ? n.parentElement : (n as Element | null));
  const a = el(sel.anchorNode), f = el(sel.focusNode);
  // Le texte doit venir du contenu d'un message, pas d'une carte d'outil ni de la zone de saisie.
  if (!a?.closest('.md, .bubble') || a.closest('.tool, .thinking, textarea, input')) return null;
  const msg = a.closest<HTMLElement>('[data-mid]') ?? f?.closest<HTMLElement>('[data-mid]') ?? null;
  if (!msg || !container.contains(msg)) return null;
  return { text, messageId: msg.dataset.mid, from: msg.dataset.role === 'user' ? 'user' : 'assistant' };
}

/** Vrai si le point (x, y) est sur le texte sélectionné (à quelques pixels près). */
export function pointInSelection(x: number, y: number, pad = 6): boolean {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0) return false;
  for (const r of Array.from(sel.getRangeAt(0).getClientRects())) {
    if (x >= r.left - pad && x <= r.right + pad && y >= r.top - pad && y <= r.bottom + pad) return true;
  }
  return false;
}

interface Props {
  container: React.RefObject<HTMLElement | null>;
  busy: boolean;
  onQuote: (q: QuotedPassage) => void;
  onAsk: (q: QuotedPassage, prompt: string) => void;
}

/** Menu contextuel affiché au clic droit sur du texte sélectionné dans la conversation. */
export function SelectionMenu({ container, busy, onQuote, onAsk }: Props) {
  const [menu, setMenu] = useState<{ x: number; y: number; q: QuotedPassage } | null>(null);

  useEffect(() => {
    const el = container.current;
    if (!el) return;
    const onCtx = (e: MouseEvent) => {
      const q = readSelection(el);
      if (!q || !pointInSelection(e.clientX, e.clientY)) { setMenu(null); return; }
      e.preventDefault();
      setMenu({ x: e.clientX, y: e.clientY, q });
    };
    el.addEventListener('contextmenu', onCtx);
    return () => el.removeEventListener('contextmenu', onCtx);
  }, [container.current]);

  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(null);
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    const onDown = (e: MouseEvent) => { if (!(e.target as HTMLElement).closest?.('.sel-menu')) close(); };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    window.addEventListener('resize', close);
    window.addEventListener('blur', close);
    container.current?.addEventListener('scroll', close);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', close);
      window.removeEventListener('blur', close);
      container.current?.removeEventListener('scroll', close);
    };
  }, [menu]);

  if (!menu) return null;
  const W = 260, H = 230;
  const x = Math.max(8, Math.min(menu.x, window.innerWidth - W - 8));
  const y = Math.max(8, Math.min(menu.y, window.innerHeight - H - 8));
  const q = menu.q;
  const run = (fn: () => void) => () => { setMenu(null); fn(); };
  const preview = q.text.length > 70 ? q.text.slice(0, 70) + '…' : q.text;

  return (
    <div className="sel-menu" role="menu" style={{ left: x, top: y, width: W }} onMouseDown={(e) => e.preventDefault()} onContextMenu={(e) => e.preventDefault()}>
      <div className="sel-menu-head" title={q.text}>« {preview} »</div>
      <button role="menuitem" className="primary" onClick={run(() => onQuote(q))}>💬 Répondre à ce passage</button>
      <div className="sel-sep" />
      {QUICK_ASKS.map((a) => (
        <button key={a.id} role="menuitem" disabled={busy} title={busy ? 'Une réponse est déjà en cours' : a.prompt} onClick={run(() => onAsk(q, a.prompt))}>{a.label}</button>
      ))}
      <div className="sel-sep" />
      <button role="menuitem" onClick={run(() => { navigator.clipboard?.writeText(q.text).catch(() => { /* presse-papiers refusé */ }); })}>📋 Copier</button>
    </div>
  );
}
