// Vérifie que Node.js est assez récent, avant d'installer ou de lancer Kron.
// Electron et Desktop Commander exigent Node 22.12 : en dessous, l'échec est obscur.
// Syntaxe volontairement ancienne : ce fichier doit s'exécuter sur un vieux Node.
// La version minimale est lue dans package.json (« engines.node »).
var min = require('../package.json').engines.node.replace(/[^0-9.]/g, '')
var a = process.versions.node.split('.').map(Number)
var b = min.split('.').map(Number)
if (a[0] < b[0] || (a[0] === b[0] && a[1] < b[1])) {
  console.error('Node.js ' + process.versions.node + ' est trop ancien : Kron demande la version ' + min + ' ou plus.')
  console.error('Installez la version LTS depuis https://nodejs.org, puis relancez.')
  process.exit(1)
}
