// Coloration syntaxique légère : 22 langages seulement (rehype-highlight embarque ~37 langages, même inutilisés).
// L'auto-détection (bloc sans langage) est suspendue pendant le streaming : elle coûte cher à chaque paquet.
import { createLowlight } from 'lowlight';
import { toText } from 'hast-util-to-text';
import { visit } from 'unist-util-visit';
import javascript from 'highlight.js/lib/languages/javascript';
import typescript from 'highlight.js/lib/languages/typescript';
import python from 'highlight.js/lib/languages/python';
import bash from 'highlight.js/lib/languages/bash';
import json from 'highlight.js/lib/languages/json';
import xml from 'highlight.js/lib/languages/xml';
import css from 'highlight.js/lib/languages/css';
import sql from 'highlight.js/lib/languages/sql';
import java from 'highlight.js/lib/languages/java';
import c from 'highlight.js/lib/languages/c';
import cpp from 'highlight.js/lib/languages/cpp';
import csharp from 'highlight.js/lib/languages/csharp';
import go from 'highlight.js/lib/languages/go';
import rust from 'highlight.js/lib/languages/rust';
import php from 'highlight.js/lib/languages/php';
import ruby from 'highlight.js/lib/languages/ruby';
import swift from 'highlight.js/lib/languages/swift';
import kotlin from 'highlight.js/lib/languages/kotlin';
import yaml from 'highlight.js/lib/languages/yaml';
import markdown from 'highlight.js/lib/languages/markdown';
import x86asm from 'highlight.js/lib/languages/x86asm';
import powershell from 'highlight.js/lib/languages/powershell';

const lowlight = createLowlight({ javascript, typescript, python, bash, json, xml, css, sql, java, c, cpp, csharp, go, rust, php, ruby, swift, kotlin, yaml, markdown, x86asm, powershell });

function languageOf(classes: unknown): string | false | undefined {
  if (!Array.isArray(classes)) return undefined;
  for (const v of classes.map(String)) {
    if (v === 'no-highlight' || v === 'nohighlight') return false;
    if (v.startsWith('language-')) return v.slice(9);
    if (v.startsWith('lang-')) return v.slice(5);
  }
  return undefined;
}

/** Plugin rehype : colore les <pre><code>. */
export function rehypeLite(options: { detect?: boolean } = {}) {
  return (tree: any) => {
    visit(tree, 'element', (node: any, _i: any, parent: any) => {
      if (node.tagName !== 'code' || parent?.type !== 'element' || parent.tagName !== 'pre') return;
      const lang = languageOf(node.properties?.className);
      if (lang === false) return;
      if (!lang && !options.detect) return;
      const cls: string[] = Array.isArray(node.properties.className) ? node.properties.className : (node.properties.className = []);
      if (!cls.includes('hljs')) cls.unshift('hljs');
      const text = toText(node, { whitespace: 'pre' });
      try {
        const r: any = lang ? lowlight.highlight(lang, text) : lowlight.highlightAuto(text);
        if (!lang && r.data?.language) cls.push('language-' + r.data.language);
        if (r.children.length > 0) node.children = r.children;
      } catch { /* langage inconnu : le bloc reste en texte brut */ }
    });
  };
}
