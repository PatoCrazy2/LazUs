import { afterEach, describe, expect, it } from 'vitest'
import { MusicTrackSchema, PushSubscriptionKeysSchema } from '../../shared'
import { resolveLocalDevMediaSecret } from '../../server/features/media/r2.signer'

function toBase64Url(bytes: Uint8Array): string {
  let binary = ''
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i])
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

describe('Bloque 1 — Validaciones unitarias de seguridad (A4, A5, B2)', () => {
  const originalEnv = process.env.ENVIRONMENT
  const originalNodeEnv = process.env.NODE_ENV
  const originalAuthSecret = process.env.AUTH_SECRET

  afterEach(() => {
    if (originalEnv === undefined) delete process.env.ENVIRONMENT
    else process.env.ENVIRONMENT = originalEnv

    if (originalNodeEnv === undefined) delete process.env.NODE_ENV
    else process.env.NODE_ENV = originalNodeEnv

    if (originalAuthSecret === undefined) delete process.env.AUTH_SECRET
    else process.env.AUTH_SECRET = originalAuthSecret
  })

  it('A4: MusicTrackSchema rechaza URLs javascript:, data:, http: y strings sobredimensionados', () => {
    const baseValid = {
      track_id: '12345',
      title: 'Canción',
      artist: 'Artista',
      artwork_url: 'https://is1-ssl.mzstatic.com/image/thumb/cover.jpg',
      preview_url: 'https://audio-ssl.itunes.apple.com/preview.m4a',
      external_url: 'https://music.apple.com/mx/album/test',
    }

    expect(MusicTrackSchema.safeParse(baseValid).success).toBe(true)

    expect(
      MusicTrackSchema.safeParse({ ...baseValid, external_url: 'javascript:alert(1)' }).success
    ).toBe(false)
    expect(
      MusicTrackSchema.safeParse({ ...baseValid, artwork_url: 'data:image/svg+xml;base64,PHN2Zz4=' })
        .success
    ).toBe(false)
    expect(
      MusicTrackSchema.safeParse({ ...baseValid, preview_url: 'http://insecure.example.com/a.mp3' })
        .success
    ).toBe(false)
    expect(
      MusicTrackSchema.safeParse({ ...baseValid, track_id: 'x'.repeat(101) }).success
    ).toBe(false)
    expect(
      MusicTrackSchema.safeParse({
        ...baseValid,
        external_url: `https://music.apple.com/${'a'.repeat(2050)}`,
      }).success
    ).toBe(false)
    expect(
      MusicTrackSchema.safeParse({
        ...baseValid,
        artwork_url: 'https://evil.example.com/tracker.png',
      }).success
    ).toBe(false)
    expect(
      MusicTrackSchema.safeParse({
        ...baseValid,
        preview_url: 'https://evil.example.com/audio.m4a',
      }).success
    ).toBe(false)
    expect(
      MusicTrackSchema.safeParse({
        ...baseValid,
        external_url: 'https://phishing.example.com/login',
      }).success
    ).toBe(false)
    expect(
      MusicTrackSchema.safeParse({
        ...baseValid,
        artwork_url: 'https://evil-mzstatic.com/cover.jpg',
      }).success
    ).toBe(false)
  })

  it('A5: PushSubscriptionKeysSchema rechaza p256dh de 65 bytes sin prefijo 0x04', () => {
    const validAuth = toBase64Url(new Uint8Array(16).fill(7))

    const badPrefixKey = new Uint8Array(65).fill(1)
    badPrefixKey[0] = 0x02 // prefijo inválido (no 0x04)
    expect(
      PushSubscriptionKeysSchema.safeParse({
        p256dh: toBase64Url(badPrefixKey),
        auth: validAuth,
      }).success
    ).toBe(false)

    const validPrefixKey = new Uint8Array(65).fill(1)
    validPrefixKey[0] = 0x04
    expect(
      PushSubscriptionKeysSchema.safeParse({
        p256dh: toBase64Url(validPrefixKey),
        auth: validAuth,
      }).success
    ).toBe(true)
  })

  it('B2: resolveLocalDevMediaSecret falla cerrado fuera de development/test si falta AUTH_SECRET', () => {
    delete process.env.ENVIRONMENT
    delete process.env.AUTH_SECRET
    process.env.NODE_ENV = 'production'

    expect(() => resolveLocalDevMediaSecret({ ENVIRONMENT: 'staging' })).toThrow(/AUTH_SECRET/i)
    expect(() => resolveLocalDevMediaSecret({})).toThrow(/AUTH_SECRET/i)
    expect(resolveLocalDevMediaSecret({ ENVIRONMENT: 'production', AUTH_SECRET: 'real-secret' })).toBe(
      'real-secret'
    )
    expect(resolveLocalDevMediaSecret({ ENVIRONMENT: 'development' })).toBe(
      'lazus-local-dev-media-secret'
    )
  })
})
