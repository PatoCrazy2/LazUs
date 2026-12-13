import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { CurrentCoupleResponse, PairCoupleResponse } from '../../../../shared'
import { db } from '../../../db'
import { AUTH_QUERY_KEY, useAuth } from '../../auth/hooks/useAuth'
import { coupleApi } from '../api/couple.api'
import { coupleStore } from '../store/couple.store'

export const COUPLE_CURRENT_QUERY_KEY = ['couple', 'current'] as const
export const coupleCurrentQueryKey = (userId?: string | null) =>
  userId ? ([...COUPLE_CURRENT_QUERY_KEY, userId] as const) : COUPLE_CURRENT_QUERY_KEY
export const COUPLE_RESOLVE_QUERY_KEY = (identifier: string) => ['couple', 'resolve', identifier] as const

const PAIRING_CELEBRATION_STORAGE_PREFIX = 'lazus_pairing_celebration_shown:'
const celebratedCoupleIds = new Set<string>()

export function markPairingCelebrationShown(coupleId: string): void {
  if (!coupleId) return
  celebratedCoupleIds.add(coupleId)
  try {
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.setItem(`${PAIRING_CELEBRATION_STORAGE_PREFIX}${coupleId}`, '1')
    }
  } catch {
    // Ignorar si sessionStorage está restringido (ej. navegación privada)
  }
}

export function hasPairingCelebrationBeenShown(coupleId: string): boolean {
  if (!coupleId) return false
  if (celebratedCoupleIds.has(coupleId)) return true
  try {
    if (typeof sessionStorage !== 'undefined') {
      const seen =
        sessionStorage.getItem(`${PAIRING_CELEBRATION_STORAGE_PREFIX}${coupleId}`) === '1'
      if (seen) {
        celebratedCoupleIds.add(coupleId)
      }
      return seen
    }
  } catch {
    // Ignorar si sessionStorage está restringido
  }
  return false
}

export function resetPairingCelebrationTracker(): void {
  celebratedCoupleIds.clear()
  try {
    if (typeof sessionStorage !== 'undefined') {
      for (let i = sessionStorage.length - 1; i >= 0; i -= 1) {
        const key = sessionStorage.key(i)
        if (key?.startsWith(PAIRING_CELEBRATION_STORAGE_PREFIX)) {
          sessionStorage.removeItem(key)
        }
      }
    }
  } catch {
    // Ignorar si sessionStorage está restringido
  }
}

export function applyPairedCoupleToCache(
  previous: CurrentCoupleResponse | undefined,
  data: PairCoupleResponse
): CurrentCoupleResponse {
  return {
    couple: {
      id: data.couple_id,
      status: 'active',
      anniversary_date: previous?.couple?.anniversary_date ?? null,
      created_at: previous?.couple?.created_at ?? new Date().toISOString(),
    },
    partner: {
      id: data.partner.id,
      display_name: data.partner.display_name,
      avatar_url: data.partner.avatar_url ?? null,
    },
    my_tags: previous?.my_tags ?? [],
    stats: previous?.stats ?? {
      revealed_activities_count: 0,
      memories_with_media_count: 0,
      affections_sent_count: 0,
      affections_received_count: 0,
    },
  }
}

export function useCouple() {
  const queryClient = useQueryClient()
  const { user, isAuthenticated } = useAuth()

  // Consulta de la pareja actual (aislada por user.id para evitar caché residual entre cuentas)
  const currentCoupleQuery = useQuery({
    queryKey: coupleCurrentQueryKey(user?.id),
    enabled: isAuthenticated && Boolean(user?.id),
    retry: false,
    queryFn: async () => {
      try {
        const data = await coupleApi.getCurrentCouple()
        if (data.couple) {
          await coupleStore.saveCouple({
            id: data.couple.id,
            status: data.couple.status,
            partnerId: data.partner?.id,
            partnerName: data.partner?.display_name,
            anniversaryDate: data.couple.anniversary_date || undefined,
          })
        } else {
          await coupleStore.clearCouple()
        }
        return data
      } catch (err) {
        const status = (err as { status?: number })?.status
        if (status === 401) {
          await coupleStore.clearCouple()
          throw err
        }

        // En caso de modo offline, intentar leer de Dexie
        const localCouple = await coupleStore.getCouple()
        if (localCouple) {
          const revealedLocal = await db.activities.where('status').equals('revealed').toArray()
          const memoriesWithMedia = revealedLocal.filter(
            (a) => Boolean(a.myMediaKey || a.partnerMediaKey)
          ).length

          return {
            couple: {
              id: localCouple.id,
              status: localCouple.status,
              anniversary_date: localCouple.anniversaryDate || null,
              created_at: new Date().toISOString(),
            },
            partner: localCouple.partnerId
              ? {
                  id: localCouple.partnerId,
                  display_name: localCouple.partnerName || 'Pareja',
                  avatar_url: null,
                }
              : null,
            my_tags: [],
            stats: {
              revealed_activities_count: revealedLocal.length,
              memories_with_media_count: memoriesWithMedia,
              affections_sent_count: 0,
              affections_received_count: 0,
            },
          }
        }
        throw err
      }
    },
    staleTime: 5 * 60 * 1000,
  })

  // Mutación para auto-reclamar pulsera virgen
  const claimTagMutation = useMutation({
    mutationFn: async (tagIdentifier: string) => {
      return await coupleApi.claimTag({ tag_identifier: tagIdentifier })
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: COUPLE_CURRENT_QUERY_KEY })
    },
  })

  // Mutación para realizar la vinculación (El Ritual de Unión)
  const pairMutation = useMutation({
    mutationFn: async ({ identifier, clientMutationId }: { identifier: string; clientMutationId: string }) => {
      return await coupleApi.pair({
        identifier,
        client_mutation_id: clientMutationId,
      })
    },
    onSuccess: async (data: PairCoupleResponse) => {
      // 1. Marcar la celebración como asumida por el aceptador para evitar duplicarla en RealtimeProvider
      markPairingCelebrationShown(data.couple_id)

      // 2. Hidratar inmediatamente TanStack Query con la respuesta autoritativa (0ms en UI)
      const queryKey = coupleCurrentQueryKey(user?.id)
      queryClient.setQueryData<CurrentCoupleResponse>(queryKey, (previous) =>
        applyPairedCoupleToCache(previous, data)
      )

      // 3. Persistir en Dexie sin bloquear la celebración ante posibles restricciones de IndexedDB
      try {
        await coupleStore.saveCouple({
          id: data.couple_id,
          status: 'active',
          partnerId: data.partner.id,
          partnerName: data.partner.display_name,
        })

        const currentProfile = await db.profile.toCollection().first()
        if (currentProfile) {
          await db.profile.update(currentProfile.id, {
            coupleId: data.couple_id,
          })
        }
      } catch {
        // El estado autoritativo ya quedó hidratado en memoria; Dexie se resincronizará en el refetch
      }

      // 4. Revalidar en segundo plano sin bloquear el arranque de PairingSuccessScene
      void queryClient.invalidateQueries({ queryKey: AUTH_QUERY_KEY })
      void queryClient.invalidateQueries({ queryKey: COUPLE_CURRENT_QUERY_KEY })
    },
  })

  // Mutación para generar código digital de respaldo LZ-XXXX
  const createInviteCodeMutation = useMutation({
    mutationFn: async () => {
      return await coupleApi.createInviteCode()
    },
  })

  // Mutación para actualizar fecha de aniversario
  const updateAnniversaryMutation = useMutation({
    mutationFn: async (anniversaryDate: string | null) => {
      return await coupleApi.updateAnniversary({ anniversary_date: anniversaryDate })
    },
    onSuccess: async (data) => {
      const localCouple = await coupleStore.getCouple()
      if (localCouple) {
        await coupleStore.saveCouple({
          ...localCouple,
          anniversaryDate: data.anniversary_date ?? undefined,
        })
      }
      await queryClient.invalidateQueries({ queryKey: COUPLE_CURRENT_QUERY_KEY })
    },
  })

  return {
    couple: currentCoupleQuery.data?.couple,
    partner: currentCoupleQuery.data?.partner,
    myTags: currentCoupleQuery.data?.my_tags ?? [],
    stats: currentCoupleQuery.data?.stats ?? {
      revealed_activities_count: 0,
      memories_with_media_count: 0,
      affections_sent_count: 0,
      affections_received_count: 0,
    },
    isLoadingCouple: currentCoupleQuery.isLoading,
    currentCoupleQuery,
    claimTag: claimTagMutation.mutateAsync,
    isClaiming: claimTagMutation.isPending,
    pair: pairMutation.mutateAsync,
    isPairing: pairMutation.isPending,
    pairError: pairMutation.error,
    createInviteCode: createInviteCodeMutation.mutateAsync,
    isCreatingInviteCode: createInviteCodeMutation.isPending,
    updateAnniversary: updateAnniversaryMutation.mutateAsync,
    isUpdatingAnniversary: updateAnniversaryMutation.isPending,
    updateAnniversaryError: updateAnniversaryMutation.error,
  }
}

/**
 * Hook para resolver un identificador (/api/couple/resolve/:identifier)
 */
export function useResolveIdentifier(identifier: string, options: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: COUPLE_RESOLVE_QUERY_KEY(identifier),
    queryFn: () => coupleApi.resolveIdentifier(identifier),
    enabled: options.enabled ?? Boolean(identifier),
    retry: false,
  })
}
