import { Camera, ImagePlus, RefreshCw, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { CrystalTile } from '../../../components/ui'
import { compressImageToWebP, type CompressedImageResult } from '../utils/image-compressor'

export interface SelectedPhotoMedia {
  blob: Blob
  contentType: 'image/webp' | 'image/jpeg'
  width: number
  height: number
  sizeBytes: number
  previewUrl: string
}

interface PhotoCaptureInputProps {
  value: SelectedPhotoMedia | null
  onChange: (photo: SelectedPhotoMedia | null) => void
  disabled?: boolean
}

function formatKb(bytes: number): string {
  if (bytes < 1024 * 1024) {
    return `${Math.max(1, Math.round(bytes / 1024))} KB`
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

export function PhotoCaptureInput({
  value,
  onChange,
  disabled = false,
}: PhotoCaptureInputProps) {
  const inputRef = useRef<HTMLInputElement | null>(null)
  const [isCompressing, setIsCompressing] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    return () => {
      if (value?.previewUrl) {
        URL.revokeObjectURL(value.previewUrl)
      }
    }
  }, [value?.previewUrl])

  const handleFileChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return

    if (!file.type.startsWith('image/')) {
      setError('Selecciona un archivo de imagen válido.')
      return
    }

    setError(null)
    setIsCompressing(true)
    try {
      const compressed: CompressedImageResult = await compressImageToWebP(file, {
        maxDimension: 1920,
        quality: 0.85,
      })

      if (value?.previewUrl) {
        URL.revokeObjectURL(value.previewUrl)
      }

      const previewUrl = URL.createObjectURL(compressed.blob)
      onChange({
        blob: compressed.blob,
        contentType: compressed.contentType,
        width: compressed.width,
        height: compressed.height,
        sizeBytes: compressed.sizeBytes,
        previewUrl,
      })
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo procesar la foto')
    } finally {
      setIsCompressing(false)
    }
  }

  return (
    <div className="space-y-2.5">
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        onChange={handleFileChange}
        disabled={disabled || isCompressing}
        className="hidden"
        aria-label="Seleccionar o tomar fotografía"
      />

      {!value ? (
        <button
          type="button"
          disabled={disabled || isCompressing}
          onClick={() => inputRef.current?.click()}
          className="w-full rounded-2xl border border-dashed border-[var(--brand-pink)]/55 bg-white/55 hover:bg-white/75 hover:border-[var(--brand-magenta)]/70 backdrop-blur-xs transition-all p-6 flex flex-col items-center justify-center gap-2.5 text-center cursor-pointer disabled:opacity-50"
        >
          <CrystalTile size="md">
            {isCompressing ? (
              <RefreshCw className="w-5 h-5 text-[var(--brand-magenta)] animate-spin" />
            ) : (
              <Camera className="w-5 h-5 text-[var(--brand-magenta)]" />
            )}
          </CrystalTile>
          <div className="space-y-0.5">
            <p className="font-brand-tagline text-sm font-semibold text-[var(--brand-text)]">
              {isCompressing ? 'Optimizando foto en HD...' : 'Tomar o elegir una foto'}
            </p>
            <p className="text-[11px] font-ui-soft text-[var(--brand-text-muted)]/80">
              Se guarda en HD privado (1920px WebP) solo para ustedes dos
            </p>
          </div>
        </button>
      ) : (
        <div className="relative rounded-2xl overflow-hidden border border-white/85 bg-white/60 backdrop-blur-xs shadow-sm">
          <img
            src={value.previewUrl}
            alt="Vista previa de tu fotografía"
            className="w-full max-h-72 object-cover"
          />

          <div className="absolute top-2.5 right-2.5 flex items-center gap-1.5">
            <button
              type="button"
              disabled={disabled || isCompressing}
              onClick={() => inputRef.current?.click()}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full bg-[var(--brand-text)]/75 text-white text-[11px] font-medium backdrop-blur-xs hover:bg-[var(--brand-text)]/90 cursor-pointer"
            >
              <ImagePlus className="w-3.5 h-3.5" />
              <span>Cambiar</span>
            </button>
            <button
              type="button"
              disabled={disabled || isCompressing}
              onClick={() => onChange(null)}
              aria-label="Quitar foto"
              className="p-1.5 rounded-full bg-[var(--brand-text)]/75 text-white backdrop-blur-xs hover:bg-[var(--brand-text)]/90 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="px-3.5 py-2 bg-white/85 border-t border-white/80 flex items-center justify-between text-[11px] font-ui-soft text-[var(--brand-text-muted)]">
            <span>
              {value.width}×{value.height} HD
            </span>
            <span>{formatKb(value.sizeBytes)}</span>
          </div>
        </div>
      )}

      {error && <p className="text-xs text-rose-600">{error}</p>}
    </div>
  )
}
