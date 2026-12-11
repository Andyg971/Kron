// Comparaison de deux versions d'un binaire à partir du pseudo-code Ghidra : fonctions ajoutées,
// supprimées, modifiées. Les adresses changent d'une version à l'autre (FUN_00401a20 → FUN_00401b40) :
// on compare donc un code « normalisé », sans adresses.

export interface DecompiledFn { name: string; addr: string; code: string }

export interface FnChange {
  nameA: string; addrA: string;
  nameB: string; addrB: string;
  /** 0..1, part des lignes communes */
  similarity: number;
  added: number;
  removed: number;
}

export interface BinDiff {
  unchanged: number;
  modified: FnChange[];
  added: DecompiledFn[];
  removed: DecompiledFn[];
}

export type DiffLine = { op: ' ' | '+' | '-'; text: string };

/** Similarité minimale pour apparier deux fonctions sans nom (sinon : supprimée + ajoutée). */
const MATCH_THRESHOLD = 0.5;
/** Au-delà, le diff ligne à ligne serait trop coûteux */
const MAX_DIFF_LINES = 3000;

const AUTO_NAME = /^(thunk_)?(FUN|SUB|LAB)_[0-9a-f]+$/i;
export const isAutoName = (n: string) => AUTO_NAME.test(n);

/** Retire tout ce qui dépend des adresses : noms automatiques, constantes d'adresse, espaces. */
export function normalizeLine(line: string): string {
  return line
    .replace(/\b(thunk_FUN|FUN|SUB|DAT|LAB|PTR|switchD|caseD|s|u|uRam|iRam|bRam|cRam|_?DAT)_[0-9a-fA-F]{4,}\b/g, '$1_@')
    .replace(/_[0-9a-fA-F]{8,16}\b/g, '_@') // s_Bonjour_00405000, PTR_LAB_140003000…
    .replace(/\b0x[0-9a-fA-F]{5,}\b/g, '0x@')
    .replace(/\s+/g, ' ')
    .trim();
}

const lines = (code: string) => code.split(/\r?\n/).map(normalizeLine).filter(Boolean);
const key = (code: string) => lines(code).join('\n');

/** Part des lignes normalisées communes aux deux codes (coefficient de Dice sur les multiensembles). */
export function similarity(a: string, b: string): number {
  const la = lines(a), lb = lines(b);
  if (!la.length && !lb.length) return 1;
  const count = new Map<string, number>();
  for (const l of la) count.set(l, (count.get(l) || 0) + 1);
  let common = 0;
  for (const l of lb) { const n = count.get(l) || 0; if (n) { common++; count.set(l, n - 1); } }
  return (2 * common) / (la.length + lb.length);
}

/** Diff ligne à ligne (plus longue sous-suite commune), comparé sur les lignes normalisées. */
export function lineDiff(a: string, b: string): DiffLine[] {
  const A = a.split(/\r?\n/), B = b.split(/\r?\n/);
  if (A.length > MAX_DIFF_LINES || B.length > MAX_DIFF_LINES) {
    return [...A.map((text) => ({ op: '-' as const, text })), ...B.map((text) => ({ op: '+' as const, text }))];
  }
  const na = A.map(normalizeLine), nb = B.map(normalizeLine);
  const w = nb.length + 1;
  const L = new Uint16Array((na.length + 1) * w);
  for (let i = na.length - 1; i >= 0; i--) {
    for (let j = nb.length - 1; j >= 0; j--) {
      L[i * w + j] = na[i] === nb[j] ? L[(i + 1) * w + j + 1] + 1 : Math.max(L[(i + 1) * w + j], L[i * w + j + 1]);
    }
  }
  const out: DiffLine[] = [];
  let i = 0, j = 0;
  while (i < na.length && j < nb.length) {
    if (na[i] === nb[j]) { out.push({ op: ' ', text: B[j] }); i++; j++; }
    else if (L[(i + 1) * w + j] >= L[i * w + j + 1]) out.push({ op: '-', text: A[i++] });
    else out.push({ op: '+', text: B[j++] });
  }
  while (i < na.length) out.push({ op: '-', text: A[i++] });
  while (j < nb.length) out.push({ op: '+', text: B[j++] });
  return out;
}

function change(fa: DecompiledFn, fb: DecompiledFn): FnChange {
  const d = lineDiff(fa.code, fb.code);
  return {
    nameA: fa.name, addrA: fa.addr, nameB: fb.name, addrB: fb.addr,
    similarity: similarity(fa.code, fb.code),
    added: d.filter((x) => x.op === '+').length,
    removed: d.filter((x) => x.op === '-').length,
  };
}

export function diffFunctions(A: DecompiledFn[], B: DecompiledFn[]): BinDiff {
  const res: BinDiff = { unchanged: 0, modified: [], added: [], removed: [] };
  const leftA = new Set(A), leftB = new Set(B);
  const pair = (fa: DecompiledFn, fb: DecompiledFn) => {
    leftA.delete(fa); leftB.delete(fb);
    if (key(fa.code) === key(fb.code)) res.unchanged++;
    else res.modified.push(change(fa, fb));
  };
  // 1. Les fonctions nommées (symboles, imports) se retrouvent par leur nom.
  const byName = new Map(B.filter((f) => !isAutoName(f.name)).map((f) => [f.name, f]));
  for (const fa of A) {
    const fb = !isAutoName(fa.name) ? byName.get(fa.name) : undefined;
    if (fb && leftB.has(fb)) pair(fa, fb);
  }
  // 2. Code identique une fois les adresses retirées : fonction inchangée qui a seulement bougé.
  const byKey = new Map<string, DecompiledFn[]>();
  for (const fb of leftB) { const k = key(fb.code); byKey.set(k, [...(byKey.get(k) || []), fb]); }
  for (const fa of [...leftA]) {
    const fb = byKey.get(key(fa.code))?.find((f) => leftB.has(f));
    if (fb) pair(fa, fb);
  }
  // 3. Le reste : on apparie les plus ressemblantes, au-dessus d'un seuil.
  const cands: { fa: DecompiledFn; fb: DecompiledFn; s: number }[] = [];
  for (const fa of leftA) for (const fb of leftB) {
    const s = similarity(fa.code, fb.code);
    if (s >= MATCH_THRESHOLD) cands.push({ fa, fb, s });
  }
  cands.sort((x, y) => y.s - x.s);
  for (const c of cands) if (leftA.has(c.fa) && leftB.has(c.fb)) pair(c.fa, c.fb);
  res.removed = [...leftA];
  res.added = [...leftB];
  res.modified.sort((x, y) => x.similarity - y.similarity);
  return res;
}

/** Résumé Markdown + diffs des fonctions modifiées, à donner au modèle (dans la limite de maxChars). */
export function diffReport(d: BinDiff, A: DecompiledFn[], B: DecompiledFn[], nameA: string, nameB: string, maxChars = 60_000): string {
  const find = (list: DecompiledFn[], addr: string) => list.find((f) => f.addr === addr);
  let out = `// Comparaison de deux versions d'un binaire (pseudo-code Ghidra)\n// Ancienne version : ${nameA}\n// Nouvelle version : ${nameB}\n`
    + `// ${d.unchanged} fonctions inchangées, ${d.modified.length} modifiées, ${d.added.length} ajoutées, ${d.removed.length} supprimées\n\n`;
  if (d.removed.length) out += `// Supprimées : ${d.removed.map((f) => f.name).join(', ')}\n`;
  if (d.added.length) out += `// Ajoutées : ${d.added.map((f) => f.name).join(', ')}\n`;
  let skipped = 0;
  for (const c of d.modified) {
    const fa = find(A, c.addrA), fb = find(B, c.addrB);
    if (!fa || !fb) continue;
    const diff = lineDiff(fa.code, fb.code);
    // Seules les lignes changées et deux lignes de contexte autour.
    const keep = diff.map((l, i) => l.op !== ' ' || diff.slice(Math.max(0, i - 2), i + 3).some((x) => x.op !== ' '));
    const body = diff.filter((_, i) => keep[i]).map((l) => `${l.op} ${l.text}`).join('\n');
    const block = `\n//== ${c.nameA}${c.nameB !== c.nameA ? ` → ${c.nameB}` : ''} (${Math.round(c.similarity * 100)} % identique)\n${body}\n`;
    if (out.length + block.length > maxChars) { skipped++; continue; }
    out += block;
  }
  for (const f of d.added) {
    const block = `\n//== Nouvelle fonction ${f.name} @ ${f.addr}\n${f.code.trim()}\n`;
    if (out.length + block.length > maxChars) { skipped++; continue; }
    out += block;
  }
  if (skipped) out += `\n// … ${skipped} fonction(s) non incluses pour tenir dans la fenêtre de contexte.\n`;
  return out;
}
