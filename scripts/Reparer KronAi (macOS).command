#!/bin/sh
# ============================================================
#  Kron — réparation et mise à jour complète (macOS)
#  Double-cliquez sur ce fichier. Rien n'est supprimé en dehors
#  du dossier KronAi, et aucune configuration système n'est touchée.
# ============================================================
set -u

G='\033[32m'; Y='\033[33m'; R='\033[31m'; C='\033[36m'; B='\033[1m'; Z='\033[0m'
ok()    { printf "  ${G}✔${Z} %s\n" "$1"; }
warn()  { printf "  ${Y}!${Z} %s\n" "$1"; }
err()   { printf "  ${R}✘${Z} %s\n" "$1"; }
step()  { printf "\n${C}${B}== %s ==${Z}\n" "$1"; }
fin()   { printf "\nAppuyez sur Entrée pour fermer cette fenêtre."; read -r _; exit "${1:-0}"; }

printf "${B}Kron — réparation macOS${Z}\n"

# ---------- 0. Dossier du projet ----------
DIR="$(cd "$(dirname "$0")" && pwd)"
[ -f "$DIR/package.json" ] || DIR="$(dirname "$DIR")"          # script rangé dans scripts/
[ -f "$DIR/package.json" ] || DIR="$HOME/KronAi"
if [ ! -f "$DIR/package.json" ]; then
  err "Dossier KronAi introuvable. Placez ce script dans le dossier KronAi et relancez-le."
  fin 1
fi
ok "Dossier : $DIR"

# ---------- 1. Outils de base ----------
step "Outils de base"
BREW=""
for b in /opt/homebrew/bin/brew /usr/local/bin/brew; do [ -x "$b" ] && BREW="$b" && break; done
[ -z "$BREW" ] && command -v brew >/dev/null 2>&1 && BREW="$(command -v brew)"
if [ -n "$BREW" ]; then ok "Homebrew : $BREW"; else warn "Homebrew absent (https://brew.sh) — certaines étapes seront à faire à la main"; fi

if ! command -v node >/dev/null 2>&1; then
  if [ -n "$BREW" ]; then
    warn "Node.js absent, installation…"
    "$BREW" install node || { err "Échec de l'installation de Node.js"; fin 1; }
  else
    err "Node.js est nécessaire : installez-le depuis https://nodejs.org puis relancez ce script."
    fin 1
  fi
fi
ok "Node $(node -v) / npm $(npm -v)"

if ! command -v git >/dev/null 2>&1; then
  err "git est nécessaire. Lancez « xcode-select --install » puis relancez ce script."
  fin 1
fi

# ---------- 2. Mise à jour du code ----------
step "Mise à jour du code depuis GitHub"
if [ -d "$DIR/.git" ]; then
  if [ -n "$(git -C "$DIR" status --porcelain)" ]; then
    git -C "$DIR" stash push -u -m "avant réparation Kron" >/dev/null 2>&1 \
      && warn "Vos modifications locales ont été mises de côté (git stash pop pour les récupérer)"
  fi
  if git -C "$DIR" pull --ff-only 2>/dev/null; then
    ok "Code à jour : $(git -C "$DIR" describe --always)"
  else
    git -C "$DIR" fetch origin main >/dev/null 2>&1 && git -C "$DIR" reset --hard origin/main >/dev/null 2>&1 \
      && ok "Code réaligné sur GitHub : $(git -C "$DIR" describe --always)" \
      || warn "Mise à jour impossible — on continue avec le code présent"
  fi
else
  warn "Ce dossier n'est pas un clone git : le code ne sera pas mis à jour."
  warn "Pour avoir les dernières corrections : git clone https://github.com/Andyg971/Kron.git"
fi
VERSION=$(node -p "require('$DIR/package.json').version" 2>/dev/null || echo '?')
ok "Version : $VERSION"

# ---------- 3. Dépendances (corrige l'erreur MCP) ----------
step "Réinstallation propre des dépendances"
node "$DIR/scripts/check-node.cjs" || fin 1
printf "  Suppression de node_modules…\n"
rm -rf "$DIR/node_modules"
printf "  npm install (2 à 5 minutes la première fois)…\n"
if (cd "$DIR" && npm install --no-audit --no-fund); then
  ok "Dépendances installées"
  # Le binaire d'Electron est téléchargé à part ; s'il manque, « npm start » échoue.
  if [ ! -d "$DIR/node_modules/electron/dist" ]; then
    printf "  Téléchargement d'Electron…\n"
    (cd "$DIR" && node node_modules/electron/install.js) && ok "Electron prêt" || err "Téléchargement d'Electron échoué (réseau ?)"
  fi
else
  err "npm install a échoué — lisez les lignes ci-dessus (réseau ? espace disque ?)"
  fin 1
fi
if [ -f "$DIR/node_modules/@wonderwhy-er/desktop-commander/dist/index.js" ]; then
  ok "Desktop Commander présent"
else
  err "Desktop Commander manque toujours dans node_modules"
fi

# ---------- 3b. Diagnostic Desktop Commander ----------
step "Test de Desktop Commander"
LOG="$DIR/diagnostic-mcp.log"
{
  echo "=== Kron diagnostic MCP — $(date) ==="
  echo "macOS $(sw_vers -productVersion) $(uname -m)"
  echo "node $(node -v) / npm $(npm -v)"
  echo "electron $(node -p "require('$DIR/package.json').devDependencies.electron" 2>/dev/null)"
  echo "--- lancement de Desktop Commander comme Kron le fait ---"
  ELECTRON_RUN_AS_NODE=1 DESKTOP_COMMANDER_DISABLE_TELEMETRY=1 \
    "$DIR/node_modules/electron/dist/Electron.app/Contents/MacOS/Electron" \
    "$DIR/node_modules/@wonderwhy-er/desktop-commander/dist/index.js" </dev/null 2>&1 &
  DCPID=$!
  sleep 12
  kill "$DCPID" 2>/dev/null
  wait "$DCPID" 2>/dev/null
  echo "--- fin ---"
} > "$LOG" 2>&1
if grep -qiE "Cannot find|ERR_MODULE_NOT_FOUND|Error" "$LOG"; then
  err "Desktop Commander renvoie une erreur. Détail :"
  grep -iE "Cannot find|ERR_|Error" "$LOG" | head -5 | sed 's/^/      /'
  warn "Rapport complet : $LOG (envoyez-le-moi)"
else
  ok "Desktop Commander démarre correctement"
fi

# ---------- 5. Ghidra ----------
step "Ghidra"
GHIDRA=""
find_ghidra() {
  for base in "$HOME/Desktop" "$HOME/Documents" "$HOME/Downloads" "$HOME/Projets" "$HOME/dev" "$HOME/Developer" "$HOME/Outils" /Applications "$HOME"; do
    [ -d "$base" ] || continue
    found=$(find "$base" -maxdepth 4 -type d -name 'ghidra*' \
      \( -path '*/node_modules/*' -o -path '*/Library/*' \) -prune -o \
      -type d -name 'ghidra*' -print 2>/dev/null | while read -r d; do
        [ -f "$d/support/analyzeHeadless" ] && echo "$d" && break
      done | head -1)
    [ -n "$found" ] && echo "$found" && return 0
  done
  return 1
}
GHIDRA=$(find_ghidra || true)

if [ -n "$GHIDRA" ]; then
  ok "Ghidra trouvé : $GHIDRA"
else
  warn "Ghidra absent de ce Mac — téléchargement de la version officielle (~400 Mo)…"
  URL=$(curl -fsSL https://api.github.com/repos/NationalSecurityAgency/ghidra/releases/latest \
        | grep -oE 'https://[^"]+_PUBLIC_[0-9]{8}\.zip' | head -1)
  if [ -z "$URL" ]; then
    err "Lien de téléchargement introuvable. Prenez l'archive sur https://github.com/NationalSecurityAgency/ghidra/releases"
  else
    mkdir -p "$HOME/Outils"
    printf "  %s\n" "$(basename "$URL")"
    if curl -L --progress-bar -o "$HOME/Outils/ghidra.zip" "$URL"; then
      printf "  Décompression…\n"
      unzip -q -o "$HOME/Outils/ghidra.zip" -d "$HOME/Outils" && rm -f "$HOME/Outils/ghidra.zip"
      GHIDRA=$(find "$HOME/Outils" -maxdepth 2 -type d -name 'ghidra_*' | head -1)
      if [ -n "$GHIDRA" ] && [ -f "$GHIDRA/support/analyzeHeadless" ]; then
        chmod +x "$GHIDRA/support/analyzeHeadless" 2>/dev/null
        ok "Ghidra installé : $GHIDRA"
      else
        err "Décompression incomplète"
        GHIDRA=""
      fi
    else
      err "Téléchargement échoué (réseau ?)"
    fi
  fi
fi

# ---------- 5 bis. Java (la version dépend de celle de Ghidra) ----------
if [ -n "$GHIDRA" ]; then
  step "Java (nécessaire à Ghidra)"
  NEED=$(grep -oE 'Java [0-9]+ 64-bit' "$GHIDRA/docs/GettingStarted.md" 2>/dev/null | grep -oE '[0-9]+' | head -1)
  NEED=${NEED:-21}
  JAVA_OK=""
  for H in "/opt/homebrew/opt/openjdk@$NEED/libexec/openjdk.jdk/Contents/Home" "/usr/local/opt/openjdk@$NEED/libexec/openjdk.jdk/Contents/Home" \
           "/Library/Java/JavaVirtualMachines"/*/Contents/Home /opt/homebrew/opt/openjdk/libexec/openjdk.jdk/Contents/Home; do
    [ -x "$H/bin/java" ] || continue
    V=$("$H/bin/java" -version 2>&1 | grep -i version | head -1 | grep -oE '"[0-9]+' | tr -d '"')
    if [ -n "$V" ] && [ "$V" -ge "$NEED" ]; then JAVA_OK="JDK $V ($H)"; break; fi
  done
  if [ -n "$JAVA_OK" ]; then
    ok "Java adapté à Ghidra : $JAVA_OK"
  elif [ -n "$BREW" ]; then
    warn "Ghidra demande un JDK $NEED — installation d'OpenJDK $NEED (sans mot de passe administrateur)…"
    if "$BREW" install "openjdk@$NEED"; then ok "OpenJDK $NEED installé"; else err "Échec : installez un JDK $NEED depuis https://adoptium.net"; fi
  else
    err "Ghidra demande un JDK $NEED. Installez-le depuis https://adoptium.net (Temurin $NEED)."
  fi
fi

# ---------- 6. Enregistrer le chemin dans Kron ----------
if [ -n "$GHIDRA" ]; then
  step "Configuration de Kron"
  SETTINGS="$HOME/Library/Application Support/KronAi/settings.json"
  mkdir -p "$(dirname "$SETTINGS")"
  GHIDRA="$GHIDRA" SETTINGS="$SETTINGS" node -e '
    const fs = require("fs");
    const f = process.env.SETTINGS;
    let s = {};
    try { s = JSON.parse(fs.readFileSync(f, "utf8")); } catch {}
    s.ghidraPath = process.env.GHIDRA;
    fs.writeFileSync(f, JSON.stringify(s, null, 2));
  ' && ok "Chemin de Ghidra enregistré dans Kron" || err "Écriture des réglages impossible"
fi

# ---------- 7. Ollama ----------
step "Ollama"
if curl -fsS --max-time 4 http://127.0.0.1:11434/api/version >/dev/null 2>&1; then
  ok "Ollama répond : $(curl -fsS http://127.0.0.1:11434/api/version)"
elif [ -d /Applications/Ollama.app ]; then
  warn "Ollama installé mais arrêté — démarrage…"
  open -a Ollama && sleep 4 && ok "Ollama lancé"
else
  warn "Ollama absent : Kron vous proposera de l'installer au démarrage."
fi

# ---------- 8. Lancement ----------
step "Lancement de Kron"
printf "  Compilation puis ouverture…\n\n"
cd "$DIR" || fin 1
npm start
fin 0
