import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

// En mode dev, le préambule HMR de React est un script inline : on retire la CSP stricte uniquement en dev.
const devCsp = (): Plugin => ({ name: 'dev-csp', apply: 'serve', transformIndexHtml: (html) => html.replace(/<meta http-equiv="Content-Security-Policy"[^>]*>/, '') });

export default defineConfig({
  root: 'src/renderer',
  base: './',
  plugins: [react(), devCsp()],
  build: { outDir: '../../dist/renderer', emptyOutDir: true, chunkSizeWarningLimit: 3000 },
  server: { port: 5199, strictPort: true, host: '127.0.0.1' },
});
