import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react'
import type { LoginInput, RegisterInput, UpdateProfileInput } from '../../../../shared'
import { clearLocalSessionData } from '../../../db'
import { authApi } from '../api/auth.api'
import { authStore } from '../store/auth.store'
import { authTransitionStore } from '../store/authTransition'

export const AUTH_QUERY_KEY = ['auth', 'me'] as const

function clearNonAuthQueries(queryClient: ReturnType<typeof useQueryClient>) {
  queryClient.removeQueries({
    predicate: (query) => query.queryKey[0] !== 'auth',
  })
}

export function useAuth() {
  const queryClient = useQueryClient()
  const [hasResolvedInitialAuth, setHasResolvedInitialAuth] = useState(false)
  const [isDexieResolved, setIsDexieResolved] = useState(false)
  const isAuthTransitioning = useSyncExternalStore(
    authTransitionStore.subscribe,
    authTransitionStore.getSnapshot,
    () => false
  )

  const beginAuthTransition = useCallback(() => {
    authTransitionStore.begin()
  }, [])

  const finishAuthTransition = useCallback(() => {
    authTransitionStore.finish()
  }, [])

  // Consulta de perfil en servidor con sincronización local en Dexie
  const meQuery = useQuery({
    queryKey: AUTH_QUERY_KEY,
    queryFn: async ({ signal }) => {
      try {
        const response = await authApi.getMe()
        if (signal.aborted) {
          throw new DOMException('Aborted', 'AbortError')
        }
        await authStore.saveProfile(response.user)
        return response.user
      } catch (err: unknown) {
        if (signal.aborted || authTransitionStore.getSnapshot()) {
          throw err
        }
        // Invariant 1.2: Solo un HTTP 401 explícito revoca el perfil local en Dexie
        const status = (err as { status?: number })?.status
        if (status === 401) {
          await clearLocalSessionData()
          clearNonAuthQueries(queryClient)
          queryClient.setQueryData(AUTH_QUERY_KEY, null)
          return null
        }
        // Fallos de red, ECONNREFUSED o 5xx: recuperar perfil de Dexie para mantener sesión offline
        const localUser = await authStore.getProfile()
        if (localUser) {
          return {
            id: localUser.id,
            email: localUser.email,
            displayName: localUser.displayName,
            avatarUrl: localUser.avatarUrl || null,
            emailVerified: localUser.emailVerified ?? false,
            hasPassword: localUser.hasPassword ?? true,
          }
        }
        throw err
      }
    },
    retry: false,
    staleTime: 5 * 60 * 1000, // 5 minutos de validez en memoria
  })

  const { data } = meQuery

  // 1. Sincronización proactiva instantánea desde Dexie al arrancar (Instant-On)
  useEffect(() => {
    void authStore
      .getProfile()
      .then((localUser) => {
        if (localUser) {
          if (!queryClient.getQueryData(AUTH_QUERY_KEY)) {
            queryClient.setQueryData(AUTH_QUERY_KEY, {
              id: localUser.id,
              email: localUser.email,
              displayName: localUser.displayName,
              avatarUrl: localUser.avatarUrl || null,
              emailVerified: localUser.emailVerified ?? false,
              hasPassword: localUser.hasPassword ?? true,
            })
          }
          setHasResolvedInitialAuth(true)
        }
        setIsDexieResolved(true)
      })
      .catch(() => {
        setIsDexieResolved(true)
      })
  }, [queryClient])

  // 2. Resolución normal de arranque: cuando Dexie y meQuery (éxito o error) han respondido
  useEffect(() => {
    if (!hasResolvedInitialAuth && isDexieResolved && meQuery.isFetched) {
      setHasResolvedInitialAuth(true)
    }
  }, [hasResolvedInitialAuth, isDexieResolved, meQuery.isFetched])

  // 3. Timeout de seguridad anti-splash infinito (4s):
  // Si la red se cuelga o no responde, forzamos hasResolvedInitialAuth para no atrapar al usuario.
  // Limpia el timer cuando la resolución normal o el timeout concluyen.
  useEffect(() => {
    if (hasResolvedInitialAuth) return
    const timer = setTimeout(() => {
      setHasResolvedInitialAuth(true)
    }, 4000)
    return () => clearTimeout(timer)
  }, [hasResolvedInitialAuth])

  // Mutación de Login
  const loginMutation = useMutation({
    mutationFn: async (input: LoginInput) => {
      await queryClient.cancelQueries({ queryKey: AUTH_QUERY_KEY })
      const response = await authApi.login(input)
      await queryClient.cancelQueries({ queryKey: AUTH_QUERY_KEY })
      await clearLocalSessionData()
      clearNonAuthQueries(queryClient)
      await authStore.saveProfile(response.user)
      queryClient.setQueryData(AUTH_QUERY_KEY, response.user)
      return response.user
    },
  })

  // Mutación de Registro
  const registerMutation = useMutation({
    mutationFn: async (input: RegisterInput) => {
      await queryClient.cancelQueries({ queryKey: AUTH_QUERY_KEY })
      const response = await authApi.register(input)
      await queryClient.cancelQueries({ queryKey: AUTH_QUERY_KEY })
      await clearLocalSessionData()
      clearNonAuthQueries(queryClient)
      await authStore.saveProfile(response.user)
      queryClient.setQueryData(AUTH_QUERY_KEY, response.user)
      return response.user
    },
  })

  // Mutación de Actualización de Perfil (Nombre visible)
  const updateProfileMutation = useMutation({
    mutationFn: async (input: UpdateProfileInput) => {
      const response = await authApi.updateProfile(input)
      await authStore.saveProfile(response.user)
      queryClient.setQueryData(AUTH_QUERY_KEY, response.user)
      return response.user
    },
  })

  // Mutación de Logout
  const logoutMutation = useMutation({
    mutationFn: async () => {
      try {
        await authApi.logout()
      } finally {
        await queryClient.cancelQueries({ queryKey: AUTH_QUERY_KEY })
        await clearLocalSessionData()
        clearNonAuthQueries(queryClient)
        queryClient.setQueryData(AUTH_QUERY_KEY, null)
      }
    },
  })

  return {
    user: data || null,
    hasResolvedInitialAuth,
    isLoading: !hasResolvedInitialAuth,
    isAuthenticated: Boolean(data),
    isAuthTransitioning,
    beginAuthTransition,
    finishAuthTransition,
    isSyncingInBackground: meQuery.isFetching,
    isError: meQuery.isError,
    error: meQuery.error,
    refetch: meQuery.refetch,
    login: loginMutation.mutateAsync,
    register: registerMutation.mutateAsync,
    updateProfile: updateProfileMutation.mutateAsync,
    logout: logoutMutation.mutateAsync,
    isLoggingIn: loginMutation.isPending,
    isRegistering: registerMutation.isPending,
    isUpdatingProfile: updateProfileMutation.isPending,
    updateProfileError: updateProfileMutation.error,
    isLoggingOut: logoutMutation.isPending,
  }
}

export type AuthContextValue = ReturnType<typeof useAuth>


