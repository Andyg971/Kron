// Export d'une conversation en Markdown : lisible tel quel, sans les détails internes (prompts, sorties d'outils brutes).
import type { Conversation, ToolCallRecord } from './types';

const MODE_LABEL: Record<Conversation['mode'], string> = { fast: 'Rapide', chat: 'Agent', code: 'Code', reason: 'Raisonnement', reverse: 'Reverse Engineering' };

function toolLine(c: ToolCallRecord): string {
  const a = c.args || {};
  const target = a.command || a.path || a.file_path || a.source || a.query || '';
  return `- \`${c.name}\`${target ? ` ${String(target).replace(/`/g, "'").slice(0, 160)}` : ''} (${c.status})`;
}

/** Nom de fichier sûr sur Windows et macOS. */
export function exportFileName(c: Conversation): string {
  const base = c.title.replace(/[\\/:*?"<>|\r\n]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60) || 'conversation';
  return `${base}.md`;
}

export function conversationToMarkdown(c: Conversation): string {
  const out = [
    `# ${c.title}`,
    '',
    `> Kron · mode ${MODE_LABEL[c.mode] ?? c.mode} · ${c.model}${c.projectFolder ? ` · projet \`${c.projectFolder}\`` : ''} · ${new Date(c.createdAt).toLocaleString('fr-FR')}`,
    '',
  ];
  for (const m of c.messages) {
    if (m.role === 'user') {
      out.push('## Vous', '');
      for (const q of m.quotes || []) out.push(`> ${q.text.replace(/\n/g, '\n> ')}`, '');
      out.push(m.content, '');
      if (m.attachments?.length) out.push(`*Pièces jointes : ${m.attachments.map((a) => a.name).join(', ')}*`, '');
    } else if (m.role === 'assistant') {
      if (!m.content && !m.toolCalls?.length && !m.error) continue;
      out.push(`## Kron${m.model ? ` (${m.model})` : ''}`, '');
      if (m.content) out.push(m.content, '');
      if (m.toolCalls?.length) out.push('Actions :', ...m.toolCalls.map(toolLine), '');
      if (m.error) out.push(`**Erreur :** ${m.error}`, '');
    }
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n';
}
