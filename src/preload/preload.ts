// Pont sécurisé entre l'interface et le processus principal : seules ces fonctions sont exposées.
import { contextBridge, ipcRenderer } from 'electron';

const invoke = (ch: string) => (...args: any[]) => ipcRenderer.invoke(ch, ...args);
const on = (ch: string) => (cb: (payload: any) => void) => {
  const l = (_e: any, p: any) => cb(p);
  ipcRenderer.on(ch, l);
  return () => { ipcRenderer.removeListener(ch, l); };
};

const api = {
  settings: { get: invoke('settings:get'), save: invoke('settings:save') },
  ollama: {
    status: invoke('ollama:status'), models: invoke('ollama:models'), running: invoke('ollama:running'), psCli: invoke('ollama:ps-cli'),
    delete: invoke('ollama:delete'), unload: invoke('ollama:unload'), warmup: invoke('ollama:warmup'), pull: invoke('ollama:pull'), pullCancel: invoke('ollama:pull-cancel'),
    onPullProgress: on('ollama:pull-progress'),
  },
  mcp: { status: invoke('mcp:status'), tools: invoke('mcp:tools'), reconnect: invoke('mcp:reconnect'), log: invoke('mcp:log'), call: invoke('mcp:call'), onChanged: on('mcp:changed') },
  agent: { run: invoke('agent:run'), abort: invoke('agent:abort'), onEvent: on('agent:event') },
  confirm: { respond: invoke('confirm:respond'), onRequest: on('confirm:request'), onCancel: on('confirm:cancel') },
  conv: { list: invoke('conv:list'), get: invoke('conv:get'), delete: invoke('conv:delete'), rename: invoke('conv:rename'), search: invoke('conv:search'), export: invoke('conv:export') },
  skills: { list: invoke('skills:list'), save: invoke('skills:save'), remove: invoke('skills:delete'), openFolder: invoke('skills:open-folder') },
  tasks: { list: invoke('tasks:list'), save: invoke('tasks:save'), remove: invoke('tasks:delete'), run: invoke('tasks:run'), onChanged: on('tasks:changed') },
  whisper: { status: invoke('whisper:status'), transcribe: invoke('whisper:transcribe'), openFolder: invoke('whisper:open-folder') },
  compare: { run: invoke('compare:run'), cancel: invoke('compare:cancel'), onEvent: on('compare:event') },
  prompts: { list: invoke('prompts:list'), save: invoke('prompts:save'), remove: invoke('prompts:delete') },
  rtk: { status: invoke('rtk:status'), gain: invoke('rtk:gain') },
  index: { status: invoke('index:status'), build: invoke('index:build'), cancel: invoke('index:cancel'), onEvent: on('index:event') },
  journal: { list: invoke('journal:list'), undo: invoke('journal:undo'), undoRun: invoke('journal:undo-run'), openFolder: invoke('journal:open-folder') },
  system: { stats: invoke('system:stats') },
  fs: { list: invoke('fs:list'), read: invoke('fs:read'), reveal: invoke('fs:reveal') },
  dialog: { folder: invoke('dialog:folder'), attach: invoke('dialog:attach'), save: invoke('dialog:save'), binary: invoke('dialog:binary') },
  re: { analyze: invoke('re:analyze'), cancel: invoke('re:cancel'), onEvent: on('re:event') },
  ghidra: { status: invoke('ghidra:status'), analyze: invoke('ghidra:analyze'), cancel: invoke('ghidra:cancel'), cached: invoke('ghidra:cached'), onEvent: on('ghidra:event') },
  setup: { status: invoke('setup:status'), install: invoke('setup:install'), start: invoke('setup:start'), downloadPage: invoke('setup:download-page'), onEvent: on('setup:event') },
  ghsetup: { plan: invoke('ghsetup:plan'), install: invoke('ghsetup:install'), cancel: invoke('ghsetup:cancel'), onEvent: on('ghsetup:event') },
  update: { check: invoke('update:check'), open: invoke('update:open'), info: invoke('update:info'), state: invoke('update:state'), download: invoke('update:download'), cancel: invoke('update:cancel'), restart: invoke('update:restart'), onEvent: on('update:event') },
  providers: {
    templates: invoke('providers:templates'),
    list: invoke('providers:list'),
    save: invoke('providers:save'),
    remove: invoke('providers:remove'),
    test: invoke('providers:test'),
    keyPage: invoke('providers:key-page'),
  },
  design: {
    styles: invoke('design:styles'),
    generate: invoke('design:generate'),
    cancel: invoke('design:cancel'),
    save: invoke('design:save'),
    png: invoke('design:png'),
    open: invoke('design:open'),
    onToken: on('design:token'),
    onThinking: on('design:thinking'),
  },
  app: { info: invoke('app:info') },
  quick: {
    hide: invoke('quick:hide'), pending: invoke('quick:pending'), shortcutStatus: invoke('quick:shortcut-status'), openInApp: invoke('quick:open-in-app'),
    onOpen: on('quick:open'),
  },
  nav: { onConversation: on('nav:conversation') },
};

contextBridge.exposeInMainWorld('kron', api);
export type KronApi = typeof api;
