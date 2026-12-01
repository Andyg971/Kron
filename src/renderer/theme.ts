// Thème clair / sombre. Le choix est appliqué sur <html data-theme> et conservé localement :
// c'est une préférence d'affichage, elle n'a pas sa place dans les réglages envoyés au modèle.
export type Theme = 'dark' | 'light';

const KEY = 'kron.theme';

export function loadTheme(): Theme {
  try {
    const t = localStorage.getItem(KEY);
    if (t === 'light' || t === 'dark') return t;
  } catch { /* stockage indisponible */ }
  return 'dark';
}

export function applyTheme(t: Theme) {
  document.documentElement.setAttribute('data-theme', t);
  try { localStorage.setItem(KEY, t); } catch { /* stockage indisponible */ }
}
