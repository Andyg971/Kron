// Mesure l'effet du skill /caveman sur un vrai modèle Ollama : tokens générés, durée, et le texte produit
// pour juger la qualité. Lancement : node scripts/bench-caveman.mjs [modèle]
import { systemPrompt } from '../../src/main/agent';
import { skillPrompt } from '../../src/main/skills';
import type { ActiveSkill, Conversation } from '../../src/shared/types';

const MODEL = process.argv[2] || 'qwen2.5-coder:7b';
const URL = process.env.OLLAMA_URL || 'http://127.0.0.1:11434';

const PROMPTS = [
  'Explique-moi la différence entre TCP et UDP.',
  'Comment lister les ports ouverts sur mon Mac ?',
  'À quoi sert un index dans une base de données ?',
  'Mon build npm échoue avec EACCES sur node_modules. Que faire ?',
  'Écris une fonction JavaScript qui met en cache le résultat d’une fonction asynchrone.',
];

const conv = { id: 'b', title: 'bench', mode: 'fast', model: MODEL, messages: [], createdAt: 0, updatedAt: 0 } as Conversation;

/** Même prompt système que le mode ⚡ Rapide de KronAi, skills compris : aucune divergence possible. */
function sys(skills: ActiveSkill[]): string {
  return systemPrompt('fast', { ...conv, skills }, true, false);
}

async function ask(system: string, prompt: string) {
  const r = await fetch(`${URL}/api/chat`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: MODEL, stream: false, think: false,
      messages: [{ role: 'system', content: system }, { role: 'user', content: prompt }],
      // seed fixe : deux exécutions comparent bien les prompts, pas le hasard de l'échantillonnage
      options: { temperature: 0.4, num_ctx: 8192, seed: 42 },
    }),
  });
  if (!r.ok) throw new Error(`Ollama a répondu ${r.status} : ${await r.text()}`);
  const d: any = await r.json();
  return { out: d.message.content as string, outTok: d.eval_count || 0, inTok: d.prompt_eval_count || 0, ms: Math.round((d.total_duration || 0) / 1e6) };
}

(async () => {
  await fetch(`${URL}/api/version`).catch(() => { throw new Error(`Ollama est injoignable sur ${URL}. Lancez Ollama, ou indiquez OLLAMA_URL.`); });
  const conds: [string, ActiveSkill[]][] = [
    ['sans skill', []], ['caveman lite', [{ id: 'caveman', arg: 'lite' }]],
    ['caveman full', [{ id: 'caveman', arg: 'full' }]], ['caveman ultra', [{ id: 'caveman', arg: 'ultra' }]],
  ];
  console.log(`Modèle : ${MODEL} · ${PROMPTS.length} questions · seed 42\n`);
  const totals: Record<string, { out: number; ms: number; inc: number }> = {};
  for (const [name, skills] of conds) {
    const system = sys(skills);
    if (skills.length && !skillPrompt(skills)) throw new Error('le skill n’a pas été ajouté au prompt');
    totals[name] = { out: 0, ms: 0, inc: 0 };
    for (const p of PROMPTS) {
      const t = await ask(system, p);
      totals[name].out += t.outTok; totals[name].ms += t.ms; totals[name].inc += t.inTok;
      console.log(`  ${name.padEnd(14)} ${String(t.outTok).padStart(4)} tokens  ${String(t.ms).padStart(6)} ms  ${JSON.stringify(t.out.slice(0, 70))}`);
    }
  }
  const base = totals['sans skill'];
  console.log('\n| Niveau | Tokens générés | Durée | Prompt système |\n|---|---|---|---|');
  for (const [name] of conds) {
    const t = totals[name];
    const pct = (v: number, b: number) => (name === 'sans skill' ? '—' : `−${Math.round(100 - (100 * v) / b)} %`);
    console.log(`| ${name} | ${t.out} (${pct(t.out, base.out)}) | ${(t.ms / 1000).toFixed(1)} s (${pct(t.ms, base.ms)}) | +${Math.round((t.inc - base.inc) / PROMPTS.length)} tokens/message |`);
  }
})().catch((e) => { console.error(String(e?.message || e)); process.exit(1); });
