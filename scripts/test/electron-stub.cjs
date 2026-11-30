// Remplace le module electron pour tester le backend sous Node.
const fs = require('fs'); const path = require('path'); const os = require('os');
const root = process.env.KRON_TEST_DIR;
module.exports = {
  app: { getPath: (n) => path.join(root, 'userdata'), getAppPath: () => process.cwd(), getVersion: () => '1.0.0-test' },
  shell: { trashItem: async (p) => { const t = path.join(root, 'trash'); fs.mkdirSync(t, { recursive: true }); fs.renameSync(p, path.join(t, path.basename(p) + '.' + Date.now())); }, openPath: async () => '', showItemInFolder: () => {}, openExternal: async () => {} },
};
