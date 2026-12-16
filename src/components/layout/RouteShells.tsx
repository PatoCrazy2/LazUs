import { Outlet, useRouteContext } from '@tanstack/react-router'
import { AuthLayout, VerifyEmailCard } from '../../features/auth/components'

// Instant-On rendering (no double splash on /login or guest routes)
const PROTECTED_APP_PATHS = new Set(['/', '/moments', '/us'])

export function RootComponent() {
  const context = useRouteContext({ from: '__root__' })
  const isProtectedAppPath =
    typeof window !== 'undefined' && PROTECTED_APP_PATHS.has(window.location.pathname)

  if (isProtectedAppPath && !context.auth?.hasResolvedInitialAuth) {
    return <div className="min-h-[100dvh] bg-white" aria-busy="true" />
  }
  return <Outlet />
}

export function GuestLayout() {
  return <AuthLayout />
}

export function VerifyEmailPage() {
  return (
    <AuthLayout>
      <VerifyEmailCard />
    </AuthLayout>
  )
}
