import type {
  ActivityCalendarResponse,
  ActivityHistoryResponse,
  MusicSearchResult,
  MusicTrack,
  SubmitActivityInput,
  SubmitActivityResponse,
  TodayActivityResponse,
} from '../../../../shared'

const ITUNES_SEARCH_BASE_URL = 'https://itunes.apple.com/search'
const ITUNES_SEARCH_TIMEOUT_MS = 6000
const ITUNES_SEARCH_MAX_QUERY_LENGTH = 120

export type MusicSearchErrorCode = 'offline' | 'rate_limited' | 'timeout' | 'upstream'

export class MusicSearchError extends Error {
  readonly code: MusicSearchErrorCode
  readonly status?: number

  constructor(code: MusicSearchErrorCode, message: string, status?: number) {
    super(message)
    this.name = 'MusicSearchError'
    this.code = code
    this.status = status
  }
}

interface ItunesTrackResult {
  trackId?: number
  trackName?: string
  artistName?: string
  collectionName?: string
  artworkUrl100?: string
  previewUrl?: string
  trackViewUrl?: string
}

function isHttpsUrl(value: string | undefined): value is string {
  if (!value) return false
  try {
    return new URL(value).protocol === 'https:'
  } catch {
    return false
  }
}

export async function searchItunesTracks(
  query: string,
  options: { signal?: AbortSignal; fetchImpl?: typeof fetch; timeoutMs?: number } = {}
): Promise<MusicSearchResult> {
  const normalized = query.trim().slice(0, ITUNES_SEARCH_MAX_QUERY_LENGTH)
  if (normalized.length < 2) {
    return { tracks: [] }
  }

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new MusicSearchError('offline', 'Sin conexión a internet')
  }

  const { signal: externalSignal, fetchImpl = fetch, timeoutMs = ITUNES_SEARCH_TIMEOUT_MS } =
    options

  const controller = new AbortController()
  let timedOut = false

  const onExternalAbort = () => {
    controller.abort(externalSignal?.reason)
  }

  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort(externalSignal.reason)
    } else {
      externalSignal.addEventListener('abort', onExternalAbort, { once: true })
    }
  }

  const timer = setTimeout(() => {
    timedOut = true
    controller.abort()
  }, timeoutMs)

  const url = `${ITUNES_SEARCH_BASE_URL}?term=${encodeURIComponent(
    normalized
  )}&entity=song&limit=8&country=MX`

  try {
    const response = await fetchImpl(url, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    })

    if (!response.ok) {
      if (response.status === 429 || response.status === 403) {
        throw new MusicSearchError(
          'rate_limited',
          `Límite temporal del catálogo musical (${response.status})`,
          response.status
        )
      }
      throw new MusicSearchError(
        'upstream',
        `Error al consultar el catálogo musical (${response.status})`,
        response.status
      )
    }

    const contentType = response.headers.get('content-type') ?? ''
    if (!/json|javascript/i.test(contentType)) {
      throw new MusicSearchError(
        'upstream',
        `Respuesta inesperada del catálogo musical (${contentType || 'sin content-type'})`,
        response.status
      )
    }

    const data = (await response.json()) as { results?: ItunesTrackResult[] }
    const tracks: MusicTrack[] = (data.results ?? [])
      .filter(
        (item): item is Required<Pick<ItunesTrackResult, 'trackId' | 'trackName' | 'artistName' | 'artworkUrl100' | 'previewUrl'>> & ItunesTrackResult =>
          Boolean(
            item.trackId &&
              item.trackName &&
              item.artistName &&
              isHttpsUrl(item.artworkUrl100) &&
              isHttpsUrl(item.previewUrl)
          )
      )
      .map((item) => ({
        track_id: String(item.trackId),
        title: item.trackName,
        artist: item.artistName,
        album: item.collectionName || undefined,
        artwork_url: item.artworkUrl100.replace('100x100bb', '600x600bb'),
        preview_url: item.previewUrl,
        external_url: isHttpsUrl(item.trackViewUrl) ? item.trackViewUrl : undefined,
      }))

    return { tracks }
  } catch (error) {
    if (error instanceof MusicSearchError) {
      throw error
    }
    if (externalSignal?.aborted) {
      throw error
    }
    if (timedOut) {
      throw new MusicSearchError('timeout', 'La búsqueda musical tardó demasiado en responder')
    }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      throw new MusicSearchError('offline', 'Sin conexión a internet')
    }
    throw new MusicSearchError('upstream', 'No se pudo conectar con el catálogo musical')
  } finally {
    clearTimeout(timer)
    externalSignal?.removeEventListener('abort', onExternalAbort)
  }
}

export class ActivitiesApiError extends Error {
  status: number

  constructor(message: string, status: number) {
    super(message)
    this.name = 'ActivitiesApiError'
    this.status = status
  }
}

async function request<T>(endpoint: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers || {})
  if (!headers.has('Content-Type') && options.body) {
    headers.set('Content-Type', 'application/json')
  }

  const response = await fetch(endpoint, {
    ...options,
    headers,
    credentials: 'include',
  })

  let data: any = null
  const contentType = response.headers.get('content-type')
  if (contentType && contentType.includes('application/json')) {
    data = await response.json()
  }

  if (!response.ok) {
    const errorMessage = data?.error || response.statusText || 'Error en la solicitud'
    throw new ActivitiesApiError(errorMessage, response.status)
  }

  return data as T
}

export const activitiesApi = {
  async getTodayActivity(): Promise<TodayActivityResponse> {
    return await request<TodayActivityResponse>('/api/activities/today', {
      method: 'GET',
    })
  },

  async submitActivity(
    activityId: string,
    input: SubmitActivityInput
  ): Promise<SubmitActivityResponse> {
    return await request<SubmitActivityResponse>(`/api/activities/${activityId}/submissions`, {
      method: 'POST',
      body: JSON.stringify(input),
    })
  },

  async getActivityResults(activityId: string): Promise<TodayActivityResponse> {
    return await request<TodayActivityResponse>(`/api/activities/${activityId}/results`, {
      method: 'GET',
    })
  },

  async getHistory(): Promise<ActivityHistoryResponse> {
    return await request<ActivityHistoryResponse>('/api/activities/history', {
      method: 'GET',
    })
  },

  async getCalendarMonth(month: string): Promise<ActivityCalendarResponse> {
    const encoded = encodeURIComponent(month)
    return await request<ActivityCalendarResponse>(`/api/activities/calendar?month=${encoded}`, {
      method: 'GET',
    })
  },

  async searchMusic(query: string, signal?: AbortSignal): Promise<MusicSearchResult> {
    return await searchItunesTracks(query, { signal })
  },
}
