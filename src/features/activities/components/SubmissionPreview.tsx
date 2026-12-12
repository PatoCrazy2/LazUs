import { CloudUpload } from 'lucide-react'
import type { SubmissionItem } from '../../../../shared'
import { GlassPanel } from '../../../components/ui'
import { PrivateMediaImage, PrivateVoicePlayer } from '../../media/primitives'
import { DrawingReplayViewer } from './DrawingReplayViewer'
import { MusicPlayerCard } from './MusicPlayerCard'

interface SubmissionPreviewProps {
  label: string
  submission: SubmissionItem | null | undefined
  accentColor?: string
  autoReplayDrawing?: boolean
  drawingReplayTrigger?: number
  drawingReplayDurationMs?: number
  showDrawingReplayButton?: boolean
}

export function SubmissionPreview({
  label,
  submission,
  accentColor = 'var(--brand-magenta)',
  autoReplayDrawing = false,
  drawingReplayTrigger,
  drawingReplayDurationMs,
  showDrawingReplayButton = true,
}: SubmissionPreviewProps) {
  if (!submission) {
    return (
      <GlassPanel variant="subtle" radius={20} padding="sm">
        <p className="text-[11px] font-medium text-[var(--brand-text-muted)]/70 mb-1">{label}</p>
        <p className="text-xs font-ui-soft text-[var(--brand-text-muted)]/60 italic">Sin respuesta</p>
      </GlassPanel>
    )
  }

  const payload = submission.payload
  const mediaKey = submission.media_key
  const isVoiceMedia =
    payload?.type === 'voice' || (typeof mediaKey === 'string' && mediaKey.includes('/voice/'))
  const isPendingOfflineMedia =
    !mediaKey && (payload?.type === 'photo' || payload?.type === 'voice')

  return (
    <GlassPanel variant="subtle" radius={20} padding="sm" className="space-y-2.5">
      <div className="flex items-center gap-1.5">
        <span
          aria-hidden="true"
          className="w-1.5 h-1.5 rounded-full shrink-0"
          style={{ backgroundColor: accentColor }}
        />
        <span className="text-[11px] font-semibold uppercase tracking-wide text-[var(--brand-text-muted)]">
          {label}
        </span>
      </div>

      {mediaKey && !isVoiceMedia && (
        <PrivateMediaImage mediaKey={mediaKey} alt={`Fotografía de ${label}`} />
      )}

      {mediaKey && isVoiceMedia && (
        <PrivateVoicePlayer
          mediaKey={mediaKey}
          durationSec={payload?.type === 'voice' ? payload.duration_sec : undefined}
          accentColor={accentColor}
        />
      )}

      {isPendingOfflineMedia && (
        <div className="rounded-xl border border-dashed border-[var(--brand-pink)]/45 bg-white/60 px-3 py-2.5 flex items-center gap-2 text-xs font-ui-soft text-[var(--brand-text-muted)]">
          <CloudUpload className="w-4 h-4 text-[var(--brand-magenta)] shrink-0" />
          <span>
            {payload?.type === 'voice'
              ? 'Nota de voz guardada · Se sincronizará al recuperar señal'
              : 'Fotografía guardada · Se sincronizará al recuperar señal'}
          </span>
        </div>
      )}

      {submission.content && (
        <p className="text-sm font-ui-soft text-[var(--brand-text)] whitespace-pre-wrap leading-relaxed">
          {submission.content}
        </p>
      )}

      {payload?.type === 'choice' && (
        <p className="text-sm font-medium font-ui-soft text-[var(--brand-text)]">
          {payload.selected_option}
        </p>
      )}

      {payload?.type === 'scale' && (
        <div className="space-y-1">
          <p className="text-lg font-brand-tagline font-bold text-[var(--brand-text)]">
            {payload.value} / 5
          </p>
          {payload.note && (
            <p className="text-xs font-ui-soft text-[var(--brand-text-muted)]">{payload.note}</p>
          )}
        </div>
      )}

      {payload?.type === 'prediction' && (
        <div className="space-y-1.5 text-sm font-ui-soft">
          <div>
            <span className="text-[11px] text-[var(--brand-text-muted)]/75 block">Respondió:</span>
            <p className="font-medium text-[var(--brand-text)]">{payload.my_answer}</p>
          </div>
          <div>
            <span className="text-[11px] text-[var(--brand-text-muted)]/75 block">
              Predijo sobre su pareja:
            </span>
            <p className="text-[var(--brand-text-muted)] italic">{payload.guessed_partner_answer}</p>
          </div>
        </div>
      )}

      {payload?.type === 'music' && <MusicPlayerCard track={payload.track} compact />}

      {payload?.type === 'drawing' && (
        <DrawingReplayViewer
          payload={payload}
          label={label}
          autoReplay={autoReplayDrawing}
          replayTrigger={drawingReplayTrigger}
          durationMsOverride={drawingReplayDurationMs}
          showReplayButton={showDrawingReplayButton}
        />
      )}
    </GlassPanel>
  )
}
