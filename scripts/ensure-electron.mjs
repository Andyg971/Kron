// Garantit que le binaire d'Electron est présent.
// Pourquoi : Electron télécharge son exécutable dans un script « postinstall ».
// Les npm récents bloquent ces scripts par défaut (« npm warn install-scripts »),
// donc node_modules/electron existe mais node_modules/electron/dist est vide.
import { existsSync, readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const dir = join(root, 'node_modules', 'electron')

function binaryPath() {
  try {
    const rel = readFileSync(join(dir, 'path.txt'), 'utf8').trim()
    const full = join(dir, 'dist', rel)
    return existsSync(full) ? full : null
  } catch {
    return null
  }
}

if (!existsSync(join(dir, 'package.json'))) {
  console.error("Le paquet « electron » est absent : lancez d'abord « npm install ».")
  process.exit(1)
}

if (!binaryPath()) {
  console.log("Téléchargement du moteur Electron (une seule fois, ~100 Mo)...")
  const r = spawnSync(process.execPath, [join(dir, 'install.js')], { stdio: 'inherit', cwd: dir })
  if (r.status !== 0 || !binaryPath()) {
    console.error("Impossible de télécharger Electron. Vérifiez votre connexion (ou le proxy / l'antivirus) puis relancez.")
    process.exit(1)
  }
}
console.log('Electron prêt.')
