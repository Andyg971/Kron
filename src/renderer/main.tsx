import React from 'react';
import { createRoot } from 'react-dom/client';
import 'highlight.js/styles/github-dark.css';
import { applyTheme, loadTheme } from './theme';
import './styles.css';
import { App } from './App';

applyTheme(loadTheme()); // avant le rendu : pas de clignotement sombre→clair

createRoot(document.getElementById('root')!).render(<App />);
