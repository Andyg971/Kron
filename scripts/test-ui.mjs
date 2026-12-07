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

  console.log('\n[Chat : répondre à un passage sélectionné]');
  const typeIn = (txt) => ev(`(() => { const t = ${sel}; const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set; set.call(t, ${JSON.stringify(txt)}); t.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
  const idle = () => until(() => ev("!document.querySelector('.composer-bar .btn.danger')"), 20000);
  const selectAndRightClick = () => ev(`(() => { const p = [...document.querySelectorAll('.msg.assistant .md p')].filter((x) => x.textContent.startsWith('Texte de remplissage')).pop(); const tn = p.firstChild; const r = document.createRange(); r.setStart(tn, 0); r.setEnd(tn, 30); const s = getSelection(); s.removeAllRanges(); s.addRange(r); const b = r.getBoundingClientRect(); p.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: b.left + 5, clientY: b.top + b.height / 2 })); return true; })()`);
  await idle();
  await ev("getSelection().removeAllRanges(); document.querySelector('.chat-scroll').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 300, clientY: 300 })); true");
  ok(!(await ev("!!document.querySelector('.sel-menu')")), 'clic droit sans sélection : pas de menu');
  await selectAndRightClick();
  ok(!!(await until(() => ev("!!document.querySelector('.sel-menu')"), 4000)), 'clic droit sur du texte sélectionné : le menu apparaît');
  ok(await ev("[...document.querySelectorAll('.sel-menu button')].some(b => /Répondre à ce passage/.test(b.textContent)) && [...document.querySelectorAll('.sel-menu button')].some(b => /Expliquer/.test(b.textContent)) && [...document.querySelectorAll('.sel-menu button')].some(b => /Copier/.test(b.textContent))"), 'le menu propose répondre, expliquer et copier');
  await ev("[...document.querySelectorAll('.sel-menu button')].find(b => /Répondre à ce passage/.test(b.textContent)).click()");
  ok(!!(await until(() => ev("document.querySelector('.quote-chip .qt')?.textContent.startsWith('Texte de remplissage')"), 4000)), 'le passage cité apparaît au-dessus de la zone de saisie');
  ok(!(await ev("!!document.querySelector('.sel-menu')")), 'le menu se ferme après le choix');
  fake.state.requests.length = 0;
  fake.state.script = [{ content: 'Réponse ciblée.' }];
  await typeIn('et alors ?');
  await sleep(150);
  await ev(`${sel}.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))`);
  ok(!!(await until(() => ev("document.querySelectorAll('.msg.assistant').length === 2 && document.querySelectorAll('.msg.assistant')[1].textContent.includes('Réponse ciblée')"), 20000)), 'la réponse arrive');
  await idle();
  const lastUser = fake.state.requests.at(-1)?.messages.filter((m) => m.role === 'user').at(-1)?.content || '';
  ok(/<quoted_passages>[\s\S]*Texte de remplissage[\s\S]*<\/quoted_passages>\s*et alors \?/.test(lastUser), 'le modèle reçoit le passage cité avec la question');
  ok(await ev("!!document.querySelector('.msg.user .quote-ref') && !document.querySelector('.composer .quote-chip')"), 'le message affiche le passage cité et la zone de saisie est vidée');
  await ev("document.querySelector('.msg.user .quote-ref').click()");
  ok(!!(await until(() => ev("!!document.querySelector('.msg.flash')"), 3000)), 'clic sur le passage cité : retour au message d’origine, mis en évidence');
  fake.state.script = [{ content: 'Détail.' }];
  await selectAndRightClick();
  await until(() => ev("!!document.querySelector('.sel-menu')"), 4000);
  await ev("[...document.querySelectorAll('.sel-menu button')].find(b => /Expliquer/.test(b.textContent)).click()");
  ok(!!(await until(() => ev("[...document.querySelectorAll('.msg.user')].some(m => m.textContent.includes('Explique ce passage'))"), 15000)), '« Expliquer ce passage » envoie directement la demande');
  await idle();
  ok(/Texte de remplissage/.test(fake.state.requests.at(-1)?.messages.filter((m) => m.role === 'user').at(-1)?.content || ''), 'avec le passage sélectionné');

  console.log('\n[Chat : skills « / »]');
  await typeIn('/ca');
  ok(!!(await until(() => ev("document.querySelector('.slash-pop')?.textContent.includes('/caveman')"), 3000)), 'taper « /ca » propose /caveman');
  const nUser = await ev("document.querySelectorAll('.msg.user').length");
  await typeIn('/caveman ultra');
  await sleep(150);
  await ev(`${sel}.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))`);
  ok(!!(await until(() => ev("document.querySelector('.skill-chip')?.textContent.includes('caveman · ultra')"), 3000)), '« /caveman ultra » active le skill (pastille visible)');
  ok((await ev("document.querySelectorAll('.msg.user').length")) === nUser, 'la commande elle-même n’est pas envoyée au modèle');
  fake.state.requests.length = 0;
  fake.state.script = [{ content: 'ok.' }];
  await typeIn('salut');
  await sleep(150);
  await ev(`${sel}.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))`);
  await until(() => ev("[...document.querySelectorAll('.msg.user')].some(m => m.textContent.trim() === 'salut')"), 15000);
  await idle();
  ok(/caveman ultra/.test(fake.state.requests.at(-1)?.messages[0]?.content || ''), 'le prompt envoyé au modèle contient le style caveman');
  await ev("document.querySelector('.skill-chip .skill-lvl').click()");
  ok(await until(() => ev("document.querySelector('.skill-chip')?.textContent.includes('caveman · lite')"), 2000), 'clic sur la pastille : niveau suivant');
  await ev("[...document.querySelectorAll('.skill-chip button')].pop().click()");
  ok(await until(() => ev("!document.querySelector('.skill-chip')"), 2000), '✕ désactive le skill');

  console.log('\n[Navigation et pages chargées à la demande]');
  const labels = ['Modèles', 'Design', 'Reverse Engineering', 'Fichiers', 'Outils MCP', 'Performances système', 'Connecteurs IA', 'Paramètres'];
  for (const l of labels) {
    await ev(`[...document.querySelectorAll('nav.nav button')].find(b => b.textContent.includes(${JSON.stringify(l)})).click()`);
    const shown = await until(() => ev("[...document.querySelector('.content').children].filter((c) => getComputedStyle(c).display !== 'none').map((c) => c.innerText).join('').trim().length > 20"), 10000);
    ok(!!shown, `page « ${l} » affichée`);
  }
  ok(!!(await until(() => ev("document.body.textContent.includes('Ghidra')"), 10000)), 'les réglages mentionnent Ghidra');
  ok(await ev("document.body.textContent.includes('Skills (commandes') && document.body.textContent.includes('rtk : sorties de commandes plus courtes')"), 'les réglages présentent les skills et rtk');
  ok(await ev("[...document.querySelectorAll('.card')].some(c => /rtk non installé|rtk .* détecté|non vérifié/.test(c.textContent))"), 'l’état de rtk est affiché');
  await ev("[...document.querySelectorAll('nav.nav button')].find(b => b.textContent.includes('Connecteurs IA')).click()");
  ok(!!(await until(() => ev("document.body.textContent.includes('Sur votre ordinateur')"), 10000)), 'la section Connecteurs IA s’ouvre, local et en ligne séparés');
  ok(await ev("[...document.querySelectorAll('button')].some(b => /Anthropic/.test(b.textContent))"), 'les services en ligne sont proposés à l’ajout');

  console.log('\n[Desktop Commander partout]');
  await ev("[...document.querySelectorAll('nav.nav button')].find(b => b.textContent.trim().endsWith('Code')).click()");
  ok(!!(await until(() => ev("document.body.textContent.includes('Assistant de programmation')"), 5000)), 'la section Code s’ouvre');
  ok(!(await ev("!!document.querySelector('.ro-warn')")) && !(await ev("[...document.querySelectorAll('.topbar button')].some(b => /Lecture seule/.test(b.textContent))")), 'plus de mode lecture seule dans l’interface');
  await ev("[...document.querySelectorAll('nav.nav button')].find(b => b.textContent.includes('Reverse Engineering')).click()");
  await until(() => ev("[...document.querySelectorAll('button')].some(b => /Agent \\(Desktop Commander\\)/.test(b.textContent))"), 10000);
  await ev("[...document.querySelectorAll('button')].find(b => /Agent \\(Desktop Commander\\)/.test(b.textContent)).click()");
  ok(!!(await until(() => ev("document.body.textContent.includes('Agent Reverse Engineering') && !!document.querySelector('.composer textarea')"), 5000)), 'Reverse Engineering : l’onglet Agent ouvre une conversation avec Desktop Commander');
  await ev("[...document.querySelectorAll('button')].find(b => /Analyse de code/.test(b.textContent)).click()");
  await ev("[...document.querySelectorAll('nav.nav button')].find(b => b.textContent.trim().endsWith('Chat')).click()");
  await sleep(300);

  console.log('\n[Thème clair]');
  ok((await ev("document.documentElement.getAttribute('data-theme')")) === 'dark', 'thème sombre par défaut');
  const darkBg = await ev("getComputedStyle(document.body).backgroundColor");
  await ev("document.querySelector('.topbar .theme-seg button[aria-label=\\'Thème clair\\']').click()");
  ok(await until(() => ev("document.documentElement.getAttribute('data-theme') === 'light'"), 3000), 'le bouton bascule en thème clair');
  const lightBg = await ev("getComputedStyle(document.body).backgroundColor");
  ok(lightBg !== darkBg, `le fond change vraiment (${darkBg} → ${lightBg})`);
  // Un thème clair où le texte reste clair serait illisible : on vérifie le contraste réel.
  const lum = await ev("(() => { const p = (c) => { const [r,g,b] = c.match(/\\d+/g).map(Number).map(v => { v/=255; return v <= 0.03928 ? v/12.92 : Math.pow((v+0.055)/1.055, 2.4); }); return 0.2126*r + 0.7152*g + 0.0722*b; }; const bg = p(getComputedStyle(document.body).backgroundColor); const fg = p(getComputedStyle(document.querySelector('.brand-name')).color); const [a,b] = bg > fg ? [bg,fg] : [fg,bg]; return Math.round(((a+0.05)/(b+0.05)) * 10) / 10; })()");
  ok(lum >= 4.5, `contraste texte/fond suffisant en thème clair (${lum}:1, minimum 4.5:1)`);
  ok((await ev("localStorage.getItem('kron.theme')")) === 'light', 'le choix est conservé');
  await ev("document.querySelector('.topbar .theme-seg button[aria-label=\\'Thème sombre\\']').click()");
  ok(await until(() => ev("document.documentElement.getAttribute('data-theme') === 'dark'"), 3000), 'retour au thème sombre');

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

  console.log('\n[Design : on voit que ça travaille]');
  fake.state.script = [{ content: '<!DOCTYPE html><html><body><h1>Accueil</h1><p>Du contenu visible.</p></body></html>', delayMs: 3000 }];
  await ev("(() => { const t = document.querySelector('.page.design textarea'); const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set; set.call(t, 'une page d\\'accueil'); t.dispatchEvent(new Event('input', { bubbles: true })); return true; })()");
  await sleep(150);
  await ev("[...document.querySelectorAll('.page.design button')].find(b => /Créer|Recréer|Générer/.test(b.textContent))?.click()");
  const prog = await until(() => ev("[...document.querySelectorAll('.page.design .card .small.muted b')].map(b => b.textContent).find(t => / s$|min /.test(t || ''))"), 6000);
  ok(!!prog, `un compteur de secondes s'affiche pendant la création (${prog})`);
  const dit = await ev("[...document.querySelectorAll('.page.design .card .small.muted')].map(d => d.textContent).find(t => /Chargement du modèle|écrit la page|réfléchit|processeur/.test(t || '')) || ''");
  ok(!!dit, `le compteur dit ce qui se passe (${JSON.stringify(dit)})`);
  const grew = await until(async () => { const a = await ev("[...document.querySelectorAll('.page.design .card .small.muted b')].map(b => b.textContent).find(t => / s$/.test(t || ''))"); return a && a !== '0 s' ? a : null; }, 4000);
  ok(!!grew, `le compteur avance (${grew})`);
  await until(() => ev("!document.querySelector('.page.design .card .small.muted b')"), 20000);

  await ev("[...document.querySelectorAll('nav.nav button')].find(b => b.textContent.includes('Reverse Engineering')).click()");
  // Selon la machine, Ghidra ou Java peuvent déjà être installés (machines GitHub) : le bandeau doit alors
  // proposer ce qui manque, ou ne pas s'afficher si rien ne manque.
  const plan = await ev("window.kron.ghsetup.plan().then((p) => JSON.stringify(p)).catch((e) => 'ERREUR ' + e)");
  const p = (() => { try { return JSON.parse(plan); } catch { return null; } })();
  const want = !p ? null : p.needGhidra ? /Installer Ghidra/ : p.needJava ? /Installer Java/ : null;
  const banner = want ? await until(() => ev(`[...document.querySelectorAll('button')].some((b) => ${want}.test(b.textContent))`), 15000) : !!p;
  ok(!!banner, `le bandeau d’installation propose ce qui manque (${p ? `Ghidra ${p.needGhidra ? 'absent' : 'présent'}, Java ${p.needJava ? 'à installer' : 'ok'}` : plan})`);
  const errs = await ev('window.__errs');
  ok(errs.length === 0, `aucune erreur JavaScript dans l'interface${errs.length ? ' : ' + errs.join(' | ') : ''}`);
} catch (e) {
  failed++; console.log('  ✘ ' + e.message);
} finally {
  await stop();
}
console.log(`\n${passed} réussis, ${failed} échoués`);
process.exit(failed ? 1 : 0);
