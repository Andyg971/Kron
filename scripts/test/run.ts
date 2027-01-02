// Test de bout en bout du backend : faux Ollama + vrai Desktop Commander via MCP stdio.
import fs from 'node:fs';
import path from 'node:path';
import * as fake from './fake-ollama.mjs';
import * as ollama from '../../src/main/ollama';
import * as mcp from '../../src/main/mcp';
import * as agent from '../../src/main/agent';
import * as re from '../../src/main/re';
import * as ghidra from '../../src/main/ghidra';
import { saveSettings, loadSettings, saveConversation, searchConversations } from '../../src/main/store';
import { conversationToMarkdown, exportFileName } from '../../src/shared/convExport';
import { readJournal, undo, undoRun, housekeeping } from '../../src/main/journal';
import * as system from '../../src/main/system';
import * as ghSetup from '../../src/main/ghidra-setup';
import * as update from '../../src/main/update';
import * as updater from '../../src/main/update-install';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import * as winState from '../../src/main/window-state';
import * as design from '../../src/main/design';
import * as providers from '../../src/main/providers';
import http from 'node:http';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { dataDir } from '../../src/main/store';
import { evaluate, matchesAutoApprove, expandPath } from '../../src/main/security';
import os from 'node:os';
import * as skills from '../../src/main/skills';
import * as rtk from '../../src/main/rtk';
import * as semantic from '../../src/main/semantic';
import * as quick from '../../src/main/quick';
import * as prompts from '../../src/main/prompts';
import { fillTemplate, templateVars } from '../../src/shared/templates';
import * as advisor from '../../src/shared/advisor';
import { isCloudModel } from '../../src/shared/cloud';
import { pickModel } from '../../src/renderer/modelPick';
import * as compare from '../../src/main/compare';
import * as whisper from '../../src/main/whisper';
import * as scheduler from '../../src/main/scheduler';
import * as bindiff from '../../src/shared/bindiff';
import { encodeWav } from '../../src/shared/wav';
import { parseSlash, nextLevel, slashSuggestions } from '../../src/renderer/skillsUtil';
import { cleanError } from '../../src/renderer/errors';

const T = process.env.KRON_TEST_DIR!;
const ALLOWED = path.join(T, 'allowed');
const OUTSIDE = path.join(T, 'outside');
let pass = 0, fail = 0;
const ok = (cond: any, label: string) => { if (cond) { pass++; console.log('  ✔', label); } else { fail++; console.log('  ✘', label); } };

async function runAgent(input: Partial<agent.RunInput>, answers: boolean[] = []) {
  const events: any[] = [];
  const confirms: any[] = [];
  await agent.run({ runId: 'r' + Math.random(), text: 'go', model: 'qwen2.5-coder:7b', mode: 'chat', ...input } as any, (e) => events.push(e), async (req) => { confirms.push(req); return answers.shift() ?? false; });
  const done = events.find((e) => e.type === 'done');
  return { events, confirms, conv: done?.conversation, tools: done?.conversation.messages.flatMap((m: any) => m.toolCalls || []) };
}

(async () => {
  fs.mkdirSync(ALLOWED, { recursive: true }); fs.mkdirSync(OUTSIDE, { recursive: true });
  fs.writeFileSync(path.join(ALLOWED, 'main.c'), 'int main(){\n  return 0;\n}\n');
  fs.writeFileSync(path.join(OUTSIDE, 'secret.txt'), 'secret');
  const srv: any = await fake.start();
  saveSettings({ ollamaUrl: `http://127.0.0.1:${srv.address().port}`, allowedFolders: [ALLOWED], accessMode: 'readonly', autoApproveCommands: ['echo', 'ollama ps'] });

  console.log('\n[Ollama]');
  const st = await ollama.status();
  ok(st.connected && st.version === '0.12.0-fake', 'connexion à Ollama + version');
  const models = await ollama.listModels();
  ok(models.length === 4, 'détection des 4 modèles via /api/tags');
  ok(models.find((m) => m.name === 'deepseek-coder:6.7b')?.capabilities?.includes('tools') === false, 'deepseek-coder détecté SANS tool calling');
  let prog: any[] = [];
  await ollama.pull('llama3.2:1b', (p) => prog.push(p));
  ok(prog.at(-1)?.done && !prog.at(-1)?.error && prog.some((p) => p.completed === 50), 'téléchargement d’un modèle avec progression');
  await ollama.deleteModel('qwen3:8b');
  ok(!(await ollama.listModels()).some((m) => m.name === 'qwen3:8b'), 'suppression d’un modèle');
  fake.state.deleted = [];
  const cli = await ollama.ollamaPsCli();
  // Avec Ollama installé (cas d'un poste de développement), la vraie CLI répond ; sans lui, le message doit être clair.
  ok(cli.ok ? typeof cli.output === 'string' : /introuvable/.test(cli.output), 'ollama ps : sortie de la CLI, ou message clair si elle est absente');

  console.log('\n[Historique : recherche et export]');
  {
    const now = Date.now();
    saveConversation({ id: 'c_search1', title: 'Réglage du proxy', mode: 'chat', model: 'm', createdAt: now, updatedAt: now, messages: [
      { id: 'u1', role: 'user', content: 'Comment Écrire un fichier de configuration nginx ?', createdAt: now, quotes: [{ text: 'passage cité', from: 'assistant' }] },
      { id: 'a1', role: 'assistant', content: 'Voici la configuration.', createdAt: now, model: 'm', toolCalls: [{ id: 't1', name: 'write_file', args: { path: 'C:/x/nginx.conf' }, status: 'done' }] },
      { id: 't1m', role: 'tool', toolName: 'write_file', content: 'sortie-outil-introuvable', createdAt: now },
    ] });
    const h1 = searchConversations('ecrire');
    ok(h1.some((h) => h.id === 'c_search1' && /Écrire un fichier/.test(h.snippet)), 'recherche sans accents ni casse, avec extrait');
    ok(searchConversations('proxy').some((h) => h.id === 'c_search1' && h.snippet === ''), 'recherche dans le titre');
    ok(!searchConversations('sortie-outil-introuvable').length, 'les sorties d’outils ne sont pas cherchées');
    ok(!searchConversations('a').length, 'requête trop courte : aucun résultat');
    const md = conversationToMarkdown(JSON.parse(fs.readFileSync(path.join(dataDir('conversations'), 'c_search1.json'), 'utf8')));
    ok(md.startsWith('# Réglage du proxy') && /## Vous/.test(md) && /> passage cité/.test(md) && /`write_file` C:\/x\/nginx.conf \(done\)/.test(md) && !/sortie-outil/.test(md), 'export Markdown : titre, messages, citations, actions, sans sorties brutes');
    ok(exportFileName({ title: 'a/b:c*?' } as any) === 'a b c.md', 'nom de fichier d’export nettoyé');
  }

  console.log('\n[Modèles de demandes]');
  {
    ok(JSON.stringify(templateVars('Revue de {fichier} en {langue}, puis {fichier}')) === '["fichier","langue"]', 'variables d’un modèle, sans doublon');
    ok(templateVars('pas de {} ni { espace} ni {a\nb}').length === 0, 'accolades vides ou mal formées ignorées');
    ok(fillTemplate('Revue de {fichier} en {langue}', { fichier: 'main.c' }) === 'Revue de main.c en {langue}', 'variable remplie ; variable vide laissée telle quelle');
    ok(prompts.listPrompts().some((p) => p.title === 'Revue de code'), 'modèles fournis au premier lancement');
    const n = prompts.listPrompts().length;
    const after = prompts.savePrompt({ title: '  Mon modèle ', text: 'Résume {sujet}' });
    const mine = after.find((p) => p.title === 'Mon modèle');
    ok(after.length === n + 1 && mine?.text === 'Résume {sujet}', 'enregistrement d’un modèle (nom nettoyé)');
    prompts.savePrompt({ id: mine!.id, title: 'Mon modèle', text: 'Résume {sujet} en 3 points' });
    ok(prompts.listPrompts().find((p) => p.id === mine!.id)?.text === 'Résume {sujet} en 3 points', 'modification d’un modèle existant');
    let err = '';
    try { prompts.savePrompt({ title: '', text: 'x' }); } catch (e: any) { err = e.message; }
    ok(/nom/.test(err), 'modèle sans nom refusé');
    ok(!prompts.deletePrompt(mine!.id).some((p) => p.id === mine!.id) && prompts.listPrompts().length === n, 'suppression d’un modèle');
  }

  console.log('\n[Comparer deux modèles]');
  {
    fake.state.script = [{ content: 'Réponse A' }, { content: 'Réponse B' }];
    const ev: any[] = [];
    await compare.compare('cmp1', ['qwen2.5:3b', 'qwen2.5-coder:7b'], 'Bonjour', (e) => ev.push(e), new AbortController().signal);
    const text = (i: number) => ev.filter((e) => e.type === 'token' && e.index === i).map((e) => e.content).join('');
    ok(text(0) === 'Réponse A' && text(1) === 'Réponse B', 'chaque modèle répond à son tour');
    const st = ev.filter((e) => e.type === 'done').map((e) => e.stats);
    ok(st.length === 2 && st.every((s) => s.evalCount === 42 && s.tokensPerSec === 21 && s.totalMs >= 0 && s.firstTokenMs !== undefined), 'temps, tokens et vitesse mesurés pour chaque modèle');
    ok(ev.findIndex((e) => e.type === 'start' && e.index === 1) > ev.findIndex((e) => e.type === 'done' && e.index === 0) && ev.at(-1).type === 'end', 'le second modèle démarre après la fin du premier');
    const ev2: any[] = [];
    await compare.compare('cmp2', ['qwen2.5:3b', 'absent:1b'], 'Bonjour', (e) => ev2.push(e), new AbortController().signal);
    ok(ev2.some((e) => e.type === 'error' && e.index === 1) && ev2.some((e) => e.type === 'done' && e.index === 0), 'modèle absent : erreur sur sa colonne seulement');
    let err = '';
    try { await compare.compare('cmp3', ['qwen2.5:3b', 'qwen2.5:3b'], 'x', () => {}, new AbortController().signal); } catch (e: any) { err = e.message; }
    ok(/deux modèles différents/.test(err), 'deux fois le même modèle : refusé');
  }

  console.log('\n[Lire une capture d’écran]');
  {
    const img = [{ name: 'erreur.png', data: 'iVBORw0KGgoAAAANSUhEUg==' }];
    ok(JSON.stringify(agent.sanitizeImages([{ name: 'a', data: 'data:image/png;base64,QUJD' }, { name: 'b', data: '<script>' }, { data: '' }])) === '[{"name":"a","data":"QUJD"}]', 'images nettoyées : préfixe data: retiré, contenu invalide rejeté');
    const r0 = await runAgent({ mode: 'fast', model: 'qwen2.5:3b', text: 'que dit cette erreur ?', images: img });
    ok(/modèle de vision/.test(r0.conv.messages.at(-1).error || ''), 'aucun modèle de vision installé : message clair');
    fake.state.extra = { 'qwen2.5vl:3b': ['completion', 'vision'] };
    fake.state.requests = [];
    fake.state.script = [{ content: 'ERREUR 42 : disque plein' }, { content: 'Libérez de la place.' }];
    const r = await runAgent({ mode: 'fast', model: 'qwen2.5:3b', text: 'que dit cette erreur ?', images: img });
    const vis = fake.state.requests.find((q: any) => q.model === 'qwen2.5vl:3b');
    ok(vis?.messages?.[0]?.images?.[0] === img[0].data, 'l’image est envoyée au modèle de vision');
    const last = fake.state.requests.at(-1);
    const sent = last.messages.filter((m: any) => m.role === 'user').at(-1).content;
    ok(last.model === 'qwen2.5:3b' && /<image_text name="erreur.png"/.test(sent) && /disque plein/.test(sent) && !last.messages.some((m: any) => m.images), 'le modèle du chat reçoit le texte lu, pas l’image');
    const u = r.conv.messages.find((m: any) => m.role === 'user' && m.content === 'que dit cette erreur ?' && m.attachmentText);
    ok(u?.attachments?.some((a: any) => a.path === 'image' && a.chars > 0) && r.conv.messages.at(-1).content === 'Libérez de la place.', 'pièce jointe image notée comme lue, puis réponse');
    ok(!JSON.stringify(r.conv).includes(img[0].data), 'l’image elle-même n’est pas enregistrée dans l’historique');
    delete fake.state.extra;
  }

  console.log('\n[Dictée vocale]');
  {
    const wav = Buffer.from(encodeWav(new Float32Array([0, 1, -1, 0.5])));
    ok(wav.toString('ascii', 0, 4) === 'RIFF' && wav.toString('ascii', 8, 12) === 'WAVE' && wav.readUInt32LE(24) === 16000 && wav.readUInt16LE(22) === 1 && wav.length === 44 + 8, 'WAV 16 kHz mono 16 bits : en-tête correct');
    ok(wav.readInt16LE(46) === 32767 && wav.readInt16LE(48) === -32768, 'échantillons convertis en 16 bits');
    ok(JSON.stringify(whisper.whisperArgs('m.bin', 'a.wav', 'fr')) === '["-m","m.bin","-f","a.wav","-l","fr","-nt","-np"]', 'arguments de whisper-cli');
    ok(whisper.whisperArgs('m', 'a', 'fr; rm -rf').includes('auto'), 'langue invalide : détection automatique');
    ok(whisper.cleanTranscript(' Bonjour Kron.\n[BLANK_AUDIO]\n (musique) liste mes fichiers \n') === 'Bonjour Kron. liste mes fichiers', 'transcription nettoyée');
    saveSettings({ whisperPath: path.join(T, 'absent-whisper.exe') });
    const st = whisper.status();
    ok(!st.found && /introuvable/.test(st.error || '') && fs.existsSync(st.modelsFolder), 'programme absent : message clair, dossier des modèles créé');
    let err = '';
    try { await whisper.transcribe(new Uint8Array(wav)); } catch (e: any) { err = e.message; }
    ok(/Dictée indisponible/.test(err), 'dictée refusée sans whisper.cpp');
    fs.writeFileSync(path.join(st.modelsFolder, 'ggml-test.bin'), 'x');
    saveSettings({ whisperPath: process.execPath });
    ok(whisper.status().found && /ggml-test\.bin$/.test(whisper.status().model || ''), 'modèle trouvé seul dans le dossier des modèles');
    err = '';
    try { await whisper.transcribe(new Uint8Array([1, 2, 3])); } catch (e: any) { err = e.message; }
    ok(/invalide/.test(err), 'audio qui n’est pas du WAV : refusé');
    err = '';
    try { await whisper.transcribe(new Uint8Array(wav)); } catch (e: any) { err = e.message; }
    ok(/whisper\.cpp a échoué/.test(err) && !fs.readdirSync(require('node:os').tmpdir()).some((f: string) => f.startsWith('kron-dictee-')), 'échec du programme : message clair, fichier audio temporaire supprimé');
    saveSettings({ whisperPath: '', whisperLanguage: 'xx-invalide' });
    ok(loadSettings().whisperLanguage === 'fr', 'langue invalide : français par défaut');
    fs.rmSync(path.join(st.modelsFolder, 'ggml-test.bin'));
  }

  console.log('\n[Tâches planifiées]');
  {
    const at = (s: string) => new Date(s);
    const t: any = { id: 'x', name: 'n', prompt: 'p', mode: 'fast', time: '09:00', days: [1, 2, 3, 4, 5], enabled: true };
    // 2026-12-07 est un lundi.
    ok(!scheduler.isDue(t, at('2026-12-07T08:59:00')), 'pas avant l’heure');
    ok(scheduler.isDue(t, at('2026-12-07T09:00:30')), 'due à l’heure prévue');
    ok(scheduler.isDue(t, at('2026-12-07T15:00:00')), 'tâche manquée (Kron fermé) : rattrapée plus tard dans la journée');
    ok(!scheduler.isDue({ ...t, lastRun: at('2026-12-07T09:01:00').getTime() }, at('2026-12-07T15:00:00')), 'déjà faite aujourd’hui : pas relancée');
    ok(scheduler.isDue({ ...t, lastRun: at('2026-12-04T09:01:00').getTime() }, at('2026-12-07T09:05:00')), 'faite vendredi : relancée lundi');
    ok(!scheduler.isDue(t, at('2026-12-06T10:00:00')), 'dimanche hors des jours choisis : rien');
    ok(!scheduler.isDue({ ...t, enabled: false }, at('2026-12-07T10:00:00')), 'tâche en pause : rien');
    let err = '';
    try { scheduler.saveTask({ name: 'a', prompt: 'b', time: '25:00', days: [1] }); } catch (e: any) { err = e.message; }
    ok(/Heure invalide/.test(err), 'heure invalide refusée');
    err = '';
    try { scheduler.saveTask({ name: 'a', prompt: 'b', time: '08:00', days: [9] }); } catch (e: any) { err = e.message; }
    ok(/au moins un jour/.test(err), 'jours invalides refusés');
    const list = scheduler.saveTask({ name: 'Bilan', prompt: 'Dis bonjour', time: '00:00', days: [0, 1, 2, 3, 4, 5, 6], mode: 'fast' });
    const task = list.find((x) => x.name === 'Bilan')!;
    ok(task && task.enabled && task.lastRun && !scheduler.isDue(task, new Date()), 'nouvelle tâche : attend le prochain créneau, pas de lancement immédiat');
    const runs: any[] = [];
    let changes = 0;
    scheduler.start(async (x) => { runs.push(x.id); return { conversationId: 'c_task' }; }, () => changes++);
    scheduler.stop();
    const done = await scheduler.runTask(task.id);
    ok(runs.includes(task.id) && done?.lastConversationId === 'c_task' && !done.running && changes >= 2, 'lancement à la demande : résultat noté');
    ok((await scheduler.runDue(new Date())).length === 0, 'déjà faite : runDue ne la relance pas');
    scheduler.saveTask({ ...task, time: '00:00' });
    scheduler.start(async () => { throw new Error('Ollama hors ligne'); });
    scheduler.stop();
    ok((await scheduler.runTask(task.id))?.lastError === 'Ollama hors ligne', 'échec : l’erreur est notée sur la tâche');
    ok(scheduler.deleteTask(task.id).every((x) => x.id !== task.id), 'suppression d’une tâche');
  }

  console.log('\n[Comparer deux versions d’un binaire]');
  {
    const f = (name: string, addr: string, code: string) => ({ name, addr, code });
    const A = [
      f('main', '00401000', 'int main(void)\n{\n  FUN_00401200(1);\n  return 0;\n}'),
      f('FUN_00401200', '00401200', 'void FUN_00401200(int n)\n{\n  puts(s_Bonjour_00405000);\n}'),
      f('FUN_00401300', '00401300', 'int FUN_00401300(char *p,int n)\n{\n  int i;\n  char buf[16];\n  for (i = 0; i < n; i++) {\n    buf[i] = p[i];\n  }\n  return buf[0];\n}'),
      f('FUN_00401400', '00401400', 'void FUN_00401400(void)\n{\n  ancienne_routine();\n  autre_appel();\n}'),
    ];
    const B = [
      f('main', '00401000', 'int main(void)\n{\n  FUN_00401250(1);\n  return 0;\n}'),
      f('FUN_00401250', '00401250', 'void FUN_00401250(int n)\n{\n  puts(s_Bonjour_00405100);\n}'),
      f('FUN_00401350', '00401350', 'int FUN_00401350(char *p,int n)\n{\n  int i;\n  char buf[16];\n  if (n > 16) {\n    n = 16;\n  }\n  for (i = 0; i < n; i++) {\n    buf[i] = p[i];\n  }\n  return buf[0];\n}'),
      f('FUN_00401500', '00401500', 'int FUN_00401500(void)\n{\n  return verifie_signature();\n}'),
    ];
    ok(bindiff.normalizeLine('  FUN_00401200(DAT_00406010, 0x140003000);') === 'FUN_@(DAT_@, 0x@);', 'adresses retirées avant comparaison');
    const d = bindiff.diffFunctions(A, B);
    ok(d.unchanged === 2, 'fonctions seulement déplacées (autre adresse) : inchangées');
    ok(d.modified.length === 1 && d.modified[0].addrA === '00401300' && d.modified[0].addrB === '00401350' && d.modified[0].added === 3 && d.modified[0].removed === 0, 'fonction corrigée : appariée malgré le changement d’adresse, lignes ajoutées comptées');
    ok(d.added.map((x) => x.name).join() === 'FUN_00401500' && d.removed.map((x) => x.name).join() === 'FUN_00401400', 'fonctions ajoutées et supprimées');
    const ld = bindiff.lineDiff('a\nb\nc', 'a\nx\nc');
    ok(ld.map((l) => l.op + l.text).join('|') === ' a|-b|+x| c', 'diff ligne à ligne');
    const rep = bindiff.diffReport(d, A, B, 'v1.exe', 'v2.exe');
    ok(/1 modifiées, 1 ajoutées, 1 supprimées/.test(rep) && /\n\+ +if \(n > 16\) \{/.test(rep) && /Nouvelle fonction FUN_00401500/.test(rep),'rapport pour l’IA : résumé, lignes ajoutées, nouvelles fonctions');
    ok(bindiff.diffReport(d, A, B, 'a', 'b', 300).includes('non incluses'), 'rapport limité à la taille du contexte');
  }

  console.log('\n[Conseiller de modèle]');
  {
    const GB = 1e9;
    ok(advisor.paramsOf({ name: 'x', size: 4.7 * GB, parameterSize: '7.6B' }) === 7.6 && advisor.paramsOf({ name: 'x', size: 0, parameterSize: '500M' }) === 0.5, 'paramètres lus dans « 7.6B » et « 500M »');
    ok(Math.round(advisor.paramsOf({ name: 'x', size: 6 * GB })) === 10, 'paramètres déduits de la taille quand Ollama ne les donne pas');
    const inst = [{ name: 'qwen2.5-coder:7b', size: 4.7 * GB, parameterSize: '7.6B' }, { name: 'gros:70b', size: 40 * GB, parameterSize: '70B' }];
    const a8 = advisor.advise(8 * GB, inst, 'qwen2.5-coder:7b', ['Intel(R) UHD Graphics'], 'win32', 8192);
    ok(a8.installed.find((m) => m.name === 'gros:70b')?.verdict === 'too-big', '8 Go : un modèle de 70B est trop gros');
    ok(a8.installed.find((m) => m.name === 'qwen2.5-coder:7b')?.verdict !== 'ok', '8 Go : un 7B est au mieux limite');
    ok(a8.suggested.some((c) => c.name === 'qwen2.5:3b') && !a8.suggested.some((c) => /14b|32b/.test(c.name)), '8 Go : seuls les petits modèles sont proposés');
    ok(/processeur/.test(a8.gpuNote), 'GPU Intel : prévient que le calcul se fait sur le processeur');
    const ds = 'deepseek-v4.1-flash:1214-cloud';
    ok(isCloudModel(ds) && isCloudModel('x:cloud') && !isCloudModel('deepseek-coder:6.7b'), 'modèles Ollama Cloud reconnus à leur nom');
    ok(!advisor.advise(8 * GB, [{ name: ds, size: 400 }], ds, [], 'win32', 8192).installed.length, 'modèle en ligne : pas de verdict mémoire');
    const om = (name: string) => ({ name, size: 1, capabilities: ['completion', 'tools'] }) as any;
    ok(pickModel('code', null, [om('a-coder:cloud'), om('llama3.2:3b')], '') === 'llama3.2:3b', 'choix automatique : un modèle local passe avant un modèle en ligne');
    ok(pickModel('code', { modeModels: { code: ds } } as any, [om(ds), om('llama3.2:3b')], '') === ds, 'modèle en ligne choisi par l’utilisateur : respecté');
    const a32 = advisor.advise(32 * GB, inst, 'qwen2.5-coder:7b', ['NVIDIA GeForce RTX 4070'], 'win32', 8192);
    ok(a32.installed.find((m) => m.name === 'qwen2.5-coder:7b')?.verdict === 'ok', '32 Go : un 7B est fluide');
    ok(a32.suggested.find((c) => c.role === 'Programmation')?.name === 'qwen2.5-coder:14b', '32 Go : le meilleur modèle de code qui tient est proposé');
    ok(a32.numCtx > a8.numCtx && advisor.CTX_STEPS.includes(a32.numCtx), 'contexte conseillé plus grand avec plus de mémoire, sur un palier connu');
    ok(/NVIDIA/.test(a32.gpuNote), 'carte NVIDIA reconnue');
    ok(advisor.usableMemory(32 * GB, 10 * GB) - advisor.usableMemory(32 * GB) === 9 * GB, 'la mémoire vidéo dédiée s’ajoute à la mémoire utilisable');
    ok(advisor.paramsOf({ name: 'qwen4-35b-a3b:iq3', size: 28.8 * GB, parameterSize: '56.4B' }) === 3, 'MoE « -a3b » : le contexte est estimé sur les paramètres actifs');
    const qwen4 = (a: ReturnType<typeof advisor.advise>) => a.suggested.find((c) => /Qwen4/.test(c.name));
    ok(!qwen4(advisor.advise(33.5 * GB, inst, '', ['NVIDIA GeForce RTX 3080'], 'win32', 32768)), '32 Go sans mémoire vidéo : Qwen4 n’est pas proposé');
    const a32v = advisor.advise(33.5 * GB, inst, '', ['NVIDIA GeForce RTX 3080'], 'win32', 32768, 10.7 * GB);
    ok(qwen4(a32v)?.verdict === 'tight', '32 Go + 10 Go de mémoire vidéo : Qwen4 est proposé, signalé comme limite');
    ok(a32v.suggested.find((c) => c.role === 'Programmation')?.verdict === 'ok', 'un usage garde son modèle « fluide » quand il en existe un');
  }

  console.log('\n[MCP Desktop Commander]');
  await mcp.startAll();
  for (let i = 0; i < 60 && mcp.statuses()[0].state !== 'connected'; i++) await new Promise((r) => setTimeout(r, 500));
  const s0 = mcp.statuses()[0];
  ok(s0.state === 'connected', `connexion MCP (${s0.serverVersion}) ${s0.error || ''}`);
  const tools = mcp.allTools();
  ok(tools.some((t) => t.name === 'read_file') && tools.some((t) => t.name === 'start_process'), `${tools.length} outils réels listés`);

  console.log('\n[Question rapide : raccourci global]');
  ok(loadSettings().quickShortcut === 'CommandOrControl+Shift+Space', 'raccourci par défaut');
  ok(quick.register('CommandOrControl+Shift+Space').ok && quick.shortcutStatus().active === 'CommandOrControl+Shift+Space', 'raccourci enregistré');
  ok(/déjà pris/.test(quick.register('Ctrl+Pris').error || '') && quick.shortcutStatus().active === '', 'raccourci déjà pris : message clair, aucun raccourci actif');
  ok(/invalide/.test(quick.register('Ctrl+Inconnu').error || ''), 'raccourci invalide : message clair');
  ok(quick.register('  ').ok && quick.shortcutStatus().active === '' && !quick.shortcutStatus().error, 'raccourci vide : désactivé');
  saveSettings({ quickShortcut: '  Alt+K  ' });
  ok(loadSettings().quickShortcut === 'Alt+K', 'raccourci nettoyé à l’enregistrement');

  console.log('\n[Recherche par le sens dans un projet]');
  {
    const proj = path.join(ALLOWED, 'projet');
    fs.mkdirSync(path.join(proj, 'src'), { recursive: true });
    fs.mkdirSync(path.join(proj, 'node_modules', 'lib'), { recursive: true });
    fs.writeFileSync(path.join(proj, 'src', 'auth.ts'), 'export function login(user, password) {\n  // vérifie le mot de passe et ouvre la session\n  return checkPassword(user, password);\n}\n');
    fs.writeFileSync(path.join(proj, 'src', 'cart.ts'), 'export function addToCart(item) {\n  // ajoute un article au panier\n  cart.push(item);\n}\n');
    fs.writeFileSync(path.join(proj, 'node_modules', 'lib', 'index.js'), 'password session login password');
    fs.writeFileSync(path.join(proj, 'logo.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 0, 0]));
    ok(semantic.chunkText(Array.from({ length: 100 }, (_, i) => `ligne ${i + 1}`).join('\n')).map((c) => `${c.start}-${c.end}`).join(' ') === '1-40 31-70 61-100', 'découpage en morceaux de 40 lignes qui se recouvrent');
    ok(!semantic.status(proj).indexed, 'projet non indexé au départ');
    const events: any[] = [];
    semantic.setProgressListener((e) => events.push(e));
    const st1 = await semantic.indexFolder(proj);
    ok(st1.indexed && st1.files === 2 && st1.model === 'nomic-embed-text', 'indexation : seuls les fichiers texte du projet (ni node_modules, ni images)');
    ok(events.some((e) => e.phase === 'embed') && events.at(-1)?.phase === 'done', 'progression de l’indexation signalée');
    const hits = await semantic.search(proj, 'login password session');
    ok(hits[0]?.path === path.join(proj, 'src', 'auth.ts') && hits[0].startLine === 1, 'la question retrouve le bon fichier en premier');
    const calls = fake.state.embedCalls;
    await semantic.indexFolder(proj);
    ok(fake.state.embedCalls === calls, 'réindexation sans changement : aucun recalcul');
    fs.writeFileSync(path.join(proj, 'src', 'cart.ts'), 'export function clearCart() {}\n');
    fs.utimesSync(path.join(proj, 'src', 'cart.ts'), new Date(), new Date(Date.now() + 5000));
    await semantic.indexFolder(proj);
    ok(fake.state.embedCalls === calls + 1, 'fichier modifié : seul lui est recalculé');
    const out = await semantic.toolSearch({ path: path.join(proj, 'src'), query: 'login password' });
    ok(out.startsWith(path.join(proj, 'src', 'auth.ts') + ':1-'), 'outil search_project : sous-dossier couvert par l’index du projet');
    const ctx = await semantic.contextFor(proj, 'login password', 1);
    ok(/^<project_context>/.test(ctx) && /auth\.ts/.test(ctx), 'contexte du projet pour le mode Code');
    ok(await semantic.contextFor(path.join(ALLOWED, 'docs-inexistant'), 'x') === '', 'pas d’index : pas de contexte');
    let refused = '';
    try { await semantic.indexFolder(OUTSIDE); } catch (e: any) { refused = e.message; }
    ok(/hors des dossiers autorisés/.test(refused), 'dossier hors des dossiers autorisés : indexation refusée');
    ok(evaluate('search_project', { path: OUTSIDE, query: 'x' }, loadSettings()).allowed === false, 'search_project hors des dossiers autorisés : bloqué par la sécurité');
    ok(evaluate('search_project', { path: proj, query: 'x' }, loadSettings()).needsConfirm === false, 'search_project : lecture seule, sans confirmation');
    saveSettings({ embedModel: 'modele-absent' });
    let missing = '';
    try { await semantic.indexFolder(path.join(proj, 'src')); } catch (e: any) { missing = e.message; }
    ok(/absent : téléchargez-le dans Modèles/.test(missing), 'modèle d’embedding absent : message clair');
    saveSettings({ embedModel: '' });
    ok(loadSettings().embedModel === 'nomic-embed-text', 'modèle d’embedding vide : valeur par défaut');
    semantic.setProgressListener(() => {});
    fs.rmSync(proj, { recursive: true, force: true });
  }

  console.log('\n[Annuler toute une tâche]');
  {
    const notes = path.join(ALLOWED, 'notes.txt');
    const neuf = path.join(ALLOWED, 'nouveau.txt');
    fs.writeFileSync(notes, 'original\n');
    saveSettings({ accessMode: 'modify' }); // les tests tournent en lecture seule (voir le début du fichier)
    fake.state.script = [
      { tool_calls: [{ name: 'write_file', arguments: { path: notes, content: 'version 1', mode: 'rewrite' } }] },
      { tool_calls: [{ name: 'write_file', arguments: { path: notes, content: 'version 2', mode: 'rewrite' } }] },
      { tool_calls: [{ name: 'write_file', arguments: { path: neuf, content: 'créé', mode: 'rewrite' } }] },
      { content: 'fait.' },
    ];
    const r = await runAgent({ mode: 'chat', text: 'modifie' }, [true, true, true]);
    const userMsg = r.conv.messages.find((m: any) => m.role === 'user' && m.content === 'modifie');
    ok(fs.readFileSync(notes, 'utf8') === 'version 2' && fs.existsSync(neuf), 'la tâche a bien modifié puis créé des fichiers');
    ok(userMsg?.runId && readJournal().filter((e) => e.runId === userMsg.runId).length === 3, 'chaque action du journal porte l’identifiant de la tâche');
    const rep = await undoRun(userMsg.runId);
    ok(rep.undone.length === 3 && !rep.failed.length, 'les 3 actions sont annulées');
    ok(fs.readFileSync(notes, 'utf8') === 'original\n', 'fichier modifié deux fois : retour à l’état d’avant la tâche');
    ok(!fs.existsSync(neuf), 'fichier créé par la tâche : envoyé à la Corbeille');
    ok((await undoRun(userMsg.runId)).undone.length === 0, 'une seconde annulation ne refait rien');
    ok((await undoRun('')).undone.length === 0, 'identifiant vide : rien n’est annulé');
    saveSettings({ accessMode: 'readonly' });
  }

  // Un serveur MCP dont une dépendance manque : l'utilisateur doit lire la cause, pas seulement « Connection closed ».
  const brokenJs = path.join(T, 'serveur-casse.mjs');
  fs.writeFileSync(brokenJs, "import 'paquet-qui-nexiste-pas';\n");
  const brokenCfg = { id: 'casse', name: 'Serveur cassé', kind: 'custom', enabled: true, command: process.execPath, args: [brokenJs], env: { ELECTRON_RUN_AS_NODE: '1' } } as any;
  saveSettings({ mcpServers: [...loadSettings().mcpServers, brokenCfg] });
  await mcp.connect(brokenCfg);
  const broken = mcp.statuses().find((x) => x.id === 'casse');
  ok(broken?.state === 'error', 'serveur MCP défaillant signalé en erreur');
  ok(/paquet-qui-nexiste-pas/.test(broken?.error || ''), 'le paquet manquant est nommé dans l’erreur affichée');
  ok(/npm install/.test(broken?.error || ''), 'la marche à suivre (npm install) est indiquée');
  await mcp.disconnect('casse');
  // Desktop Commander est un paquet ESM : enfermé dans app.asar, ses dépendances deviennent illisibles.
  const build = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'package.json'), 'utf8')).build;
  ok(build.asar === false, 'empaquetage sans archive asar (sinon Desktop Commander ne démarre pas)');
  saveSettings({ mcpServers: loadSettings().mcpServers.filter((m) => m.id !== 'casse') });
  const pk = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'package.json'), 'utf8'));
  ok(Array.isArray(build.files) && build.files.includes('!**/*.map'), 'sourcemaps exclues de l’installateur');
  const ensure = fs.readFileSync(path.join(process.cwd(), 'scripts', 'ensure-electron.mjs'), 'utf8');
  const cmd = fs.readFileSync(path.join(process.cwd(), 'Lancer KronAi.cmd'), 'utf8');
  ok(/install\.js/.test(ensure) && /path\.txt/.test(ensure), 'ensure-electron télécharge le moteur quand npm bloque son script postinstall');
  ok(cmd.indexOf('ensure-electron.mjs') !== -1 && cmd.indexOf('ensure-electron.mjs') < cmd.indexOf('electron.exe'), 'le lanceur Windows vérifie Electron avant de l’ouvrir');
  ok(/ensure-electron/.test(String(pk.scripts && pk.scripts.start)), 'npm start vérifie Electron');
  ok(build.afterPack === 'scripts/after-pack.cjs' && fs.existsSync(path.join(process.cwd(), 'scripts', 'after-pack.cjs')), 'signature ad-hoc de l’application macOS (sinon macOS la déclare endommagée et la met à la corbeille)');
  ok(!pk.dependencies.systeminformation && !pk.dependencies['@modelcontextprotocol/sdk'], 'dépendances déjà intégrées au bundle non recopiées dans l’installateur');
  ok(!!pk.overrides?.['@wonderwhy-er/desktop-commander']?.['node-forge'], 'versions corrigées forcées pour les dépendances de Desktop Commander');

  console.log('\n[Entretien du disque + statistiques système]');
  const logs = dataDir('logs'); fs.mkdirSync(logs, { recursive: true });
  const bigLog = path.join(logs, 'journal.jsonl');
  fs.writeFileSync(bigLog, Buffer.alloc(5 * 1024 * 1024 + 10, 'a'));
  const oldBackup = dataDir('backups', 'b_vieux'); fs.mkdirSync(oldBackup, { recursive: true });
  const old = Date.now() / 1000 - 40 * 86400; fs.utimesSync(oldBackup, old, old);
  const freshBackup = dataDir('backups', 'b_recent'); fs.mkdirSync(freshBackup, { recursive: true });
  housekeeping();
  ok(!fs.existsSync(bigLog) && fs.existsSync(path.join(logs, 'journal.1.jsonl')), 'journal de plus de 5 Mo archivé');
  ok(!fs.existsSync(oldBackup) && fs.existsSync(freshBackup), 'sauvegardes de plus de 30 jours purgées, les récentes gardées');
  const sys = await system.stats();
  ok(sys.mem.total > 0 && sys.mem.available > 0 && sys.mem.available <= sys.mem.total, 'mémoire système lue sans dépendance externe');
  ok(sys.cpu.threads > 0 && sys.cpu.cores > 0 && !!sys.cpu.model, 'CPU identifié (modèle, cœurs, threads)');
  ok(!tools.some((t) => t.name === 'set_config_value'), 'set_config_value masqué (config DC protégée)');
  ok(tools.some((t) => t.name === 'delete_path' && t.native), 'outil natif delete_path (Corbeille) présent');

  console.log('\n[Agent — streaming + lecture]');
  fake.state.script = [
    { content: 'Je regarde le dossier.', tool_calls: [{ name: 'list_directory', arguments: { path: ALLOWED } }] },
    { tool_calls: [{ name: 'read_file', arguments: { path: path.join(ALLOWED, 'main.c') } }] },
    { content: 'Le fichier contient une fonction main.' },
  ];
  let r = await runAgent({});
  ok(r.events.filter((e) => e.type === 'token').length > 2, 'streaming token par token');
  ok(r.tools[0]?.status === 'done' && /main\.c/.test(r.tools[0].result), 'list_directory via MCP');
  ok(r.tools[1]?.status === 'done' && /return 0/.test(r.tools[1].result), 'read_file via MCP');
  const lastReq = fake.state.requests.at(-1);
  ok(lastReq.tools?.length > 5 && lastReq.messages.some((m: any) => m.role === 'tool' && /return 0/.test(m.content)), 'résultats d’outils renvoyés au modèle (tool calling natif)');
  ok(!lastReq.tools.some((t: any) => JSON.stringify(t.function.parameters).includes('"origin"')), 'paramètre interne "origin" retiré des schémas');

  console.log('\n[Vitesse — mode rapide, outils compacts, préchargement]');
  const toolChars = JSON.stringify(lastReq.tools).length;
  ok(toolChars < 5000, `outils compacts envoyés au modèle : ${toolChars} caractères (≈ ${Math.round(toolChars / 3.5)} tokens, contre ~4 100 tokens avant)`);
  ok(lastReq.messages[0].content.length < 1200, `prompt système court : ${lastReq.messages[0].content.length} caractères`);
  fake.state.script = [{ content: 'TCP est fiable, UDP est rapide.' }];
  r = await runAgent({ mode: 'fast' as any });
  const fastReq = fake.state.requests.at(-1);
  ok(!fastReq.tools && fastReq.messages[0].content.length < 400, `mode ⚡ Rapide : aucun outil, prompt de ${fastReq.messages[0].content.length} caractères`);
  fake.state.loaded = ['qwen3:8b'];
  await agent.warmup('qwen2.5-coder:7b');
  ok(!fake.state.loaded.includes('qwen3:8b'), 'préchargement : décharge l’ancien modèle avant de charger le nouveau');

  console.log('\n[Sécurité — lecture seule & dossiers autorisés]');
  fake.state.script = [{ tool_calls: [{ name: 'read_file', arguments: { path: path.join(OUTSIDE, 'secret.txt') } }] }, { content: 'ok' }];
  r = await runAgent({});
  ok(r.tools[0].status === 'blocked', 'lecture hors dossier autorisé bloquée');
  fake.state.script = [{ tool_calls: [{ name: 'write_file', arguments: { path: path.join(ALLOWED, 'x.txt'), content: 'x' } }] }, { content: 'ok' }];
  r = await runAgent({});
  ok(r.tools[0].status === 'blocked' && !fs.existsSync(path.join(ALLOWED, 'x.txt')), 'écriture bloquée en mode lecture seule');
  fake.state.script = [{ tool_calls: [{ name: 'read_file', arguments: { path: 'https://example.com', isUrl: true } }] }, { content: 'ok' }];
  r = await runAgent({});
  ok(r.tools[0].status === 'blocked', 'lecture d’URL bloquée (aucune sortie réseau)');
  ok(!evaluate('start_process', { command: 'echo hi; rm -rf /' }, { ...loadSettings(), accessMode: 'modify' }).risk.match(/safe/), 'commande chaînée jamais auto-approuvée');
  ok(matchesAutoApprove('ollama ps', ['ollama ps']) && !matchesAutoApprove('ollama psx', ['ollama ps']), 'auto-approbation par préfixe exact');
  {
    const s = { ...loadSettings(), accessMode: 'modify' as const, autoApproveCommands: ['git status', 'git diff', 'git log', 'ls', 'dir', 'file'] };
    const asks = (command: string) => evaluate('start_process', { command }, s).needsConfirm;
    const inside = path.join(ALLOWED, 'main.c');
    ok([`ls "${ALLOWED}"`, `file ${inside}`, `git diff ${inside}`, 'git status', 'git log -5 --oneline origin/main'].every((c) => !asks(c)), 'arguments dans les dossiers autorisés : sans confirmation');
    const secret = path.join(OUTSIDE, 'secret.txt');
    ok([
      `git diff --no-index /dev/null ${secret}`, `git log -1 --output=${secret}`, 'git log -1 --outp=x', `ls ${OUTSIDE}`, `ls "${OUTSIDE}"`,
      'ls ..', `ls ${ALLOWED}/../outside`, 'ls ~', 'ls', 'ls -R', 'ls .*', 'ls $HOME', 'ls {/etc,}', 'ls /e""tc', `file -f${secret}`,
      `file --files-from=${secret}`, 'file -C -m x', 'dir (iwr http://example.com)', 'git diff --ext-diff',
    ].every(asks), 'arguments hors des dossiers autorisés ou ambigus : confirmation');
    ok(!evaluate('start_process', { command: `ls ${OUTSIDE}` }, { ...s, accessMode: 'readonly' }).allowed, 'lecture seule : une commande qui sort des dossiers autorisés est bloquée');
  }
  ok(evaluate('start_process', { command: 'Start-Process powershell -Verb RunAs' }, { ...loadSettings(), accessMode: 'modify' }).risk === 'admin', 'commande admin détectée');
  ok(evaluate('start_process', { command: 'Remove-Item -Recurse C:\\x' }, { ...loadSettings(), accessMode: 'modify' }).risk === 'irreversible', 'suppression shell = irréversible');

  console.log('\n[Mode modification — création, modification, suppression, commandes]');
  saveSettings({ accessMode: 'modify', confirmWrites: true });
  const rapport = path.join(ALLOWED, 'docs', 'rapport.md');
  fake.state.script = [
    { tool_calls: [{ name: 'create_directory', arguments: { path: path.join(ALLOWED, 'docs') } }] },
    { tool_calls: [{ name: 'write_file', arguments: { path: rapport, content: '# Rapport\nligne 1\n' } }] },
    { tool_calls: [{ name: 'edit_block', arguments: { file_path: rapport, old_string: 'ligne 1', new_string: 'ligne modifiée' } }] },
    { tool_calls: [{ name: 'start_process', arguments: { command: 'echo bonjour-kronai', timeout_ms: 5000 } }] },
    { tool_calls: [{ name: 'start_process', arguments: { command: 'touch ' + path.join(ALLOWED, 'cmd.txt'), timeout_ms: 5000 } }] },
    { tool_calls: [{ name: 'delete_path', arguments: { path: path.join(ALLOWED, 'main.c') } }] },
    { content: `Rapport créé : ${rapport}` },
  ];
  r = await runAgent({}, [true, true, true, false, true]);
  const byName = (n: string) => r.tools.filter((t: any) => t.name === n);
  ok(fs.existsSync(path.join(ALLOWED, 'docs')), 'création de dossier');
  ok(fs.readFileSync(rapport, 'utf8').includes('ligne modifiée'), 'création + modification de fichier (write_file, edit_block)');
  ok(r.confirms[1]?.preview?.includes('# Rapport'), 'aperçu du contenu affiché avant écriture');
  ok(byName('start_process')[0].status === 'done' && /bonjour-kronai/.test(byName('start_process')[0].result), 'commande auto-approuvée exécutée sans confirmation');
  ok(byName('start_process')[1].status === 'denied' && !fs.existsSync(path.join(ALLOWED, 'cmd.txt')), 'commande refusée par l’utilisateur → non exécutée');
  ok(byName('delete_path')[0].status === 'done' && !fs.existsSync(path.join(ALLOWED, 'main.c')) && fs.readdirSync(path.join(T, 'trash')).some((f) => f.startsWith('main.c.')), 'suppression avec confirmation → Corbeille');
  ok(r.confirms.find((c: any) => c.tool === 'delete_path')?.risk === 'destructive', 'suppression signalée comme destructive');

  console.log('\n[Journal & annulation]');
  const j = readJournal();
  ok(j.some((e) => e.tool === 'write_file' && e.outcome === 'ok') && j.some((e) => e.outcome === 'denied') && j.some((e) => e.outcome === 'blocked'), 'journal : ok / refusé / bloqué');
  const editEntry = j.find((e) => e.tool === 'edit_block' && e.outcome === 'ok')!;
  await undo(editEntry.id);
  ok(fs.readFileSync(rapport, 'utf8').includes('ligne 1'), 'annulation d’une modification (restauration de sauvegarde)');
  let threw = false; try { await undo(editEntry.id); } catch { threw = true; }
  ok(threw, 'double annulation refusée');

  console.log('\n[Modèle sans tool calling natif — deepseek-coder (protocole texte)]');
  fake.state.script = [
    { content: 'Je lis le rapport.\n<tool_call>{"name": "read_file", "arguments": {"path": ' + JSON.stringify(rapport) + '}}</tool_call>' },
    { content: 'Le rapport contient un titre.' },
  ];
  r = await runAgent({ model: 'deepseek-coder:6.7b' });
  const dsReq = fake.state.requests.at(-2);
  ok(!dsReq.tools && /<tool_call>/.test(dsReq.messages[0].content), 'pas de paramètre tools, protocole décrit dans le prompt système');
  ok(r.tools[0]?.status === 'done' && /Rapport/.test(r.tools[0].result), 'appel d’outil analysé depuis le texte et exécuté');
  ok(fake.state.requests.at(-1).messages.some((m: any) => m.role === 'user' && m.content.startsWith('<tool_result')), 'résultat renvoyé au modèle en <tool_result>');
  ok(!fake.state.loaded.includes('qwen2.5-coder:7b'), 'ancien modèle déchargé lors du changement (1 seul modèle en RAM)');

  console.log('\n[Réflexion qwen3 + interruption + erreurs]');
  fake.state.script = [{ thinking: 'Calculons 12*12…', content: '144' }];
  r = await runAgent({ model: 'qwen3:8b', mode: 'reason' });
  ok(r.events.some((e) => e.type === 'thinking') && fake.state.requests.at(-1).think === true, 'mode raisonnement : think activé et affiché');
  fake.state.script = [{ content: 'long…', delayMs: 3000 }];
  const evs: any[] = []; const runId = 'abort-me';
  const p = agent.run({ runId, text: 'x', model: 'qwen3:8b', mode: 'chat' } as any, (e) => evs.push(e), async () => false);
  setTimeout(() => agent.abort(runId), 300);
  await p;
  ok(evs.some((e) => e.type === 'done') && evs.some((e) => e.message?.aborted), 'interruption de la génération');
  r = await runAgent({ model: 'inexistant:1b' });
  ok(r.conv.messages.at(-1).error, `erreur claire pour modèle absent : « ${r.conv.messages.at(-1).error?.slice(0, 70)}… »`);

  console.log('\n[Mode Programmation : les outils sont vraiment transmis]');
  // Un modèle 7B a répondu « je n'ai pas la capacité d'utiliser le MCP Desktop Commander » alors que
  // les outils lui étaient transmis : on vérifie l'envoi, et le prompt lui interdit désormais de le dire.
  saveSettings({ accessMode: 'readonly' });
  fake.state.requests.length = 0;
  fake.state.script = [{ content: 'ok' }];
  await runAgent({ mode: 'code', text: 'programme une app' });
  const codeReq = fake.state.requests.at(-1);
  ok(Array.isArray(codeReq.tools) && codeReq.tools.length > 0, `mode Programmation : les outils MCP sont envoyés au modèle (${codeReq.tools?.length || 0})`);
  const codeSys = codeReq.messages[0].content;
  ok(/never say you cannot use them/.test(codeSys) && /never give manual steps/.test(codeSys), 'le prompt interdit au modèle de prétendre qu’il n’a pas accès aux outils');
  // « utilise Desktop Commander » → le modèle ne voit que read_file, write_file… et répondait
  // qu'il ne connaissait pas cet outil. Le nom du serveur doit donc figurer dans le prompt.
  ok(/« Desktop Commander » MCP server/.test(codeSys) && /any spelling/.test(codeSys), 'le modèle sait que ses outils SONT « Desktop Commander »');
  ok(!JSON.stringify(codeReq.tools).includes('Desktop Commander'), 'le nom n’apparaît nulle part dans la liste des outils : c’est bien le prompt qui doit le dire');
  ok(/create the project in a new folder on the Desktop/.test(codeSys), 'sans dossier de projet, le modèle crée le projet sur le Bureau au lieu de refuser d’agir');

  {
    const [c, a, v] = ghidra.launcher('C:\\Program Files\\ghidra\\support\\analyzeHeadless.bat', ['C:\\a b', '-import', 'C:\\x & y.exe'], 'win32');
    ok(/cmd(\.exe)?$/i.test(c) && v && a[3] === '"\"C:\\Program Files\\ghidra\\support\\analyzeHeadless.bat\" \"C:\\a b\" \"-import\" \"C:\\x & y.exe\""', 'Windows : analyzeHeadless.bat lancé via cmd.exe, arguments entre guillemets (corrige spawn EINVAL)');
    ok(ghidra.launcher('/opt/ghidra/support/analyzeHeadless', ['x'], 'darwin')[0] === '/opt/ghidra/support/analyzeHeadless', 'macOS/Linux : analyzeHeadless lancé directement');
  }
  {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'kron-bat-'));
    const srcDir = path.join(root, 'Program Files (x86)', 'App');
    fs.mkdirSync(srcDir, { recursive: true });
    const bin = path.join(srcDir, 'outil (v2).exe');
    fs.writeFileSync(bin, 'MZ');
    const work = path.join(root, 'work');
    const safe = ghidra.batchSafeBinary(bin, work, 'win32');
    ok(safe === path.join(work, 'bin', 'outil _v2_.exe') && fs.readFileSync(safe, 'utf8') === 'MZ', 'Windows : binaire sous « Program Files (x86) » copié sans parenthèses pour analyzeHeadless.bat');
    ok(ghidra.batchSafeBinary(bin, work, 'darwin') === bin, 'macOS/Linux : binaire passé tel quel à Ghidra');
    const jre = path.join(root, 'jre'), jdk = path.join(root, 'jdk');
    fs.mkdirSync(path.join(jre, 'bin'), { recursive: true });
    fs.mkdirSync(path.join(jdk, 'bin'), { recursive: true });
    fs.writeFileSync(path.join(jdk, 'bin', process.platform === 'win32' ? 'javac.exe' : 'javac'), '');
    ok(ghidra.isJdk(jdk) && !ghidra.isJdk(jre) && !ghidra.isJdk(undefined), 'Java : un JRE (sans javac) n’est pas accepté comme JDK pour Ghidra');
    ok(ghidra.batchSafeBinary(path.join(root, 'a.exe'), work, 'win32') === path.join(root, 'a.exe'), 'Windows : chemin sans caractère spécial passé tel quel');
    fs.rmSync(root, { recursive: true, force: true });
  }
  console.log('\n[Desktop Commander dans tous les modes]');
  fake.state.script = [{ content: 'ok' }];
  await runAgent({ mode: 'fast' as any, text: 'crée un dossier tata sur mon bureau' });
  ok(fake.state.requests.at(-1).tools?.length > 0, 'Rapide + demande sur les fichiers : passe seul en Agent avec les outils');
  fake.state.script = [{ content: 'ok' }];
  await runAgent({ mode: 'fast' as any, text: 'Explique-moi TCP et UDP' });
  ok(!fake.state.requests.at(-1).tools, 'Rapide + question générale : reste sans outils');
  fake.state.script = [{ content: 'ok' }];
  await runAgent({ mode: 'reason' as any, text: 'combien de fichiers dans mon bureau ?' });
  ok(fake.state.requests.at(-1).tools?.length > 0, 'Raisonnement : les outils sont envoyés');
  fake.state.script = [{ content: 'ok' }];
  await runAgent({ mode: 'reverse' as any, text: 'analyse ce binaire' });
  const revReq = fake.state.requests.at(-1);
  ok(revReq.tools?.length > 0 && /reverse engineering/.test(revReq.messages[0].content), 'Reverse Engineering (agent) : outils + consigne de reverse');
  const PROJ = path.join(OUTSIDE, 'projet');
  fs.mkdirSync(PROJ, { recursive: true });
  const before = loadSettings().allowedFolders;
  fake.state.script = [{ content: 'ok' }];
  await runAgent({ mode: 'code', text: 'lis le projet', projectFolder: PROJ });
  ok(loadSettings().allowedFolders.some((f) => path.resolve(f) === path.resolve(PROJ)), 'Code : le dossier projet choisi devient un dossier autorisé');
  saveSettings({ allowedFolders: before });
  ok(expandPath('Desktop/x.txt') === path.join(os.homedir(), 'Desktop', 'x.txt'), 'chemin relatif résolu depuis le dossier personnel (pas depuis « / » du Finder)');
  fake.state.script = [{ content: 'ok' }];
  await runAgent({ mode: 'fast', text: 'bonjour' });
  ok(!fake.state.requests.at(-1).tools, 'mode Rapide : toujours aucun outil (c’est ce qui le rend rapide)');

  console.log('\n[Modèle natif qui écrit son appel en texte]');
  // Mesuré sur qwen2.5-coder:7b : « crée le fichier X » lui fait écrire un bloc ```json avec
  // {"name": "write_file", ...} au lieu d'un appel natif. KronAi doit l'exécuter quand même.
  saveSettings({ accessMode: 'modify', confirmWrites: false });
  const cible = path.join(ALLOWED, 'natif-texte.txt');
  fake.state.script = [
    { content: 'Je vais créer le fichier.\n\n```json\n{"name": "write_file", "arguments": {"path": ' + JSON.stringify(cible) + ', "content": "bonjour", "mode": "rewrite"}}\n```' },
    { content: 'Fichier créé.' },
  ];
  const txtCall = await runAgent({ mode: 'chat', text: 'crée le fichier' }, [true]);
  ok(txtCall.tools.length === 1 && txtCall.tools[0].name === 'write_file' && txtCall.tools[0].status === 'done', 'un appel écrit en JSON par un modèle natif est bien exécuté');
  ok(fs.existsSync(cible) && fs.readFileSync(cible, 'utf8') === 'bonjour', 'le fichier est réellement créé sur le disque');

  // Et l'inverse : du JSON dans une explication ne doit pas déclencher d'outil.
  fake.state.script = [{ content: 'Voici un exemple de configuration :\n\n```json\n{"name": "mon-projet", "arguments": {"port": 8080}}\n```\n\nVoilà.' }];
  const faux = await runAgent({ mode: 'chat', text: 'montre-moi un exemple de json' });
  ok(faux.tools.length === 0, 'un bloc JSON qui ne nomme aucun outil connu n’est pas pris pour un appel');

  fake.state.script = [{ tool_calls: [{ name: 'read_file', arguments: { path: path.join(ALLOWED, 'main.c') } }] }, { content: 'lu' }];
  const natif = await runAgent({ mode: 'chat', text: 'lis main.c' }, [true]);
  ok(natif.tools.length === 1 && natif.tools[0].name === 'read_file', 'un appel natif reste prioritaire et fonctionne comme avant');
  saveSettings({ accessMode: 'readonly', confirmWrites: true });

  console.log('\n[Design — extraction et nettoyage du code]');
  const webRaw = 'Voici la maquette :\n\n```html\n<!DOCTYPE html>\n<html><body><h1>Bonjour</h1></body></html>\n```\n\nDis-moi si ça convient.';
  ok(design.extractCode(webRaw, 'web').startsWith('<!DOCTYPE html>') && design.extractCode(webRaw, 'web').endsWith('</html>'), 'phrases et bloc Markdown retirés autour du HTML');
  const frag = design.extractCode('<section class="hero"><h1>Titre</h1></section>', 'web');
  ok(/^<!DOCTYPE html>/.test(frag) && frag.includes('<section'), 'fragment renvoyé par le modèle enveloppé dans une page complète');
  const svgOut = design.extractCode('Bien sûr !\n<svg viewBox="0 0 10 10"><rect width="10" height="10"/></svg>\nVoilà.', 'svg');
  ok(svgOut.startsWith('<svg') && svgOut.endsWith('</svg>'), 'SVG isolé du texte autour');

  const dirty = '<html><head><link href="https://cdn.test/a.css" rel="stylesheet"><style>@import url(https://f.test/x.css);</style><script src="https://cdn.test/x.js"></script></head><body><img src="https://exemple.test/p.png"><iframe src="https://ailleurs.test"></iframe></body></html>';
  const clean = design.sanitize(dirty);
  ok(!/https?:/.test(clean.code), 'aucun appel réseau ne subsiste dans l’aperçu');
  ok(!/<img/i.test(clean.code) && /role="img"/.test(clean.code), 'image distante remplacée par un bloc, pas d’icône d’image cassée');
  ok(clean.removed.length >= 4, 'les éléments retirés sont signalés à l’utilisateur');
  ok(!/<iframe/i.test(clean.code) && !/<script/i.test(clean.code), 'cadres imbriqués et scripts distants retirés');

  const coupé = design.extractCode('<!DOCTYPE html><html><head><style>.a{color:red}\n.b{color:blue}', 'mobile');
  ok(/<\/style>/.test(coupé) && /<\/html>/.test(coupé), 'une réponse coupée est refermée (sinon l’aperçu est une page blanche)');
  ok(!design.aDuContenu('<!DOCTYPE html><html><head><style>.a{color:red}</style></head><body></body></html>'), 'une page sans contenu visible est repérée');
  ok(design.aDuContenu('<html><body><header><h1>Accueil</h1></header><p>Trois matchs cette semaine à Bondy.</p></body></html>'), 'une page remplie passe le contrôle');
  const motif = '.bottom-bar .x.active .x-icon { background-color: #2563eb; }\n'.repeat(400);
  ok(design.boucle(motif), 'une création qui tourne en rond est détectée');
  ok(!design.boucle('<!DOCTYPE html>' + '<p>Une phrase différente à chaque ligne numéro X.</p>\n'.replace('X', '1').repeat(1) + Array.from({ length: 300 }, (_, i) => `<li>Élément numéro ${i} de la liste, avec un libellé propre.</li>`).join('\n')), 'une longue page normale n’est pas prise pour une boucle');
  const b64 = design.sanitize('<img alt="Match" src="data:image/svg+xml;base64,' + 'A'.repeat(900) + '">');
  ok(!/base64/.test(b64.code) && /role="img"/.test(b64.code) && b64.removed.some((r) => /base64/.test(r)), 'image encodée en base64 remplacée par un bloc lisible');
  ok(design.sanitize('<img alt="ok" src="data:image/svg+xml;utf8,<svg/>">').code.includes('<img'), 'petite image en ligne conservée');
  const mkMobile = (platform: 'ios' | 'android') => design.buildPrompt({ kind: 'mobile', platform, prompt: 'accueil', styleId: 'sobre', providerId: 'ollama', model: 'm' }).system;
  const ios = mkMobile('ios');
  const andro = mkMobile('android');
  ok(/390px sur 844px/.test(ios) && /9:41/.test(ios) && /onglets/.test(ios), 'écran iPhone : taille réelle, barre d’état et barre d’onglets');
  ok(/412 x 915/.test(andro) && /Roboto/.test(andro) && !/9:41/.test(andro), 'écran Android : Material 3, taille et police propres au système');
  ok(!/1100px/.test(ios), 'les consignes « page web » ne s’appliquent pas à un écran mobile');
  ok(design.extractCode('<section>un écran</section>', 'mobile').startsWith('<!DOCTYPE html>'), 'fragment mobile enveloppé dans une page complète');
  const css = design.sanitize('<style>.h{background-image:url("https://exemple.fr/f.jpg")}</style>');
  ok(!/https?:/.test(css.code) && css.removed.some((r) => /fond distantes/.test(r)), 'images de fond distantes neutralisées (aucun appel réseau depuis l’aperçu)');
  const webSys = design.buildPrompt({ kind: 'web', prompt: 'x', styleId: 'sobre', providerId: 'ollama', model: 'm' }).system;
  ok(/1280px/.test(webSys) && /1100px/.test(webSys), 'la maquette est composée pour une largeur d’écran réelle, contenu centré');
  ok(/52px/.test(webSys) && /interligne/.test(webSys), 'échelle typographique imposée (sinon le modèle produit du texte géant)');
  const built = design.buildPrompt({ kind: 'web', prompt: 'une page de tarifs', styleId: 'contraste', providerId: 'ollama', model: 'm' });
  ok(built.system.includes('#ff3d00') && built.system.includes('UN SEUL fichier HTML'), 'la charte et les règles sont imposées au modèle');
  const dark = design.buildPrompt({ kind: 'web', prompt: 'x', styleId: 'sombre', providerId: 'ollama', model: 'm' }).system;
  ok(/fond de la page\s*:\s*#0b0e14/.test(dark) && /texte principal[^:]*:\s*#e6edf3/.test(dark), 'charte sombre : fond sombre et texte clair, chaque couleur a son rôle nommé');
  for (const s of design.STYLES) {
    const lum = (h: string) => { const n = parseInt(h.slice(1), 16); return (((n >> 16) & 255) * 0.299 + ((n >> 8) & 255) * 0.587 + (n & 255) * 0.114) / 255; };
    if (Math.abs(lum(s.colors.bg) - lum(s.colors.text)) < 0.4) { ok(false, `charte « ${s.label} » : contraste fond/texte insuffisant`); break; }
  }
  ok(design.STYLES.every((s) => { const lum = (h: string) => { const n = parseInt(h.slice(1), 16); return (((n >> 16) & 255) * 0.299 + ((n >> 8) & 255) * 0.587 + (n & 255) * 0.114) / 255; }; return Math.abs(lum(s.colors.bg) - lum(s.colors.text)) >= 0.4; }), 'toutes les chartes ont un contraste fond/texte suffisant');
  ok(design.buildPrompt({ kind: 'svg', prompt: 'logo', styleId: 'sobre', providerId: 'ollama', model: 'm' }).system.includes('<svg>'.replace('<svg>', 'viewBox')), 'consignes SVG distinctes des consignes web');
  const retouche = design.buildPrompt({ kind: 'web', prompt: 'plus aéré', styleId: 'sobre', previous: '<html>ancien</html>', providerId: 'ollama', model: 'm' });
  ok(retouche.user.includes('ancien'), 'retouche : la version actuelle est transmise au modèle');

  console.log('\n[Design — raisonnement, arrêt et compteur]');
  // qwen3 raisonne avant d'écrire : sans « think: false », tout partait dans le champ thinking
  // et la section Design restait sur « … » sans rien afficher.
  fake.state.requests.length = 0;
  fake.state.script = [{ content: '<!DOCTYPE html><html><body><h1>Accueil</h1><p>Trois matchs ce soir à Bondy.</p></body></html>' }];
  const dThink: string[] = []; const dTok: string[] = [];
  const dReq: any = { kind: 'web', prompt: 'page d’accueil', styleId: 'sobre', providerId: 'ollama', model: 'qwen3:8b' };
  const dRes = await design.generate(dReq, new AbortController().signal, { onToken: (t) => dTok.push(t), onThinking: (t) => dThink.push(t) });
  ok(fake.state.requests.at(-1).think === false, 'modèle qui raisonne : KronAi coupe le raisonnement pour le Design');
  ok(dRes.code.includes('Bondy') && dTok.join('').includes('Bondy'), 'le code arrive bien au fil de l’eau');
  fake.state.script = [{ content: '<!DOCTYPE html><html><body><h1>A</h1><p>Texte visible ici pour le test.</p></body></html>' }];
  await design.generate({ ...dReq, model: 'qwen2.5-coder:7b' }, new AbortController().signal, { onToken: () => {} });
  ok(!('think' in fake.state.requests.at(-1)), 'modèle sans raisonnement : aucun « think » envoyé (Ollama refuserait l’appel)');

  fake.state.script = [{ thinking: 'Je réfléchis à la structure…', content: '<!DOCTYPE html><html><body><h1>B</h1><p>Du contenu visible.</p></body></html>' }];
  const th: string[] = [];
  const r2 = await design.generate(dReq, new AbortController().signal, { onToken: () => {}, onThinking: (t) => th.push(t) });
  ok(th.join('').includes('structure') && !r2.code.includes('réfléchis'), 'le raisonnement est remonté à part, jamais mélangé au code');

  // « Arrêter » doit donner un résultat propre, pas « Error invoking remote method … operation was aborted ».
  const ac = new AbortController();
  fake.state.script = [{ content: 'début…', delayMs: 2000 }];
  const pending = design.generate(dReq, ac.signal, { onToken: () => {} });
  setTimeout(() => ac.abort(), 50);
  const stopped = await pending;
  ok(stopped.aborted === true && stopped.code === '', 'arrêt immédiat : résultat « arrêté », aucune erreur technique');

  ok(cleanError({ message: "Error invoking remote method 'design:generate': Error: The operation was aborted" }) === 'Opération arrêtée.', 'le message technique d’Electron devient « Opération arrêtée. »');
  ok(cleanError({ message: "Error invoking remote method 'design:generate': Error: Modèle introuvable" }) === 'Modèle introuvable', 'le préfixe d’Electron est retiré des vraies erreurs');
  ok(cleanError(new Error('AbortError: The user aborted a request')) === 'Opération arrêtée.', 'une annulation reste une annulation, pas une panne');

  console.log('\n[Connecteurs IA]');
  ok(providers.list().length === 1 && providers.list()[0].local, 'aucun service en ligne tant que l’utilisateur n’en ajoute pas');
  let refus = '';
  try { providers.save({ id: 'x', label: 'X', kind: 'openai', baseUrl: 'http://pas-sur.test/v1', key: 'k' }); } catch (e: any) { refus = e.message; }
  ok(/HTTPS/.test(refus), 'adresse non HTTPS refusée');
  providers.save({ id: 'openai', label: 'OpenAI', kind: 'openai', baseUrl: 'https://api.openai.com/v1', key: 'sk-secret-de-test' });
  const saved = providers.list().find((p) => p.id === 'openai')!;
  ok(saved.hasKey === true && !JSON.stringify(saved).includes('sk-secret-de-test'), 'la clé n’est jamais transmise à l’interface');
  const onDisk = fs.readFileSync(path.join(dataDir(), 'providers.json'), 'utf8');
  ok(onDisk.includes('"plain": true') || !onDisk.includes('sk-secret-de-test'), 'clé chiffrée sur le disque, ou signalée comme non chiffrée');
  providers.save({ id: 'openai', label: 'OpenAI', kind: 'openai', baseUrl: 'https://api.openai.com/v1' });
  ok(providers.list().find((p) => p.id === 'openai')!.hasKey, 'modifier l’adresse sans retaper la clé la conserve');
  ok(!providers.openKeyPage('https://exemple-pirate.test/keys'), 'seules les pages de clé connues peuvent être ouvertes');
  ok(providers.remove('openai').length === 1, 'suppression du connecteur et de sa clé');

  console.log('\n[Taille de la fenêtre mémorisée]');
  const wfile = path.join(dataDir(), 'window.json');
  fs.rmSync(wfile, { force: true });
  const first = winState.load();
  ok(first.width === 1440 && first.height === 900 && first.x === undefined, 'premier lancement : taille par défaut, fenêtre centrée');
  winState.save({ x: 120, y: 80, width: 1200, height: 740, maximized: false });
  const again = winState.load();
  ok(again.x === 120 && again.y === 80 && again.width === 1200 && again.height === 740, 'taille et position retrouvées au lancement suivant');
  winState.save({ x: 10, y: 10, width: 300, height: 200, maximized: false });
  const small = winState.load();
  ok(small.width === winState.MIN.width && small.height === winState.MIN.height, 'taille plus petite que le minimum ramenée au minimum');
  winState.save({ x: 9000, y: 7000, width: 1200, height: 740, maximized: false });
  const off = winState.load();
  ok(off.x === undefined && off.y === undefined && off.width === 1200, 'écran débranché : la fenêtre revient au centre, la taille est gardée');
  winState.save({ x: 0, y: 0, width: 5000, height: 4000, maximized: true });
  const huge = winState.load();
  ok(huge.width === 1920 && huge.height === 1080 && huge.maximized === true, 'taille plus grande que l’écran ramenée à l’écran, état agrandi gardé');
  fs.writeFileSync(wfile, 'ceci n’est pas du JSON');
  ok(winState.load().width === 1440, 'fichier abîmé : retour à la taille par défaut, sans plantage');
  fs.rmSync(wfile, { force: true });

  console.log('\n[Mises à jour + installation de Ghidra]');
  ok(update.isNewer('1.3.10', '1.3.9') && update.isNewer('v2.0.0', '1.9.9') && !update.isNewer('1.3.4', '1.3.4') && !update.isNewer('1.3.3', '1.3.4'), 'comparaison de versions (numérique, pas alphabétique)');

  // Petit zip « stocké » construit à la main : un faux Ghidra avec un analyzeHeadless exécutable.
  const mkZip = (files: { name: string; data: string; mode: number }[]) => {
    const parts: Buffer[] = []; const central: Buffer[] = []; let off = 0;
    for (const f of files) {
      const name = Buffer.from(f.name), data = Buffer.from(f.data), crc = zlib.crc32(data);
      const lh = Buffer.alloc(30); lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt32LE(crc, 14); lh.writeUInt32LE(data.length, 18); lh.writeUInt32LE(data.length, 22); lh.writeUInt16LE(name.length, 26);
      parts.push(lh, name, data);
      const ch = Buffer.alloc(46); ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(0x031e, 4); ch.writeUInt16LE(20, 6); ch.writeUInt32LE(crc, 16); ch.writeUInt32LE(data.length, 20); ch.writeUInt32LE(data.length, 24); ch.writeUInt16LE(name.length, 28); ch.writeUInt32LE(((0o100000 | f.mode) << 16) >>> 0, 38); ch.writeUInt32LE(off, 42);
      central.push(ch, name); off += 30 + name.length + data.length;
    }
    const cd = Buffer.concat(central); const end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(off, 16);
    return Buffer.concat([...parts, cd, end]);
  };
  const zipBuf = mkZip([
    { name: 'ghidra_77.7_PUBLIC/support/analyzeHeadless' + (process.platform === 'win32' ? '.bat' : ''), data: '#!/bin/sh\necho ok\n', mode: 0o644 },
    { name: 'ghidra_77.7_PUBLIC/docs/GettingStarted.md', data: '* Java 25 64-bit Runtime\n', mode: 0o644 },
  ]);
  const goodSha = crypto.createHash('sha256').update(zipBuf).digest('hex');
  let apiHits = 0;
  const web = http.createServer((req, res) => {
    const base = `http://127.0.0.1:${(web.address() as any).port}`;
    if (req.url === '/api/ghidra') { res.setHeader('content-type', 'application/json'); return res.end(JSON.stringify({ assets: [{ name: 'ghidra_77.7_PUBLIC_20260101.zip', browser_download_url: base + '/dl/good.zip', size: zipBuf.length, digest: 'sha256:' + goodSha }, { name: 'notes.txt', browser_download_url: base + '/x', size: 1 }] })); }
    if (req.url === '/dl/good.zip') return res.end(zipBuf);
    if (req.url === '/dl/bad.zip') return res.end(Buffer.concat([zipBuf, Buffer.from('altéré')]));
    if (req.url === '/api/release') { apiHits++; res.setHeader('content-type', 'application/json'); return res.end(JSON.stringify({ tag_name: 'v9.9.9', html_url: 'https://github.com/Andyg971/KronAi/releases/tag/v9.9.9', draft: false, prerelease: false, assets: [{ name: 'KronAi-9.9.9-arm64.dmg', browser_download_url: base + '/a.dmg' }, { name: 'KronAi-Setup-9.9.9.exe', browser_download_url: base + '/a.exe' }] })); }
    if (req.url === '/api/none') { res.statusCode = 404; return res.end('{}'); }
    res.statusCode = 404; res.end();
  });
  await new Promise<void>((r) => web.listen(0, '127.0.0.1', () => r()));
  const wb = `http://127.0.0.1:${(web.address() as any).port}`;
  ghSetup._allowLocalForTests(true);

  ok(update.isRepoUrl('https://github.com/Andyg971/Kron/releases/download/v2/Installer-Kron.exe') && update.isRepoUrl('https://github.com/Andyg971/KronAi/releases/latest') && !update.isRepoUrl('https://github.com/autre/Kron/releases'), 'liens de mise à jour : dépôt Kron et ancien nom KronAi acceptés, autres refusés');
  const up = await update.check(wb + '/api/release', '1.3.4');
  ok(up.available && up.latest === '9.9.9' && /releases/.test(up.url || ''), 'une Release plus récente est signalée');
  ok(process.platform === 'win32' ? /\.exe$/.test(up.download || '') : process.platform === 'darwin' ? /\.dmg$/.test(up.download || '') : true, 'le bon fichier d’installation est proposé pour ce système');
  ok(!(await update.check(wb + '/api/release', '9.9.9')).available, 'aucune alerte quand l’application est à jour');
  const none = await update.check(wb + '/api/none', '1.3.4');
  ok(!none.available && !none.error, 'aucune Release publiée : silence (pas d’erreur affichée)');
  ok(!(await update.check('http://127.0.0.1:1/api', '1.3.4')).available, 'hors ligne : aucune alerte, aucun plantage');

  // Téléchargement vérifié
  const upFile = path.join(T, 'maj', 'Kron.dmg');
  let lastPct = 0;
  await updater.fetchVerified(wb + '/dl/good.zip', goodSha, upFile, (p) => { lastPct = p; });
  ok(fs.readFileSync(upFile).equals(zipBuf) && lastPct === 100, 'mise à jour téléchargée, empreinte vérifiée, progression jusqu’à 100 %');
  await updater.fetchVerified('http://127.0.0.1:1/absent', goodSha, upFile, () => {});
  ok(true, 'fichier déjà téléchargé : pas de second téléchargement');
  fs.rmSync(upFile);
  const badUp = await updater.fetchVerified(wb + '/dl/bad.zip', goodSha, upFile, () => {}).then(() => '', (e) => String(e.message));
  ok(/empreinte/.test(badUp) && fs.readdirSync(path.dirname(upFile)).length === 0, 'mise à jour altérée : refusée et supprimée');
  ok(updater.bundleOf('/Applications/Kron.app/Contents/MacOS/Kron') === '/Applications/Kron.app' && updater.bundleOf('/usr/bin/node') === null, 'emplacement de Kron.app retrouvé');
  ok(!!updater.blocker(), 'lancé depuis les sources : pas d’installation automatique');

  if (process.platform !== 'win32') {
    // Remplacement réel sur de faux dossiers, avec un vrai processus à attendre.
    const root = path.join(T, 'Mes Applications'), bundle = path.join(root, 'Kron.app'), fresh = path.join(root, '.new.app'), old = path.join(root, '.old.app');
    const put = (d: string, v: string) => { fs.mkdirSync(d, { recursive: true }); fs.writeFileSync(path.join(d, 'v'), v); };
    const swap = (pid: number) => spawnSync('/bin/sh', ['-c', updater.SWAP_SCRIPT, 'maj', String(pid), bundle, fresh, old, '0']);
    put(bundle, '1'); put(fresh, '2'); put(old, 'reste');
    const alive = spawn('sleep', ['1'], { stdio: 'ignore' });
    const swapping = spawn('/bin/sh', ['-c', updater.SWAP_SCRIPT, 'maj', String(alive.pid), bundle, fresh, old, '0']);
    const ended = new Promise((r) => swapping.on('close', r));
    await new Promise((r) => setTimeout(r, 400));
    ok(fs.readFileSync(path.join(bundle, 'v'), 'utf8') === '1', 'l’application n’est pas touchée tant que Kron tourne');
    await ended;
    ok(fs.readFileSync(path.join(bundle, 'v'), 'utf8') === '2' && fs.readdirSync(root).length === 1, 'Kron fermé : application remplacée, rien ne traîne');
    swap(999999); // nouvelle version absente
    ok(fs.readFileSync(path.join(bundle, 'v'), 'utf8') === '2' && fs.readdirSync(root).length === 1, 'remplacement impossible : ancienne version remise en place');
  }
  if (process.platform === 'darwin') {
    // Vrai .dmg contenant une petite Kron.app signée ad hoc.
    const src = path.join(T, 'dmg-src'), c = path.join(src, 'Kron.app', 'Contents'), dmg = path.join(T, 'k.dmg'), staged = path.join(T, '.Kron-nouvelle.app');
    fs.mkdirSync(path.join(c, 'MacOS'), { recursive: true }); fs.mkdirSync(path.join(c, 'Resources', 'app'), { recursive: true });
    fs.writeFileSync(path.join(c, 'Info.plist'), '<?xml version="1.0"?><plist version="1.0"><dict><key>CFBundleExecutable</key><string>Kron</string><key>CFBundleIdentifier</key><string>test.kron</string></dict></plist>');
    fs.copyFileSync('/bin/echo', path.join(c, 'MacOS', 'Kron'));
    fs.writeFileSync(path.join(c, 'Resources', 'app', 'package.json'), '{"version":"9.9.9"}');
    execFileSync('codesign', ['--force', '--deep', '--sign', '-', path.join(src, 'Kron.app')]);
    execFileSync('hdiutil', ['create', '-srcfolder', src, '-volname', 'Kron', '-format', 'UDZO', dmg]);
    await updater.stageFromDmg(dmg, staged, '9.9.9');
    ok(fs.existsSync(path.join(staged, 'Contents', 'MacOS', 'Kron')), 'Kron.app extraite du .dmg, signature et version contrôlées');
    const wrong = await updater.stageFromDmg(dmg, staged, '9.9.8').then(() => '', (e) => String(e.message));
    ok(/Version inattendue/.test(wrong) && !fs.existsSync(staged), 'mauvaise version dans le .dmg : refusée et supprimée');
  }

  const asset = await ghSetup.latestGhidra(wb + '/api/ghidra');
  ok(asset.name.endsWith('_20260101.zip') && asset.sha256 === goodSha, 'archive Ghidra officielle et empreinte SHA-256 lues dans la Release');
  const dest = path.join(T, 'Outils-test');
  const dlEvents: any[] = [];
  const gdir = await ghSetup.downloadAndExtract(asset, dest, (e) => dlEvents.push(e));
  ok(gdir === path.join(dest, 'ghidra_77.7_PUBLIC') && fs.existsSync(ghidra.headlessPath(gdir)), 'Ghidra téléchargé, vérifié et décompressé dans le dossier d’outils');
  ok(process.platform === 'win32' || (fs.statSync(ghidra.headlessPath(gdir)).mode & 0o111) !== 0, 'analyzeHeadless rendu exécutable');
  ok(dlEvents.some((e) => e.type === 'log' && /SHA-256 vérifiée/.test(e.text)), 'empreinte vérifiée avant décompression');
  let tampered = '';
  try { await ghSetup.downloadAndExtract({ ...asset, url: wb + '/dl/bad.zip' }, path.join(T, 'Outils-bad'), () => {}); } catch (e: any) { tampered = e.message; }
  ok(/SHA-256/.test(tampered) && !fs.existsSync(path.join(T, 'Outils-bad', 'ghidra_77.7_PUBLIC')), 'archive altérée refusée et supprimée');
  let host = '';
  try { await ghSetup.downloadAndExtract({ ...asset, url: 'https://exemple.test/ghidra.zip' }, path.join(T, 'Outils-x'), () => {}); } catch (e: any) { host = e.message; }
  ok(/non autorisé/.test(host), 'téléchargement depuis un hôte inconnu refusé');
  ghSetup._allowLocalForTests(false);
  web.close();

  console.log('\n[Reverse engineering]');
  fake.state.script = [{ content: '## FUN_00401000\nInitialise un buffer.' }];
  const reEv: any[] = [];
  await re.analyze({ id: 'j1', model: 'qwen2.5-coder:7b', task: 'explain', language: 'c', code: 'undefined4 FUN_00401000(int param_1){ return 0; }' }, (e) => reEv.push(e));
  ok(reEv.at(-1).type === 'done' && /FUN_00401000/.test(reEv.at(-1).output), 'analyse de code décompilé');
  const big = Array.from({ length: 60 }, (_, i) => `void FUN_00${4010 + i}000(int param_1)\n{\n${'  local_10 = param_1 + 0x10;\n'.repeat(12)}}\n`).join('\n');
  fake.state.script = Array(10).fill({ content: 'analyse partielle' });
  reEv.length = 0;
  await re.analyze({ id: 'j2', model: 'qwen2.5-coder:7b', task: 'report', language: 'auto', code: big }, (e) => reEv.push(e));
  const total = reEv.find((e) => e.type === 'progress')?.total;
  ok(total > 2 && /Synthèse globale/.test(reEv.at(-1).output), `gros fichier découpé en ${total - 1} parties + synthèse`);

  console.log('\n[Ghidra]');
  // Fausse installation : un dossier avec support/analyzeHeadless et une version.
  const GH = path.join(T, 'ghidra_99.9_PUBLIC');
  fs.mkdirSync(path.join(GH, 'support'), { recursive: true });
  fs.mkdirSync(path.join(GH, 'Ghidra'), { recursive: true });
  fs.writeFileSync(path.join(GH, 'Ghidra', 'application.properties'), 'application.name=Ghidra\napplication.version=99.9\n');
  const headless = path.join(GH, 'support', process.platform === 'win32' ? 'analyzeHeadless.bat' : 'analyzeHeadless');
  // Faux analyzeHeadless : écrit le fichier d'export attendu ($9 = chemin de sortie passé au script).
  const EXPORT = ['##KRONAI 1', '##PROGRAM', 'name\tdemo.exe', 'format\tPortable Executable (PE)', 'language\tx86:LE:64:default', 'md5\tabc123',
    '##FUNCTIONS 3', '00401200\t1200\t-\tmain', '00401000\t420\t-\tFUN_00401000', '00402000\t8\tthunk\tprintf',
    '##STRINGS 2', '00404000\tClé invalide', '00404300\tligne1\\nligne2',
    '##DECOMPILE 2',
    '//== main @ 00401200 (1200 octets)', 'int main(void)', '{', '  return 0;', '}', '',
    '//== FUN_00401000 @ 00401000 (420 octets)', 'void FUN_00401000(int param_1)', '{', '  *(int *)(param_1 + 0x10) = 1;', '}', '',
    '##END'].join('\n');
  fs.writeFileSync(path.join(T, 'export-modele.txt'), EXPORT);
  if (process.platform === 'win32') {
    fs.writeFileSync(headless, `@echo off\r\necho INFO  Packed database cache\r\necho INFO  KRONAI_PROGRESS 2/2 (GhidraScript)\r\ncopy /y "${path.join(T, 'export-modele.txt')}" %9 >nul\r\n`);
  } else {
    fs.writeFileSync(headless, `#!/bin/sh\necho "INFO  Packed database cache"\necho "INFO  KRONAI_PROGRESS 2/2 (GhidraScript)"\ncp "${path.join(T, 'export-modele.txt')}" "$9"\n`, { mode: 0o755 });
  }
  saveSettings({ ghidraPath: GH });
  ghidra.invalidate();
  const gst = await ghidra.detect(true);
  ok(gst.found && gst.version === '99.9' && gst.dir === GH, `détection de Ghidra (version ${gst.version})`);
  ok(ghidra.statusSync()?.found === true, 'statut Ghidra mémorisé (outils exposés à l’IA)');
  ok(mcp.allTools().some((t) => t.name === 'ghidra_decompile'), 'outils ghidra_* proposés à l’IA quand Ghidra est présent');

  // Beaucoup rangent Ghidra dans un sous-dossier de projet : la recherche doit descendre.
  const DEEP = path.join(T, 'Bureau', '1 - Projets Apps', 'Pentest', 'ghidra_11.4_PUBLIC');
  fs.mkdirSync(path.join(DEEP, 'support'), { recursive: true });
  fs.writeFileSync(path.join(DEEP, 'support', process.platform === 'win32' ? 'analyzeHeadless.bat' : 'analyzeHeadless'), '');
  fs.mkdirSync(path.join(T, 'Bureau', 'node_modules', 'ghidra_99_PUBLIC', 'support'), { recursive: true });
  ok(ghidra.findInTree([path.join(T, 'Bureau')]) === DEEP, 'Ghidra trouvé dans un sous-dossier de projet (3 niveaux)');
  ok(ghidra.findInTree([path.join(T, 'vide-inexistant')]) === null, 'aucune fausse détection dans un dossier absent');

  // La version de Java exigée est lue dans la documentation de Ghidra (JDK 25 pour Ghidra 12, par exemple).
  fs.mkdirSync(path.join(GH, 'docs'), { recursive: true });
  fs.writeFileSync(path.join(GH, 'docs', 'GettingStarted.md'), '* Java 999 64-bit Runtime and Development Kit (JDK)\n');
  ghidra.invalidate();
  const needy = await ghidra.detect();
  ok(needy.javaRequired === 999, 'version de Java exigée lue dans la documentation de Ghidra');
  ok(needy.java === null || needy.javaOk === false, 'un Java trop ancien est signalé comme tel');
  ok(/JDK 999/.test(ghidra.javaHint(needy)), 'message précis : version de JDK à installer');
  fs.writeFileSync(path.join(GH, 'docs', 'GettingStarted.md'), '* Java 8 64-bit Runtime and Development Kit (JDK)\n');
  ghidra.invalidate();
  const easy = await ghidra.detect();
  ok(easy.javaRequired === 8 && (easy.java === null || easy.javaOk === true || easy.javaIsJre === true), 'un Java suffisant est accepté (un JRE seul reste refusé)');
  fs.rmSync(path.join(GH, 'docs'), { recursive: true, force: true });
  ghidra.invalidate();

  const bin = path.join(ALLOWED, 'demo.exe');
  fs.writeFileSync(bin, Buffer.from('MZ\x90\x00binaire de test'));
  ok(evaluate('ghidra_decompile', { path: bin }, loadSettings()).needsConfirm === false, 'analyse Ghidra = lecture seule, sans confirmation');
  ok(evaluate('ghidra_decompile', { path: path.join(OUTSIDE, 'x.exe') }, loadSettings()).allowed === false, 'binaire hors dossiers autorisés refusé');

  {
    console.log('\n[Contexte : ce qui est envoyé au modèle tient dans le budget]');
    const length = (list: any[]) => list.reduce((n, m) => n + m.content.length + (m.tool_calls ? JSON.stringify(m.tool_calls).length : 0), 0);
    const sys = { role: 'system' as const, content: 'consigne' };
    const old = [1, 2, 3].flatMap((i) => [{ role: 'user' as const, content: `question ${i} ` + 'a'.repeat(3000) }, { role: 'assistant' as const, content: 'b'.repeat(3000) }]);
    const last = { role: 'user' as const, content: 'dernière question' };
    const same = agent.fitContext([sys, last], 8000);
    ok(!same.dropped && !same.clipped && same.messages[1].content === last.content, 'conversation courte : envoyée telle quelle');
    const cut = agent.fitContext([sys, ...old, last], 8000);
    ok(cut.dropped === 2 && length(cut.messages) <= 8000 && cut.messages[1].content.startsWith('question 3') && cut.messages.at(-1)!.content === last.content, 'les plus anciens échanges sont retirés en entier');
    ok(/removed to fit/.test(cut.messages[0].content) && sys.content === 'consigne', 'le modèle est prévenu, l’historique d’origine est intact');
    const call = { role: 'assistant' as const, content: '', tool_calls: [{ function: { name: 'write_file', arguments: { path: '/p', content: 'c'.repeat(20000) } } }] };
    const big = agent.fitContext([sys, { role: 'user', content: 'DEBUT ' + 'd'.repeat(20000) + ' FIN' }, call, { role: 'tool', content: 'e'.repeat(12000) }], 8000);
    ok(big.clipped && length(big.messages) <= 8000 && /^DEBUT/.test(big.messages[1].content) && / FIN$/.test(big.messages[1].content), 'tour en cours trop gros : raccourci, début et fin gardés');
    ok(big.messages[2].tool_calls![0].function.arguments.path === '/p' && call.tool_calls[0].function.arguments.content.length === 20000, 'les arguments d’outil sont raccourcis sur une copie');
    {
      const before = loadSettings();
      saveSettings({ numCtx: 2048 });
      const long = { id: 'c_resume', title: 't', mode: 'fast' as const, model: 'qwen2.5:3b', createdAt: 0, updatedAt: 0, messages: [1, 2, 3].flatMap((i) => [
        { id: `u${i}`, role: 'user' as const, content: `question ${i} ` + 'a'.repeat(1500), createdAt: 0 },
        { id: `a${i}`, role: 'assistant' as const, content: 'b'.repeat(1500), createdAt: 0 },
      ]) };
      saveConversation(long);
      fake.state.script = [{ content: 'RESUME-DES-ECHANGES' }, { content: 'réponse' }];
      const from = fake.state.requests.length;
      const res = await runAgent({ conversationId: 'c_resume', text: 'suite', mode: 'fast', model: 'qwen2.5:3b' });
      const sent = fake.state.requests.slice(from);
      ok(sent.length === 2 && /RESUME-DES-ECHANGES/.test(sent[1].messages[1].content), 'les échanges retirés sont résumés et envoyés au modèle');
      const answer = res.conv.messages.at(-1);
      ok(/résumé/.test(answer.contextNote) && answer.contextPct > 0 && answer.contextPct <= 100 && res.conv.summary.turns > 0, 'la réponse signale le résumé et le remplissage du contexte');
      fake.state.script = [{ content: 'réponse 2' }];
      const again = fake.state.requests.length;
      await runAgent({ conversationId: 'c_resume', text: 'et ?', mode: 'fast', model: 'qwen2.5:3b' });
      ok(fake.state.requests.length - again <= 2, 'au plus un résumé puis la réponse au tour suivant');
      saveSettings({ numCtx: before.numCtx });
    }
    ok(agent.contextBudget(8192, [{ description: 'x'.repeat(3000) }]) < agent.contextBudget(8192) - 3000, 'la description des outils compte dans le budget');
  }

  const parsed = ghidra.parseOutput(bin, EXPORT, 1000);
  ok(parsed.functions.length === 3 && parsed.decompiled.length === 2 && parsed.strings.length === 2, 'lecture de l’export Ghidra (fonctions, chaînes, pseudo-code)');
  ok(parsed.strings[1].text === 'ligne1\nligne2', 'retours à la ligne des chaînes rétablis');
  ok(/int main\(void\)/.test(ghidra.codeOf(parsed, { name: 'main' })), 'pseudo-code d’une fonction précise');
  ok(/non incluses/.test(ghidra.codeOf(parsed, { maxChars: 60 })), 'pseudo-code tronqué proprement pour le contexte du modèle');

  if ((await ghidra.detect()).javaIsJre) {
    // Machine avec seulement un JRE : l'analyse est refusée d'emblée, c'est le comportement voulu.
    let jre = '';
    try { await ghidra.analyze({ id: 'g0', binary: bin }); } catch (e: any) { jre = e.message; }
    ok(/JRE, Ghidra demande un JDK/.test(jre), 'seul un JRE installé : analyse refusée tout de suite avec un message clair');
  } else {
    const gEv: any[] = [];
    const an = await ghidra.analyze({ id: 'g1', binary: bin }, (e) => gEv.push(e));
    ok(an.functions.length === 3 && an.program.format === 'Portable Executable (PE)', 'analyse complète d’un binaire via analyzeHeadless');
    ok(gEv.some((e) => e.type === 'progress' && /2\/2/.test(e.step)), 'progression de la décompilation remontée à l’interface');
    ok(!!ghidra.cached(bin), 'résultat mis en cache (pas de seconde analyse)');
  }
  let refused = '';
  try { await ghidra.analyze({ id: 'g2', binary: path.join(OUTSIDE, 'x.exe') }); } catch (e: any) { refused = e.message; }
  ok(/introuvable|autoris/i.test(refused), 'binaire hors dossiers autorisés refusé par l’analyse');

  console.log('\n[Skills : /caveman et skills personnalisés]');
  const list = skills.listSkills();
  ok(list.some((x) => x.id === 'caveman' && x.builtin && x.args?.includes('ultra')), '/caveman est un skill intégré à trois niveaux');
  ok(/caveman lite/.test(skills.skillPrompt([{ id: 'caveman', arg: 'lite' }])) && /caveman ultra/.test(skills.skillPrompt([{ id: 'caveman', arg: 'ultra' }])), 'le prompt change selon le niveau');
  ok(/caveman full/.test(skills.skillPrompt([{ id: 'caveman' }])), 'niveau par défaut : full');
  const cv = skills.skillPrompt([{ id: 'caveman', arg: 'full' }]);
  ok(/EXACT/.test(cv) && /never compress/i.test(cv), 'code et commandes restent exacts, avertissements jamais compressés');
  // Mesuré sur qwen2.5-coder:7b : sans ces deux règles, le modèle répondait parfois en anglais et raccourcissait au point de changer le sens.
  ok(['lite', 'full', 'ultra'].every((l) => { const t = skills.skillPrompt([{ id: 'caveman', arg: l }]); return /user's language/.test(t) && /Never drop a negation, a number/.test(t) && /question you ask the user/.test(t); }), 'à tous les niveaux : langue de l’utilisateur, négations et nombres conservés, questions non compressées');
  ok(skills.skillPrompt([]) === '' && skills.skillPrompt([{ id: 'inconnu' }]) === '', 'skill inconnu ou liste vide : aucun ajout au prompt');
  ok(JSON.stringify(skills.sanitizeActive([{ id: 'caveman', arg: 'off' }, { id: 'caveman', arg: 'x' }, { id: 'zzz' }])) === '[{"id":"caveman","arg":"full"}]', 'liste de skills nettoyée (inconnus, doublons, niveau invalide)');
  ok(skills.saveCustomSkill('revue-code', 'Relit le code', 'Relis le code et liste les bugs.').ok, 'création d’un skill personnalisé');
  ok(skills.listSkills().some((x) => x.id === 'revue-code' && !x.builtin && x.description === 'Relit le code'), 'le skill personnalisé est listé avec sa description');
  ok(/SKILL « revue-code »[\s\S]*liste les bugs/.test(skills.skillPrompt([{ id: 'revue-code' }])), 'ses instructions entrent dans le prompt');
  ok(!skills.saveCustomSkill('../evil', 'x', 'y').ok && !skills.saveCustomSkill('caveman', 'x', 'y').ok && !skills.saveCustomSkill('vide', 'x', '  ').ok && !skills.saveCustomSkill('long', 'x', 'a'.repeat(4001)).ok, 'noms dangereux, nom intégré, instructions vides ou trop longues refusés');
  ok(!skills.deleteCustomSkill('../x') && skills.deleteCustomSkill('revue-code') && !skills.listSkills().some((x) => x.id === 'revue-code'), 'suppression d’un skill, jamais en dehors du dossier des skills');
  const md = skills.parseSkillMd('---\nname: demo\ndescription: "Un test"\n---\n\nCorps ici.\n');
  ok(md.name === 'demo' && md.description === 'Un test' && md.body === 'Corps ici.', 'lecture d’un SKILL.md avec en-tête');
  ok(skills.parseSkillMd('Juste du texte').body === 'Juste du texte', 'SKILL.md sans en-tête toléré');

  const sl = skills.listSkills();
  const on = parseSlash('/caveman', sl, []);
  ok(on?.skills[0]?.arg === 'full' && on.rest === '', '« /caveman » active le niveau full');
  ok(parseSlash('/caveman', sl, on!.skills)?.skills.length === 0, '« /caveman » une seconde fois le désactive');
  ok(parseSlash('/caveman ultra', sl, [])?.skills[0]?.arg === 'ultra', '« /caveman ultra » choisit le niveau');
  ok(parseSlash('/caveman off', sl, on!.skills)?.skills.length === 0, '« /caveman off » désactive');
  const withText = parseSlash('/caveman lite explique TCP', sl, []);
  ok(withText?.skills[0]?.arg === 'lite' && withText.rest === 'explique TCP', '« /caveman lite … » active puis envoie la suite du message');
  ok(parseSlash('/caveman explique TCP', sl, [])?.rest === 'explique TCP', 'sans niveau, le reste du message est conservé');
  ok(parseSlash('/etc/hosts', sl, []) === null && parseSlash('/inconnu salut', sl, []) === null, 'un chemin ou une commande inconnue reste un message normal');
  ok(slashSuggestions('/ca', sl).some((x) => x.id === 'caveman') && slashSuggestions('/caveman', sl).length === 0 && slashSuggestions('bonjour', sl).length === 0, 'autocomplétion « / » : seulement pendant la frappe du nom');
  ok(nextLevel(sl.find((x) => x.id === 'caveman'), 'lite') === 'full' && nextLevel(sl.find((x) => x.id === 'caveman'), 'ultra') === 'lite', 'clic sur la pastille : niveau suivant, en boucle');

  fake.state.requests.length = 0;
  fake.state.script = [{ content: 'ok.' }];
  const sk1 = await runAgent({ mode: 'fast', text: 'explique TCP', skills: [{ id: 'caveman', arg: 'ultra' }] });
  const sys1 = fake.state.requests.at(-1).messages[0].content;
  ok(/caveman ultra/.test(sys1), 'le skill actif est ajouté au prompt système envoyé au modèle');
  ok(sk1.conv.skills?.[0]?.arg === 'ultra', 'les skills actifs sont enregistrés avec la conversation');
  fake.state.script = [{ content: 'ok.' }];
  await runAgent({ mode: 'fast', text: 'et UDP ?', conversationId: sk1.conv.id });
  ok(/caveman ultra/.test(fake.state.requests.at(-1).messages[0].content), 'sans nouvelle consigne, la conversation garde ses skills');
  fake.state.script = [{ content: 'ok.' }];
  const sk3 = await runAgent({ mode: 'fast', text: 'bonjour', conversationId: sk1.conv.id, skills: [] });
  ok(!/caveman/.test(fake.state.requests.at(-1).messages[0].content) && sk3.conv.skills?.length === 0, 'skills retirés : le prompt redevient normal');

  console.log('\n[Répondre à un passage sélectionné]');
  const qb = agent.quotesBlock([{ text: 'phrase un', from: 'assistant' }, { text: 'ma question', from: 'user' }]);
  ok(/\[1\].*earlier answer.*«phrase un»/.test(qb) && /\[2\].*user's earlier message.*«ma question»/.test(qb), 'le bloc de citations nomme l’origine de chaque passage');
  ok(agent.quotesBlock([]) === '' && agent.quotesBlock(undefined) === '', 'aucune citation : rien n’est ajouté');
  const many = agent.sanitizeQuotes(Array.from({ length: 8 }, (_, i) => ({ text: 'x'.repeat(i === 0 ? 5000 : 10) + i })));
  ok(many.length === 5 && many[0].text.length === 2000, 'au plus 5 passages, 2000 caractères chacun');
  ok(agent.sanitizeQuotes([{ text: '   ' }, { text: '' }]).length === 0 && agent.sanitizeQuotes('nimporte quoi').length === 0, 'passages vides ou format invalide ignorés');
  fake.state.requests.length = 0;
  fake.state.script = [{ content: 'UDP n’établit pas de connexion.' }];
  const qr = await runAgent({ mode: 'fast', text: 'Pourquoi ?', quotes: [{ text: 'UDP est rapide', messageId: 'm_abc', from: 'assistant' }] });
  const um = qr.conv.messages.find((m: any) => m.role === 'user');
  ok(um.quotes?.length === 1 && um.quotes[0].messageId === 'm_abc' && um.content === 'Pourquoi ?', 'le message enregistre le passage cité sans modifier le texte tapé');
  const sent = fake.state.requests.at(-1).messages.find((m: any) => m.role === 'user').content;
  ok(/<quoted_passages>[\s\S]*«UDP est rapide»[\s\S]*<\/quoted_passages>\s*Pourquoi \?/.test(sent), 'le modèle reçoit le passage cité puis la question');
  fake.state.script = [{ content: 'ok.' }];
  await runAgent({ mode: 'fast', text: 'Et sinon ?', conversationId: qr.conv.id });
  const histo = fake.state.requests.at(-1).messages.filter((m: any) => m.role === 'user');
  ok(/«UDP est rapide»/.test(histo[0].content) && !/quoted_passages/.test(histo[1].content), 'la citation reste dans l’historique, mais pas dans les messages suivants');

  console.log('\n[rtk : sorties de commandes condensées]');
  const D = ['git status', 'git log', 'pytest', 'cargo test'];
  ok(rtk.rewriteCommand('git status', D) === 'rtk git status', '« git status » → « rtk git status »');
  ok(rtk.rewriteCommand('git log --oneline -5', D) === 'rtk git log --oneline -5' && rtk.rewriteCommand('pytest -q tests/', D) === 'rtk pytest -q tests/', 'les options sont conservées');
  ok(rtk.rewriteCommand('git commit -m x', D) === null && rtk.rewriteCommand('ls', D) === null && rtk.rewriteCommand('git statusfoo', D) === null, 'hors liste : jamais réécrit');
  ok(['git status && rm -rf x', 'git status | head', 'git status > f', 'git status; ls', 'git log $(whoami)', 'git status `id`', 'git status\nls'].every((c) => rtk.rewriteCommand(c, D) === null), 'commande composée, redirigée ou substituée : jamais réécrite');
  ok(rtk.rewriteCommand('rtk git status', D) === null, 'déjà préfixée : inchangée');
  ok(rtk.rewriteCommand('git status', D, '/opt/homebrew/bin/rtk', false) === "'/opt/homebrew/bin/rtk' git status", 'chemin absolu de rtk entre guillemets (PATH de l’app ≠ PATH du terminal)');
  ok(rtk.rewriteCommand('git status', D, "/a b/it's/rtk", false) === "'/a b/it'\\''s/rtk' git status", 'guillemet dans le chemin échappé (zsh/bash)');
  ok(rtk.rewriteCommand('git status', D, 'C:\\Users\\x y\\rtk.exe', true) === "& 'C:\\Users\\x y\\rtk.exe' git status", 'syntaxe PowerShell sous Windows');

  if (process.platform !== 'win32') {
    const goodBin = path.join(T, 'fake-rtk-ok'); const badBin = path.join(T, 'fake-rtk-homonyme');
    fs.mkdirSync(goodBin, { recursive: true }); fs.mkdirSync(badBin, { recursive: true });
    fs.writeFileSync(path.join(goodBin, 'rtk'), '#!/bin/sh\ncase "$1" in\n  --version) echo "rtk 0.28.2";;\n  gain) echo "Total saved: 1234 tokens";;\n  *) echo "RTK-FILTERED: $*";;\nesac\n', { mode: 0o755 });
    fs.writeFileSync(path.join(badBin, 'rtk'), '#!/bin/sh\ncase "$1" in\n  --version) echo "rtk 0.1.0";;\n  *) echo "unknown subcommand" >&2; exit 2;;\nesac\n', { mode: 0o755 });
    const PATH0 = process.env.PATH;
    process.env.PATH = badBin + path.delimiter + PATH0; rtk.invalidate();
    const bad = await rtk.status(true);
    ok(bad.found && !bad.verified && /Rust Type Kit/.test(bad.note || ''), 'l’homonyme « Rust Type Kit » (sans « rtk gain ») est reconnu et refusé');
    ok(!(await rtk.gain()).ok, '« rtk gain » refusé tant que rtk n’est pas vérifié');
    process.env.PATH = goodBin + path.delimiter + PATH0; rtk.invalidate();
    const good = await rtk.status(true);
    ok(good.found && good.verified && good.version === 'rtk 0.28.2' && good.path === path.join(goodBin, 'rtk'), 'rtk détecté et vérifié (version lue)');
    ok(/saved/.test((await rtk.gain()).output), '« rtk gain » : économies affichées');

    saveSettings({ accessMode: 'readonly', autoApproveCommands: ['git status', 'echo'], useRtk: true, rtkCommands: ['git status'] });
    fake.state.requests.length = 0;
    fake.state.script = [{ tool_calls: [{ name: 'start_process', arguments: { command: 'git status', timeout_ms: 5000 } }] }, { content: 'fait.' }];
    const rr = await runAgent({ mode: 'chat', text: 'état du dépôt' });
    const call = rr.tools[0];
    ok(call.status === 'done' && /RTK-FILTERED: git status/.test(call.result || '') && call.via === 'rtk', 'la commande de l’agent passe par rtk et la carte d’outil l’indique');
    ok(rr.tools[0].args.command === 'git status', 'la carte et la sécurité gardent la commande d’origine');
    const last = readJournal().filter((e) => e.tool === 'start_process')[0]!;
    ok(last.args.command === 'git status' && /\[via rtk\]/.test(last.detail || ''), 'le journal garde la commande d’origine et note « via rtk »');
    ok(/condensed by rtk/.test(fake.state.requests.at(-1).messages[0].content), 'le modèle est prévenu que certaines sorties sont condensées');
    const manual = await agent.manualCall('start_process', { command: 'git status', timeout_ms: 5000 }, async () => true);
    ok(!/RTK-FILTERED/.test(manual.output), 'la page « Outils MCP » exécute toujours la commande brute');
    saveSettings({ useRtk: false });
    fake.state.script = [{ tool_calls: [{ name: 'start_process', arguments: { command: 'git status', timeout_ms: 5000 } }] }, { content: 'fait.' }];
    const off = await runAgent({ mode: 'chat', text: 'état du dépôt' });
    ok(!/RTK-FILTERED/.test(off.tools[0].result || '') && !off.tools[0].via, 'réglage désactivé : aucune réécriture');
    ok(!/rtk/.test(fake.state.requests.at(-1).messages[0].content), 'réglage désactivé : le prompt ne mentionne pas rtk');
    saveSettings({ useRtk: true });
    process.env.PATH = PATH0; rtk.invalidate();
  }

  await mcp.stopAll();
  srv.close();
  console.log(`\n${pass} réussis, ${fail} échoués`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
