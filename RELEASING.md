# Publier une version de KronAi

Les utilisateurs sont prévenus d'une nouvelle version dès qu'une **Release** plus récente existe sur GitHub : c'est elle que le bandeau de mise à jour interroge.

1. Augmentez `version` dans `package.json` (ex. `1.4.0`), puis `git push`.
2. Construisez les installateurs **sur chaque système** (un `.dmg` ne se construit que sur un Mac) :
   - Windows : `npm run dist:win` → un `.exe` d'installation dans `release/`. **Renommez-le `Installer-KronAi.exe`** : c'est le nom que le bouton du README attend.
   - Mac Apple Silicon : `npm run dist:mac` → `release/KronAi-<version>-arm64.dmg`
3. Sur GitHub : **Releases → Draft a new release**
   - *Choose a tag* : saisissez `v<version>` (ex. `v1.4.0`), *Create new tag on publish*
   - Titre : `KronAi <version>` ; décrivez les nouveautés
   - Glissez les fichiers `.exe` et `.dmg` dans la zone « Attach binaries »
   - **Publish release** (pas « Save draft » ni « pre-release » : le bandeau les ignore)
4. Le bouton de téléchargement du README (`/releases/latest/download/…`) pointe automatiquement vers la dernière Release.

Le bandeau choisit le fichier selon le système : `…arm64.dmg` sur Mac Apple Silicon, un `.exe` dont le nom contient `Setup` ou `Install` sous Windows (`Installer-KronAi.exe` convient).
