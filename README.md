<div align="center">

# Kron

**Un assistant IA 100 % local pour Windows.**
Vos modèles Ollama, un accès contrôlé à vos fichiers et à PowerShell, et rien ne sort de votre PC.

[![Télécharger pour Windows](https://img.shields.io/badge/T%C3%A9l%C3%A9charger-Windows%20(.exe)-2ea44f?style=for-the-badge&logo=windows&logoColor=white)](https://github.com/Andyg971/Kron/releases/latest/download/Installer-Kron.exe)
[![Télécharger pour macOS](https://img.shields.io/badge/T%C3%A9l%C3%A9charger-macOS%20Apple%20Silicon%20(.dmg)-000000?style=for-the-badge&logo=apple&logoColor=white)](https://github.com/Andyg971/Kron/releases)

Windows 10/11 64 bits · macOS 12+ Apple Silicon · [toutes les versions](https://github.com/Andyg971/Kron/releases)

![Windows](https://img.shields.io/badge/Windows-10%20%7C%2011-0078D6?logo=windows&logoColor=white)
![macOS](https://img.shields.io/badge/macOS-Apple%20Silicon-000000?logo=apple&logoColor=white)
![Electron](https://img.shields.io/badge/Electron-React%20%2B%20TypeScript-47848F?logo=electron&logoColor=white)
![Local](https://img.shields.io/badge/100%25-local-2ea44f)
![Version](https://img.shields.io/badge/version-1.9.8-blue)

</div>

---

## C'est quoi ?

Kron est une application de bureau qui fait le lien entre :

- **[Ollama](https://ollama.com)** : fait tourner des modèles d'IA (Qwen, DeepSeek…) sur votre machine ;
- **[Desktop Commander](https://github.com/wonderwhy-er/DesktopCommanderMCP)** (serveur MCP) : permet à l'IA de lire, créer et modifier des fichiers et de lancer des commandes ;
- **[Ghidra](https://ghidra-sre.org)** (facultatif) : décompile vos binaires, directement depuis l'application ;
- **une couche de sécurité** : dossiers autorisés, confirmation avant chaque action sensible, journal et annulation.

Résultat : une IA qui peut vraiment travailler sur vos projets, **sans cloud, sans compte, sans télémétrie** (sauf si vous ajoutez vous-même un modèle ou un service en ligne).

## Fonctionnalités

| Section | Ce que ça fait |
|---|---|
| **Chat** | Conversation en streaming, 3 modes (**Rapide**, **Agent**, **Raisonnement**) ; Desktop Commander est disponible en Agent et en Raisonnement, et Rapide passe seul en Agent dès que la demande touche vos fichiers, pièces jointes, rendu Markdown, bouton Arrêter, historique **avec recherche et export Markdown**, bouton **Annuler toute la tâche**, **captures d'écran** lues par un modèle de vision, **dictée vocale** locale, **modèles de demandes** à variables. **Clic droit sur un passage sélectionné** pour y répondre précisément, **skills `/`** (`/caveman`…) et **rtk** pour économiser des tokens. Voir [Répondre à un passage](#répondre-à-un-passage-sélectionné) et [Skills et rtk](#skills-et-rtk--économiser-des-tokens). |
| **Modèles** | Liste des modèles installés, téléchargement avec progression, suppression, chargement/déchargement de la mémoire. **Conseiller** (modèles et contexte adaptés à votre mémoire) et **comparaison de deux modèles** sur la même question. Voir [Choisir ses modèles](#choisir-ses-modèles--conseiller-et-comparaison). |
| **Code** | Vous choisissez un dossier projet (il devient automatiquement un dossier autorisé) : l'IA l'explore, crée et modifie les fichiers, puis build et teste. Sans dossier, elle crée le projet sur le Bureau. Bouton **Indexer** : l'IA retrouve seule le code utile par le sens de la demande. Voir [Recherche dans un projet](#recherche-dans-un-projet-par-le-sens). |
| **Design** | Trois modes : **maquette web** (HTML/CSS), **écran mobile** (iPhone 390 × 844 ou Android 412 × 915, barre d'état, barre d'onglets et codes du système), **visuel SVG** (logos, icônes, bannières, affiches). Charte graphique imposée au modèle. L'aperçu rend à la taille d'un vrai écran : la page web en 1280 px réduite pour tenir, l'écran mobile dans un châssis de téléphone. Fenêtre séparée en taille réelle, historique des versions, vue code, retouche de l'existant, export `.html`, `.svg`, `.png`. |
| **Reverse Engineering** | Onglet **Analyse de code** : pseudo-code Ghidra/IDA, C/C++ ou assembleur (explication, structures, vulnérabilités, rapport `.md`). Onglet **Agent** : l'IA inspecte vos binaires elle-même avec Desktop Commander (`file`, `strings`, `otool`…). **Comparaison de deux versions d'un binaire** (fonctions ajoutées, supprimées, modifiées). |
| **Fichiers** | Navigation en lecture seule dans vos dossiers autorisés, aperçu, « Joindre au chat ». |
| **Outils MCP** | État des serveurs, liste des outils (activables un par un), **journal des actions avec annulation**. |
| **Performances** | CPU, RAM, GPU en direct, modèle chargé (répartition CPU/GPU), bouton **Vérifier l'utilisation GPU** (lance un vrai `ollama ps`). |
| **Connecteurs IA** | Ce qui tourne en local (Ollama) et les services en ligne que vous ajoutez : Anthropic, OpenAI, Mistral, Groq, OpenRouter, DeepSeek ou tout service compatible OpenAI. Clés chiffrées par le système. |
| **Paramètres** | Dossiers autorisés, choix du modèle par mode, modèle d'embedding, modèle de vision, raccourci de la question rapide, **tâches planifiées**, dictée vocale (Whisper), skills et rtk, serveurs MCP supplémentaires (ex. Ghidra). |

**Question rapide** : `Ctrl+Maj+Espace` (`⌘⇧Espace` sur Mac) ouvre une petite fenêtre au-dessus de n'importe quelle application, avec le texte que vous venez de copier. Voir [Question rapide](#question-rapide).

**Thème clair ou sombre** : le bouton ☀️ / 🌙 en haut à droite bascule toute l'application. Le choix est conservé d'une session à l'autre. Les blocs de code restent sur fond sombre dans les deux thèmes, leur coloration syntaxique étant faite pour ça.

**Ghidra intégré** : si Ghidra est installé sur votre machine, Kron le détecte et l'utilise pour décompiler un exécutable (`.exe`, `.dll`, `.so`, `.dylib`…). L'IA elle-même peut interroger le binaire depuis le chat. Voir [Reverse engineering avec Ghidra](#reverse-engineering-avec-ghidra).

> **« Je ne peux pas utiliser Desktop Commander »** — le modèle ne voit jamais ce nom : il ne reçoit que des noms de fonctions (`read_file`, `write_file`, `start_process`…). Il cherchait donc un outil inexistant et refusait. Le prompt lui dit désormais que ces outils **sont** Desktop Commander.
>
> **Appels d'outils écrits en texte** — un modèle annoncé comme compatible « tool calling » ne l'est pas toujours en pratique : `qwen2.5-coder:7b` écrit parfois son appel sous forme de bloc ```json au lieu du format natif. Kron exécute désormais aussi ces appels-là, au lieu de les ignorer silencieusement.

> **« Je n'ai pas accès à vos fichiers »** — un petit modèle répond parfois cela alors que les outils lui sont bel et bien transmis. C'est une invention de sa part, pas un défaut de connexion : vérifiez dans **Outils MCP** que Desktop Commander est connecté. Le prompt de Kron lui interdit désormais cette réponse.

**Choix automatique du modèle** : chaque mode utilise par défaut le modèle le plus adapté (Rapide → `qwen2.5:3b`, Code → `qwen2.5-coder:7b`, Raisonnement → `qwen3:8b`, Reverse → `deepseek-coder:6.7b`). Modifiable dans les Paramètres.

## Installation

### Windows — l'installateur

1. Installez **[Ollama pour Windows](https://ollama.com/download)** et lancez-le. *(Kron sait aussi l'installer pour vous : voir ci-dessous.)*
2. Téléchargez **[Installer-Kron.exe](https://github.com/Andyg971/Kron/releases/latest/download/Installer-Kron.exe)**.
3. Lancez-le : Kron s'installe pour votre utilisateur (aucun droit administrateur) et crée un **raccourci sur le Bureau**.
4. Ouvrez Kron, puis **Modèles** pour télécharger un modèle (`qwen2.5:3b` pour commencer : léger et rapide).

> Windows peut afficher un avertissement « SmartScreen » car l'installateur n'est pas signé numériquement : cliquez sur *Informations complémentaires* puis *Exécuter quand même*.

### macOS (Apple Silicon)

Téléchargez le `.dmg` depuis les [Releases](https://github.com/Andyg971/Kron/releases), ouvrez-le et glissez **Kron** dans *Applications*.

L'application n'est pas certifiée par Apple (la notarisation demande un compte développeur payant). Sur macOS récent, **le premier lancement est refusé et le système propose de mettre Kron à la corbeille**. C'est attendu, et cela ne veut pas dire que le fichier est abîmé.

Après l'avoir glissée dans *Applications*, ouvrez le Terminal et lancez cette commande **avant** le premier lancement :

```bash
xattr -dr com.apple.quarantine /Applications/Kron.app
```

Kron s'ouvre ensuite normalement, et la commande n'est à faire qu'une fois par installation. Elle retire la marque « téléchargé depuis Internet » que macOS pose sur le fichier ; c'est exactement ce que fait le bouton *Ouvrir quand même* des Réglages quand il est proposé.

Si vous préférez éviter le Terminal, construisez le `.dmg` vous-même sur votre Mac (voir plus bas) : une application compilée localement n'est pas marquée, et s'ouvre d'un double-clic.

Vous pouvez aussi construire le `.dmg` vous-même sur votre Mac, c'est une seule commande (voir ci-dessous).

### Ollama ne manque jamais longtemps

Si Ollama n'est pas installé ou ne répond pas, Kron affiche un bandeau qui propose de **l'installer** (via `winget` sur Windows, Homebrew sur macOS) ou de **le démarrer**. Une confirmation vous est demandée avant toute installation, et la commande exécutée est affichée en clair.

### Mises à jour

Kron vérifie au démarrage, puis toutes les 6 heures (si vous êtes en ligne), s'il existe une Release plus récente sur GitHub. Si oui, il la **télécharge en arrière-plan**, vérifie son empreinte SHA-256, puis affiche **« Redémarrer et installer »** : Kron se ferme, se remplace et se rouvre. Si vous ne cliquez pas, la mise à jour s'installe quand vous quittez Kron. Vos réglages, conversations et journal sont conservés.

- **Pas de téléchargement automatique** : désactivez-le dans *Paramètres → Mises à jour* ; le bandeau propose alors un bouton **Mettre à jour**.
- **✕** ignore cette version.
- **Sur Mac**, Kron doit être dans *Applications*. macOS peut demander d'autoriser Kron à modifier des apps (*Réglages Système → Confidentialité et sécurité → Gestion des apps*). Si le remplacement échoue, l'ancienne version reste en place et le bandeau propose l'installation à la main.
- **Version portable Windows** : à remplacer à la main.

### Depuis les sources

Prérequis : **Node.js 22.12 ou plus** (`node -v` pour vérifier), et **Ollama** installé.

```bash
git clone https://github.com/Andyg971/Kron.git
cd Kron
npm install      # 2 à 4 min la première fois
npm start        # compile puis ouvre Kron
```

Sur Windows, vous pouvez aussi double-cliquer sur **`Lancer KronAi.cmd`** ; sur macOS, sur **`Lancer KronAi.command`**. La fenêtre de console sert à la compilation puis se ferme toute seule dès que Kron s'ouvre ; elle ne reste visible que si le démarrage échoue, pour afficher l'erreur.

> **« Windows ne trouve pas `node_modules\electron\dist\electron.exe` »** : les versions récentes de npm bloquent le script qui télécharge le moteur Electron (message `npm warn install-scripts`). Les lanceurs et `npm start` le téléchargent désormais eux-mêmes ; à la main : `node scripts/ensure-electron.mjs`.

| Commande | Rôle |
|---|---|
| `npm run dev` | Mode développement avec rechargement à chaud (`F12` = outils de développement) |
| `npm test` | Tests du backend (faux serveur Ollama, vrai Desktop Commander, faux Ghidra) |
| `npm run test:ui` | Test de bout en bout de la vraie interface (Electron + faux Ollama, 15 vérifications) |
| `npm run dist:win` | Construit l'application Windows dans `release\` |
| `npm run dist:mac` | Construit `release/Kron-<version>-arm64.dmg` — **à lancer depuis un Mac Apple Silicon** |

> Le `.dmg` ne peut pas être construit ailleurs que sur un Mac : macOS exige au minimum une signature locale, qui ne peut être posée que par `codesign`.

## Premiers pas

1. Vérifiez en haut de l'écran que **Ollama** et **MCP** sont au vert.
2. Dans **Paramètres**, vérifiez les **dossiers autorisés** (Documents et Bureau par défaut).
3. Ouvrez **Chat**, choisissez un mode et posez votre question.
4. L'IA peut lire et modifier vos fichiers dans les dossiers autorisés. Chaque action sensible (suppression, déplacement, commande) vous demandera confirmation.

## Design : maquettes web, écrans mobiles et visuels

La section **Design** fait produire au modèle du code fini — HTML/CSS ou SVG — à partir d'une description en français. Trois modes :

| Mode | Ce que ça produit | Aperçu |
|---|---|---|
| **🖼️ Maquette web** | Une page complète en un seul fichier HTML : en-tête, sections, pied de page, responsive. | Rendue en **1280 px**, comme sur un vrai écran, puis réduite pour tenir dans le cadre. Boutons **Ordinateur / Tablette / Mobile** pour vérifier la page aux trois largeurs. |
| **📱 Écran mobile** | Un écran d'application au format **iPhone (390 × 844)** ou **Android (412 × 915)** : barre d'état, en-tête, contenu qui défile, barre d'onglets, barre d'accueil. Les codes du système sont imposés au modèle (police, hauteurs de barres, Material 3 côté Android, grand titre côté iOS). | Affiché **à la taille réelle, dans un châssis de téléphone**. |
| **✒️ Visuel SVG** | Logos, jeux d'icônes, bannières, affiches, en vectoriel. | Centré dans le cadre ; export **PNG** possible. |

Le reste s'applique aux trois modes :

- **Charte graphique imposée.** Cinq chartes (Sobre et pro, Sombre technique, Chaleureux, Contrasté, Doux). Chaque rôle de couleur est nommé un par un dans la consigne — fond, cartes, texte, texte secondaire, accent, texte sur accent — sinon un petit modèle invente l'affectation et sort un thème inversé.
- **Historique des versions.** Chaque création s'ajoute à la suite : `‹ v2/3 ›` pour revenir en arrière. Une retouche ratée ne détruit plus le résultat précédent.
- **Retouche de l'existant.** Cochez *retoucher l'existant* pour repartir du résultat affiché au lieu de recommencer de zéro.
- **Ouvrir en grand.** Une fenêtre séparée à taille réelle, sans JavaScript ni accès à l'application.
- **Vue code**, **Copier**, **Enregistrer** en `.html`, `.svg` ou `.png`.
- **Modèle de départ** : celui que vous avez réglé pour *Programmation*, pas celui du chat, qui est souvent le modèle « Rapide ».

Un modèle local de 7 à 9 milliards de paramètres donne un résultat correct mais simple, et met plusieurs minutes. Pour du design, une API en ligne fait nettement mieux : voir **Connecteurs IA** plus bas.

### Ce que l'aperçu ne peut pas faire sortir de votre machine

L'aperçu est un cadre **bac à sable** : pas de script, aucun accès à l'application. Avant affichage, Kron retire du code produit tout ce qui appellerait le réseau — scripts et feuilles de style distants, polices importées, cadres imbriqués, images distantes et images de fond en CSS (remplacées par un bloc gris). Ce qui a été retiré vous est annoncé.

### Pendant la création, on voit ce qui se passe

Un modèle local met de quelques secondes à plusieurs minutes à écrire une page. Kron affiche donc, pendant toute la création :

- un **compteur de secondes**, et ce que fait le modèle (chargement en mémoire, réflexion, écriture) ;
- le **raisonnement** des modèles qui en produisent (`qwen3`…), dans un bloc à part — jamais mélangé au code ;
- un **avertissement** quand le modèle choisi tourne à 100 % processeur, car la création prendra alors plusieurs minutes.

Pour le Design, Kron **coupe le raisonnement** des modèles qui en font : on veut du HTML, pas une réflexion. Un modèle qui n'en produit pas n'est pas affecté.

Le bouton **Arrêter** rend la main immédiatement : si la page était déjà commencée, elle est conservée, marquée incomplète ; sinon Kron dit simplement « Création arrêtée ». Plus de message technique.

> **Un modèle trop gros pour la machine ne devient pas plus rapide.** Si `ollama ps` affiche `100% CPU` (visible dans **Performances système**), le modèle tourne sur le processeur. Un modèle de 24 milliards de paramètres demande alors 20 à 40 minutes pour une maquette. Dans ce cas, prenez un modèle de 7 à 8 milliards, ou un connecteur en ligne.

### Quand le modèle s'emballe

Un petit modèle part parfois en boucle : une image encodée en base64 interminable, ou la même règle CSS répétée des centaines de fois. La consigne interdit désormais les images encodées, et Kron **arrête la création** dès qu'il détecte une répétition ou une réponse démesurée, en gardant ce qui est déjà écrit. Vous pouvez aussi cliquer sur **Arrêter** à tout moment.

## Recherche dans un projet par le sens

En mode **Code**, après avoir choisi le dossier du projet, cliquez sur **Indexer**. Kron découpe les fichiers texte du projet en passages et calcule pour chacun un vecteur avec un modèle d'embedding Ollama, sur votre machine. Ensuite :

- chaque demande est accompagnée des 3 passages les plus proches, sans pièce jointe à ajouter ;
- l'IA dispose de l'outil `search_project` pour chercher elle-même (« où est gérée la connexion ? ») ;
- un nouveau clic sur le bouton met l'index à jour : seuls les fichiers modifiés sont recalculés.

Il faut d'abord télécharger le modèle d'embedding dans **Modèles** : `nomic-embed-text` (~270 Mo) par défaut, modifiable dans **Paramètres**. Sont ignorés : `node_modules`, `dist`, `build`, les dossiers cachés (`.git`…), les fichiers binaires et ceux de plus de 256 Ko. L'index est rangé dans le dossier de données de Kron, jamais dans votre projet.

## Question rapide

Le raccourci global (`Ctrl+Maj+Espace` par défaut) ouvre une petite fenêtre au-dessus de l'application en cours. Si vous venez de copier du texte, Kron propose de le joindre : copiez un message d'erreur ou un paragraphe, appuyez sur le raccourci, puis demandez « explique » ou « traduis ». La réponse vient du modèle du mode Rapide. **Échap** ou un clic ailleurs referme la fenêtre ; **Ouvrir dans Kron** reprend la conversation dans la fenêtre principale. Le raccourci se change dans **Paramètres → Question rapide** (vide = désactivé).

## Annuler toute une tâche

Sous chaque réponse de l'agent qui a modifié des fichiers, le bouton **Annuler toute la tâche** défait d'un coup ses créations, modifications et déplacements, de la plus récente à la plus ancienne : un fichier modifié trois fois revient à son état d'avant la tâche. Deux limites : les commandes lancées (PowerShell, zsh) ne peuvent pas être annulées, et les suppressions sont à restaurer depuis la Corbeille. Le bilan affiché les liste.

## Lire une capture d'écran

Collez une capture (`Ctrl+V` dans la zone de saisie) ou joignez un PNG/JPEG avec **Joindre**, puis demandez « que dit cette erreur ? ». Si le modèle du chat ne sait pas lire les images, un modèle de vision Ollama transcrit d'abord le texte de l'image (`qwen2.5vl:3b` par défaut, ~3,2 Go, à télécharger dans **Modèles** ; modifiable dans **Paramètres**). Le texte lu rejoint la demande : n'importe quel modèle, et l'agent avec ses outils, peut s'en servir. L'image elle-même n'est pas gardée dans l'historique. La **question rapide** propose aussi l'image copiée (capture faite avec `Win+Maj+S` ou `⌘⌃⇧4`).

## Dictée vocale

Le bouton **🎤 Dicter** du chat enregistre votre voix et la transcrit sur votre machine avec [whisper.cpp](https://github.com/ggml-org/whisper.cpp) : rien ne part sur Internet. À installer une fois :

- **macOS** : `brew install whisper-cpp` ;
- **Windows** : l'archive `whisper-bin-x64.zip` des versions publiées de whisper.cpp, puis indiquez `whisper-cli.exe` dans **Paramètres → Dictée vocale** ;
- un modèle, par exemple `ggml-base.bin` (~150 Mo) ou `ggml-small.bin` (~480 Mo, plus précis), téléchargé depuis [huggingface.co/ggerganov/whisper.cpp](https://huggingface.co/ggerganov/whisper.cpp) et placé dans le dossier ouvert par **Ouvrir le dossier des modèles**.

La langue parlée se règle au même endroit (français par défaut). Un enregistrement dure 10 minutes au plus.

## Modèles de demandes

Le bouton **Modèles** du chat liste des demandes réutilisables : « Revue de code », « Écrire des tests », « Traduire »… Un mot entre accolades devient une variable : `Fais la revue de {fichier}` affiche un champ *fichier* à remplir avant d'insérer la demande. Écrivez une demande puis **Enregistrer la demande** pour créer la vôtre.

## Tâches planifiées

Dans **Paramètres → Tâches planifiées**, une tâche envoie une demande à l'IA à heure fixe, certains jours : par exemple chaque matin à 9 h, « Lance `git log --since=yesterday` dans mon projet et résume les changements ». Le résultat arrive dans l'historique (titre ⏰) avec une notification. En mode **Agent**, les actions sensibles attendent toujours votre accord. Les tâches tournent tant que Kron est ouvert ; une tâche manquée parce que Kron était fermé est lancée à la réouverture, une seule fois. **Lancer** l'exécute tout de suite.

## Choisir ses modèles : conseiller et comparaison

Dans **Modèles** :

- le **Conseiller** part de la mémoire de l'ordinateur et propose, pour chaque usage (rapide, programmation, raisonnement, images), le modèle le plus capable qui tient à l'aise, ainsi que la taille de contexte conseillée (bouton **Appliquer**). Chaque modèle installé est marqué *fluide*, *limite* ou *trop gros*. Ce sont des estimations à partir de la taille du modèle, pas des mesures ;
- **Comparer deux modèles** pose la même question aux deux, l'un après l'autre pour qu'ils ne se partagent pas la mémoire, et affiche les réponses côte à côte avec le temps total, le délai avant le premier mot et les tokens par seconde.

## Conversations longues

Un modèle local lit une quantité de texte limitée (réglage **taille du contexte**). La jauge **Contexte ≈ %** au-dessus de la saisie montre la place occupée. Quand elle manque, Kron raccourcit les anciens résultats d'outils, puis remplace les plus anciens échanges par un résumé écrit par le modèle (ce qui ajoute un temps de calcul), et le signale sous la réponse. L'historique enregistré reste complet. Les chiffres sont des estimations.

## Répondre à un passage sélectionné

Dans une conversation, **sélectionnez du texte** (dans une réponse du modèle ou dans l'un de vos messages) puis **clic droit** : un menu apparaît.

| Choix | Effet |
|---|---|
| 💬 **Répondre à ce passage** | Le passage s'ajoute au-dessus de la zone de saisie comme une citation. Vous écrivez votre réponse, le modèle sait exactement de quelles phrases vous parlez. Vous pouvez citer jusqu'à 5 passages. |
| 🔍 Expliquer · ➕ Développer · 🧹 Reformuler · ✅ Vérifier | Envoi immédiat d'une demande courte portant sur ce seul passage. Votre brouillon en cours n'est pas touché. |
| 📋 Copier | Copie le passage. |

Dans la conversation, le message envoyé garde la citation affichée ; **un clic dessus** ramène au message d'origine, qui clignote un instant. Le modèle reçoit le passage dans un bloc `<quoted_passages>` placé avant votre texte ; la citation reste dans l'historique de cette question, sans être répétée aux messages suivants. Le texte que vous voyez et ce que vous avez tapé ne sont jamais modifiés.

## Skills et rtk : économiser des tokens

Un modèle local est limité par la vitesse de génération et par la taille du contexte. Deux outils s'attaquent à ça, sans rien changer à la sécurité.

### Skills : tapez `/` dans le chat

Un skill ajoute quelques lignes au prompt de la conversation. La liste s'affiche dès que vous tapez `/`.

| Commande | Effet |
|---|---|
| `/caveman` | Active le style télégraphique (niveau `full`). Une seconde fois : le désactive. |
| `/caveman lite` · `full` · `ultra` | Choisit le niveau. `lite` = concis, `full` = fragments sans politesses, `ultra` = abréviations et flèches. |
| `/caveman off` | Désactive. |
| `/caveman explique TCP` | Active puis envoie la suite du message. |

Le skill actif apparaît en pastille au-dessus de la zone de saisie : un clic change de niveau, ✕ le désactive. Il est enregistré avec la conversation.

Garde-fous à tous les niveaux : le code, les commandes, les chemins et les messages d'erreur restent **exacts** ; une négation, un nombre ou un nom de fichier n'est jamais supprimé ; les avertissements de sécurité, les actions destructrices, l'ordre des étapes et les questions posées à l'utilisateur ne sont **jamais** compressés ; la réponse reste dans votre langue.

L'idée vient du projet [caveman](https://github.com/JuliusBrussee/caveman) ; le texte du prompt est propre à Kron.

#### Ce que ça donne vraiment

Mesuré sur **qwen2.5-coder:7b**, Apple M3 Pro, 5 questions en français (réseau, commande shell, base de données, dépannage npm, écriture de code), `seed` fixe, mode ⚡ Rapide :

| Niveau | Tokens générés | Durée totale | Coût ajouté au prompt |
|---|---|---|---|
| sans skill | 1168 | 46,3 s | — |
| `lite` | 547 (**−53 %**) | 19,9 s (−57 %) | +140 tokens/message |
| `full` | 181 (**−85 %**) | 7,5 s (−84 %) | +185 tokens/message |
| `ultra` | 158 (**−86 %**) | 6,7 s (−86 %) | +213 tokens/message |

Reproduisez la mesure chez vous : `npm run bench:caveman` (ou `npm run bench:caveman llama3.1:8b`). Le script lit le prompt directement dans l'application, affiche le début de chaque réponse pour juger la qualité, et exige un Ollama joignable.

À lire avec ces réserves :

- **5 questions, un seul modèle, une seule graine.** C'est un ordre de grandeur, pas un banc d'essai.
- **Le vrai gain ici, c'est le temps.** En local les tokens ne coûtent rien ; ce sont les 46 s qui deviennent 7,5 s.
- **Le prompt grossit.** Environ +185 tokens à chaque message en `full`. Sur des réponses déjà très courtes, le skill peut coûter plus qu'il ne rapporte.
- **`ultra` n'apporte presque rien de plus que `full`** sur ce modèle (une seule réponse sur cinq plus courte), pour un prompt plus long.
- Les réglages du prompt viennent de cette mesure : la règle de langue a été ajoutée parce que le modèle glissait vers l'anglais, et la consigne « réponse, puis raison, puis étape suivante » a été **retirée** parce qu'elle poussait le modèle à écrire des sections « Pourquoi / Suivant », donc des réponses plus longues.

**Vos propres skills** : *Paramètres → Skills* (nom, description, instructions) ou, à la main, un dossier `<nom>/SKILL.md` dans le dossier `skills` de Kron (bouton « Ouvrir le dossier des skills »).

```markdown
---
name: revue-code
description: Relit le code et liste les bugs
---
Relis le code fourni. Liste les bugs probables par ordre de gravité, avec la ligne concernée.
```

Limites : 4 000 caractères par skill (un prompt long ralentit le premier token sur CPU), nom en minuscules, chiffres et tirets. Kron lit uniquement son propre dossier : il ne touche pas à `~/.claude` ni à la configuration d'un autre outil.

### rtk : des sorties de commandes plus courtes

[rtk](https://github.com/rtk-ai/rtk) (*Rust Token Killer*) est un petit programme qui condense la sortie de commandes comme `git status`, `git diff`, les tests ou `docker ps` : erreurs et essentiel gardés, le bruit en moins. Quand le modèle lance une de ces commandes en mode Assistant ou Code, Kron la passe par rtk et le modèle reçoit un texte bien plus court.

- **Kron n'installe rien.** S'il trouve `rtk`, il l'utilise ; sinon *Paramètres → rtk* affiche les commandes d'installation à lancer vous-même (`brew install rtk` ou `cargo install --git https://github.com/rtk-ai/rtk`), puis « Revérifier ».
- **Vérification** : un autre outil, « Rust Type Kit », porte aussi le nom `rtk`. Kron n'utilise le programme que si `rtk gain` répond, et le dit sinon.
- **La sécurité ne voit rien de différent** : confirmations et liste « auto-approuvées » s'appliquent à la commande **d'origine** ; le journal garde cette commande et note « via rtk ». La carte d'outil porte une pastille `rtk`.
- **Seules les commandes simples** de la liste sont réécrites : jamais de `|`, `;`, `&`, `>`, `$( )` ni de retour à la ligne. Liste modifiable dans les Paramètres (par défaut : `git status|log|diff|show|branch`, `docker ps|images|logs`, `pytest`, `cargo test|build|clippy`, `go test`, `jest`, `vitest`, `ruff check`, `gh pr|issue list`).
- La page **Outils MCP** exécute toujours la commande brute. Le bouton « Voir les économies » affiche `rtk gain`.
- Kron ne lance jamais `rtk init`, qui modifierait la configuration de Claude Code ou d'autres agents.

## Reverse engineering avec Ghidra

Kron ne réimplémente pas Ghidra : il appelle **`support/analyzeHeadless`**, l'analyseur en ligne de commande officiel fourni avec Ghidra, avec un script d'export écrit par Kron. Rien d'inventé, rien de réseau.

**Mise en place en un clic** — si Ghidra ou Java manquent, la page *Reverse Engineering* (et *Paramètres → Ghidra*) affiche un bandeau **« Installer Ghidra et Java »**. Après une confirmation qui détaille ce qui va être fait, Kron télécharge la dernière version officielle de Ghidra depuis le dépôt de la NSA (≈ 540 Mo, empreinte SHA-256 vérifiée) dans `~/Outils`, puis installe le JDK exigé avec Homebrew (`brew install openjdk@25`) ou winget. Kron lit la version de Java demandée dans la documentation de Ghidra et choisit tout seul le bon JDK parmi ceux installés.

**À la main** — installez [Ghidra](https://github.com/NationalSecurityAgency/ghidra/releases) (une archive à décompresser) et le JDK qu'il demande. Kron cherche l'installation dans les emplacements habituels ; sinon, indiquez le dossier dans *Paramètres → Ghidra* (celui qui contient `support/analyzeHeadless`).

**Utilisation** — dans *Reverse Engineering* : **Choisir un binaire…** puis **Décompiler**. Kron lance l'analyse (1 à 10 minutes selon la taille), affiche la progression, puis vous donne :

- le format, l'architecture, le compilateur et l'empreinte MD5 du fichier ;
- la liste des fonctions, les chaînes de caractères, et le **pseudo-code C** des plus grosses fonctions ;
- le choix d'analyser tout le binaire ou une fonction précise avec le modèle local ;
- l'export du pseudo-code et du rapport d'analyse.

**L'IA peut s'en servir elle-même.** Dès que Ghidra est détecté, quatre outils en lecture seule sont proposés au modèle dans le chat : `ghidra_analyze`, `ghidra_functions`, `ghidra_decompile` et `ghidra_strings`. Vous pouvez donc demander « analyse ce .exe et dis-moi s'il contacte le réseau ». Ces outils sont limités à vos dossiers autorisés, et le résultat est mis en cache : un binaire n'est analysé qu'une fois.

**Comparer deux versions** — **Ancienne version…**, **Nouvelle version…** puis **Comparer** : Ghidra décompile les deux binaires (ou reprend son cache), et Kron liste les fonctions ajoutées, supprimées et modifiées, avec le diff de chacune. Les adresses sont ignorées : une fonction qui a seulement bougé compte comme inchangée. **Faire expliquer les changements par l'IA** place les différences dans la zone d'analyse avec une consigne prête, pour comprendre ce que corrige une mise à jour. Seules les fonctions décompilées sont comparées (300 par défaut, réglable dans *Paramètres → Ghidra*).

Vous pouvez toujours coller du pseudo-code venu d'ailleurs (IDA, Hopper, Binary Ninja) dans la zone d'analyse, et ajouter un serveur MCP Ghidra tiers dans *Paramètres → Serveurs MCP*.

## Connecteurs IA : local par défaut, en ligne si vous le décidez

Kron fonctionne en local avec Ollama, et c'est le réglage de départ. Dans la section **Connecteurs IA** (dans le menu de gauche, juste au-dessus de *Paramètres*), vous pouvez ajouter une clé pour Anthropic, OpenAI, Mistral, Groq, OpenRouter, DeepSeek ou n'importe quel service compatible OpenAI. C'est surtout utile pour le Design : un modèle local de 7 à 9 milliards de paramètres produit un résultat correct mais simple, là où un gros modèle en ligne fait nettement mieux.

Ce que cela implique, dit clairement : **tout ce que vous envoyez à un service en ligne quitte votre ordinateur** et suit les conditions de ce service. Kron le signale dans l'interface dès que le moteur choisi n'est pas local. Tant qu'aucune clé n'est enregistrée et qu'aucun modèle Ollama Cloud n'est ajouté, rien ne sort de la machine.

**Ollama Cloud** : dans **Modèles**, vous pouvez ajouter `deepseek-v4.1-flash:1214-cloud` (DeepSeek V4.1 Flash). Il tourne sur les serveurs d'Ollama : rien à télécharger, mais il faut un compte (`ollama signin`), parfois des crédits ou un abonnement ([tarifs](https://ollama.com/plans)), et vos messages sont envoyés en ligne. Kron demande confirmation avant l'ajout, et ne choisit pas un modèle en ligne de lui-même tant qu'un modèle local est installé.

Les clés sont chiffrées par votre système (Trousseau sur macOS, DPAPI sur Windows), restent dans le processus principal, ne sont jamais transmises à l'interface ni à un modèle, et seules les adresses HTTPS sont acceptées. Si votre système ne propose pas de chiffrement, Kron vous le dit au lieu de le taire.

## Sécurité

- **Confirmations.** Suppressions, déplacements et commandes vous sont toujours soumis ; les écritures sont sauvegardées et annulables.
- **Dossiers autorisés** : pour les outils de fichiers, tout chemin extérieur est bloqué, liens symboliques compris. Une commande auto-approuvée qui sort de ces dossiers, ou dont les arguments sont ambigus (variables, jokers, parenthèses, `--output`…), redemande confirmation. Une commande que vous confirmez n’est pas limitée aux dossiers autorisés.
- **Confirmation avec aperçu** (diff, commande, fichiers concernés) pour les écritures, suppressions, déplacements, commandes et arrêts de processus. Les commandes **admin** et **irréversibles** sont signalées en rouge.
- **Suppression = Corbeille Windows**, jamais définitive.
- **Annulation** : chaque fichier modifié est sauvegardé avant l'écriture ; créations et déplacements sont annulables.
- **Journal** de toutes les actions : `%APPDATA%\KronAi\logs\journal.jsonl`.
- **Anti-injection** : le contenu des fichiers est traité comme des données, pas comme des ordres. Une commande composée (`; | & >`) n'est jamais auto-approuvée.
- **Rien ne sort de votre PC** tant que vous n'utilisez ni connecteur en ligne ni modèle Ollama Cloud : Ollama est forcé sur `localhost`, la lecture d'URL est bloquée, les serveurs MCP communiquent par stdio (aucun port ouvert) et la télémétrie de Desktop Commander est désactivée.
- **Aperçus de design isolés** : cadre bac à sable, sans script ni accès à l'application, et tout ce qui appellerait le réseau est retiré du code produit avant affichage.
- **Clés d'API chiffrées** : les clés des services en ligne sont chiffrées par le système (`safeStorage`) et ne sont jamais transmises à l'interface ni au modèle.
- **Vos configurations existantes ne sont pas touchées** : Kron n'écrit ni dans la config d'Ollama ni dans celle de Claude Code.

## Bon à savoir

- **La fenêtre retrouve sa taille.** Position, dimensions et état agrandi sont enregistrés à la fermeture et restaurés au lancement suivant (dans `window.json`, à côté de vos réglages). Si l'écran utilisé n'est plus branché, la fenêtre revient au centre de l'écran principal.

- **Vitesse** : sans carte graphique compatible, Ollama calcule sur le processeur. Les petits modèles (`qwen2.5:3b`) répondent bien plus vite que les 7-8 milliards de paramètres. Le mode **Rapide** désactive les outils pour répondre au plus vite.
- **DeepSeek Coder** n'a pas d'appel d'outils natif dans Ollama : Kron utilise un protocole texte, moins fiable. Il reste excellent pour le Reverse Engineering ; pour les tâches qui modifient des fichiers, préférez `qwen2.5-coder:7b`.
- **Mémoire** : un seul modèle est gardé en RAM à la fois (l'ancien est déchargé au changement).
- **Ghidra** : l'analyse d'un gros binaire est longue et gourmande en mémoire. Réglez le nombre maximum de fonctions décompilées et le délai dans *Paramètres → Ghidra*.
- **Diagnostic** : `scripts\diagnostic.ps1` (Windows) ou `sh scripts/diagnostic.sh` (macOS/Linux) vérifie votre installation en lecture seule.

## Architecture

```
src/
  main/        Processus Electron (Node)
    ollama.ts    API Ollama (tags, ps, show, chat en streaming, pull, delete)
    mcp.ts       Client MCP officiel (@modelcontextprotocol/sdk), stdio, multi-serveurs
    security.ts  Dossiers autorisés, classification des risques, diff
    agent.ts     Boucle agent : modèle → outils → résultats → modèle
    skills.ts    Skills « / » (caveman, SKILL.md personnalisés)
    rtk.ts       Détection et réécriture de commandes via rtk
    journal.ts   Journal, sauvegardes, annulation
    system.ts    CPU/RAM (systeminformation), GPU (WMI sous Windows, ioreg sous macOS)
    re.ts        Reverse engineering (découpage + synthèse)
    ghidra.ts    Détection de Ghidra, analyzeHeadless, script d'export, cache
    setup.ts     Détection / installation / démarrage d'Ollama
  preload/     Pont IPC sécurisé (contextIsolation, sandbox)
  renderer/    Interface React
scripts/       Build, tests, diagnostic
```

Stack : Electron, React, TypeScript, Vite, SDK MCP officiel.

## Avertissement

Kron donne à une IA la possibilité d'agir sur votre ordinateur. Limitez les dossiers autorisés, et relisez les aperçus avant de confirmer. Les modèles locaux peuvent se tromper.

---

<div align="center">
Fait par <strong>Andy Grava</strong> · AppMaker Studio
</div>
