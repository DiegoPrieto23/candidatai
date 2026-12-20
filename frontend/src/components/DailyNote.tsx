import { ArrowsClockwiseIcon, DotsThreeIcon } from '@phosphor-icons/react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { useDailyNote } from '@/lib/dailyNote'

/**
 * La nota de ánimo del día, en la línea de la fecha de Inicio: no añade altura ni quita sitio a lo
 * que toca hoy. «Otra» hasta tres veces al día; el menú la oculta hoy o la apaga (se enciende de
 * nuevo desde la barra lateral).
 */
export function DailyNote() {
  const { t } = useTranslation('home', { keyPrefix: 'dailyNote' })
  const { t: tNotes } = useTranslation('encouragement')
  const list: unknown = tNotes('notes', { returnObjects: true })
  const notes = typeof list === 'object' && list !== null ? Object.values(list as Record<string, string>) : []
  const { index, visible, canAnother, another, hideToday, turnOff } = useDailyNote(notes.length)
  const note = notes[index]
  if (!visible || !note) return null

  return (
    <>
      <span aria-hidden>·</span>
      {/* La frase se parte si no cabe; las acciones, a su derecha: nunca una línea solo para ellas. */}
      <span className="min-w-0 flex-1 italic">
        <span className="sr-only">{t('label')}: </span>
        {note}
      </span>
      <span className="-my-1 flex shrink-0 items-center">
        {canAnother && (
          <Button
            variant="ghost"
            size="sm"
            onClick={another}
            aria-label={t('anotherAria')}
            className="h-6 gap-1 px-1.5 text-xs font-normal text-muted-foreground"
          >
            <ArrowsClockwiseIcon className="size-3.5" />
            {t('another')}
          </Button>
        )}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="sm" aria-label={t('menu')} className="h-6 px-1.5 text-muted-foreground">
              <DotsThreeIcon className="size-4" weight="bold" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="max-w-xs">
            <DropdownMenuItem onSelect={hideToday}>{t('hideToday')}</DropdownMenuItem>
            <DropdownMenuItem onSelect={turnOff} className="flex-col items-start gap-0.5">
              {t('turnOff')}
              <span className="text-xs text-muted-foreground">{t('turnOffHint')}</span>
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </span>
    </>
  )
}
