// Remplace le module electron pour tester le backend sous Node.
const fs = require('fs'); const path = require('path'); const os = require('os');
const root = process.env.KRON_TEST_DIR;
module.exports = {
  // Raccourcis globaux : « Ctrl+Pris » est déjà utilisé par une autre application, un nom inconnu est invalide.
  globalShortcut: { register: (acc) => { if (/Inconnu/.test(acc)) throw new Error('invalid accelerator'); return !/Pris/.test(acc); }, unregister: () => {}, unregisterAll: () => {} },
  // Un seul écran 1920x1080 pour les tests de mémorisation de la fenêtre.
  screen: {
    getPrimaryDisplay: () => ({ workArea: { x: 0, y: 0, width: 1920, height: 1080 } }),
    getAllDisplays: () => [{ workArea: { x: 0, y: 0, width: 1920, height: 1080 } }],
  },
  // Pas de trousseau dans les tests : providers.ts doit alors marquer la clé comme non chiffrée.
  safeStorage: { isEncryptionAvailable: () => false, encryptString: (s) => Buffer.from(s), decryptString: (b) => b.toString() },
  shell: { openExternal: () => {} },
  app: { getPath: (n) => path.join(root, 'userdata'), getAppPath: () => process.cwd(), getVersion: () => '1.0.0-test' },
  shell: { trashItem: async (p) => { const t = path.join(root, 'trash'); fs.mkdirSync(t, { recursive: true }); fs.renameSync(p, path.join(t, path.basename(p) + '.' + Date.now())); }, openPath: async () => '', showItemInFolder: () => {}, openExternal: async () => {} },
};
