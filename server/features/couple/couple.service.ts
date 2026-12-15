import type { DbClient } from '../../db'
import type {
  ResolveIdentifierResponse,
  ClaimTagInput,
  PairCoupleInput,
  PairCoupleResponse,
  CreateInviteCodeResponse,
  CurrentCoupleResponse,
  UpdateAnniversaryInput,
  UpdateAnniversaryResponse,
} from '../../../shared'
import { CoupleRepository } from './couple.repository'
import { CoupleConflictError, IdempotencyConflictError } from './couple.errors'
import type { CouplePushNotifier } from '../notifications/notifications.service'
import {
  getUserWaitingRoomKey,
  type CoupleEventPublisher,
} from '../realtime/realtime.publisher'

const INVITE_CODE_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ' // Crockford Base32 (5 bits/char)
const INVITE_CODE_LENGTH = 8 // 40 bits de entropía (~1.1 billones de combinaciones)
const DIGITAL_INVITE_CODE_REGEX = /^LZ-[A-Z0-9]{4,12}$/i

export class CoupleService {
  private repo: CoupleRepository

  constructor(
    db: DbClient,
    private readonly realtimePublisher?: CoupleEventPublisher,
    private readonly scheduleBackground?: (task: Promise<unknown>) => Promise<void> | void,
    private readonly pushNotifier?: CouplePushNotifier
  ) {
    this.repo = new CoupleRepository(db)
  }

  async resolveIdentifier(
    identifier: string,
    currentUserId?: string
  ): Promise<ResolveIdentifierResponse> {
    const isDigitalCode = DIGITAL_INVITE_CODE_REGEX.test(identifier)

    if (isDigitalCode) {
      const invite = await this.repo.findInvitationByCode(identifier.toUpperCase())
      
      if (!invite) {
        return {
          identifier,
          type: 'digital_invite',
          state: 'invalid',
          owner: null,
        }
      }

      if (invite.status !== 'pending' || invite.expiresAt.getTime() < Date.now()) {
        return {
          identifier,
          type: 'digital_invite',
          state: 'invalid',
          owner: null,
        }
      }

      // If current user is the inviter, it's not ready to pair, it's owned by me
      if (currentUserId && invite.inviterUserId === currentUserId) {
         return {
          identifier,
          type: 'digital_invite',
          state: 'owned_by_me',
          owner: {
            id: invite.inviterUserId,
            display_name: invite.inviterDisplayName || '',
            avatar_url: invite.inviterAvatarUrl || null,
          },
        }
      }

      const inviterMembership = await this.repo.findUserMembership(invite.inviterUserId)
      if (inviterMembership) {
        return {
          identifier,
          type: 'digital_invite',
          state: 'already_paired',
          owner: {
            id: invite.inviterUserId,
            display_name: invite.inviterDisplayName || '',
            avatar_url: invite.inviterAvatarUrl || null,
          },
        }
      }

      return {
        identifier,
        type: 'digital_invite',
        state: 'ready_to_pair',
        owner: {
          id: invite.inviterUserId,
          display_name: invite.inviterDisplayName || '',
          avatar_url: invite.inviterAvatarUrl || null,
        },
      }
    }

    // Is NFC Tag
    const tag = await this.repo.findTagByIdentifier(identifier)

    if (!tag || !tag.ownerUserId) {
      return {
        identifier,
        type: 'nfc_tag',
        state: 'unclaimed',
        owner: null,
      }
    }

    if (currentUserId && tag.ownerUserId === currentUserId) {
      return {
        identifier,
        type: 'nfc_tag',
        state: 'owned_by_me',
        owner: {
          id: tag.ownerUserId,
          display_name: tag.ownerDisplayName || '',
          avatar_url: tag.ownerAvatarUrl || null,
        },
      }
    }

    if (tag.coupleId) {
      return {
        identifier,
        type: 'nfc_tag',
        state: 'already_paired',
        owner: {
          id: tag.ownerUserId,
          display_name: tag.ownerDisplayName || '',
          avatar_url: tag.ownerAvatarUrl || null,
        },
      }
    }
    
    // Tag has an owner but no couple ID -> ready to pair
    return {
      identifier,
      type: 'nfc_tag',
      state: 'ready_to_pair',
      owner: {
        id: tag.ownerUserId,
        display_name: tag.ownerDisplayName || '',
        avatar_url: tag.ownerAvatarUrl || null,
      },
    }
  }

  async claimTag(userId: string, input: ClaimTagInput): Promise<void> {
    const tag = await this.repo.findTagByIdentifier(input.tag_identifier)
    
    // Already claimed by this user?
    if (tag && tag.ownerUserId === userId) {
      return // Idempotent success
    }

    // Already claimed by someone else?
    if (tag && tag.ownerUserId) {
      throw new Error('Tag already claimed by another user') // Or maybe 403 Forbidden
    }

    await this.repo.claimTagForUser(input.tag_identifier, userId)
  }

  async pairCouple(
    userId: string,
    input: PairCoupleInput,
    acceptorDisplayName?: string
  ): Promise<PairCoupleResponse> {
    const isDigitalCode = DIGITAL_INVITE_CODE_REGEX.test(input.identifier)
    let inviterUserId: string

    if (isDigitalCode) {
      const invite = await this.repo.findInvitationByCode(input.identifier.toUpperCase())
      if (!invite || invite.status !== 'pending' || invite.expiresAt.getTime() < Date.now()) {
        throw new Error('Invalid or expired invitation code')
      }
      inviterUserId = invite.inviterUserId
    } else {
      const tag = await this.repo.findTagByIdentifier(input.identifier)
      if (!tag || !tag.ownerUserId) {
        throw new Error('Invalid or unclaimed NFC tag')
      }
      inviterUserId = tag.ownerUserId
    }

    if (inviterUserId === userId) {
      throw new Error('Cannot pair with yourself')
    }

    let result: PairCoupleResponse
    try {
      result = await this.repo.executeAtomicPairing(
        inviterUserId,
        userId,
        input.client_mutation_id,
        isDigitalCode ? undefined : input.identifier
      )
    } catch (error) {
      if (error instanceof IdempotencyConflictError) {
        // Reintento idempotente: no duplicar evento couple_paired
        return error.responseBody as PairCoupleResponse
      }
      throw error
    }

    if (this.realtimePublisher) {
      const publishTask = this.realtimePublisher.publish({
        coupleId: result.couple_id,
        roomKey: getUserWaitingRoomKey(inviterUserId),
        audience: 'both',
        event: {
          type: 'couple_paired',
          coupleId: result.couple_id,
          partnerDisplayName: acceptorDisplayName?.trim() || 'Tu pareja',
          timestamp: new Date().toISOString(),
        },
      })

      if (this.scheduleBackground) {
        await this.scheduleBackground(publishTask)
      } else {
        await publishTask.catch(() => undefined)
      }
    }

    return result
  }

  async getCurrentCouple(userId: string): Promise<CurrentCoupleResponse> {
    const data = await this.repo.findActiveCoupleByUserId(userId)
    const tags = await this.repo.findUserTags(userId)

    const formattedTags = tags.map(t => ({
      id: t.id,
      tag_identifier: t.tagIdentifier,
      last_tapped_at: t.lastTappedAt?.toISOString() || null,
    }))

    if (!data) {
      return {
        couple: null,
        partner: null,
        my_tags: formattedTags,
        stats: {
          revealed_activities_count: 0,
          memories_with_media_count: 0,
          affections_sent_count: 0,
          affections_received_count: 0,
        },
      }
    }

    const stats = await this.repo.getCoupleRevealedStats(data.couple.id, userId)

    return {
      couple: {
        id: data.couple.id,
        status: data.couple.status,
        anniversary_date: data.couple.anniversaryDate?.toISOString() || null,
        created_at: data.couple.createdAt.toISOString(),
      },
      partner: data.partner ? {
        id: data.partner.userId,
        display_name: data.partner.displayName,
        avatar_url: data.partner.avatarUrl,
      } : null,
      my_tags: formattedTags,
      stats,
    }
  }

  async updateAnniversary(
    userId: string,
    input: UpdateAnniversaryInput
  ): Promise<UpdateAnniversaryResponse> {
    const membership = await this.repo.findUserMembership(userId)
    if (!membership) {
      const err = new Error('No perteneces a una pareja activa') as Error & { status?: number }
      err.status = 404
      throw err
    }

    let parsedDate: Date | null = null
    if (input.anniversary_date !== null) {
      parsedDate = new Date(`${input.anniversary_date}T12:00:00.000Z`)
      // Tolerancia de +24h para evitar rechazos por zona horaria cuando el usuario elige "hoy"
      const maxAllowedMs = Date.now() + 24 * 60 * 60 * 1000
      if (Number.isNaN(parsedDate.getTime()) || parsedDate.getTime() > maxAllowedMs) {
        const err = new Error('La fecha de aniversario no puede estar en el futuro') as Error & {
          status?: number
        }
        err.status = 400
        throw err
      }
    }

    const updated = await this.repo.updateCoupleAnniversary(membership.coupleId, parsedDate)
    if (!updated) {
      const err = new Error('No se encontró la pareja') as Error & { status?: number }
      err.status = 404
      throw err
    }

    if (parsedDate !== null && this.pushNotifier) {
      const pushTask = this.pushNotifier.notifyPartnerAnniversaryUpdated(
        membership.coupleId,
        userId
      )
      if (this.scheduleBackground) {
        await this.scheduleBackground(pushTask)
      } else {
        await pushTask.catch(() => undefined)
      }
    }

    return {
      anniversary_date: updated.anniversaryDate?.toISOString() || null,
    }
  }

  async generateInviteCode(userId: string): Promise<CreateInviteCodeResponse> {
    const membership = await this.repo.findUserMembership(userId)
    if (membership) {
      throw new CoupleConflictError()
    }

    const randomBytes = new Uint8Array(INVITE_CODE_LENGTH)
    crypto.getRandomValues(randomBytes)
    let suffix = ''
    for (let i = 0; i < INVITE_CODE_LENGTH; i++) {
      // 32 divide exactamente a 256 (sin sesgo módulo)
      suffix += INVITE_CODE_ALPHABET[randomBytes[i] & 31]
    }
    const code = `LZ-${suffix}`
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000) // 24 hours

    await this.repo.revokePendingInvitationsForUser(userId)
    await this.repo.createInvitation(userId, code, expiresAt)

    return {
      invitation_code: code,
      expires_at: expiresAt.toISOString(),
    }
  }
}
