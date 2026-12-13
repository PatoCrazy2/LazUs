/**
 * Cloudflare Turnstile client loader (invisible/managed `interaction-only` mode).
 *
 * Loads the official Turnstile script once on demand when `VITE_TURNSTILE_SITE_KEY`
 * is configured at build time. When unset (local dev / automated tests), Turnstile
 * is cleanly bypassed on the client.
 */

export interface TurnstileRenderOptions {
  sitekey: string
  theme?: 'light' | 'dark' | 'auto'
  appearance?: 'always' | 'execute' | 'interaction-only'
  language?: string
  callback?: (token: string) => void
  'expired-callback'?: () => void
  'error-callback'?: () => void
}

export interface TurnstileApi {
  render: (container: HTMLElement, options: TurnstileRenderOptions) => string
  reset: (widgetId?: string) => void
  remove: (widgetId?: string) => void
}

declare global {
  interface Window {
    turnstile?: TurnstileApi
  }
}

const TURNSTILE_SCRIPT_SRC =
  'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'
const TURNSTILE_SCRIPT_ID = 'lazus-cf-turnstile-script'

let scriptPromise: Promise<TurnstileApi> | null = null

export function getTurnstileSiteKey(): string {
  const raw = import.meta.env.VITE_TURNSTILE_SITE_KEY
  return typeof raw === 'string' ? raw.trim() : ''
}

export function isTurnstileEnabled(): boolean {
  return getTurnstileSiteKey().length > 0
}

export function loadTurnstileScript(): Promise<TurnstileApi> {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return Promise.reject(new Error('Turnstile requires a browser environment'))
  }

  if (window.turnstile) {
    return Promise.resolve(window.turnstile)
  }

  if (scriptPromise) {
    return scriptPromise
  }

  scriptPromise = new Promise<TurnstileApi>((resolve, reject) => {
    const existing = document.getElementById(TURNSTILE_SCRIPT_ID) as HTMLScriptElement | null
    const script = existing ?? document.createElement('script')

    const handleLoad = () => {
      if (window.turnstile) {
        resolve(window.turnstile)
      } else {
        scriptPromise = null
        reject(new Error('Turnstile script loaded without window.turnstile'))
      }
    }

    const handleError = () => {
      scriptPromise = null
      reject(new Error('Failed to load Cloudflare Turnstile script'))
    }

    script.addEventListener('load', handleLoad, { once: true })
    script.addEventListener('error', handleError, { once: true })

    if (!existing) {
      script.id = TURNSTILE_SCRIPT_ID
      script.src = TURNSTILE_SCRIPT_SRC
      script.async = true
      script.defer = true
      document.head.appendChild(script)
    }
  })

  return scriptPromise
}
