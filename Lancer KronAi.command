#!/bin/sh
# Lance KronAi sur macOS (compile puis ouvre l'application).
# Double-cliquez sur ce fichier. Si macOS refuse, exécutez une fois :
#   chmod +x "Lancer KronAi.command"
cd "$(dirname "$0")" || exit 1

if ! command -v node >/dev/null 2>&1; then
  echo "Node.js est introuvable. Installez-le depuis https://nodejs.org (version 20 ou plus)."
  echo "Appuyez sur Entrée pour fermer."
  read -r _
  exit 1
fi

if [ ! -d node_modules ]; then
  echo "Première utilisation : installation des dépendances…"
  npm install || { echo "Échec de npm install."; read -r _; exit 1; }
fi

npm start || {
  echo ""
  echo "Échec du lancement. Lancez le diagnostic : sh scripts/diagnostic.sh"
  read -r _
  exit 1
}
