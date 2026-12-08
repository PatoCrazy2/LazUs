import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import { Nfc, Sparkles, X } from 'lucide-react'
import { useEffect } from 'react'
import {
  CrystalIconButton,
  CrystalTile,
  LiquidCrystalCard,
} from '../../../components/ui'
import { useLockBodyScroll } from '../../../hooks/useLockBodyScroll'
import { formatRelativeTapTime } from '../lib/formatRelativeTapTime'

export interface NfcTagItem {
  id: string
  tag_identifier: string
  last_tapped_at: string | null
}

export interface NfcTagsModalProps {
  isOpen: boolean
  onClose: () => void
  tags: NfcTagItem[]
  partnerName?: string
}

function formatShortTagIdentifier(identifier: string): string {
  const trimmed = identifier.trim()
  if (trimmed.length <= 14) return trimmed
  return `${trimmed.slice(0, 8)}…${trimmed.slice(-4)}`
}

export function NfcTagsModal({ isOpen, onClose, tags, partnerName }: NfcTagsModalProps) {
  useLockBodyScroll(isOpen)
  const shouldReduceMotion = Boolean(useReducedMotion())

  useEffect(() => {
    if (!isOpen) return
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [isOpen, onClose])

  const displayPartner = partnerName || 'tu pareja'

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          role="dialog"
          aria-modal="true"
          aria-labelledby="nfc-tags-modal-title"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: shouldReduceMotion ? 0 : 0.18 }}
          onClick={onClose}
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
                aria-label="Cerrar pulseras NFC"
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
                  <Sparkles className="w-4 h-4 text-[var(--brand-magenta)]" />
                </CrystalTile>
                <div className="min-w-0">
                  <h2
                    id="nfc-tags-modal-title"
                    className="font-brand-tagline text-[19px] font-bold tracking-[-0.02em] text-[var(--brand-text)]"
                  >
                    Pulseras NFC
                  </h2>
                  <p className="text-[11.5px] font-ui-soft text-[var(--brand-text-muted)]/85">
                    {tags.length === 0
                      ? 'Sin pulseras vinculadas todavía'
                      : tags.length === 1
                        ? '1 pulsera vinculada a tu cuenta'
                        : `${tags.length} pulseras vinculadas a tu cuenta`}
                  </p>
                </div>
              </div>

              {tags.length > 0 ? (
                <ul className="space-y-2.5 max-h-[220px] overflow-y-auto pr-0.5">
                  {tags.map((tag, index) => (
                    <li
                      key={tag.id}
                      className="rounded-2xl border border-white/85 bg-white/65 px-3.5 py-3 flex items-center justify-between gap-3"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span className="w-7 h-7 rounded-full bg-[var(--brand-blush)]/90 border border-white/85 flex items-center justify-center shrink-0">
                          <Nfc className="w-3.5 h-3.5 text-[var(--brand-magenta)]" />
                        </span>
                        <div className="min-w-0">
                          <p className="font-brand-tagline text-xs font-bold text-[var(--brand-text)] truncate">
                            Pulsera #{index + 1}
                          </p>
                          <p className="text-[11px] font-mono text-[var(--brand-text-muted)]/85 truncate">
                            {formatShortTagIdentifier(tag.tag_identifier)}
                          </p>
                        </div>
                      </div>
                      <span className="text-[11px] font-ui-soft font-medium text-[var(--brand-text-muted)] shrink-0">
                        {formatRelativeTapTime(tag.last_tapped_at)}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <div className="rounded-2xl border border-white/85 bg-white/60 p-4 text-center space-y-1.5">
                  <p className="font-brand-tagline text-xs font-bold text-[var(--brand-text)]">
                    Aún no has tocado una pulsera física
                  </p>
                  <p className="text-[11.5px] font-ui-soft text-[var(--brand-text-muted)]/85 leading-relaxed">
                    Cuando acerques tu teléfono a una pulsera LazUs nueva, se asociará
                    automáticamente a tu cuenta.
                  </p>
                </div>
              )}

              <div className="rounded-2xl border border-white/80 bg-white/50 px-3.5 py-3 space-y-1.5 text-[11.5px] font-ui-soft text-[var(--brand-text-muted)] leading-relaxed">
                <p className="font-semibold text-[var(--brand-text)]">Cómo funciona tu pulsera</p>
                <p>
                  Acerca tu móvil para abrir la actividad del día al instante. Si ya respondiste y{' '}
                  <strong className="text-[var(--brand-text)]">{displayPartner}</strong> aún no, el
                  toque le enviará un latido suave.
                </p>
                <p className="text-[11px] text-[var(--brand-text-muted)]/80">
                  Para añadir otra pulsera, simplemente acércala con tu sesión iniciada.
                </p>
              </div>
            </LiquidCrystalCard>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
