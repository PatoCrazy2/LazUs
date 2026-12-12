import { Camera, Check, Clock, Loader2, Plus } from 'lucide-react'
import { type ChangeEvent, useEffect, useRef, useState } from 'react'
import { GlassPanel } from '../../../components/ui'
import { MediaApiError } from '../api/media.api'
import { useUploadMuralPhoto } from '../hooks/useUploadMuralPhoto'

export interface CaptureMomentButtonProps {
  /** 'card' para TodayPage (acción diaria en vivo) | 'icon' para el botón '+' discreto dentro del Mural */
  variant?: 'card' | 'icon'
  isFullScreen?: boolean
  onUploaded?: (monthKey: string) => void
  onError?: (message: string) => void
}

export function CaptureMomentButton({
  variant = 'card',
  isFullScreen = false,
  onUploaded,
  onError,
}: CaptureMomentButtonProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const { uploadMuralPhoto, isUploading } = useUploadMuralPhoto()
  const [feedback, setFeedback] = useState<'saved' | null>(null)
  const [localError, setLocalError] = useState<string | null>(null)
  const [isRateLimited, setIsRateLimited] = useState(false)

  useEffect(() => {
    if (!feedback) return
    const timer = setTimeout(() => setFeedback(null), 2800)
    return () => clearTimeout(timer)
  }, [feedback])

  const handleOpenPicker = () => {
    if (isUploading) return
    setLocalError(null)
    fileInputRef.current?.click()
  }

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return

    setLocalError(null)
    setIsRateLimited(false)
    try {
      const result = await uploadMuralPhoto({ file })
      setFeedback('saved')
      onUploaded?.(result.photo.month_key)
    } catch (err) {
      const rateLimited = err instanceof MediaApiError && err.status === 429
      setIsRateLimited(rateLimited)
      const msg = err instanceof Error ? err.message : 'No se pudo subir la foto al mural'
      setLocalError(msg)
      onError?.(msg)
    }
  }

  const inputEl = (
    <input
      ref={fileInputRef}
      type="file"
      accept="image/*"
      onChange={(e) => void handleFileChange(e)}
      className="sr-only"
      aria-hidden="true"
      tabIndex={-1}
    />
  )

  if (variant === 'icon') {
    return (
      <>
        {inputEl}
        <button
          type="button"
          disabled={isUploading}
          onClick={handleOpenPicker}
          aria-label="Capturar momento"
          title="Capturar momento para el mural"
          className={`inline-flex items-center justify-center w-9 h-9 rounded-full border transition-all active:scale-95 disabled:opacity-65 cursor-pointer ${
            isFullScreen
              ? 'border-white/22 bg-white/12 hover:bg-white/20 text-white backdrop-blur-xl shadow-[0_8px_24px_rgba(0,0,0,0.38)]'
              : 'border-white/85 bg-white/78 hover:bg-white/92 text-[var(--brand-text)] backdrop-blur-md shadow-sm'
          }`}
        >
          {isUploading ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            <Plus className="w-4 h-4" />
          )}
        </button>
      </>
    )
  }

  return (
    <div className="w-full space-y-1.5">
      {inputEl}
      <button
        type="button"
        disabled={isUploading}
        onClick={handleOpenPicker}
        aria-label="Capturar momento para el mural del mes"
        className="w-full text-left cursor-pointer disabled:opacity-70 active:scale-[0.99] transition-transform"
      >
        <GlassPanel
          variant="subtle"
          radius={22}
          padding="sm"
          className="flex items-center justify-between gap-3 px-4 py-3"
        >
          <div className="flex items-center gap-3 min-w-0">
            <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-white/90 bg-[var(--brand-blush)]/85 text-[var(--brand-magenta)] shadow-2xs">
              {isUploading ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : feedback === 'saved' ? (
                <Check className="w-4 h-4" />
              ) : (
                <Camera className="w-4 h-4" />
              )}
            </span>
            <div className="min-w-0">
              <p className="font-brand-tagline text-sm font-bold text-[var(--brand-text)] truncate">
                {isUploading
                  ? 'Subiendo al mural...'
                  : feedback === 'saved'
                    ? '¡Momento guardado en el mural!'
                    : 'Capturar momento'}
              </p>
              <p className="font-ui-soft text-[11.5px] text-[var(--brand-text-muted)]/85 truncate">
                {feedback === 'saved'
                  ? 'Ya aparece en su mural LazUs de este mes'
                  : 'Suma una foto espontánea al mural del mes'}
              </p>
            </div>
          </div>
          <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-white/80 bg-white/75 text-[var(--brand-magenta)]">
            <Plus className="w-4 h-4" />
          </span>
        </GlassPanel>
      </button>

      {localError && (
        <p
          role={isRateLimited ? 'status' : 'alert'}
          data-mural-rate-limit={isRateLimited ? 'true' : undefined}
          className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-[11.5px] font-ui-soft ${
            isRateLimited
              ? 'bg-amber-50/90 border border-amber-200/80 text-amber-800'
              : 'text-rose-600'
          }`}
        >
          {isRateLimited && <Clock className="w-3.5 h-3.5 shrink-0 text-amber-600" />}
          <span>{localError}</span>
        </p>
      )}
    </div>
  )
}
