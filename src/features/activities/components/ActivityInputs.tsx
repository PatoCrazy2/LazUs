import { Check, Search } from 'lucide-react'
import { useState, type RefObject } from 'react'
import type {
  ActivityResponseType,
  DrawingStroke,
  MusicTrack,
  PromptConfig,
  SubmissionPayload,
} from '../../../../shared'
import {
  ChromeButton,
  CrystalPillButton,
  GlassInput,
  GlassPanel,
  GlassTextarea,
} from '../../../components/ui'
import {
  PhotoCaptureInput,
  VoiceRecorderInput,
  type RecordedVoiceNote,
  type SelectedPhotoMedia,
} from '../../media/primitives'
import { MusicSearchError } from '../api/activities.api'
import { useMusicSearch } from '../hooks/useMusicSearch'
import { buildDrawingPayload } from '../utils/drawing-engine'
import { DrawingCanvasInput } from './DrawingCanvasInput'
import { MusicPlayerCard } from './MusicPlayerCard'

export interface ActivitySubmitMedia {
  kind: 'photo' | 'voice'
  blob: Blob
  contentType: string
}

interface ActivityInputsProps {
  responseType: ActivityResponseType
  promptConfig?: PromptConfig
  isSubmitting: boolean
  isMorphing?: boolean
  submitButtonRef?: RefObject<HTMLButtonElement | null>
  onSubmit: (data: {
    content?: string
    payload?: SubmissionPayload
    media?: ActivitySubmitMedia
  }) => Promise<void>
}

export function ActivityInputs({
  responseType,
  promptConfig,
  isSubmitting,
  isMorphing = false,
  submitButtonRef,
  onSubmit,
}: ActivityInputsProps) {
  const [text, setText] = useState('')
  const [selectedOption, setSelectedOption] = useState('')
  const [scaleValue, setScaleValue] = useState<number | null>(null)
  const [scaleNote, setScaleNote] = useState('')
  const [myAnswer, setMyAnswer] = useState('')
  const [guessedAnswer, setGuessedAnswer] = useState('')
  const [musicQuery, setMusicQuery] = useState('')
  const [selectedTrack, setSelectedTrack] = useState<MusicTrack | null>(null)
  const [musicNote, setMusicNote] = useState('')
  const [selectedPhoto, setSelectedPhoto] = useState<SelectedPhotoMedia | null>(null)
  const [photoCaption, setPhotoCaption] = useState('')
  const [recordedVoice, setRecordedVoice] = useState<RecordedVoiceNote | null>(null)
  const [drawingStrokes, setDrawingStrokes] = useState<DrawingStroke[]>([])
  const [drawingCaption, setDrawingCaption] = useState('')

  const {
    tracks,
    isSearching,
    isError,
    error: musicSearchError,
    hasSearched,
    retry: retryMusicSearch,
  } = useMusicSearch(musicQuery)

  const musicSearchErrorMessage = (() => {
    if (musicSearchError instanceof MusicSearchError) {
      switch (musicSearchError.code) {
        case 'offline':
          return 'Sin conexión a internet. Revisa tu red e inténtalo de nuevo.'
        case 'rate_limited':
          return 'Demasiadas búsquedas seguidas. Espera unos segundos e intenta de nuevo.'
        case 'timeout':
          return 'El catálogo musical tardó demasiado en responder. Intenta de nuevo.'
        case 'upstream':
          return 'El catálogo musical no está disponible en este momento. Intenta de nuevo.'
      }
    }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      return 'Sin conexión a internet. Revisa tu red e inténtalo de nuevo.'
    }
    return 'No pudimos buscar canciones en este momento. Intenta de nuevo.'
  })()

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (isSubmitting) return

    switch (responseType) {
      case 'text_only': {
        if (!text.trim()) return
        await onSubmit({ content: text.trim() })
        break
      }
      case 'choice': {
        if (!selectedOption) return
        await onSubmit({ payload: { type: 'choice', selected_option: selectedOption } })
        break
      }
      case 'scale': {
        if (scaleValue === null) return
        await onSubmit({
          payload: {
            type: 'scale',
            value: scaleValue,
            note: scaleNote.trim() || undefined,
          },
        })
        break
      }
      case 'prediction': {
        if (!myAnswer.trim() || !guessedAnswer.trim()) return
        await onSubmit({
          payload: {
            type: 'prediction',
            my_answer: myAnswer.trim(),
            guessed_partner_answer: guessedAnswer.trim(),
          },
        })
        break
      }
      case 'music': {
        if (!selectedTrack) return
        await onSubmit({
          payload: {
            type: 'music',
            track: {
              ...selectedTrack,
              note: musicNote.trim() || undefined,
            },
          },
        })
        break
      }
      case 'photo_only': {
        if (!selectedPhoto) return
        await onSubmit({
          payload: {
            type: 'photo',
            width: selectedPhoto.width,
            height: selectedPhoto.height,
            mime_type: selectedPhoto.contentType,
          },
          media: {
            kind: 'photo',
            blob: selectedPhoto.blob,
            contentType: selectedPhoto.contentType,
          },
        })
        break
      }
      case 'both': {
        if (!selectedPhoto || !photoCaption.trim()) return
        await onSubmit({
          content: photoCaption.trim(),
          payload: {
            type: 'photo',
            width: selectedPhoto.width,
            height: selectedPhoto.height,
            mime_type: selectedPhoto.contentType,
          },
          media: {
            kind: 'photo',
            blob: selectedPhoto.blob,
            contentType: selectedPhoto.contentType,
          },
        })
        break
      }
      case 'voice': {
        if (!recordedVoice) return
        await onSubmit({
          payload: {
            type: 'voice',
            duration_sec: recordedVoice.durationSec,
            mime_type: recordedVoice.mimeType,
          },
          media: {
            kind: 'voice',
            blob: recordedVoice.blob,
            contentType: recordedVoice.mimeType,
          },
        })
        break
      }
      case 'drawing': {
        const drawingPayload = buildDrawingPayload(drawingStrokes, 1)
        if (!drawingPayload) return
        await onSubmit({
          content: drawingCaption.trim() || undefined,
          payload: drawingPayload,
        })
        break
      }
    }
  }

  const canSubmit = (() => {
    switch (responseType) {
      case 'text_only':
        return text.trim().length > 0
      case 'choice':
        return selectedOption.length > 0
      case 'scale':
        return scaleValue !== null
      case 'prediction':
        return myAnswer.trim().length > 0 && guessedAnswer.trim().length > 0
      case 'music':
        return selectedTrack !== null
      case 'photo_only':
        return selectedPhoto !== null
      case 'both':
        return selectedPhoto !== null && photoCaption.trim().length > 0
      case 'voice':
        return recordedVoice !== null
      case 'drawing':
        return drawingStrokes.some((stroke) => stroke.tool === 'pen')
      default:
        return false
    }
  })()

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      {responseType === 'text_only' && (
        <div className="space-y-1.5">
          <GlassTextarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            maxLength={2000}
            rows={4}
            placeholder="Escribe tu respuesta aquí..."
            className="py-3 font-ui-soft"
          />
          <div className="flex justify-end text-[11px] font-ui-soft text-[var(--brand-text-muted)]/70">
            {text.length} / 2000
          </div>
        </div>
      )}

      {responseType === 'choice' && (
        <div className="space-y-2">
          {(promptConfig?.options ?? []).map((option) => {
            const active = selectedOption === option
            return (
              <button
                key={option}
                type="button"
                onClick={() => setSelectedOption(option)}
                className={`w-full text-left px-4 py-3 rounded-2xl border text-sm font-ui-soft transition-all flex items-center justify-between cursor-pointer backdrop-blur-sm ${
                  active
                    ? 'border-[var(--brand-magenta)]/75 bg-[var(--brand-blush)]/75 text-[var(--brand-text)] font-semibold shadow-sm'
                    : 'border-white/85 bg-white/75 text-[var(--brand-text)] hover:bg-white/90'
                }`}
              >
                <span>{option}</span>
                {active && <Check className="w-4 h-4 shrink-0 text-[var(--brand-magenta)]" />}
              </button>
            )
          })}
        </div>
      )}

      {responseType === 'scale' && (
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            {Array.from(
              { length: (promptConfig?.max ?? 5) - (promptConfig?.min ?? 1) + 1 },
              (_, idx) => {
                const min = promptConfig?.min ?? 1
                const val = min + idx
                const emoji = promptConfig?.emojis?.[idx]
                const active = scaleValue === val
                return (
                  <button
                    key={val}
                    type="button"
                    onClick={() => setScaleValue(val)}
                    className={`flex-1 py-2.5 rounded-full border text-sm font-semibold font-ui-soft transition-all cursor-pointer flex flex-col items-center gap-0.5 backdrop-blur-sm ${
                      active
                        ? 'border-[var(--brand-magenta)]/80 bg-[var(--brand-blush)]/80 text-[var(--brand-text)] scale-[1.04] shadow-sm'
                        : 'border-white/85 bg-white/75 text-[var(--brand-text)] hover:bg-white/90'
                    }`}
                  >
                    {emoji && <span className="text-lg leading-none">{emoji}</span>}
                    <span>{val}</span>
                  </button>
                )
              }
            )}
          </div>
          {(promptConfig?.min_label || promptConfig?.max_label) && (
            <div className="flex justify-between text-[11px] font-ui-soft text-[var(--brand-text-muted)]/75 px-1">
              <span>{promptConfig?.min_label}</span>
              <span>{promptConfig?.max_label}</span>
            </div>
          )}
          <GlassInput
            type="text"
            value={scaleNote}
            onChange={(e) => setScaleNote(e.target.value)}
            maxLength={500}
            placeholder="Nota rápida opcional..."
            className="font-ui-soft"
          />
        </div>
      )}

      {responseType === 'prediction' && (
        <div className="space-y-3">
          <div className="space-y-1">
            <label className="text-xs font-medium font-ui-soft text-[var(--brand-text-muted)]">
              Tu respuesta
            </label>
            <GlassInput
              type="text"
              value={myAnswer}
              onChange={(e) => setMyAnswer(e.target.value)}
              maxLength={500}
              placeholder="¿Qué responderías tú?"
              className="font-ui-soft"
            />
          </div>
          <div className="space-y-1">
            <label className="text-xs font-medium font-ui-soft text-[var(--brand-text-muted)]">
              ¿Qué crees que responderá tu pareja?
            </label>
            <GlassInput
              type="text"
              value={guessedAnswer}
              onChange={(e) => setGuessedAnswer(e.target.value)}
              maxLength={500}
              placeholder="Adivina su respuesta..."
              className="font-ui-soft"
            />
          </div>
        </div>
      )}

      {responseType === 'music' && (
        <div className="space-y-3">
          {!selectedTrack ? (
            <>
              <GlassInput
                type="text"
                value={musicQuery}
                onChange={(e) => setMusicQuery(e.target.value)}
                placeholder="Busca una canción o artista..."
                leftIcon={<Search className="w-4 h-4" />}
                className="font-ui-soft"
              />

              {isSearching && (
                <p className="text-xs font-ui-soft text-[var(--brand-text-muted)]/75 px-1">
                  Buscando canciones...
                </p>
              )}

              {isError && !isSearching && (
                <div
                  role="alert"
                  className="flex items-center justify-between gap-2 rounded-2xl border border-[var(--brand-pink)]/50 bg-[var(--brand-blush)]/75 px-3.5 py-2.5 backdrop-blur-sm"
                >
                  <p className="text-xs font-ui-soft text-[var(--brand-text)]">
                    {musicSearchErrorMessage}
                  </p>
                  <button
                    type="button"
                    onClick={retryMusicSearch}
                    className="text-xs font-semibold text-[var(--brand-magenta)] underline cursor-pointer shrink-0"
                  >
                    Reintentar
                  </button>
                </div>
              )}

              {hasSearched && !isError && !isSearching && tracks.length === 0 && (
                <p className="text-xs font-ui-soft text-[var(--brand-text-muted)]/80 px-1">
                  Sin resultados. Prueba con otro título o artista.
                </p>
              )}

              {tracks.length > 0 && (
                <div className="max-h-56 overflow-y-auto no-scrollbar space-y-2">
                  {tracks.map((track) => (
                    <GlassPanel
                      key={track.track_id}
                      variant="subtle"
                      radius={16}
                      padding="none"
                      className="flex items-center gap-3 p-2.5"
                    >
                      <img
                        src={track.artwork_url}
                        alt={track.title}
                        className="w-10 h-10 rounded-xl object-cover shrink-0 border border-white/80"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-semibold text-[var(--brand-text)] truncate">
                          {track.title}
                        </p>
                        <p className="text-[11px] font-ui-soft text-[var(--brand-text-muted)]/80 truncate">
                          {track.artist}
                        </p>
                      </div>
                      <CrystalPillButton
                        variant="compact"
                        onClick={() => setSelectedTrack(track)}
                      >
                        Elegir
                      </CrystalPillButton>
                    </GlassPanel>
                  ))}
                </div>
              )}
            </>
          ) : (
            <div className="space-y-3 pt-1">
              <MusicPlayerCard
                track={selectedTrack}
                showExternalLink={false}
                onClear={() => setSelectedTrack(null)}
              />
              <GlassInput
                type="text"
                value={musicNote}
                onChange={(e) => setMusicNote(e.target.value)}
                maxLength={500}
                placeholder="¿Por qué elegiste esta canción? (opcional)"
                className="font-ui-soft"
              />
            </div>
          )}
        </div>
      )}

      {responseType === 'photo_only' && (
        <PhotoCaptureInput
          value={selectedPhoto}
          onChange={setSelectedPhoto}
          disabled={isSubmitting}
        />
      )}

      {responseType === 'both' && (
        <div className="space-y-3">
          <PhotoCaptureInput
            value={selectedPhoto}
            onChange={setSelectedPhoto}
            disabled={isSubmitting}
          />
          <GlassTextarea
            value={photoCaption}
            onChange={(e) => setPhotoCaption(e.target.value)}
            maxLength={500}
            rows={3}
            placeholder="Añade un mensaje para acompañar tu foto..."
            className="font-ui-soft"
          />
        </div>
      )}

      {responseType === 'voice' && (
        <VoiceRecorderInput
          value={recordedVoice}
          onChange={setRecordedVoice}
          disabled={isSubmitting}
        />
      )}

      {responseType === 'drawing' && (
        <div className="space-y-3">
          <DrawingCanvasInput
            strokes={drawingStrokes}
            onChange={setDrawingStrokes}
            disabled={isSubmitting}
          />
          <GlassInput
            type="text"
            value={drawingCaption}
            onChange={(e) => setDrawingCaption(e.target.value)}
            maxLength={140}
            placeholder="Añade un título o nota opcional a tu dibujo..."
            className="font-ui-soft text-sm"
          />
        </div>
      )}

      <ChromeButton
        ref={submitButtonRef}
        type="submit"
        loading={isSubmitting}
        liquidShimmer
        hiddenForMorph={isMorphing}
        disabled={!canSubmit || isMorphing}
      >
        {isSubmitting ? 'Sellando respuesta...' : 'Sellar mi respuesta'}
      </ChromeButton>
    </form>
  )
}
