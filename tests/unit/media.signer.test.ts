import { describe, expect, it } from 'vitest'
import {
  LocalDevMediaSigner,
  MAX_UPLOAD_SIZE_BYTES,
  R2SigV4Signer,
  createMediaObjectInspector,
  createMediaSigner,
  resolveRequestOrigin,
  verifyLocalDevSignature,
} from '../../server/features/media/r2.signer'
import { getClientIp } from '../../server/lib/rate-limit'
import {
  MAX_PHOTO_SIZE_BYTES,
  MAX_VOICE_SIZE_BYTES,
  RequestUploadUrlInputSchema,
  UPLOAD_URL_TTL_SECONDS,
  VIEW_URL_TTL_SECONDS,
} from '../../shared'

describe('Fase 1: R2 SigV4 Signer, Local Dev Fallback y Contratos Media', () => {
  const fixedNow = new Date('2026-11-26T18:00:00.000Z')

  const r2Signer = new R2SigV4Signer({
    accountId: 'acc1234567890',
    bucketName: 'lazus-media',
    accessKeyId: 'AKIAEXAMPLEKEY',
    secretAccessKey: 'super-secret-r2-key-value',
  })

  it('genera una URL prefirmada PUT AWS SigV4 válida y determinista con TTL <= 10 min', async () => {
    const result = await r2Signer.createUploadUrl({
      key: 'couples/couple-1/photo/img-1.webp',
      contentType: 'image/webp',
      expiresInSeconds: 600,
      now: fixedNow,
    })

    expect(result.mode).toBe('r2')
    expect(result.method).toBe('PUT')
    expect(result.expiresIn).toBe(600)
    expect(result.expiresAt).toBe('2026-11-26T18:10:00.000Z')
    expect(result.headers['Content-Type']).toBe('image/webp')

    const parsed = new URL(result.url)
    expect(parsed.origin).toBe('https://acc1234567890.r2.cloudflarestorage.com')
    expect(parsed.pathname).toBe('/lazus-media/couples/couple-1/photo/img-1.webp')
    expect(parsed.searchParams.get('X-Amz-Algorithm')).toBe('AWS4-HMAC-SHA256')
    expect(parsed.searchParams.get('X-Amz-Credential')).toBe(
      'AKIAEXAMPLEKEY/20261126/auto/s3/aws4_request'
    )
    expect(parsed.searchParams.get('X-Amz-Date')).toBe('20261126T180000Z')
    expect(parsed.searchParams.get('X-Amz-Expires')).toBe('600')
    expect(parsed.searchParams.get('X-Amz-SignedHeaders')).toBe('content-type;host')
    expect(parsed.searchParams.get('X-Amz-Signature')).toMatch(/^[a-f0-9]{64}$/)

    // Determinismo con la misma fecha
    const second = await r2Signer.createUploadUrl({
      key: 'couples/couple-1/photo/img-1.webp',
      contentType: 'image/webp',
      expiresInSeconds: 600,
      now: fixedNow,
    })
    expect(second.url).toBe(result.url)
  })

  it('firma content-length en R2 SigV4 sin devolver Content-Length en headers del navegador', async () => {
    const sized = await r2Signer.createUploadUrl({
      key: 'couples/couple-1/photo/img-sized.webp',
      contentType: 'image/webp',
      contentLength: 123_456,
      expiresInSeconds: 600,
      now: fixedNow,
    })

    const parsed = new URL(sized.url)
    expect(parsed.searchParams.get('X-Amz-SignedHeaders')).toBe('content-length;content-type;host')
    expect(parsed.searchParams.get('X-Amz-Signature')).toMatch(/^[a-f0-9]{64}$/)

    // Fetch API: nunca devolver Content-Length en headers (forbidden header en browsers)
    expect(sized.headers).toEqual({ 'Content-Type': 'image/webp' })
    expect('Content-Length' in sized.headers).toBe(false)
    expect('content-length' in sized.headers).toBe(false)

    // Un tamaño distinto produce una firma distinta (bloquea abuso de tamaño en R2)
    const differentSize = await r2Signer.createUploadUrl({
      key: 'couples/couple-1/photo/img-sized.webp',
      contentType: 'image/webp',
      contentLength: 123_457,
      expiresInSeconds: 600,
      now: fixedNow,
    })
    expect(new URL(differentSize.url).searchParams.get('X-Amz-Signature')).not.toBe(
      parsed.searchParams.get('X-Amz-Signature')
    )

    // Rechaza contentLength inválido (<= 0 o > MAX_UPLOAD_SIZE_BYTES)
    await expect(
      r2Signer.createUploadUrl({
        key: 'couples/couple-1/photo/img-sized.webp',
        contentType: 'image/webp',
        contentLength: 0,
        now: fixedNow,
      })
    ).rejects.toThrow(RangeError)

    await expect(
      r2Signer.createUploadUrl({
        key: 'couples/couple-1/photo/img-sized.webp',
        contentType: 'image/webp',
        contentLength: MAX_UPLOAD_SIZE_BYTES + 1,
        now: fixedNow,
      })
    ).rejects.toThrow(RangeError)
  })

  it('genera una URL firmada GET AWS SigV4 válida con TTL <= 15 min', async () => {
    const result = await r2Signer.createViewUrl({
      key: 'couples/couple-1/voice/note-1.webm',
      expiresInSeconds: 900,
      now: fixedNow,
    })

    expect(result.mode).toBe('r2')
    expect(result.method).toBe('GET')
    expect(result.expiresIn).toBe(900)
    expect(result.expiresAt).toBe('2026-11-26T18:15:00.000Z')

    const parsed = new URL(result.url)
    expect(parsed.searchParams.get('X-Amz-SignedHeaders')).toBe('host')
    expect(parsed.searchParams.get('X-Amz-Expires')).toBe('900')
    expect(parsed.searchParams.get('X-Amz-Signature')).toMatch(/^[a-f0-9]{64}$/)
  })

  it('rechaza TTLs que violen las invariantes de seguridad (>10 min PUT o >15 min GET)', async () => {
    await expect(
      r2Signer.createUploadUrl({
        key: 'couples/c1/photo/a.webp',
        contentType: 'image/webp',
        expiresInSeconds: UPLOAD_URL_TTL_SECONDS + 1,
      })
    ).rejects.toThrow(RangeError)

    await expect(
      r2Signer.createViewUrl({
        key: 'couples/c1/photo/a.webp',
        expiresInSeconds: VIEW_URL_TTL_SECONDS + 1,
      })
    ).rejects.toThrow(RangeError)
  })

  it('rechaza claves R2 con path traversal', async () => {
    await expect(
      r2Signer.createViewUrl({
        key: '../secrets.txt',
      })
    ).rejects.toThrow()
  })

  it('usa LocalDevMediaSigner en desarrollo sin credenciales R2 y verifica firma HMAC + expiración', async () => {
    const signer = createMediaSigner({
      ENVIRONMENT: 'development',
      APP_BASE_URL: 'http://localhost:5173',
      AUTH_SECRET: 'dev-secret-123',
    })
    expect(signer).toBeInstanceOf(LocalDevMediaSigner)
    expect(signer.mode).toBe('local-dev')

    const upload = await signer.createUploadUrl({
      key: 'couples/c1/photo/test.webp',
      contentType: 'image/webp',
      expiresInSeconds: 300,
      now: fixedNow,
    })
    const parsed = new URL(upload.url)
    expect(parsed.pathname).toBe('/api/media/dev-object')

    const validNow = await verifyLocalDevSignature({
      secret: 'dev-secret-123',
      op: 'put',
      key: parsed.searchParams.get('key')!,
      exp: Number(parsed.searchParams.get('exp')),
      ct: parsed.searchParams.get('ct')!,
      sig: parsed.searchParams.get('sig')!,
      now: new Date(fixedNow.getTime() + 60_000),
    })
    expect(validNow).toBe(true)

    const expired = await verifyLocalDevSignature({
      secret: 'dev-secret-123',
      op: 'put',
      key: parsed.searchParams.get('key')!,
      exp: Number(parsed.searchParams.get('exp')),
      ct: parsed.searchParams.get('ct')!,
      sig: parsed.searchParams.get('sig')!,
      now: new Date(fixedNow.getTime() + 400_000),
    })
    expect(expired).toBe(false)

    // Con contentLength: incluye cl en query y firma HMAC (y nunca en headers)
    const sizedUpload = await signer.createUploadUrl({
      key: 'couples/c1/photo/sized.webp',
      contentType: 'image/webp',
      contentLength: 4096,
      expiresInSeconds: 300,
      now: fixedNow,
    })
    expect(sizedUpload.headers).toEqual({ 'Content-Type': 'image/webp' })
    const parsedSized = new URL(sizedUpload.url)
    expect(parsedSized.searchParams.get('cl')).toBe('4096')

    const validWithCl = await verifyLocalDevSignature({
      secret: 'dev-secret-123',
      op: 'put',
      key: parsedSized.searchParams.get('key')!,
      exp: Number(parsedSized.searchParams.get('exp')),
      ct: parsedSized.searchParams.get('ct')!,
      cl: Number(parsedSized.searchParams.get('cl')),
      sig: parsedSized.searchParams.get('sig')!,
      now: new Date(fixedNow.getTime() + 60_000),
    })
    expect(validWithCl).toBe(true)

    // Manipular o quitar cl invalida la firma HMAC
    const tamperedCl = await verifyLocalDevSignature({
      secret: 'dev-secret-123',
      op: 'put',
      key: parsedSized.searchParams.get('key')!,
      exp: Number(parsedSized.searchParams.get('exp')),
      ct: parsedSized.searchParams.get('ct')!,
      cl: 8192,
      sig: parsedSized.searchParams.get('sig')!,
      now: new Date(fixedNow.getTime() + 60_000),
    })
    expect(tamperedCl).toBe(false)

    const strippedCl = await verifyLocalDevSignature({
      secret: 'dev-secret-123',
      op: 'put',
      key: parsedSized.searchParams.get('key')!,
      exp: Number(parsedSized.searchParams.get('exp')),
      ct: parsedSized.searchParams.get('ct')!,
      sig: parsedSized.searchParams.get('sig')!,
      now: new Date(fixedNow.getTime() + 60_000),
    })
    expect(strippedCl).toBe(false)
  })

  it('getClientIp prioriza cf-connecting-ip, luego x-forwarded-for, x-real-ip y fallback 127.0.0.1', () => {
    const makeCtx = (headers: Record<string, string>) => ({
      req: {
        header: (name: string) => headers[name.toLowerCase()],
      },
    })

    expect(
      getClientIp(
        makeCtx({
          'cf-connecting-ip': '203.0.113.10',
          'x-forwarded-for': '198.51.100.2, 198.51.100.3',
        })
      )
    ).toBe('203.0.113.10')

    expect(
      getClientIp(
        makeCtx({
          'x-forwarded-for': ' 198.51.100.2 , 198.51.100.3 ',
          'x-real-ip': '192.0.2.5',
        })
      )
    ).toBe('198.51.100.2')

    expect(getClientIp(makeCtx({ 'x-real-ip': '192.0.2.5' }))).toBe('192.0.2.5')
    expect(getClientIp(makeCtx({}))).toBe('127.0.0.1')
  })

  it('prioriza requestOrigin sobre APP_BASE_URL en LocalDevMediaSigner y resuelve headers de túnel', async () => {
    const signer = createMediaSigner(
      {
        ENVIRONMENT: 'development',
        APP_BASE_URL: 'http://localhost:5173',
        AUTH_SECRET: 'dev-secret-123',
      },
      { requestOrigin: 'https://pareja-demo.ngrok-free.app' }
    )
    expect(signer).toBeInstanceOf(LocalDevMediaSigner)

    const view = await signer.createViewUrl({
      key: 'couples/c1/photo/test.webp',
      expiresInSeconds: 300,
      now: fixedNow,
    })
    const parsed = new URL(view.url)
    expect(parsed.origin).toBe('https://pareja-demo.ngrok-free.app')
    expect(parsed.pathname).toBe('/api/media/dev-object')

    // resolveRequestOrigin con URL directa (LAN / localhost)
    expect(
      resolveRequestOrigin({
        url: 'http://192.168.1.42:5173/api/media/view-url',
        header: () => undefined,
      })
    ).toBe('http://192.168.1.42:5173')

    // resolveRequestOrigin con túnel/proxy (X-Forwarded-Proto + X-Forwarded-Host)
    expect(
      resolveRequestOrigin({
        url: 'http://localhost:5173/api/media/view-url',
        header: (name) => {
          const map: Record<string, string> = {
            'x-forwarded-proto': 'https',
            'x-forwarded-host': 'lazus-tunnel.ngrok-free.app',
          }
          return map[name.toLowerCase()]
        },
      })
    ).toBe('https://lazus-tunnel.ngrok-free.app')

    // Con credenciales R2 reales, requestOrigin no altera R2SigV4Signer
    const prodSigner = createMediaSigner(
      {
        ENVIRONMENT: 'development',
        R2_ACCOUNT_ID: 'acc1234567890',
        R2_BUCKET_NAME: 'lazus-media',
        R2_ACCESS_KEY_ID: 'AKIAEXAMPLEKEY',
        R2_SECRET_ACCESS_KEY: 'super-secret-r2-key-value',
      },
      { requestOrigin: 'https://pareja-demo.ngrok-free.app' }
    )
    expect(prodSigner).toBeInstanceOf(R2SigV4Signer)
  })

  it('falla explícitamente en producción si faltan credenciales R2 (signer e inspector HEAD)', async () => {
    expect(() =>
      createMediaSigner({
        ENVIRONMENT: 'production',
        R2_BUCKET_NAME: 'lazus-media',
      })
    ).toThrow(/credenciales de Cloudflare R2/i)

    expect(() =>
      createMediaObjectInspector({
        ENVIRONMENT: 'production',
        R2_BUCKET_NAME: 'lazus-media',
      })
    ).toThrow(/MEDIA_BUCKET|credenciales de Cloudflare R2/i)

    // R2SigV4Signer genera URL firmada HEAD válida
    const headUrl = await r2Signer.createHeadUrl({
      key: 'couples/couple-1/photo/img-1.webp',
      expiresInSeconds: 60,
      now: fixedNow,
    })
    const parsedHead = new URL(headUrl)
    expect(parsedHead.origin).toBe('https://acc1234567890.r2.cloudflarestorage.com')
    expect(parsedHead.searchParams.get('X-Amz-Expires')).toBe('60')
    expect(parsedHead.searchParams.get('X-Amz-Signature')).toMatch(/^[a-f0-9]{64}$/)
  })

  it('valida MIME y tamaño máximo en RequestUploadUrlInputSchema', () => {
    const okPhoto = RequestUploadUrlInputSchema.safeParse({
      kind: 'photo',
      content_type: 'image/webp',
      size_bytes: 450_000,
    })
    expect(okPhoto.success).toBe(true)

    const okVoiceWithCodec = RequestUploadUrlInputSchema.safeParse({
      kind: 'voice',
      content_type: 'audio/webm;codecs=opus',
      size_bytes: 320_000,
    })
    expect(okVoiceWithCodec.success).toBe(true)

    const badMime = RequestUploadUrlInputSchema.safeParse({
      kind: 'photo',
      content_type: 'application/pdf',
      size_bytes: 100_000,
    })
    expect(badMime.success).toBe(false)

    const oversizedPhoto = RequestUploadUrlInputSchema.safeParse({
      kind: 'photo',
      content_type: 'image/jpeg',
      size_bytes: MAX_PHOTO_SIZE_BYTES + 1,
    })
    expect(oversizedPhoto.success).toBe(false)

    const oversizedVoice = RequestUploadUrlInputSchema.safeParse({
      kind: 'voice',
      content_type: 'audio/mp4',
      size_bytes: MAX_VOICE_SIZE_BYTES + 1,
    })
    expect(oversizedVoice.success).toBe(false)
  })
})
