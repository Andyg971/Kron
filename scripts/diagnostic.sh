#!/bin/sh
# Kron — diagnostic de l'environnement macOS / Linux.
# Lecture seule : ce script ne modifie AUCUNE configuration (Ollama, Desktop Commander, Claude Code).
# Lancement :  sh scripts/diagnostic.sh

G='\033[32m'; Y='\033[33m'; R='\033[31m'; C='\033[36m'; Z='\033[0m'
ok()   { printf "  ${G}[OK]${Z}   %s\n" "$1"; }
warn() { printf "  ${Y}[!!]${Z}   %s\n" "$1"; }
err()  { printf "  ${R}[KO]${Z}   %s\n" "$1"; }
title(){ printf "\n${C}== %s ==${Z}\n" "$1"; }

title "Système"
if [ "$(uname)" = "Darwin" ]; then
  ok "macOS $(sw_vers -productVersion) ($(uname -m))"
  ok "CPU : $(sysctl -n machdep.cpu.brand_string 2>/dev/null || echo '?') — $(sysctl -n hw.ncpu) threads"
  ok "RAM : $(echo "$(sysctl -n hw.memsize) / 1073741824" | bc 2>/dev/null || echo '?') Go"
  ok "GPU : $(system_profiler SPDisplaysDataType 2>/dev/null | awk -F': ' '/Chipset Model/{print $2; exit}' || echo '?')"
else
  ok "$(uname -sr) ($(uname -m))"
  ok "CPU : $(nproc 2>/dev/null || echo '?') threads"
fi

title "Node.js (nécessaire pour installer et lancer Kron)"
if command -v node >/dev/null 2>&1; then
  v=$(node -v)
  if node "$(dirname "$0")/check-node.cjs" 2>/dev/null; then ok "Node $v"; else err "Node $v — la version 22.12 ou plus est nécessaire (https://nodejs.org, LTS)"; fi
  command -v npm >/dev/null 2>&1 && ok "npm $(npm -v)" || err "npm introuvable"
else
  err "Node.js introuvable — https://nodejs.org"
fi

title "Ollama (exécute les modèles)"
if command -v ollama >/dev/null 2>&1; then
  ok "Binaire : $(command -v ollama) — $(ollama --version 2>&1 | head -1)"
else
  if [ -x /Applications/Ollama.app/Contents/Resources/ollama ]; then
    ok "Application installée : /Applications/Ollama.app (binaire absent du PATH)"
  else
    err "Ollama introuvable — https://ollama.com/download (ou : brew install --cask ollama)"
  fi
fi
if curl -fsS --max-time 4 http://127.0.0.1:11434/api/version >/dev/null 2>&1; then
  ok "API locale joignable : $(curl -fsS http://127.0.0.1:11434/api/version)"
  printf "  Modèles installés :\n"
  ollama list 2>/dev/null | sed -n '2,20p' | sed 's/^/    /' || warn "liste indisponible"
  printf "  Modèles chargés en mémoire :\n"
  ollama ps 2>/dev/null | sed -n '1,10p' | sed 's/^/    /' || true
else
  err "L'API Ollama ne répond pas sur 127.0.0.1:11434 — lancez l'application Ollama, ou « ollama serve »"
fi

title "Java et Ghidra (module reverse engineering, optionnels)"
if command -v java >/dev/null 2>&1; then
  jv=$(java -version 2>&1 | grep -i version | head -1)
  ok "Java : $jv"
else
  warn "Java introuvable — Ghidra a besoin d'un JDK récent (JDK 25 pour Ghidra 12) (facultatif si vous n'utilisez pas Ghidra)"
fi
found=''
for d in "$GHIDRA_INSTALL_DIR" /Applications/ghidra* "$HOME"/ghidra* /opt/ghidra* "$HOME"/Desktop/ghidra* "$HOME"/Desktop/Pentest/ghidra*; do
  [ -n "$d" ] && [ -f "$d/support/analyzeHeadless" ] && { found="$d"; break; }
done
if [ -n "$found" ]; then
  ok "Ghidra : $found ($(sed -n 's/^application.version=//p' "$found/Ghidra/application.properties" 2>/dev/null))"
else
  warn "Ghidra introuvable — facultatif. Renseignez son dossier dans Paramètres → Ghidra."
fi

title "Dossier de données Kron (lecture seule)"
APPDIR="$HOME/Library/Application Support/KronAi"
[ "$(uname)" = "Darwin" ] || APPDIR="$HOME/.config/KronAi"
if [ -d "$APPDIR" ]; then
  ok "$APPDIR"
  [ -f "$APPDIR/settings.json" ] && ok "settings.json présent" || warn "settings.json absent (créé au premier lancement)"
  [ -f "$APPDIR/logs/journal.jsonl" ] && ok "journal : $(wc -l < "$APPDIR/logs/journal.jsonl" | tr -d ' ') entrées" || true
else
  warn "$APPDIR absent — normal avant le premier lancement"
fi

printf "\nDiagnostic terminé. Aucune configuration n'a été modifiée.\n"
