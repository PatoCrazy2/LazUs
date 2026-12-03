import { Mic, RotateCcw, Square } from 'lucide-react'
import { useEffect } from 'react'
import { CrystalPillButton, GlassPanel } from '../../../components/ui'
import { useVoiceRecorder, type RecordedVoiceNote } from '../hooks/useVoiceRecorder'

interface VoiceRecorderInputProps {
  value: RecordedVoiceNote | null
  onChange: (note: RecordedVoiceNote | null) => void
  disabled?: boolean
}

function formatTimer(totalSec: number): string {
  const mins = Math.floor(totalSec / 60)
  const secs = totalSec % 60
  return `${mins}:${String(secs).padStart(2, '0')}`
}

export function VoiceRecorderInput({
  value,
  onChange,
  disabled = false,
}: VoiceRecorderInputProps) {
  const {
    isSupported,
    isRecording,
    elapsedSec,
    maxDurationSec,
    recording,
    error,
    startRecording,
    stopRecording,
    clearRecording,
  } = useVoiceRecorder()

  useEffect(() => {
    onChange(recording)
  }, [recording, onChange])

  if (!isSupported) {
    return (
      <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-4 text-xs text-amber-800">
        Tu navegador no soporta grabación de audio directa. Intenta abrir LazUs desde Safari o Chrome
        móvil.
      </div>
    )
  }

  return (
    <div className="space-y-3">
      {!value ? (
        <GlassPanel
          variant="subtle"
          radius={20}
          padding="md"
          className="flex flex-col items-center gap-3 text-center"
        >
          <button
            type="button"
            disabled={disabled}
            onClick={() => (isRecording ? stopRecording() : void startRecording())}
            aria-label={isRecording ? 'Detener grabación' : 'Grabar nota de voz'}
            className={`w-14 h-14 rounded-full flex items-center justify-center transition-all cursor-pointer disabled:opacity-50 ${
              isRecording
                ? 'bg-[var(--brand-magenta)] text-white shadow-[0_8px_22px_-4px_rgba(255,46,147,0.55)] scale-105 animate-pulse'
                : 'liquid-crystal-tile text-[var(--brand-magenta)] hover:scale-[1.03]'
            }`}
          >
            {isRecording ? <Square className="w-5 h-5 fill-white" /> : <Mic className="w-6 h-6" />}
          </button>

          <div className="space-y-0.5">
            <p className="font-brand-tagline text-sm font-semibold text-[var(--brand-text)]">
              {isRecording ? 'Grabando nota de voz...' : 'Toca para grabar tu voz'}
            </p>
            <p className="text-xs font-mono text-[var(--brand-text-muted)]/80">
              {formatTimer(elapsedSec)} / {formatTimer(maxDurationSec)}
            </p>
          </div>
        </GlassPanel>
      ) : (
        <GlassPanel variant="subtle" radius={20} padding="sm" className="space-y-2.5">
          <div className="flex items-center justify-between text-xs font-ui-soft text-[var(--brand-text-muted)]">
            <span className="font-semibold text-[var(--brand-text)]">
              Nota lista ({formatTimer(value.durationSec)})
            </span>
            <CrystalPillButton
              variant="compact"
              disabled={disabled}
              onClick={clearRecording}
              icon={<RotateCcw className="w-3.5 h-3.5" />}
            >
              Grabar de nuevo
            </CrystalPillButton>
          </div>
          <audio controls src={value.previewUrl} className="w-full h-10" />
        </GlassPanel>
      )}

      {error && <p className="text-xs text-rose-600">{error}</p>}
    </div>
  )
}
