/** Modèle exécuté sur les serveurs d'Ollama (« …:cloud », « …:1214-cloud ») : les messages quittent l'ordinateur. */
export function isCloudModel(name: string): boolean {
  return /[:-]cloud$/i.test(name);
}
