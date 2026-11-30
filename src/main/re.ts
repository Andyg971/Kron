// Module Reverse Engineering : analyse de code décompilé (Ghidra, IDA…), C/C++ ou assembleur
// par un modèle local. Les gros fichiers sont découpés par fonctions puis synthétisés.
import * as ollama from './ollama';
import type { ReEvent, ReJob } from '../shared/types';

const jobs = new Map<string, AbortController>();
export function cancel(id: string) { jobs.get(id)?.abort(); }

const CHUNK = 9000; // caractères par morceau (~3k tokens), adapté à num_ctx 8192

const TASKS: Record<ReJob['task'], string> = {
  explain: 'Explain what each function does: purpose, inputs, outputs, side effects, notable calls. Give each FUN_xxxx / sub_xxxx a suggested meaningful name.',
  structures: 'Identify data structures, structs, classes, globals and local variables. Propose C struct definitions with field names, types and offsets inferred from memory accesses (e.g. *(int*)(param_1 + 0x10)). Suggest better names for variables.',
  bugs: 'Look for potential bugs and vulnerabilities: buffer overflows, unchecked lengths, integer overflows, format strings, use-after-free, null dereferences, race conditions, hardcoded secrets. For each: location, explanation, severity, and how it could be fixed.',
  reconstruct: 'Propose a readable reconstruction of the source code in clean C/C++: meaningful names, structs, comments, simplified control flow. Clearly mark guesses with // HYPOTHESIS comments.',
  report: 'Write a technical analysis report: overview of the program\'s apparent purpose, list of functions with roles, data structures, control flow, external/API calls, interesting strings or constants, potential issues, and open questions.',
  custom: '',
};

const SYSTEM = [
  'You are a reverse-engineering assistant analysing decompiled or disassembled code (Ghidra, IDA, objdump) for the user, a developer and pentester.',
  'Answer in French. Use Markdown with headings and fenced code blocks.',
  'Be precise and honest: decompiled output loses names, types and comments. Never claim to recover the original source exactly; label every inference as a hypothesis and state your confidence.',
  'Ghidra conventions: FUN_ = unnamed function, DAT_ = global data, param_N = parameters, local_XX / uVarN / iVarN = locals, undefinedN = unknown N-byte type.',
].join('\n');

/** Découpe en respectant au mieux les frontières de fonctions. */
export function splitCode(code: string): string[] {
  if (code.length <= CHUNK) return [code];
  const boundary = /\n(?=(?:[\w\s\*]+\s+\**\s*(?:FUN_|sub_|\w+)\s*\([^;{]*\)\s*\{)|(?:[A-Za-z_.$][\w.$@]*:\s*$)|(?:\/\/ Function: )|(?:;\s*-{5,}))/m;
  const parts = code.split(boundary);
  const chunks: string[] = [];
  let cur = '';
  for (const p of parts) {
    if ((cur + p).length > CHUNK && cur) { chunks.push(cur); cur = ''; }
    if (p.length > CHUNK) {
      for (let i = 0; i < p.length; i += CHUNK) chunks.push(p.slice(i, i + CHUNK));
    } else cur += (cur ? '\n' : '') + p;
  }
  if (cur) chunks.push(cur);
  return chunks;
}

async function stream(model: string, prompt: string, signal: AbortSignal, onToken: (t: string) => void): Promise<string> {
  let out = '';
  for await (const ch of ollama.chat({ model, messages: [{ role: 'system', content: SYSTEM }, { role: 'user', content: prompt }], signal, think: false })) {
    if (ch.content) { out += ch.content; onToken(ch.content); }
  }
  return out;
}

export async function analyze(job: ReJob, emit: (e: ReEvent) => void) {
  const ctrl = new AbortController();
  jobs.set(job.id, ctrl);
  const instr = job.task === 'custom' ? job.customPrompt || 'Analyse ce code.' : TASKS[job.task];
  const lang = job.language === 'auto' ? 'auto-detect (C/C++ pseudo-code or assembly)' : job.language;
  try {
    const caps = await ollama.capabilities(job.model);
    if (!caps.length) throw new Error(`Modèle « ${job.model} » introuvable dans Ollama.`);
    const chunks = splitCode(job.code);
    let output = '';
    const push = (t: string) => { output += t; emit({ type: 'token', jobId: job.id, content: t }); };
    if (chunks.length === 1) {
      emit({ type: 'progress', jobId: job.id, step: 'Analyse', index: 1, total: 1 });
      await stream(job.model, `Task: ${instr}\nLanguage: ${lang}\nFile: ${job.fileName || 'pasted code'}\n\n\`\`\`\n${job.code}\n\`\`\``, ctrl.signal, push);
    } else {
      const partials: string[] = [];
      for (let i = 0; i < chunks.length; i++) {
        if (ctrl.signal.aborted) break;
        emit({ type: 'progress', jobId: job.id, step: `Partie ${i + 1}/${chunks.length}`, index: i + 1, total: chunks.length + 1 });
        emit({ type: 'section', jobId: job.id, title: `Partie ${i + 1}/${chunks.length}` });
        push(`\n\n## Partie ${i + 1}/${chunks.length}\n\n`);
        const r = await stream(job.model, `Task: ${instr}\nLanguage: ${lang}\nFile: ${job.fileName || 'pasted code'} — part ${i + 1} of ${chunks.length}. Analyse only this part; be concise.\n\n\`\`\`\n${chunks[i]}\n\`\`\``, ctrl.signal, push);
        partials.push(r);
      }
      if (!ctrl.signal.aborted) {
        emit({ type: 'progress', jobId: job.id, step: 'Synthèse', index: chunks.length + 1, total: chunks.length + 1 });
        push('\n\n## Synthèse globale\n\n');
        const notes = partials.map((p, i) => `### Part ${i + 1}\n${p.slice(0, 3500)}`).join('\n\n');
        await stream(job.model, `Here are your notes on ${chunks.length} parts of the same file (${job.fileName || 'code'}). Task: ${instr}\nWrite a single coherent synthesis in French: overall purpose, how the parts relate, key functions, structures, risks, and remaining unknowns.\n\n${notes}`, ctrl.signal, push);
      }
    }
    emit({ type: 'done', jobId: job.id, output });
  } catch (e: any) {
    emit({ type: 'error', jobId: job.id, error: ctrl.signal.aborted ? 'Analyse interrompue' : String(e?.message || e) });
  } finally {
    jobs.delete(job.id);
  }
}
