import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import { Calendar, CalendarHeart, Heart, Trash2, X } from 'lucide-react'
import { useEffect, useState, type FormEvent } from 'react'
import {
  ChromeButton,
  CrystalIconButton,
  CrystalPillButton,
  CrystalTile,
  LiquidCrystalCard,
} from '../../../components/ui'
import { useLockBodyScroll } from '../../../hooks/useLockBodyScroll'

export interface AnniversaryModalProps {
  isOpen: boolean
  onClose: () => void
  currentAnniversaryDate?: string | null
  partnerName?: string
  onSave: (anniversaryDate: string | null) => Promise<unknown>
  isSaving: boolean
  saveError?: unknown
}

function getTodayLocalIso(): string {
  const now = new Date()
  const year = now.getFullYear()
  const month = String(now.getMonth() + 1).padStart(2, '0')
  const day = String(now.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

function normalizeDateInput(value?: string | null): string {
  if (!value) return ''
  const match = value.match(/^(\d{4}-\d{2}-\d{2})/)
  return match ? match[1] : ''
}

function formatDisplayAnniversaryDate(isoDate: string): string | null {
  const match = isoDate.match(/^(\d{4})-(\d{2})-(\d{2})$/)
  if (!match) return null
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  const date = new Date(year, month - 1, day)
  if (
    date.getFullYear() !== year ||
    date.getMonth() !== month - 1 ||
    date.getDate() !== day
  ) {
    return null
  }
  return date.toLocaleDateString('es-MX', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  })
}

function computeDaysFromIso(isoDate: string): number | null {
  const match = isoDate.match(/^(\d{4})-(\d{2})-(\d{2})$/)
  if (!match) return null
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  const start = new Date(year, month - 1, day)
  if (
    start.getFullYear() !== year ||
    start.getMonth() !== month - 1 ||
    start.getDate() !== day
  ) {
    return null
  }
  const now = new Date()
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const diffDays = Math.floor((today.getTime() - start.getTime()) / 86_400_000)
  if (diffDays < 0) return null
  return Math.max(1, diffDays)
}

interface AnniversaryModalBodyProps {
  onClose: () => void
  currentAnniversaryDate?: string | null
  partnerName?: string
  onSave: (anniversaryDate: string | null) => Promise<unknown>
  isSaving: boolean
  saveError?: unknown
}

function AnniversaryModalBody({
  onClose,
  currentAnniversaryDate,
  partnerName,
  onSave,
  isSaving,
  saveError,
}: AnniversaryModalBodyProps) {
  const shouldReduceMotion = Boolean(useReducedMotion())
  const todayIso = getTodayLocalIso()
  const normalizedCurrent = normalizeDateInput(currentAnniversaryDate)

  const [dateValue, setDateValue] = useState(normalizedCurrent)
  const [localError, setLocalError] = useState<string | null>(null)

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isSaving) {
        onClose()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [isSaving, onClose])

  const previewDays = dateValue ? computeDaysFromIso(dateValue) : null
  const formattedDate = dateValue ? formatDisplayAnniversaryDate(dateValue) : null
  const displayPartner = partnerName || 'tu pareja'

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setLocalError(null)

    if (!dateValue) {
      setLocalError('Selecciona una fecha para guardar su aniversario.')
      return
    }
    if (dateValue > todayIso) {
      setLocalError('La fecha de aniversario no puede estar en el futuro.')
      return
    }

    try {
      await onSave(dateValue)
      onClose()
    } catch {
      // El error se muestra desde saveError
    }
  }

  const handleClear = async () => {
    setLocalError(null)
    try {
      await onSave(null)
      onClose()
    } catch {
      // El error se muestra desde saveError
    }
  }

  const resolvedError =
    localError ||
    (saveError instanceof Error ? saveError.message : saveError ? 'No se pudo guardar la fecha.' : null)

  return (
    <motion.div
      role="dialog"
      aria-modal="true"
      aria-labelledby="anniversary-modal-title"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: shouldReduceMotion ? 0 : 0.18 }}
      onClick={() => {
        if (!isSaving) onClose()
      }}
      className="fixed inset-0 z-50 flex items-center justify-center p-5 bg-[#2A1024]/28 backdrop-blur-md select-none"
    >
      <motion.div
        initial={shouldReduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.95, y: 12 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={shouldReduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.96, y: 8 }}
        transition={{ duration: shouldReduceMotion ? 0 : 0.2, ease: 'easeOut' }}
        onClick={(e) => e.stopPropagation()}
        className="relative w-full max-w-[372px]"
      >
        <div className="absolute -top-2.5 -right-2.5 z-20">
          <CrystalIconButton
            size="sm"
            onClick={onClose}
            disabled={isSaving}
            aria-label="Cerrar fecha de aniversario"
            className="w-8 h-8 rounded-full shadow-sm"
          >
            <X className="w-4 h-4" />
          </CrystalIconButton>
        </div>

        <LiquidCrystalCard
          radius={34}
          frosted
          className="w-full p-6 text-[var(--brand-text)] space-y-5"
        >
          <div className="flex items-center gap-2.5 pb-2 border-b border-white/70">
            <CrystalTile size="sm">
              <CalendarHeart className="w-4 h-4 text-[var(--brand-magenta)]" />
            </CrystalTile>
            <div className="min-w-0">
              <h2
                id="anniversary-modal-title"
                className="font-brand-tagline text-[19px] font-bold tracking-[-0.02em] text-[var(--brand-text)]"
              >
                Nuestra fecha
              </h2>
              <p className="text-[11.5px] font-ui-soft text-[var(--brand-text-muted)]/85">
                El día en que comenzó tu historia con {displayPartner}
              </p>
            </div>
          </div>

          <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
            <div className="space-y-1.5">
              <label
                htmlFor="anniversary-date-input"
                className="block text-xs font-semibold text-[var(--brand-text)]"
              >
                Fecha de aniversario
              </label>
              <div
                className={`glass-input relative h-12 w-full rounded-2xl px-3.5 flex items-center justify-between gap-2.5 transition-all focus-within:ring-2 focus-within:ring-[var(--brand-magenta)]/35 ${
                  isSaving ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer'
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`text-sm font-ui-soft truncate ${
                    formattedDate
                      ? 'font-semibold text-[var(--brand-text)]'
                      : 'font-medium text-[var(--brand-text-muted)]/65'
                  }`}
                >
                  {formattedDate ?? 'Toca para elegir la fecha'}
                </span>
                <Calendar
                  aria-hidden="true"
                  className="w-4 h-4 shrink-0 text-[var(--brand-magenta)]/85 pointer-events-none"
                />
                <input
                  id="anniversary-date-input"
                  type="date"
                  max={todayIso}
                  value={dateValue}
                  aria-label="Fecha de aniversario"
                  onClick={(e) => {
                    try {
                      e.currentTarget.showPicker?.()
                    } catch {
                      // En Safari iOS el selector nativo se abre directamente con el toque
                    }
                  }}
                  onChange={(e) => {
                    setDateValue(e.target.value)
                    setLocalError(null)
                  }}
                  disabled={isSaving}
                  className="absolute inset-0 w-full h-full opacity-0 cursor-pointer disabled:cursor-not-allowed"
                />
              </div>
            </div>

            {previewDays !== null && (
              <div className="rounded-2xl border border-white/85 bg-white/65 px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs font-ui-soft">
                <span className="inline-flex items-center gap-1.5 text-[var(--brand-text-muted)]">
                  <Heart className="w-3.5 h-3.5 text-[var(--brand-magenta)] fill-[var(--brand-magenta)]" />
                  <span>Contador en Nosotros</span>
                </span>
                <strong className="font-semibold text-[var(--brand-text)]">
                  {previewDays === 1 ? '1 día juntos' : `${previewDays.toLocaleString('es-MX')} días juntos`}
                </strong>
              </div>
            )}

            {resolvedError && (
              <p className="text-xs font-medium text-rose-700 bg-rose-50/80 border border-rose-200/80 rounded-xl px-3 py-2">
                {resolvedError}
              </p>
            )}

            <div className="space-y-2 pt-1">
              <ChromeButton
                type="submit"
                size="sm"
                loading={isSaving}
                disabled={!dateValue || isSaving}
              >
                {isSaving ? 'Guardando...' : 'Guardar fecha'}
              </ChromeButton>

              {normalizedCurrent && (
                <div className="flex justify-center pt-1">
                  <CrystalPillButton
                    type="button"
                    variant="compact"
                    disabled={isSaving}
                    onClick={() => void handleClear()}
                    icon={<Trash2 className="w-3.5 h-3.5 text-rose-600" />}
                  >
                    Quitar fecha
                  </CrystalPillButton>
                </div>
              )}
            </div>
          </form>
        </LiquidCrystalCard>
      </motion.div>
    </motion.div>
  )
}

export function AnniversaryModal({
  isOpen,
  ...rest
}: AnniversaryModalProps) {
  useLockBodyScroll(isOpen)

  return <AnimatePresence>{isOpen && <AnniversaryModalBody {...rest} />}</AnimatePresence>
}
