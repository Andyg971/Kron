#!/bin/sh
# Lance Kron sur macOS depuis les sources.
# La fenêtre du Terminal se ferme dès que l'application est ouverte.
# Double-cliquez sur ce fichier. Si macOS refuse, exécutez une fois :
#   chmod +x "Lancer KronAi.command"
cd "$(dirname "$0")" || exit 1

fail() {
  echo ""
  echo "$1"
  echo "Diagnostic : sh scripts/diagnostic.sh"
  echo "Appuyez sur Entrée pour fermer."
  read -r _
  exit 1
}

command -v node >/dev/null 2>&1 || fail "Node.js est introuvable. Installez-le depuis https://nodejs.org (version 22.12 ou plus)."
node scripts/check-node.cjs || fail "Version de Node.js trop ancienne."

if [ ! -d node_modules ]; then
  echo "Première utilisation : installation des dépendances…"
  npm install || fail "Échec de npm install."
fi

# Le binaire Electron est téléchargé à part : sans lui, « electron . » échoue.
[ -d node_modules/electron/dist ] || node node_modules/electron/install.js || fail "Téléchargement d'Electron impossible."

echo "Compilation…"
npm run build || fail "Échec de la compilation."

echo "Ouverture de Kron…"
ELECTRON="node_modules/electron/dist/Electron.app/Contents/MacOS/Electron"
[ -x "$ELECTRON" ] || fail "Electron est introuvable dans node_modules."
# Détaché du Terminal : fermer la fenêtre n'arrête pas l'application.
nohup "$ELECTRON" "$(pwd)" >/dev/null 2>&1 &
sleep 2

# Ferme la fenêtre du Terminal (sans quitter Terminal, s'il a d'autres fenêtres).
osascript -e 'tell application "Terminal" to close (every window whose name contains "Lancer KronAi")' >/dev/null 2>&1 &
exit 0
