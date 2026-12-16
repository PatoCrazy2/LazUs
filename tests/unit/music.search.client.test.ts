import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  MusicSearchError,
  searchItunesTracks,
} from '../../src/features/activities/api/activities.api'

describe('searchItunesTracks (búsqueda directa cliente)', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('retorna arreglo vacío sin hacer fetch si la consulta tiene menos de 2 caracteres', async () => {
    const fetchMock = vi.fn()
    const result = await searchItunesTracks(' a ', { fetchImpl: fetchMock as unknown as typeof fetch })
    expect(result).toEqual({ tracks: [] })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('consulta iTunes directamente, mapea portada 600x600bb y filtra tracks sin preview HTTPS', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      expect(url).toBe(
        'https://itunes.apple.com/search?term=coldplay%20yellow&entity=song&limit=8&country=MX'
      )
      return new Response(
        JSON.stringify({
          results: [
            {
              trackId: 1122782283,
              trackName: 'Yellow',
              artistName: 'Coldplay',
              collectionName: 'Parachutes',
              artworkUrl100: 'https://is1-ssl.mzstatic.com/image/thumb/100x100bb.jpg',
              previewUrl: 'https://audio-ssl.itunes.apple.com/preview.m4a',
              trackViewUrl: 'https://music.apple.com/mx/album/yellow/1122782080',
            },
            {
              trackId: 999,
              trackName: 'Sin preview',
              artistName: 'Artista',
              artworkUrl100: 'https://is1-ssl.mzstatic.com/image/thumb/100x100bb.jpg',
              previewUrl: '',
            },
            {
              trackId: 1000,
              trackName: 'HTTP inseguro',
              artistName: 'Artista',
              artworkUrl100: 'http://is1-ssl.mzstatic.com/image/thumb/100x100bb.jpg',
              previewUrl: 'https://audio-ssl.itunes.apple.com/preview2.m4a',
            },
          ],
        }),
        {
          status: 200,
          headers: { 'content-type': 'text/javascript; charset=utf-8' },
        }
      )
    })

    const result = await searchItunesTracks('coldplay yellow', {
      fetchImpl: fetchMock as unknown as typeof fetch,
    })

    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(result.tracks).toEqual([
      {
        track_id: '1122782283',
        title: 'Yellow',
        artist: 'Coldplay',
        album: 'Parachutes',
        artwork_url: 'https://is1-ssl.mzstatic.com/image/thumb/600x600bb.jpg',
        preview_url: 'https://audio-ssl.itunes.apple.com/preview.m4a',
        external_url: 'https://music.apple.com/mx/album/yellow/1122782080',
      },
    ])
  })

  it('lanza MusicSearchError(rate_limited) cuando iTunes responde 429 o 403', async () => {
    const fetch429 = vi.fn(async () => new Response('rate limited', { status: 429 }))
    await expect(
      searchItunesTracks('yellow', { fetchImpl: fetch429 as unknown as typeof fetch })
    ).rejects.toMatchObject({
      name: 'MusicSearchError',
      code: 'rate_limited',
      status: 429,
    })

    const fetch403 = vi.fn(async () => new Response('forbidden', { status: 403 }))
    await expect(
      searchItunesTracks('yellow', { fetchImpl: fetch403 as unknown as typeof fetch })
    ).rejects.toMatchObject({
      name: 'MusicSearchError',
      code: 'rate_limited',
      status: 403,
    })
  })

  it('lanza MusicSearchError(upstream) ante respuesta HTTP 5xx o HTML inesperado', async () => {
    const fetch500 = vi.fn(async () => new Response('error', { status: 503 }))
    await expect(
      searchItunesTracks('yellow', { fetchImpl: fetch500 as unknown as typeof fetch })
    ).rejects.toMatchObject({
      name: 'MusicSearchError',
      code: 'upstream',
      status: 503,
    })

    const fetchHtml = vi.fn(
      async () =>
        new Response('<html>blocked</html>', {
          status: 200,
          headers: { 'content-type': 'text/html' },
        })
    )
    await expect(
      searchItunesTracks('yellow', { fetchImpl: fetchHtml as unknown as typeof fetch })
    ).rejects.toMatchObject({
      name: 'MusicSearchError',
      code: 'upstream',
    })
  })

  it('lanza MusicSearchError(timeout) cuando se agota timeoutMs', async () => {
    const slowFetch = vi.fn(
      (_input: RequestInfo | URL, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            reject(new DOMException('Aborted', 'AbortError'))
          })
        })
    )

    await expect(
      searchItunesTracks('yellow', {
        fetchImpl: slowFetch as unknown as typeof fetch,
        timeoutMs: 15,
      })
    ).rejects.toMatchObject({
      name: 'MusicSearchError',
      code: 'timeout',
    })
  })

  it('lanza MusicSearchError(offline) cuando navigator.onLine es false', async () => {
    vi.stubGlobal('navigator', { onLine: false })
    const fetchMock = vi.fn()

    try {
      await searchItunesTracks('yellow', { fetchImpl: fetchMock as unknown as typeof fetch })
      expect.unreachable('Debió lanzar MusicSearchError')
    } catch (error) {
      expect(error).toBeInstanceOf(MusicSearchError)
      expect((error as MusicSearchError).code).toBe('offline')
    }
    expect(fetchMock).not.toHaveBeenCalled()
  })
})
