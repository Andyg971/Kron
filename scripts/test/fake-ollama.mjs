// Faux serveur Ollama : imite /api/version, tags, ps, show, chat (NDJSON streaming), pull, delete, generate.
import http from 'node:http';
export const state = { script: [], requests: [], loaded: [] };
const MODELS = {
  'qwen2.5-coder:7b': ['completion', 'tools', 'insert'],
  'qwen3:8b': ['completion', 'tools', 'thinking'],
  'deepseek-coder:6.7b': ['completion'],
  'qwen2.5:3b': ['completion', 'tools'],
};
function stream(res, events) {
  res.writeHead(200, { 'Content-Type': 'application/x-ndjson' });
  for (const e of events) res.write(JSON.stringify(e) + '\n');
  res.end();
}
// Modèles absents de /api/tags ajoutés par un test (ex. un modèle de vision).
const caps = (m) => MODELS[m] || state.extra?.[m];
// port = 0 : port libre choisi par le système (les tests ne gênent pas un vrai Ollama déjà lancé sur 11434).
export function start(port = 0) {
  const srv = http.createServer((req, res) => {
    let body = '';
    req.on('data', (d) => (body += d));
    req.on('end', () => {
      const b = body ? JSON.parse(body) : {};
      const u = req.url;
      if (u === '/__script') { state.script = b; return res.end('ok'); }
      if (u === '/api/version') return res.end(JSON.stringify({ version: '0.12.0-fake' }));
      if (u === '/api/tags') return res.end(JSON.stringify({ models: Object.keys(MODELS).filter(m=>!state.deleted?.includes(m)).map((name) => ({ name, size: 4.7e9, modified_at: new Date().toISOString(), details: { family: 'qwen2', parameter_size: '7.6B', quantization_level: 'Q4_K_M' } })) }));
      if (u === '/api/ps') return res.end(JSON.stringify({ models: state.loaded.map((name) => ({ name, size: 6e9, size_vram: 2e9, expires_at: new Date(Date.now() + 6e5).toISOString() })) }));
      if (u === '/api/show') { if (!caps(b.model)) { res.writeHead(404); return res.end(JSON.stringify({ error: `model '${b.model}' not found` })); } return res.end(JSON.stringify({ capabilities: caps(b.model), template: '' })); }
      if (u === '/api/generate') { if (b.keep_alive === 0) state.loaded = state.loaded.filter((m) => m !== b.model); return res.end(JSON.stringify({ done: true })); }
      if (u === '/api/delete') { state.deleted = [...(state.deleted||[]), b.model]; return res.end(''); }
      if (u === '/api/pull') return stream(res, [{ status: 'pulling manifest' }, { status: 'downloading', completed: 50, total: 100 }, { status: 'downloading', completed: 100, total: 100 }, { status: 'success' }]);
      if (u === '/api/embed') {
        state.embedCalls = (state.embedCalls || 0) + 1;
        if (b.model !== 'nomic-embed-text') { res.writeHead(404); return res.end(JSON.stringify({ error: `model "${b.model}" not found, try pulling it first` })); }
        // Sac de mots haché sur 64 dimensions : deux textes qui partagent des mots ont des vecteurs proches.
        const vec = (t) => { const v = new Array(64).fill(0); for (const w of t.toLowerCase().match(/[a-zà-ÿ]{3,}/g) || []) { let h = 0; for (const ch of w) h = (h * 31 + ch.charCodeAt(0)) >>> 0; v[h % 64] += 1; } return v; };
        return res.end(JSON.stringify({ embeddings: b.input.map(vec) }));
      }
      if (u === '/api/chat') {
        state.requests.push(b);
        if (!caps(b.model)) { res.writeHead(404); return res.end(JSON.stringify({ error: `model "${b.model}" not found, try pulling it first` })); }
        if (b.tools && !caps(b.model).includes('tools')) { res.writeHead(400); return res.end(JSON.stringify({ error: `registry.ollama.ai/library/${b.model} does not support tools` })); }
        if (!state.loaded.includes(b.model)) state.loaded.push(b.model);
        const step = state.script.shift() || { content: 'Terminé.' };
        const events = [];
        if (step.thinking) events.push({ message: { role: 'assistant', content: '', thinking: step.thinking }, done: false });
        for (const word of (step.content || '').match(/.{1,12}/gs) || []) events.push({ message: { role: 'assistant', content: word }, done: false });
        if (step.tool_calls) events.push({ message: { role: 'assistant', content: '', tool_calls: step.tool_calls.map((c) => ({ function: c })) }, done: false });
        events.push({ message: { role: 'assistant', content: '' }, done: true, eval_count: 42, eval_duration: 2e9 });
        if (step.delayMs) { setTimeout(() => stream(res, events), step.delayMs); return; }
        return stream(res, events);
      }
      res.writeHead(404); res.end('not found');
    });
  });
  return new Promise((r) => srv.listen(port, '127.0.0.1', () => r(srv)));
}
