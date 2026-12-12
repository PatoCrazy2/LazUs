import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import { Sparkles, UserPen, X } from 'lucide-react'
import { useEffect, useState, type FormEvent } from 'react'
import {
  ChromeButton,
  CrystalIconButton,
  CrystalTile,
  GlassInput,
  LiquidCrystalCard,
} from '../../../components/ui'
import { useLockBodyScroll } from '../../../hooks/useLockBodyScroll'

export interface EditDisplayNameModalProps {
  isOpen: boolean
  onClose: () => void
  currentDisplayName: string
  partnerFirstName?: string | null
  onSave: (displayName: string) => Promise<unknown>
  isSaving: boolean
  saveError?: unknown
}

function extractFirstName(fullName: string): string {
  const trimmed = fullName.trim()
  if (!trimmed) return 'Tú'
  return trimmed.split(/\s+/)[0] || 'Tú'
}

interface EditDisplayNameModalBodyProps {
  onClose: () => void
  currentDisplayName: string
  partnerFirstName?: string | null
  onSave: (displayName: string) => Promise<unknown>
  isSaving: boolean
  saveError?: unknown
}

function EditDisplayNameModalBody({
  onClose,
  currentDisplayName,
  partnerFirstName,
  onSave,
  isSaving,
  saveError,
}: EditDisplayNameModalBodyProps) {
  const shouldReduceMotion = Boolean(useReducedMotion())

  const [displayName, setDisplayName] = useState(currentDisplayName)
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

  const trimmed = displayName.trim()
  const isUnchanged = trimmed === currentDisplayName.trim()
  const previewFirstName = extractFirstName(trimmed)

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setLocalError(null)

    if (trimmed.length < 2) {
      setLocalError('Tu nombre debe tener al menos 2 caracteres.')
      return
    }
    if (trimmed.length > 120) {
      setLocalError('Tu nombre no puede superar los 120 caracteres.')
      return
    }

    try {
      await onSave(trimmed)
      onClose()
    } catch {
      // El error se muestra desde saveError
    }
  }

  const resolvedError =
    localError ||
    (saveError instanceof Error
      ? saveError.message
      : saveError
        ? 'No se pudo actualizar tu nombre.'
        : null)

  return (
    <motion.div
      role="dialog"
      aria-modal="true"
      aria-labelledby="edit-display-name-title"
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
            aria-label="Cerrar edición de nombre"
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
              <UserPen className="w-4 h-4 text-[var(--brand-magenta)]" />
            </CrystalTile>
            <div className="min-w-0">
              <h2
                id="edit-display-name-title"
                className="font-brand-tagline text-[19px] font-bold tracking-[-0.02em] text-[var(--brand-text)]"
              >
                Tu nombre visible
              </h2>
              <p className="text-[11.5px] font-ui-soft text-[var(--brand-text-muted)]/85">
                Así te verá tu pareja en LazUs
              </p>
            </div>
          </div>

          <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
            <div className="space-y-1.5">
              <label
                htmlFor="display-name-input"
                className="block text-xs font-semibold text-[var(--brand-text)]"
              >
                Nombre
              </label>
              <GlassInput
                id="display-name-input"
                type="text"
                value={displayName}
                onChange={(e) => {
                  setDisplayName(e.target.value)
                  setLocalError(null)
                }}
                placeholder="Ej. Emilio"
                maxLength={120}
                autoComplete="name"
                disabled={isSaving}
              />
            </div>

            <div className="rounded-2xl border border-white/85 bg-white/65 px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs font-ui-soft">
              <span className="inline-flex items-center gap-1.5 text-[var(--brand-text-muted)]">
                <Sparkles className="w-3.5 h-3.5 text-[var(--brand-magenta)]" />
                <span>En Nosotros</span>
              </span>
              <strong className="font-semibold text-[var(--brand-text)] truncate">
                {partnerFirstName
                  ? `${previewFirstName} & ${partnerFirstName}`
                  : previewFirstName}
              </strong>
            </div>

            {resolvedError && (
              <p className="text-xs font-medium text-rose-700 bg-rose-50/80 border border-rose-200/80 rounded-xl px-3 py-2">
                {resolvedError}
              </p>
            )}

            <div className="pt-1">
              <ChromeButton
                type="submit"
                size="sm"
                loading={isSaving}
                disabled={isSaving || isUnchanged || trimmed.length < 2}
              >
                {isSaving ? 'Guardando...' : 'Guardar nombre'}
              </ChromeButton>
            </div>
          </form>
        </LiquidCrystalCard>
      </motion.div>
    </motion.div>
  )
}

export function EditDisplayNameModal({
  isOpen,
  ...rest
}: EditDisplayNameModalProps) {
  useLockBodyScroll(isOpen)

  return <AnimatePresence>{isOpen && <EditDisplayNameModalBody {...rest} />}</AnimatePresence>
}
