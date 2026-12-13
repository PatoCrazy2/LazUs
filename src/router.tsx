import {
  createRootRouteWithContext,
  createRoute,
  createRouter,
  Outlet,
  redirect,
} from '@tanstack/react-router'
import { type TapIntent, TapIntentSchema } from '../shared'
import {
  AuthLayout,
  ForgotPasswordModal,
  LoginForm,
  RegisterForm,
  ResetPasswordForm,
  VerifyEmailCard,
} from './features/auth/components'
import type { AuthContextValue } from './features/auth/hooks/useAuth'
import { LinkResolverPage } from './features/couple/components/LinkResolverPage'
import { TapResolverPage } from './features/nfc'
import { PrivacyPolicyPage, TermsOfServicePage } from './pages/LegalPages'

export interface RouterContext {
  auth: AuthContextValue
}

// 1. Root Route: Instant-On rendering (no double splash on /login or guest routes)
const PROTECTED_APP_PATHS = new Set(['/', '/moments', '/us'])

const rootRoute = createRootRouteWithContext<RouterContext>()({
  component: function RootComponent() {
    const context = rootRoute.useRouteContext()
    const isProtectedAppPath =
      typeof window !== 'undefined' && PROTECTED_APP_PATHS.has(window.location.pathname)

    if (isProtectedAppPath && !context.auth?.hasResolvedInitialAuth) {
      return <div className="min-h-[100dvh] bg-white" aria-busy="true" />
    }
    return <Outlet />
  },
})

// 2. Guest Layout Route: Shell for Login, Register, Forgot Password, Reset Password
const guestLayoutRoute = createRoute({
  getParentRoute: () => rootRoute,
  id: 'guest',
  validateSearch: (search: Record<string, unknown>): { redirect?: string } => {
    return {
      redirect: typeof search.redirect === 'string' ? search.redirect : undefined,
    }
  },
  beforeLoad: ({ context, search }) => {
    // Invariant 1.1: Do not prematurely redirect during initial hydration
    if (!context.auth.hasResolvedInitialAuth) return
    // Hold redirect while login/register liquid morph -> rising check bubble -> burst runs
    if (context.auth.isAuthTransitioning) return
    if (context.auth.isAuthenticated) {
      const destination = (search as { redirect?: string })?.redirect
      if (destination && destination.startsWith('/')) {
        throw redirect({ href: destination })
      }
      throw redirect({ to: '/' })
    }
  },
  component: function GuestLayout() {
    return <AuthLayout />
  },
})

// Guest child routes
const loginRoute = createRoute({
  getParentRoute: () => guestLayoutRoute,
  path: '/login',
  component: LoginForm,
})

const registerRoute = createRoute({
  getParentRoute: () => guestLayoutRoute,
  path: '/register',
  component: RegisterForm,
})

const forgotPasswordRoute = createRoute({
  getParentRoute: () => guestLayoutRoute,
  path: '/forgot-password',
  component: ForgotPasswordModal,
})

const resetPasswordRoute = createRoute({
  getParentRoute: () => guestLayoutRoute,
  path: '/reset-password',
  validateSearch: (search: Record<string, unknown>): { token?: string } => {
    return {
      token: typeof search.token === 'string' ? search.token : undefined,
    }
  },
  component: ResetPasswordForm,
})

// 3. Dual-Access Verify Email Route: accessible with or without active session
const verifyEmailRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/verify-email',
  validateSearch: (search: Record<string, unknown>): { token?: string } => {
    return {
      token: typeof search.token === 'string' ? search.token : undefined,
    }
  },
  component: function VerifyEmailPage() {
    return (
      <AuthLayout>
        <VerifyEmailCard />
      </AuthLayout>
    )
  },
})

// 4. Dual-Access NFC / Deep Link Route (/link/:identifier)
const linkRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/link/$identifier',
  component: LinkResolverPage,
})

// 4b. Public Legal Routes (/privacy, /terms) — accessible with or without session (required for OAuth / stores)
const privacyRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/privacy',
  component: PrivacyPolicyPage,
})

const termsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/terms',
  component: TermsOfServicePage,
})

// 5. Instant NFC Bracelet Deep Link Route (/tap/:tagId) - Zero Web NFC API dependency
export const tapRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/tap/$tagId',
  beforeLoad: ({ context, params }) => {
    if (!context.auth.hasResolvedInitialAuth) return
    if (!context.auth.isAuthenticated) {
      throw redirect({
        to: '/login',
        search: { redirect: `/tap/${params.tagId}` },
      })
    }
  },
  component: TapResolverPage,
})

// 6. Authenticated Layout & Child Routes: Guarded couple space (/, /moments, /us)
export type AuthenticatedOnboardingStep = 'step_bracelet' | 'step_partner'
export type MomentsTab = 'history' | 'lazus'
export type TodayFocusTarget = 'activity' | 'reveal'
export type TodayFromSource = 'affection'
export type UsFocusTarget = 'anniversary'
export type UsOpenModal = 'notifications'

export const authenticatedLayoutRoute = createRoute({
  getParentRoute: () => rootRoute,
  id: 'app',
  beforeLoad: ({ context }) => {
    // Invariant 1.1: Do not eject user while checking Dexie / session
    if (!context.auth.hasResolvedInitialAuth) return
    if (!context.auth.isAuthenticated) {
      throw redirect({ to: '/login' })
    }
  },
})

export const authenticatedRoute = createRoute({
  getParentRoute: () => authenticatedLayoutRoute,
  path: '/',
  validateSearch: (
    search: Record<string, unknown>
  ): {
    tapIntent?: TapIntent
    onboardingStep?: AuthenticatedOnboardingStep
    openCode?: boolean
    openRadar?: boolean
    postpone?: boolean
    focus?: TodayFocusTarget
    from?: TodayFromSource
  } => {
    const parsed = TapIntentSchema.safeParse(search.tapIntent)
    const onboardingStep =
      search.onboardingStep === 'step_bracelet' || search.onboardingStep === 'step_partner'
        ? search.onboardingStep
        : undefined
    const openCode = search.openCode === true || search.openCode === 'true' ? true : undefined
    const openRadar = search.openRadar === true || search.openRadar === 'true' ? true : undefined
    const postpone = search.postpone === true || search.postpone === 'true' ? true : undefined
    const focus: TodayFocusTarget | undefined =
      search.focus === 'activity' || search.focus === 'reveal' ? search.focus : undefined
    const from: TodayFromSource | undefined =
      search.from === 'affection' ? 'affection' : undefined
    return {
      tapIntent: parsed.success ? parsed.data : undefined,
      onboardingStep,
      openCode,
      openRadar,
      postpone,
      focus,
      from,
    }
  },
})

export const momentsRoute = createRoute({
  getParentRoute: () => authenticatedLayoutRoute,
  path: '/moments',
  validateSearch: (search: Record<string, unknown>): { tab?: MomentsTab; month?: string } => {
    // Fallback seguro: enlaces antiguos con ?tab=album aterrizan en la vista principal de Momentos
    const tab: MomentsTab | undefined =
      search.tab === 'lazus'
        ? 'lazus'
        : search.tab === 'history' || search.tab === 'album'
          ? 'history'
          : undefined
    const month =
      typeof search.month === 'string' && /^\d{4}-\d{2}$/.test(search.month)
        ? search.month
        : undefined
    return { tab, month }
  },
})

export const usRoute = createRoute({
  getParentRoute: () => authenticatedLayoutRoute,
  path: '/us',
  validateSearch: (
    search: Record<string, unknown>
  ): { focus?: UsFocusTarget; open?: UsOpenModal } => {
    const focus: UsFocusTarget | undefined =
      search.focus === 'anniversary' ? 'anniversary' : undefined
    const open: UsOpenModal | undefined =
      search.open === 'notifications' ? 'notifications' : undefined
    return { focus, open }
  },
})

// Assemble route tree
const routeTree = rootRoute.addChildren([
  guestLayoutRoute.addChildren([
    loginRoute,
    registerRoute,
    forgotPasswordRoute,
    resetPasswordRoute,
  ]),
  verifyEmailRoute,
  linkRoute,
  privacyRoute,
  termsRoute,
  tapRoute,
  authenticatedLayoutRoute.addChildren([authenticatedRoute, momentsRoute, usRoute]),
])

export const router = createRouter({
  routeTree,
  context: {
    // Initial dummy context; provided at runtime by <RouterProvider context={{ auth }} />
    auth: undefined!,
  },
  defaultPreload: 'intent',
})

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router
  }
}