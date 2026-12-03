import { ExternalLink, Pause, Play, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { MusicTrack } from '../../../../shared'
import { CrystalIconButton, GlassPanel } from '../../../components/ui'

interface MusicPlayerCardProps {
  track: MusicTrack
  showExternalLink?: boolean
  compact?: boolean
  onClear?: () => void
}

export function MusicPlayerCard({
  track,
  showExternalLink = true,
  compact = false,
  onClear,
}: MusicPlayerCardProps) {
  const audioRef = useRef<HTMLAudioElement | null>(null)
  const [isPlaying, setIsPlaying] = useState(false)
  const [progress, setProgress] = useState(0)

  useEffect(() => {
    const audio = audioRef.current
    if (!audio) return

    const onTimeUpdate = () => {
      if (audio.duration) {
        setProgress((audio.currentTime / audio.duration) * 100)
      }
    }
    const onEnded = () => {
      setIsPlaying(false)
      setProgress(0)
    }

    audio.addEventListener('timeupdate', onTimeUpdate)
    audio.addEventListener('ended', onEnded)
    return () => {
      audio.removeEventListener('timeupdate', onTimeUpdate)
      audio.removeEventListener('ended', onEnded)
      audio.pause()
    }
  }, [track.preview_url])

  const togglePlay = () => {
    const audio = audioRef.current
    if (!audio) return
    if (isPlaying) {
      audio.pause()
      setIsPlaying(false)
    } else {
      void audio.play()
      setIsPlaying(true)
    }
  }

  return (
    <GlassPanel variant="subtle" radius={20} padding="sm" className="relative space-y-2.5">
      {onClear && (
        <button
          type="button"
          onClick={onClear}
          aria-label="Cambiar canción"
          title="Cambiar canción"
          className="absolute -top-2 -right-2 z-10 w-6 h-6 rounded-full bg-white/95 border border-white shadow-[0_4px_12px_-3px_rgba(154,28,96,0.28)] flex items-center justify-center text-[var(--brand-text-muted)] hover:text-[var(--brand-magenta)] active:scale-95 transition-all cursor-pointer"
        >
          <X className="w-3.5 h-3.5" strokeWidth={2.4} />
        </button>
      )}
      <audio ref={audioRef} src={track.preview_url} preload="none" />

      <div className="flex items-center gap-3">
        <img
          src={track.artwork_url}
          alt={track.title}
          className={`${compact ? 'w-11 h-11' : 'w-14 h-14'} rounded-xl object-cover shrink-0 border border-white/85`}
        />

        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-[var(--brand-text)] truncate">{track.title}</p>
          <p className="text-xs font-ui-soft text-[var(--brand-text-muted)]/80 truncate">
            {track.artist}
          </p>
        </div>

        <CrystalIconButton
          size="sm"
          onClick={togglePlay}
          aria-label={isPlaying ? 'Pausar preview' : 'Reproducir preview'}
          className="text-[var(--brand-magenta)]"
        >
          {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 ml-0.5" />}
        </CrystalIconButton>
      </div>

      <div className="h-1.5 w-full bg-white/75 border border-white/60 rounded-full overflow-hidden">
        <div
          className="h-full bg-gradient-to-r from-[var(--brand-pink)] to-[var(--brand-magenta)] transition-all duration-150"
          style={{ width: `${progress}%` }}
        />
      </div>

      {track.note && (
        <p className="text-xs font-ui-soft text-[var(--brand-text-muted)] italic">"{track.note}"</p>
      )}

      {showExternalLink && track.external_url && (
        <a
          href={track.external_url}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--brand-magenta)] hover:underline"
        >
          <span>Escuchar completa</span>
          <ExternalLink className="w-3 h-3" />
        </a>
      )}
    </GlassPanel>
  )
}
