import Dexie, { type EntityTable } from 'dexie'
import type {
  ActivityCategory,
  ActivityOccasion,
  ActivityResponseType,
  ActivityTone,
  MediaKind,
  MutationType,
  OutboxStatus,
  PromptConfig,
  SubmissionPayload,
} from '../../shared'

// Modelos locales de Dexie (Velocidad, offline y UX instantánea)
export interface LocalProfile {
  id: string;
  email: string;
  displayName: string;
  avatarUrl?: string;
  coupleId?: string;
  emailVerified?: boolean;
  hasPassword?: boolean;
}

export interface LocalCouple {
  id: string;
  status: 'pending' | 'active' | 'paused' | 'archived';
  partnerId?: string;
  partnerName?: string;
  anniversaryDate?: string;
}

export interface LocalActivity {
  id: string
  logicalDate: string
  prompt: string
  category?: ActivityCategory
  tone?: ActivityTone
  occasion?: ActivityOccasion
  responseType?: ActivityResponseType
  promptConfig?: PromptConfig
  status: 'pending' | 'revealed'
  mySubmissionCompleted: boolean
  partnerSubmissionCompleted: boolean
  myContent?: string
  myMediaKey?: string | null
  myPayload?: SubmissionPayload | null
  partnerContent?: string // Solo presente si status === 'revealed'
  partnerMediaKey?: string | null // Solo presente si status === 'revealed'
  partnerPayload?: SubmissionPayload | null // Solo presente si status === 'revealed'
  revealedAt?: string
  syncStatus?: 'synced' | 'pending_sync'
}

export interface LocalPendingMedia {
  id: string
  kind: MediaKind
  blob: Blob
  contentType: string
  sizeBytes: number
  createdAt: number
}

export type LocalCutoutMode = 'silhouette' | 'organic_fallback'

export interface LocalCutoutEdgeTouch {
  top: boolean
  right: boolean
  bottom: boolean
  left: boolean
}

export interface LocalSubjectCutout {
  mediaKey: string
  blob: Blob
  fullBlob?: Blob
  mode: LocalCutoutMode
  width: number
  height: number
  coverage?: number
  qualityScore?: number
  touchesEdges?: LocalCutoutEdgeTouch
  createdAt: number
}

export interface LocalMuralPositionOffset {
  dxPct: number
  dyPct: number
}

export interface LocalMuralWallPrefs {
  /** Clave única de preferencias: `${monthKey}` o `${monthKey}:${blockId}` */
  key: string
  monthKey: string
  blockId?: string
  shuffleSeed: number
  modeOverrides: Record<string, 'silhouette' | 'full'>
  positionOffsets?: Record<string, LocalMuralPositionOffset>
  zOrderOverrides?: Record<string, number>
  scaleOverrides?: Record<string, number>
  updatedAt: number
}

export interface LocalMuralBakedBlock {
  /** Clave única del bloque horneado WebP: `${monthKey}:${blockId}` */
  key: string
  monthKey: string
  blockId: string
  signatureHash: string
  blob: Blob
  width: number
  height: number
  updatedAt: number
}

export interface LocalOutboxItem {
  id: string; // UUID local
  client_mutation_id: string; // UUIDv4 para idempotencia en PostgreSQL
  mutation_type: MutationType;
  payload: Record<string, unknown>;
  created_at: number;
  attempt_count: number;
  status: OutboxStatus;
  last_error?: string;
  next_retry_at?: number;
}

// Inicialización de la base de datos Dexie
export const db = new Dexie('LazUsLocalDB') as Dexie & {
  profile: EntityTable<LocalProfile, 'id'>
  couple: EntityTable<LocalCouple, 'id'>
  activities: EntityTable<LocalActivity, 'id'>
  outbox: EntityTable<LocalOutboxItem, 'id'>
  pending_media: EntityTable<LocalPendingMedia, 'id'>
  subject_cutouts: EntityTable<LocalSubjectCutout, 'mediaKey'>
  mural_wall_prefs: EntityTable<LocalMuralWallPrefs, 'key'>
  mural_baked_blocks: EntityTable<LocalMuralBakedBlock, 'key'>
}

db.version(1).stores({
  profile: 'id, email',
  couple: 'id',
  activities: 'id, logicalDate, status',
  outbox: 'id, client_mutation_id, status, next_retry_at',
})

db.version(2).stores({
  profile: 'id, email',
  couple: 'id',
  activities: 'id, logicalDate, status',
  outbox: 'id, client_mutation_id, status, next_retry_at',
  pending_media: 'id, createdAt',
})

db.version(3).stores({
  profile: 'id, email',
  couple: 'id',
  activities: 'id, logicalDate, status',
  outbox: 'id, client_mutation_id, status, next_retry_at',
  pending_media: 'id, createdAt',
  subject_cutouts: 'mediaKey, createdAt',
})

// v4: invalida recortes previos con contorno/óvalo para regenerar con limpieza alfa y capa base rectangular
db.version(4)
  .stores({
    profile: 'id, email',
    couple: 'id',
    activities: 'id, logicalDate, status',
    outbox: 'id, client_mutation_id, status, next_retry_at',
    pending_media: 'id, createdAt',
    subject_cutouts: 'mediaKey, createdAt',
  })
  .upgrade(async (tx) => {
    await tx.table('subject_cutouts').clear()
  })

// v5: añade fullBlob compacto + touchesEdges para composición Yope de 2 capas y alternancia instantánea
db.version(5)
  .stores({
    profile: 'id, email',
    couple: 'id',
    activities: 'id, logicalDate, status',
    outbox: 'id, client_mutation_id, status, next_retry_at',
    pending_media: 'id, createdAt',
    subject_cutouts: 'mediaKey, createdAt',
  })
  .upgrade(async (tx) => {
    await tx.table('subject_cutouts').clear()
  })

// v6: guarda densidad alfa (`coverage`) para priorizar siluetas compactas en la capa frontal
db.version(6)
  .stores({
    profile: 'id, email',
    couple: 'id',
    activities: 'id, logicalDate, status',
    outbox: 'id, client_mutation_id, status, next_retry_at',
    pending_media: 'id, createdAt',
    subject_cutouts: 'mediaKey, createdAt',
  })
  .upgrade(async (tx) => {
    await tx.table('subject_cutouts').clear()
  })

// v7: invalida recortes previos para regenerar siluetas HD (1080px) con limpieza de componentes conexos
// y descontaminación de bordes; añade tablas de preferencias de mural y bloques WebP horneados
db.version(7)
  .stores({
    profile: 'id, email',
    couple: 'id',
    activities: 'id, logicalDate, status',
    outbox: 'id, client_mutation_id, status, next_retry_at',
    pending_media: 'id, createdAt',
    subject_cutouts: 'mediaKey, createdAt',
    mural_wall_prefs: 'key, monthKey, updatedAt',
    mural_baked_blocks: 'key, monthKey, updatedAt',
  })
  .upgrade(async (tx) => {
    await tx.table('subject_cutouts').clear()
  })

// v8: añade filtro geométrico de calidad (`uncertainRatio`, `perimeterComplexity`) y `qualityScore`
// en `subject_cutouts`, invalidando caché previa para regenerar recortes con puntaje de calidad
db.version(8)
  .stores({
    profile: 'id, email',
    couple: 'id',
    activities: 'id, logicalDate, status',
    outbox: 'id, client_mutation_id, status, next_retry_at',
    pending_media: 'id, createdAt',
    subject_cutouts: 'mediaKey, createdAt',
    mural_wall_prefs: 'key, monthKey, updatedAt',
    mural_baked_blocks: 'key, monthKey, updatedAt',
  })
  .upgrade(async (tx) => {
    await tx.table('subject_cutouts').clear()
  })

// v9: invalida exclusivamente `subject_cutouts` (preservando `mural_wall_prefs` y `mural_baked_blocks`)
// para regenerar recortes con filtros recalibrados y fallback por fondo uniforme (Fase 2.5)
db.version(9)
  .stores({
    profile: 'id, email',
    couple: 'id',
    activities: 'id, logicalDate, status',
    outbox: 'id, client_mutation_id, status, next_retry_at',
    pending_media: 'id, createdAt',
    subject_cutouts: 'mediaKey, createdAt',
    mural_wall_prefs: 'key, monthKey, updatedAt',
    mural_baked_blocks: 'key, monthKey, updatedAt',
  })
  .upgrade(async (tx) => {
    await tx.table('subject_cutouts').clear()
  })

// Purgar todos los datos locales vinculados a la sesión anterior al cerrar o cambiar de cuenta
export async function clearLocalSessionData(): Promise<void> {
  await Promise.all([
    db.profile.clear(),
    db.couple.clear(),
    db.activities.clear(),
    db.outbox.clear(),
    db.pending_media.clear(),
    db.subject_cutouts.clear(),
    db.mural_wall_prefs.clear(),
    db.mural_baked_blocks.clear(),
  ])
}

// Solicitar persistencia al sistema operativo (Safari / Android)
export async function ensureStoragePersistence(): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.storage?.persist) {
    return await navigator.storage.persist()
  }
  return false
}
