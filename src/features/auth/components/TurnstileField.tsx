import { useEffect, useRef } from 'react'
import { getTurnstileSiteKey, loadTurnstileScript } from '../lib/turnstile'

interface TurnstileFieldProps {
  onToken: (token: string | null) => void
  resetSeq?: number
  className?: string
}

/**
 * Invisible-by-default Cloudflare Turnstile widget (`appearance: 'interaction-only'`).
 * Renders nothing when `VITE_TURNSTILE_SITE_KEY` is not configured.
 */
export function TurnstileField({ onToken, resetSeq = 0, className }: TurnstileFieldProps) {
  const siteKey = getTurnstileSiteKey()
  const containerRef = useRef<HTMLDivElement | null>(null)
  const widgetIdRef = useRef<string | null>(null)
  const onTokenRef = useRef(onToken)
  const lastResetSeqRef = useRef(resetSeq)

  useEffect(() => {
    onTokenRef.current = onToken
  }, [onToken])

  useEffect(() => {
    if (!siteKey) return
    const container = containerRef.current
    if (!container) return

    let cancelled = false

    void loadTurnstileScript()
      .then((api) => {
        if (cancelled || !containerRef.current) return
        widgetIdRef.current = api.render(containerRef.current, {
          sitekey: siteKey,
          appearance: 'interaction-only',
          theme: 'light',
          language: 'es',
          callback: (token: string) => {
            onTokenRef.current(token)
          },
          'expired-callback': () => {
            onTokenRef.current(null)
          },
          'error-callback': () => {
            onTokenRef.current(null)
          },
        })
      })
      .catch(() => {
        if (!cancelled) {
          onTokenRef.current(null)
        }
      })

    return () => {
      cancelled = true
      const widgetId = widgetIdRef.current
      widgetIdRef.current = null
      if (widgetId && window.turnstile) {
        try {
          window.turnstile.remove(widgetId)
        } catch {
          // Ignore teardown errors if DOM node was already removed
        }
      }
    }
  }, [siteKey])

  useEffect(() => {
    if (!siteKey) return
    if (resetSeq === lastResetSeqRef.current) return
    lastResetSeqRef.current = resetSeq

    if (widgetIdRef.current && window.turnstile) {
      try {
        window.turnstile.reset(widgetIdRef.current)
      } catch {
        // Ignore reset errors if widget is mid-teardown
      }
    }
  }, [resetSeq, siteKey])

  if (!siteKey) {
    return null
  }

  return (
    <div
      ref={containerRef}
      className={className ?? 'flex justify-center empty:hidden'}
      data-testid="turnstile-field"
    />
  )
}
