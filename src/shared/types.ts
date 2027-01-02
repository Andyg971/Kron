// Types partagés entre le processus principal (Node/Electron) et l'interface React.

export type AccessMode = 'readonly' | 'modify';
export type ChatMode = 'fast' | 'chat' | 'code' | 'reason' | 'reverse';

export interface McpServerConfig {
  id: string;            // identifiant court, ex. "desktop-commander", "ghidra"
  name: string;
  enabled: boolean;
  /** "bundled" = Desktop Commander embarqué dans Kron ; "custom" = commande personnalisée */
  kind: 'bundled-desktop-commander' | 'custom';
  command?: string;
  args?: string[];
  env?: Record<string, string>;
}

export interface Settings {
  ollamaUrl: string;                 // forcé sur localhost
  defaultModel: string;
  accessMode: AccessMode;
  allowedFolders: string[];
  confirmWrites: boolean;            // confirmer chaque écriture/modification de fichier
  autoApproveCommands: string[];     // préfixes de commandes autorisées sans confirmation
  numCtx: number;
  temperature: number;
  unloadOnSwitch: boolean;           // décharger l'ancien modèle quand on change
  keepAlive: string;
  maxAgentSteps: number;
  mcpServers: McpServerConfig[];
  disabledTools: string[];           // outils MCP non exposés au modèle
  settingsVersion?: number;
  /** choisir automatiquement le modèle selon le mode */
  autoModel: boolean;
  modeModels: { fast: string; chat: string; code: string; reason: string; reverse: string };
  /** dossier d'installation de Ghidra (vide = détection automatique) */
  ghidraPath?: string;
  /** nombre maximum de fonctions décompilées par binaire */
  ghidraMaxFunctions: number;
  /** délai maximum d'une analyse Ghidra, en secondes */
  ghidraTimeoutSec: number;
  /** passer certaines commandes par rtk (si rtk est installé) pour réduire la sortie envoyée au modèle */
  useRtk: boolean;
  /** préfixes de commandes concernées par rtk */
  rtkCommands: string[];
  /** modèle Ollama d'embedding pour la recherche par le sens dans un projet */
  embedModel: string;
  /** raccourci clavier global de la question rapide (format Electron, vide = désactivé) */
  quickShortcut: string;
  /** modèle Ollama de vision qui lit les images jointes quand le modèle du chat ne sait pas le faire */
  visionModel: string;
  /** programme whisper.cpp (vide = « whisper-cli » trouvé dans le PATH) */
  whisperPath: string;
  /** modèle ggml de Whisper (vide = premier .bin du dossier des modèles de Kron) */
  whisperModel: string;
  /** langue parlée : code ISO (fr, en…) ou « auto » */
  whisperLanguage: string;
  /** télécharger les nouvelles versions de Kron en arrière-plan */
  autoUpdate: boolean;
}

export interface WhisperStatus {
  found: boolean;
  binary?: string;
  model?: string;
  modelsFolder: string;
  error?: string;
}

export type ModelRole = keyof Settings['modeModels'];

export interface OllamaModel {
  name: string;
  size: number;
  modifiedAt: string;
  family?: string;
  parameterSize?: string;
  quantization?: string;
  loaded: boolean;
  sizeVram?: number;
  capabilities?: string[];
  /** modèle d'origine quand celui-ci a été créé à partir d'un autre (ollama create) */
  parentModel?: string;
}

export interface OllamaRunning {
  name: string;
  size: number;
  sizeVram: number;
  expiresAt?: string;
  processor: string; // "100% GPU", "100% CPU", "48%/52% CPU/GPU"
}

export interface OllamaStatus {
  connected: boolean;
  version?: string;
  error?: string;
}

export interface McpToolInfo {
  server: string;
  name: string;        // nom exposé au modèle
  originalName: string;
  description: string;
  inputSchema: any;
  readOnly: boolean;
  destructive: boolean;
  openWorld: boolean;
  exposed: boolean;
  native?: boolean;    // outil interne Kron
}

export interface McpServerStatus {
  id: string;
  name: string;
  state: 'disabled' | 'connecting' | 'connected' | 'error';
  error?: string;
  toolCount: number;
  serverVersion?: string;
}

export interface ToolCallRecord {
  id: string;
  name: string;
  args: any;
  status: 'pending' | 'awaiting-confirmation' | 'running' | 'done' | 'error' | 'denied' | 'blocked';
  result?: string;
  error?: string;
  journalId?: string;
  /** commande exécutée via un outil d'économie de tokens (ex. « rtk ») */
  via?: string;
}

/** Passage sélectionné dans un message, auquel l'utilisateur répond précisément. */
export interface QuotedPassage {
  text: string;
  /** message d'origine (pour retrouver le passage dans la conversation) */
  messageId?: string;
  from?: 'assistant' | 'user';
}

/** Skill activé dans une conversation (ex. /caveman full). */
export interface ActiveSkill { id: string; arg?: string }

export interface SkillInfo {
  id: string;
  name: string;
  description: string;
  builtin: boolean;
  /** valeurs possibles de l'argument (ex. lite | full | ultra) */
  args?: string[];
  defaultArg?: string;
  icon?: string;
}

export interface RtkStatus {
  found: boolean;
  path?: string;
  version?: string;
  /** « rtk gain » répond : c'est bien Rust Token Killer et non l'homonyme « Rust Type Kit » */
  verified: boolean;
  note?: string;
}

/** Image jointe à une demande (PNG ou JPEG, en base64 sans préfixe data:). */
export interface ImageAttachment { name: string; data: string }

export interface ChatMessage {
  id: string;
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string;
  thinking?: string;
  model?: string;
  toolCalls?: ToolCallRecord[];
  toolName?: string;      // pour role=tool
  attachments?: { name: string; path: string; chars: number }[];
  /** contenu des pièces jointes envoyé au modèle (non affiché en entier) */
  attachmentText?: string;
  /** passages cités auxquels ce message répond */
  quotes?: QuotedPassage[];
  /** message utilisateur : identifiant de la tâche qu'il a lancée (voir JournalEntry.runId) */
  runId?: string;
  createdAt: number;
  stats?: { evalCount?: number; evalDurationMs?: number; tokensPerSec?: number };
  aborted?: boolean;
  error?: string;
  /** ce qui n'a pas pu être envoyé au modèle, faute de place dans le contexte */
  contextNote?: string;
  /** remplissage estimé du contexte à l'envoi, en % */
  contextPct?: number;
}

export interface Conversation {
  id: string;
  title: string;
  mode: ChatMode;
  model: string;
  projectFolder?: string;
  /** skills actifs dans cette conversation */
  skills?: ActiveSkill[];
  messages: ChatMessage[];
  /** résumé des échanges trop anciens pour le contexte ; `turns` = nombre d'échanges couverts */
  summary?: { turns: number; text: string };
  createdAt: number;
  updatedAt: number;
}

export interface ConversationSummary {
  id: string;
  title: string;
  mode: ChatMode;
  model: string;
  updatedAt: number;
}

/** Résultat de recherche dans l'historique : extrait autour du texte trouvé (vide si seul le titre correspond). */
export interface ConversationHit extends ConversationSummary { snippet: string }

export type RiskLevel = 'safe' | 'write' | 'destructive' | 'admin' | 'irreversible';

export interface ConfirmRequest {
  id: string;
  runId: string;
  tool: string;
  args: any;
  risk: RiskLevel;
  reasons: string[];
  /** fichiers concernés */
  files: string[];
  /** aperçu (diff ou contenu) */
  preview?: string;
}

export interface JournalEntry {
  id: string;
  ts: number;
  tool: string;
  args: any;
  outcome: 'ok' | 'error' | 'denied' | 'blocked';
  detail?: string;
  model?: string;
  conversationId?: string;
  /** tâche de l'agent (un envoi de message) qui a lancé l'action : permet de tout annuler d'un coup */
  runId?: string;
  undo?: { kind: 'restore-file' | 'delete-created' | 'move-back' | 'trash'; files: string[]; backupDir?: string; done?: boolean; from?: string; to?: string };
}

// ---------- Recherche par le sens dans un projet ----------

export interface IndexStatus {
  folder: string;
  indexed: boolean;
  files: number;
  chunks: number;
  model?: string;
  updatedAt?: number;
}

export interface IndexEvent {
  folder: string;
  phase: 'scan' | 'embed' | 'done' | 'error';
  done: number;
  total: number;
  error?: string;
}

export interface SearchHit {
  path: string;
  startLine: number;
  endLine: number;
  score: number;
  text: string;
}

// ---------- Tâches planifiées ----------

export interface ScheduledTask {
  id: string;
  name: string;
  /** demande envoyée à l'IA */
  prompt: string;
  /** « fast » : réponse seule ; « chat » : agent avec accès aux fichiers */
  mode: 'fast' | 'chat';
  /** heure locale HH:MM */
  time: string;
  /** jours de la semaine, 0 = dimanche */
  days: number[];
  enabled: boolean;
  lastRun?: number;
  lastConversationId?: string;
  lastError?: string;
  running?: boolean;
}

// ---------- Comparaison de modèles ----------

export interface CompareStats {
  totalMs: number;
  /** délai avant le premier mot (inclut le chargement du modèle) */
  firstTokenMs?: number;
  evalCount?: number;
  tokensPerSec?: number;
}

export type CompareEvent =
  | { type: 'start'; id: string; index: number; model: string }
  | { type: 'token'; id: string; index: number; content: string }
  | { type: 'done'; id: string; index: number; stats: CompareStats }
  | { type: 'error'; id: string; index: number; error: string }
  | { type: 'end'; id: string };

/** Modèle de demande réutilisable ; le texte peut contenir des variables {nom}. */
export interface PromptTemplate { id: string; title: string; text: string }

/** Bilan de l'annulation d'une tâche entière. */
export interface RunUndoReport {
  undone: string[];
  failed: string[];
  /** suppressions envoyées à la Corbeille : à restaurer à la main */
  manual: string[];
  /** commandes exécutées, que Kron ne sait pas annuler */
  commands: string[];
}

export type AgentEvent =
  | { type: 'token'; runId: string; messageId: string; content: string }
  | { type: 'thinking'; runId: string; messageId: string; content: string }
  | { type: 'message'; runId: string; message: ChatMessage }
  | { type: 'message-update'; runId: string; message: ChatMessage }
  | { type: 'tool-update'; runId: string; messageId: string; call: ToolCallRecord }
  | { type: 'done'; runId: string; conversation: Conversation }
  | { type: 'error'; runId: string; error: string };

export interface SystemStats {
  cpu: { load: number | null; model: string; cores: number; threads: number };
  mem: { total: number; available: number; used: number };
  /** vramTotal : mémoire vidéo dédiée (octets), lue avec nvidia-smi ; null si inconnue */
  gpu: { name: string; utilization: number | null; sharedUsed: number | null; dedicatedUsed: number | null; vramTotal: number | null; source: string }[];
  ollama: { connected: boolean; running: OllamaRunning[] };
  ts: number;
}

export interface PullProgress {
  model: string;
  status: string;
  completed?: number;
  total?: number;
  done?: boolean;
  error?: string;
}

export interface FsEntry {
  name: string;
  path: string;
  isDir: boolean;
  size?: number;
  mtime?: number;
}

export interface ReJob {
  id: string;
  model: string;
  task: 'explain' | 'structures' | 'bugs' | 'reconstruct' | 'report' | 'custom';
  language: 'auto' | 'c' | 'cpp' | 'asm';
  code: string;
  fileName?: string;
  customPrompt?: string;
}

export type ReEvent =
  | { type: 'progress'; jobId: string; step: string; index: number; total: number }
  | { type: 'token'; jobId: string; content: string }
  | { type: 'section'; jobId: string; title: string }
  | { type: 'done'; jobId: string; output: string }
  | { type: 'error'; jobId: string; error: string };

// ---------- Ghidra ----------

export interface GhidraStatus {
  found: boolean;
  /** dossier d'installation */
  dir?: string;
  /** chemin de support/analyzeHeadless */
  headless?: string;
  version?: string;
  /** version de Java détectée, null si aucun JDK n'a été trouvé */
  java?: string | null;
  /** JAVA_HOME à transmettre à Ghidra quand le JDK n'est pas dans le PATH */
  javaHome?: string;
  javaRequired?: number;   // version minimale annoncée par la documentation de Ghidra
  javaOk?: boolean;        // le Java détecté suffit-il ?
  /** le Java détecté est un JRE (sans javac) : Ghidra exige un JDK */
  javaIsJre?: boolean;
  error?: string;
  /** emplacements examinés (affichés pour aider au diagnostic) */
  searched: string[];
}

export interface GhidraFunction {
  addr: string;
  size: number;
  /** "-", "thunk" ou "external" */
  kind: string;
  name: string;
}

export interface GhidraAnalysis {
  binary: string;
  /** métadonnées du programme : name, format, language, compiler, md5, base */
  program: Record<string, string>;
  functions: GhidraFunction[];
  strings: { addr: string; text: string }[];
  decompiled: { name: string; addr: string; code: string }[];
  notes: string[];
  ms: number;
}

export type GhidraEvent =
  | { type: 'progress'; jobId: string; step: string; pct?: number }
  | { type: 'done'; jobId: string; analysis: GhidraAnalysis }
  | { type: 'error'; jobId: string; error: string };

// ---------- Installation d'Ollama ----------

export interface OllamaSetup {
  /** binaire ollama trouvé sur la machine */
  installed: boolean;
  binary?: string;
  version?: string;
  /** l'API locale répond */
  running: boolean;
  error?: string;
  installer: { kind: 'winget' | 'brew' | 'script' | 'none'; command: string; label: string; available: boolean };
  downloadUrl: string;
  platform: string;
}

export type SetupEvent = { type: 'log'; text: string } | { type: 'progress'; pct: number };

/** Ce que l'installation de Ghidra et Java ferait sur cet ordinateur. */
export interface GhidraInstallPlan {
  ghidraFound: boolean;
  ghidraVersion?: string;
  java: string | null;
  javaOk: boolean;
  javaIsJre: boolean;
  javaRequired: number;
  needGhidra: boolean;
  needJava: boolean;
  installDir: string;
  javaInstaller: { kind: 'brew' | 'winget' | 'none'; command: string; label: string; available: boolean };
  platform: string;
}

/** Charte graphique imposée au modèle pour une génération. */
export interface DesignStyle {
  id: string;
  label: string;
  /** Rôles nommés plutôt qu'une liste : un modèle qui devine l'ordre produit un thème inversé. */
  colors: { bg: string; surface: string; text: string; muted: string; accent: string; onAccent: string };
  font: string;
  radius: string;
  note: string;
}

/** Appareil visé par un écran mobile : les deux systèmes n'ont ni les mêmes tailles ni les mêmes codes. */
export type MobilePlatform = 'ios' | 'android';

export interface DesignRequest {
  kind: 'web' | 'mobile' | 'svg';
  /** Uniquement pour kind === 'mobile'. */
  platform?: MobilePlatform;
  prompt: string;
  styleId: string;
  /** Précision libre : « page d'accueil », « logo carré », « bannière 1200x400 »… */
  format?: string;
  /** Code actuel, pour une retouche plutôt qu'une nouvelle création. */
  previous?: string;
  providerId: string;
  model: string;
}

/** Connecteur IA : « ollama » tourne en local, les autres sont des API en ligne. */
export type ProviderKind = 'ollama' | 'openai' | 'anthropic';

export interface ProviderTemplate {
  id: string;
  label: string;
  kind: ProviderKind;
  baseUrl: string;
  keyUrl: string;
  hint: string;
}

/** Vue d'un fournisseur côté interface : jamais la clé, seulement le fait qu'elle existe. */
export interface ProviderInfo {
  id: string;
  label: string;
  kind: ProviderKind;
  baseUrl: string;
  hasKey: boolean;
  /** true quand le système ne sait pas chiffrer : la clé est stockée en clair sur le disque. */
  keyInClear?: boolean;
  local: boolean;
  models: string[];
  defaultModel: string;
}

/** Choix du moteur pour une génération : fournisseur + modèle. */
export interface EngineChoice { providerId: string; model: string }

export interface UpdateInfo {
  current: string;
  latest?: string;
  available: boolean;
  url?: string;
  download?: string;
  /** empreinte du fichier à télécharger, fournie par GitHub */
  sha256?: string;
  name?: string;
  error?: string;
  /** pourquoi Kron ne peut pas s'installer tout seul ici (absent = il peut) */
  blocked?: string;
  /** l'installation automatique de cette version a déjà échoué */
  failed?: boolean;
}

export interface UpdateState { phase: 'idle' | 'downloading' | 'preparing' | 'ready' | 'error'; pct?: number; error?: string }
