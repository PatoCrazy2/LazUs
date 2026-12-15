import { eq, or, and, sql, isNotNull } from 'drizzle-orm'
import type { DbClient } from '../../db'
import {
  affectionEvents,
  couples,
  coupleMembers,
  dailyActivities,
  nfcTags,
  coupleInvitations,
  idempotencyKeys,
  submissions,
  users,
} from '../../db/schema'
import {
  CoupleConflictError,
  CoupleForbiddenError,
  IdempotencyConflictError,
} from './couple.errors'

export class CoupleRepository {
  constructor(private readonly db: DbClient) {}

  async findTagByIdentifier(tagIdentifier: string) {
    const result = await this.db
      .select({
        id: nfcTags.id,
        tagIdentifier: nfcTags.tagIdentifier,
        coupleId: nfcTags.coupleId,
        ownerUserId: nfcTags.ownerUserId,
        ownerDisplayName: users.displayName,
        ownerAvatarUrl: users.avatarUrl,
      })
      .from(nfcTags)
      .leftJoin(users, eq(nfcTags.ownerUserId, users.id))
      .where(eq(nfcTags.tagIdentifier, tagIdentifier))
      .limit(1)

    return result[0] || null
  }

  async claimTagForUser(
    tagIdentifier: string,
    userId: string,
    maxTagsPerUser: number
  ): Promise<'claimed' | 'already_owned' | 'owned_by_other' | 'limit_reached'> {
    return await this.db.transaction(async (tx) => {
      // Bloquear fila del usuario para evitar carreras contra el límite de tags por usuario
      await tx.execute(sql`SELECT id FROM ${users} WHERE id = ${userId} FOR UPDATE`)

      const [existing] = await tx
        .select({ ownerUserId: nfcTags.ownerUserId })
        .from(nfcTags)
        .where(eq(nfcTags.tagIdentifier, tagIdentifier))
        .limit(1)

      if (existing?.ownerUserId === userId) {
        return 'already_owned'
      }
      if (existing && existing.ownerUserId !== null) {
        return 'owned_by_other'
      }

      const [countRow] = await tx
        .select({ count: sql<number>`count(*)::int` })
        .from(nfcTags)
        .where(eq(nfcTags.ownerUserId, userId))

      if (Number(countRow?.count ?? 0) >= maxTagsPerUser) {
        return 'limit_reached'
      }

      const [claimed] = await tx
        .insert(nfcTags)
        .values({
          tagIdentifier,
          ownerUserId: userId,
        })
        .onConflictDoUpdate({
          target: nfcTags.tagIdentifier,
          set: { ownerUserId: userId },
          setWhere: sql`${nfcTags.ownerUserId} IS NULL`,
        })
        .returning({
          ownerUserId: nfcTags.ownerUserId,
        })

      if (claimed && claimed.ownerUserId === userId) {
        return 'claimed'
      }

      // En caso de conflicto concurrente donde owner_user_id ya no era NULL, comprobar titularidad final
      const [afterConflict] = await tx
        .select({ ownerUserId: nfcTags.ownerUserId })
        .from(nfcTags)
        .where(eq(nfcTags.tagIdentifier, tagIdentifier))
        .limit(1)

      if (afterConflict?.ownerUserId === userId) {
        return 'already_owned'
      }

      return 'owned_by_other'
    })
  }

  async findUserMembership(userId: string) {
    const result = await this.db
      .select()
      .from(coupleMembers)
      .where(eq(coupleMembers.userId, userId))
      .limit(1)
    return result[0] || null
  }

  async findInvitationByCode(code: string) {
    const result = await this.db
      .select({
        id: coupleInvitations.id,
        inviterUserId: coupleInvitations.inviterUserId,
        status: coupleInvitations.status,
        expiresAt: coupleInvitations.expiresAt,
        inviterDisplayName: users.displayName,
        inviterAvatarUrl: users.avatarUrl,
      })
      .from(coupleInvitations)
      .leftJoin(users, eq(coupleInvitations.inviterUserId, users.id))
      .where(eq(coupleInvitations.invitationCode, code))
      .limit(1)

    return result[0] || null
  }

  async revokePendingInvitationsForUser(inviterUserId: string) {
    await this.db
      .update(coupleInvitations)
      .set({ status: 'revoked' })
      .where(
        and(
          eq(coupleInvitations.inviterUserId, inviterUserId),
          eq(coupleInvitations.status, 'pending')
        )
      )
  }

  async createInvitation(inviterUserId: string, code: string, expiresAt: Date) {
    await this.db.insert(coupleInvitations).values({
      inviterUserId,
      invitationCode: code,
      expiresAt,
      status: 'pending',
    })
  }

  async findUserTags(userId: string) {
    return await this.db
      .select({
        id: nfcTags.id,
        tagIdentifier: nfcTags.tagIdentifier,
        lastTappedAt: nfcTags.lastTappedAt,
      })
      .from(nfcTags)
      .where(eq(nfcTags.ownerUserId, userId))
  }

  async findActiveCoupleByUserId(userId: string) {
    const membership = await this.findUserMembership(userId)
    if (!membership) return null

    const coupleResult = await this.db
      .select()
      .from(couples)
      .where(eq(couples.id, membership.coupleId))
      .limit(1)
    
    if (!coupleResult.length) return null

    const partnerMembership = await this.db
      .select({
        userId: users.id,
        displayName: users.displayName,
        avatarUrl: users.avatarUrl,
      })
      .from(coupleMembers)
      .innerJoin(users, eq(coupleMembers.userId, users.id))
      .where(
        and(
          eq(coupleMembers.coupleId, membership.coupleId),
          sql`${coupleMembers.userId} != ${userId}`
        )
      )
      .limit(1)

    return {
      couple: coupleResult[0],
      partner: partnerMembership[0] || null,
    }
  }

  async updateCoupleAnniversary(coupleId: string, anniversaryDate: Date | null) {
    const result = await this.db
      .update(couples)
      .set({
        anniversaryDate,
        updatedAt: new Date(),
      })
      .where(eq(couples.id, coupleId))
      .returning({
        id: couples.id,
        anniversaryDate: couples.anniversaryDate,
      })

    return result[0] || null
  }

  /**
   * Conteo ligero Zero-Leak: solo cuenta actividades con status === 'revealed'
   * y latidos (affection_events) enviados/recibidos por el usuario actual.
   */
  async getCoupleRevealedStats(coupleId: string, userId: string) {
    const [revealedRow] = await this.db
      .select({
        count: sql<number>`count(*)::int`,
      })
      .from(dailyActivities)
      .where(
        and(
          eq(dailyActivities.coupleId, coupleId),
          eq(dailyActivities.status, 'revealed')
        )
      )

    const [mediaRow] = await this.db
      .select({
        count: sql<number>`count(distinct ${dailyActivities.id})::int`,
      })
      .from(dailyActivities)
      .innerJoin(submissions, eq(submissions.activityId, dailyActivities.id))
      .where(
        and(
          eq(dailyActivities.coupleId, coupleId),
          eq(dailyActivities.status, 'revealed'),
          isNotNull(submissions.mediaKey)
        )
      )

    const [affectionRow] = await this.db
      .select({
        sent: sql<number>`count(*) filter (where ${affectionEvents.senderUserId} = ${userId})::int`,
        received: sql<number>`count(*) filter (where ${affectionEvents.senderUserId} != ${userId})::int`,
      })
      .from(affectionEvents)
      .where(eq(affectionEvents.coupleId, coupleId))

    return {
      revealed_activities_count: Number(revealedRow?.count ?? 0),
      memories_with_media_count: Number(mediaRow?.count ?? 0),
      affections_sent_count: Number(affectionRow?.sent ?? 0),
      affections_received_count: Number(affectionRow?.received ?? 0),
    }
  }

  async executeAtomicPairing(
    inviterUserId: string,
    acceptorUserId: string,
    clientMutationId: string,
    _tagIdentifierToUpdate?: string
  ) {
    return await this.db.transaction(async (tx) => {
      try {
        // 1. Bloqueo determinístico FOR UPDATE sobre ambos usuarios antes de evaluar idempotencia
        //    (previene deadlocks y serializa reintentos concurrentes con el mismo client_mutation_id)
        await tx.execute(
          sql`SELECT id FROM ${users} WHERE id IN (${inviterUserId}, ${acceptorUserId}) ORDER BY id FOR UPDATE`
        )

        // 2. Idempotency Check DESPUÉS del FOR UPDATE, validando userId, operationType y resource_id
        const existingKey = await tx
          .select({
            userId: idempotencyKeys.userId,
            operationType: idempotencyKeys.operationType,
            resourceId: idempotencyKeys.resourceId,
            responseCode: idempotencyKeys.responseCode,
            responseBody: idempotencyKeys.responseBody,
          })
          .from(idempotencyKeys)
          .where(eq(idempotencyKeys.key, clientMutationId))
          .limit(1)

        if (existingKey.length > 0) {
          const record = existingKey[0]
          if (record.userId !== acceptorUserId) {
            throw new CoupleForbiddenError('La llave de idempotencia no pertenece a este usuario')
          }
          if (record.operationType !== 'LINK_COUPLE') {
            throw new CoupleConflictError(
              'La llave de idempotencia ya fue utilizada en otra operación'
            )
          }
          const storedBody = record.responseBody as { partner?: { id?: string } } | null
          const storedResourceId = record.resourceId ?? storedBody?.partner?.id ?? null
          if (storedResourceId !== inviterUserId) {
            throw new CoupleConflictError(
              'La llave de idempotencia ya fue utilizada para otra vinculación'
            )
          }
          throw new IdempotencyConflictError(record.responseBody, record.responseCode)
        }

        // 3. Validate memberships inside transaction
        const inviterMembership = await tx
          .select()
          .from(coupleMembers)
          .where(eq(coupleMembers.userId, inviterUserId))
          .limit(1)
          
        const acceptorMembership = await tx
          .select()
          .from(coupleMembers)
          .where(eq(coupleMembers.userId, acceptorUserId))
          .limit(1)

        if (inviterMembership.length > 0 || acceptorMembership.length > 0) {
          throw new CoupleConflictError()
        }

        // Insert new couple
        const newCouple = await tx
          .insert(couples)
          .values({ status: 'active' })
          .returning()
        
        const coupleId = newCouple[0].id

        // Insert memberships
        await tx.insert(coupleMembers).values([
          { coupleId, userId: inviterUserId, role: 'partner_a' },
          { coupleId, userId: acceptorUserId, role: 'partner_b' },
        ])

        // Update tags
        await tx
          .update(nfcTags)
          .set({ coupleId })
          .where(
            or(
              eq(nfcTags.ownerUserId, inviterUserId),
              eq(nfcTags.ownerUserId, acceptorUserId)
            )
          )
        
        // Update invitation if it was a code (handled by service if needed, but not strictly required if we don't track the exact invitation used, but wait: if there are pending invitations from inviter, we should probably mark them accepted/expired. For simplicity, just let them expire or update any pending).
        await tx
          .update(coupleInvitations)
          .set({ status: 'accepted', acceptedByUserId: acceptorUserId, acceptedAt: new Date(), coupleId })
          .where(and(eq(coupleInvitations.inviterUserId, inviterUserId), eq(coupleInvitations.status, 'pending')))

        // Fetch partner details for the response
        const partner = await tx
          .select({
            id: users.id,
            display_name: users.displayName,
            avatar_url: users.avatarUrl,
          })
          .from(users)
          .where(eq(users.id, inviterUserId))
          .limit(1)

        const responseBody = {
          status: 'success' as const,
          couple_id: coupleId,
          partner: partner[0],
        }

        // Save idempotency key (incluyendo resourceId = inviterUserId para prevenir colisiones)
        await tx.insert(idempotencyKeys).values({
          key: clientMutationId,
          userId: acceptorUserId,
          operationType: 'LINK_COUPLE',
          resourceId: inviterUserId,
          responseCode: 200,
          responseBody,
        })

        return responseBody
      } catch (error: any) {
        if (error?.code === '23505' || error?.cause?.code === '23505') {
          throw new CoupleConflictError()
        }
        throw error
      }
    })
  }
}
