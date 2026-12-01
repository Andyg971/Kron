// Test d'interface de bout en bout : la vraie application Electron, un faux Ollama et le protocole DevTools.
// Lancement : npm run test:ui   (Linux sans écran : xvfb-run est utilisé automatiquement s'il est installé)
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { createRequire } from 'node:module';
import * as fake from './test/fake-ollama.mjs';

const require = createRequire(import.meta.url);
const electron = require('electron');
let passed = 0, failed = 0;
const ok = (c, m) => { if (c) { passed++; console.log('  ✔', m); } else { failed++; console.log('  ✘', m); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 15000, step = 150) { const t = Date.now(); while (Date.now() - t < ms) { try { const v = await fn(); if (v) return v; } catch { /* réessai */ } await sleep(step); } return null; }

const srv = await fake.start();
const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'kron-ui-'));
fs.writeFileSync(path.join(userData, 'settings.json'), JSON.stringify({ ollamaUrl: `http://127.0.0.1:${srv.address().port}` }));
const noScreen = process.platform === 'linux' && !process.env.DISPLAY;
const hasXvfb = noScreen && spawnSync('which', ['xvfb-run']).status === 0;
const args = ['--remote-debugging-port=9333', `--user-data-dir=${userData}`, ...(process.platform === 'linux' ? ['--no-sandbox', '--disable-gpu'] : []), '.'];
const child = hasXvfb ? spawn('xvfb-run', ['-a', electron, ...args], { stdio: 'ignore' }) : spawn(electron, args, { stdio: 'ignore' });
let cdp;
const stop = async () => { try { cdp?.close(); } catch { /* ignoré */ } child.kill('SIGTERM'); spawnSync('pkill', ['-f', 'remote-debugging-port=9333']); srv.close(); };
process.on('exit', () => { try { child.kill('SIGKILL'); } catch { /* ignoré */ } });

try {
  const ready = await until(async () => (await fetch('http://127.0.0.1:9333/json')).json().then((l) => l.some((t) => t.type === 'page')), 40000, 400);
  if (!ready) throw new Error("L'application ne s'est pas ouverte (npm run build a-t-il été lancé ?)");
  cdp = await import('./test/cdp.mjs');
  const { ev } = cdp;
  console.log('\n[Interface]');
  await until(() => ev("document.querySelectorAll('nav.nav button').length > 0"));
  await ev("window.__errs=[]; window.addEventListener('error', e => window.__errs.push(String(e.message))); window.addEventListener('unhandledrejection', e => window.__errs.push(String(e.reason)))");
  ok((await ev("document.querySelectorAll('nav.nav button').length")) === 10, 'les 10 sections sont dans le menu');

  console.log('\n[Chat : streaming par paquets]');
  const sel = "document.querySelector('.composer textarea')";
  ok(await until(() => ev(`!!${sel}`)), 'zone de saisie affichée');
  // Une réponse d'environ 125 morceaux (le faux Ollama en envoie 12 caractères à la fois)
  const answer = 'Voici un exemple :\n\n```js\nconsole.log("bonjour");\n```\n\n' + 'Texte de remplissage pour allonger la réponse. '.repeat(30);
  fake.state.script = [{ content: answer }];
  await ev(`window.__mut=0; new MutationObserver(l => { window.__mut += l.length; }).observe(document.querySelector('.msgs, .messages, main') || document.body, { childList: true, subtree: true, characterData: true }); true`);
  await ev(`(() => { const t = ${sel}; const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set; set.call(t, 'dis bonjour'); t.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
  await sleep(150);
  await ev(`${sel}.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))`);
  const got = await until(() => ev("document.querySelector('.msg.assistant .md')?.textContent.includes('remplissage')"), 20000);
  ok(!!got, 'la réponse du modèle s’affiche en entier' + (got ? '' : ' — reçu : ' + JSON.stringify((await ev("document.querySelector('.msg.assistant .md')?.textContent") || '').slice(-80))));
  await sleep(600);
  ok(await ev("!!document.querySelector('.msg.assistant pre code')"), 'le bloc de code est rendu');
  const mut = await ev('window.__mut');
  ok(mut < 400, `rendu limité pendant le streaming (${mut} mutations DOM)`);
  ok((await ev("document.querySelectorAll('.msg.user').length")) === 1, 'le message utilisateur apparaît une seule fois');

  console.log('\n[Navigation et pages chargées à la demande]');
  const labels = ['Gestion des modèles', 'Design', 'Reverse Engineering', 'Explorateur de fichiers', 'Outils MCP', 'Performances système', 'Connecteurs IA', 'Paramètres'];
  for (const l of labels) {
    await ev(`[...document.querySelectorAll('nav.nav button')].find(b => b.textContent.includes(${JSON.stringify(l)})).click()`);
    const shown = await until(() => ev("[...document.querySelector('.content').children].filter((c) => getComputedStyle(c).display !== 'none').map((c) => c.innerText).join('').trim().length > 20"), 10000);
    ok(!!shown, `page « ${l} » affichée`);
  }
  ok(!!(await until(() => ev("document.body.textContent.includes('Ghidra')"), 10000)), 'les réglages mentionnent Ghidra');
  await ev("[...document.querySelectorAll('nav.nav button')].find(b => b.textContent.includes('Connecteurs IA')).click()");
  ok(!!(await until(() => ev("document.body.textContent.includes('Sur votre ordinateur')"), 10000)), 'la section Connecteurs IA s’ouvre, local et en ligne séparés');
  ok(await ev("[...document.querySelectorAll('button')].some(b => /Anthropic/.test(b.textContent))"), 'les services en ligne sont proposés à l’ajout');

  console.log('\n[Design : aperçu isolé]');
  // « Ouvrir en grand » passe par le processus principal : une erreur n'est visible nulle part
  // dans l'interface, d'où ce test qui exerce vraiment l'appel.
  const opened = await ev("window.kron.design.open('<!DOCTYPE html><html><body><h1>test</h1></body></html>', 900).then(() => 'ok').catch((e) => 'ERREUR: ' + (e && e.message || e))");
  ok(opened === 'ok', `l’aperçu s’ouvre dans une fenêtre séparée (${opened})`);

  await ev("[...document.querySelectorAll('nav.nav button')].find(b => b.textContent.trim().endsWith('Design')).click()");
  ok(!!(await until(() => ev("[...document.querySelectorAll('button')].some(b => /Maquette web/.test(b.textContent))"), 10000)), 'la section Design s’ouvre');
  ok(await ev("[...document.querySelectorAll('button')].some(b => /Écran mobile/.test(b.textContent))"), 'l’onglet « Écran mobile » est proposé');
  ok(await ev("[...document.querySelectorAll('button')].some(b => /Visuel SVG/.test(b.textContent))"), 'onglet « Visuel SVG » présent');
  ok(await ev("[...document.querySelectorAll('select option')].some(o => /Sombre technique|Sobre/.test(o.textContent))"), 'les chartes graphiques sont proposées');
  await ev("[...document.querySelectorAll('nav.nav button')].find(b => b.textContent.includes('Reverse Engineering')).click()");
  ok(!!(await until(() => ev("[...document.querySelectorAll('button')].some((b) => /Installer Ghidra/.test(b.textContent))"), 15000)), 'le bandeau « Installer Ghidra » est proposé quand Ghidra manque');
  const errs = await ev('window.__errs');
  ok(errs.length === 0, `aucune erreur JavaScript dans l'interface${errs.length ? ' : ' + errs.join(' | ') : ''}`);
} catch (e) {
  failed++; console.log('  ✘ ' + e.message);
} finally {
  await stop();
}
console.log(`\n${passed} réussis, ${failed} échoués`);
process.exit(failed ? 1 : 0);
