import { describe, expect, it } from 'vitest'
import { ALLOWED_SEGMENTATION_ASSETS } from '../../server/features/media/segmentation-assets.routes'
import { ResendVerificationInputSchema } from '../../shared'

describe('Bloque 2 — Regresión unitaria de seguridad (M3, M6)', () => {
  it('M3: ALLOWED_SEGMENTATION_ASSETS contiene exclusivamente resources.json y hashes SHA-256 de 64 chars', () => {
    expect(ALLOWED_SEGMENTATION_ASSETS.has('resources.json')).toBe(true)
    expect(ALLOWED_SEGMENTATION_ASSETS.size).toBe(23)

    for (const filename of ALLOWED_SEGMENTATION_ASSETS) {
      if (filename === 'resources.json') continue
      expect(filename).toMatch(/^[a-f0-9]{64}$/)
    }

    expect(ALLOWED_SEGMENTATION_ASSETS.has('secret.env')).toBe(false)
    expect(ALLOWED_SEGMENTATION_ASSETS.has('missing-chunk.bin')).toBe(false)
    expect(ALLOWED_SEGMENTATION_ASSETS.has('../resources.json')).toBe(false)
  })

  it('M6: ResendVerificationInputSchema acepta turnstileToken opcional y rechaza campos extra (.strict())', () => {
    const withoutToken = ResendVerificationInputSchema.safeParse({
      email: 'user@lazus.test',
    })
    expect(withoutToken.success).toBe(true)

    const withToken = ResendVerificationInputSchema.safeParse({
      email: 'user@lazus.test',
      turnstileToken: 'cf-turnstile-token-valid',
    })
    expect(withToken.success).toBe(true)

    const extraField = ResendVerificationInputSchema.safeParse({
      email: 'user@lazus.test',
      turnstileToken: 'tok',
      admin: true,
    })
    expect(extraField.success).toBe(false)
  })
})
