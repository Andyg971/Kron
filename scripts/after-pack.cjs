// Signature ad-hoc de l'application macOS après empaquetage.
//
// Pourquoi : l'application n'est pas signée avec un certificat Apple (identity: null).
// Electron arrive pourtant avec sa propre signature ad-hoc, que nos fichiers invalident.
// macOS voit alors une signature incohérente et déclare l'application « endommagée » :
// au premier lancement il propose de la mettre à la corbeille, et le contournement
// habituel ne marche pas dans ce cas.
//
// Une signature ad-hoc appliquée à la fin rend la signature cohérente. L'application
// reste non signée par un développeur identifié — macOS affiche un avertissement au
// premier lancement, ce qui est normal et contournable — mais elle n'est plus rejetée
// comme endommagée.
const { execFileSync } = require('node:child_process');
const path = require('node:path');

exports.default = async function afterPack(context) {
  if (context.electronPlatformName !== 'darwin') return;
  const app = path.join(context.appOutDir, `${context.packager.appInfo.productFilename}.app`);
  execFileSync('codesign', ['--force', '--deep', '--sign', '-', app], { stdio: 'inherit' });
  // Échoue bruyamment plutôt que de livrer une application que macOS mettra à la corbeille.
  execFileSync('codesign', ['--verify', '--verbose=2', app], { stdio: 'inherit' });
  console.log('  • signature ad-hoc appliquée et vérifiée');
};
