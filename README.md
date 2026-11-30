<div align="center">

# KronAi

**Un assistant IA 100 % local pour Windows.**
Vos modèles Ollama, un accès contrôlé à vos fichiers et à PowerShell, et rien ne sort de votre PC.

### [⬇️ Télécharger KronAi pour Windows](https://github.com/Andyg971/KronAi/releases/latest/download/Installer-KronAi.exe)

[![Télécharger](https://img.shields.io/badge/T%C3%A9l%C3%A9charger-Installer--KronAi.exe-2ea44f?style=for-the-badge&logo=windows&logoColor=white)](https://github.com/Andyg971/KronAi/releases/latest/download/Installer-KronAi.exe)

Windows 10/11 · 64 bits · ~140 Mo · [toutes les versions](https://github.com/Andyg971/KronAi/releases)

![Windows](https://img.shields.io/badge/Windows-10%20%7C%2011-0078D6?logo=windows&logoColor=white)
![Electron](https://img.shields.io/badge/Electron-React%20%2B%20TypeScript-47848F?logo=electron&logoColor=white)
![Local](https://img.shields.io/badge/100%25-local-2ea44f)
![Version](https://img.shields.io/badge/version-1.2.1-blue)

</div>

---

## C'est quoi ?

KronAi est une application de bureau qui fait le lien entre :

- **[Ollama](https://ollama.com)** : fait tourner des modèles d'IA (Qwen, DeepSeek…) sur votre machine ;
- **[Desktop Commander](https://github.com/wonderwhy-er/DesktopCommanderMCP)** (serveur MCP) : permet à l'IA de lire, créer et modifier des fichiers et de lancer des commandes ;
- **une couche de sécurité** : dossiers autorisés, confirmation avant chaque action sensible, journal et annulation.

Résultat : une IA qui peut vraiment travailler sur vos projets, **sans cloud, sans compte, sans télémétrie**.

## Fonctionnalités

| Section | Ce que ça fait |
|---|---|
| **Chat IA** | Conversation en streaming, 4 modes (**Rapide**, **Assistant**, **Code**, **Raisonnement**), pièces jointes, rendu Markdown, bouton Arrêter, historique. |
| **Gestion des modèles** | Liste des modèles installés, téléchargement avec progression, suppression, chargement/déchargement de la mémoire. |
| **Programmation** | Vous choisissez un dossier projet : l'IA l'explore, **propose un plan, attend votre accord**, puis modifie, build et teste. |
| **Reverse Engineering** | Analyse de pseudo-code Ghidra/IDA, C/C++ ou assembleur : explication, structures, vulnérabilités, rapport `.md`. |
| **Explorateur de fichiers** | Navigation en lecture seule dans vos dossiers autorisés, aperçu, « Joindre au chat ». |
| **Outils MCP** | État des serveurs, liste des outils (activables un par un), **journal des actions avec annulation**. |
| **Performances** | CPU, RAM, GPU en direct, modèle chargé (répartition CPU/GPU), bouton **Vérifier l'utilisation GPU** (lance un vrai `ollama ps`). |
| **Paramètres** | Mode d'accès, dossiers autorisés, choix du modèle par mode, serveurs MCP supplémentaires (ex. Ghidra). |

**Choix automatique du modèle** : chaque mode utilise par défaut le modèle le plus adapté (Rapide → `qwen2.5:3b`, Code → `qwen2.5-coder:7b`, Raisonnement → `qwen3:8b`, Reverse → `deepseek-coder:6.7b`). Modifiable dans les Paramètres.

## Installation

### Option A : l'installateur (recommandé)

1. Installez **[Ollama pour Windows](https://ollama.com/download)** et lancez-le.
2. Cliquez sur **[Télécharger KronAi](https://github.com/Andyg971/KronAi/releases/latest/download/Installer-KronAi.exe)** (ou prenez `Installer-KronAi.exe` sur la page **[Releases](https://github.com/Andyg971/KronAi/releases)**).
3. Lancez-le. KronAi s'installe pour votre utilisateur (aucun droit administrateur) et crée un **raccourci sur le Bureau**.
4. Ouvrez KronAi, allez dans **Gestion des modèles** et téléchargez un modèle (par ex. `qwen2.5:3b` pour commencer, léger et rapide).

> Windows peut afficher un avertissement « SmartScreen » car l'installateur n'est pas signé numériquement : cliquez sur *Informations complémentaires* puis *Exécuter quand même*.

### Option B : depuis les sources

Prérequis : Windows 10/11, **Node.js 20+**, **Ollama** lancé.

```powershell
git clone https://github.com/Andyg971/KronAi.git
cd KronAi
npm install      # 2 à 4 min la première fois
npm start        # compile puis ouvre KronAi
```

Autres commandes :

| Commande | Rôle |
|---|---|
| `npm run dev` | Mode développement avec rechargement à chaud (`F12` = outils de développement) |
| `npm test` | Lance les tests du backend (faux serveur Ollama + vrai Desktop Commander) |
| `npm run dist` | Génère l'application empaquetée dans `release\` |

## Premiers pas

1. Vérifiez en haut de l'écran que **Ollama** et **MCP** sont au vert.
2. Dans **Paramètres**, vérifiez les **dossiers autorisés** (Documents et Bureau par défaut).
3. Ouvrez **Chat IA**, choisissez un mode et posez votre question.
4. Pour que l'IA modifie des fichiers, passez de **Lecture seule** à **Modification** dans la barre du haut. Chaque action sensible vous demandera confirmation.

## Sécurité

- **Lecture seule par défaut.** Le mode Modification s'active volontairement.
- **Dossiers autorisés** : tout chemin extérieur est bloqué, liens symboliques compris.
- **Confirmation avec aperçu** (diff, commande, fichiers concernés) pour les écritures, suppressions, déplacements, commandes et arrêts de processus. Les commandes **admin** et **irréversibles** sont signalées en rouge.
- **Suppression = Corbeille Windows**, jamais définitive.
- **Annulation** : chaque fichier modifié est sauvegardé avant l'écriture ; créations et déplacements sont annulables.
- **Journal** de toutes les actions : `%APPDATA%\KronAi\logs\journal.jsonl`.
- **Anti-injection** : le contenu des fichiers est traité comme des données, pas comme des ordres. Une commande composée (`; | & >`) n'est jamais auto-approuvée.
- **Rien ne sort de votre PC** : Ollama est forcé sur `localhost`, la lecture d'URL est bloquée, les serveurs MCP communiquent par stdio (aucun port ouvert) et la télémétrie de Desktop Commander est désactivée.
- **Vos configurations existantes ne sont pas touchées** : KronAi n'écrit ni dans la config d'Ollama ni dans celle de Claude Code.

## Bon à savoir

- **Vitesse** : sans carte graphique compatible, Ollama calcule sur le processeur. Les petits modèles (`qwen2.5:3b`) répondent bien plus vite que les 7-8 milliards de paramètres. Le mode **Rapide** désactive les outils pour répondre au plus vite.
- **DeepSeek Coder** n'a pas d'appel d'outils natif dans Ollama : KronAi utilise un protocole texte, moins fiable. Il reste excellent pour le Reverse Engineering ; pour les tâches qui modifient des fichiers, préférez `qwen2.5-coder:7b`.
- **Mémoire** : un seul modèle est gardé en RAM à la fois (l'ancien est déchargé au changement).
- **Ghidra** : ajoutez un serveur MCP Ghidra (ex. GhidraMCP) dans *Paramètres → Serveurs MCP* ; ses outils sont alors proposés à l'IA. Aucune intégration Ghidra n'est fournie d'office.
- **Diagnostic** : `scripts\diagnostic.ps1` vérifie votre installation en lecture seule (rien n'est modifié).

## Architecture

```
src/
  main/        Processus Electron (Node)
    ollama.ts    API Ollama (tags, ps, show, chat en streaming, pull, delete)
    mcp.ts       Client MCP officiel (@modelcontextprotocol/sdk), stdio, multi-serveurs
    security.ts  Dossiers autorisés, classification des risques, diff
    agent.ts     Boucle agent : modèle → outils → résultats → modèle
    journal.ts   Journal, sauvegardes, annulation
    system.ts    CPU/RAM (systeminformation), GPU (WMI)
    re.ts        Reverse engineering (découpage + synthèse)
  preload/     Pont IPC sécurisé (contextIsolation, sandbox)
  renderer/    Interface React
scripts/       Build, tests, diagnostic
```

Stack : Electron, React, TypeScript, Vite, SDK MCP officiel.

## Avertissement

KronAi donne à une IA la possibilité d'agir sur votre ordinateur. Gardez le mode **Lecture seule** tant que vous n'en avez pas besoin, limitez les dossiers autorisés, et relisez les aperçus avant de confirmer. Les modèles locaux peuvent se tromper.

---

<div align="center">
Fait par <strong>Andy Grava</strong> · AppMaker Studio
</div>
