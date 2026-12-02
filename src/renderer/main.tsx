import React from 'react';
import { createRoot } from 'react-dom/client';
import 'highlight.js/styles/github-dark.css';
import { applyTheme, loadTheme } from './theme';
import './styles.css';
import { App } from './App';
import { QuickAsk } from './components/QuickAsk';

applyTheme(loadTheme()); // avant le rendu : pas de clignotement sombre→clair

// La fenêtre de question rapide charge la même page avec « #quick ».
createRoot(document.getElementById('root')!).render(location.hash === '#quick' ? <QuickAsk /> : <App />);
