import type { MailSourceView } from '@/api/client'
import type { MailboxDialogState } from '@/components/Mailboxes'

/**
 * Qué abre «Conectar el correo» en «Respuestas»: el primer buzón de correo (activo antes que
 * pausado) con las respuestas activadas, o añadir uno nuevo si no hay ninguno.
 */
export function repliesDialog(sources: MailSourceView[]): MailboxDialogState {
  const imap = sources.filter((s) => s.kind === 'imap')
  const source = imap.find((s) => s.enabled) ?? imap[0]
  return source ? { mode: 'edit', source, replies: true } : { mode: 'add', replies: true }
}
