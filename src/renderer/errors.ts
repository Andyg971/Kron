/**
 * Message d'erreur lisible. Electron préfixe toute erreur IPC par « Error invoking remote method
 * 'canal': », ce que l'utilisateur n'a pas à lire, et une annulation n'est pas une panne.
 * Ce fichier ne touche à rien du navigateur : il est testé directement sous Node.
 */
export function cleanError(e: any): string {
  let m = String(e?.message || e || 'Erreur inconnue');
  m = m.replace(/^Error invoking remote method '[^']*':\s*/, '').replace(/^(Error|AbortError):\s*/, '');
  if (/operation was aborted|The user aborted|AbortError/i.test(m)) return 'Opération arrêtée.';
  return m.trim() || 'Erreur inconnue';
}
