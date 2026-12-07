import type { DevicePushUiState } from '../hooks/usePushNotifications'

const POST_SEAL_PUSH_MODAL_KEY_PREFIX = 'lazus_post_seal_push_modal_seen'

const ELIGIBLE_POST_SEAL_PUSH_STATES = new Set<DevicePushUiState>([
  'prompt',
  'unsubscribed',
  'ios_needs_install',
])

function getPostSealPushModalKey(userId?: string): string {
  return userId ? `${POST_SEAL_PUSH_MODAL_KEY_PREFIX}:${userId}` : POST_SEAL_PUSH_MODAL_KEY_PREFIX
}

export function shouldShowPostSealPushModal(uiState: DevicePushUiState, userId?: string): boolean {
  if (!ELIGIBLE_POST_SEAL_PUSH_STATES.has(uiState)) return false
  try {
    if (typeof localStorage === 'undefined') return true
    return localStorage.getItem(getPostSealPushModalKey(userId)) !== '1'
  } catch {
    return true
  }
}

export function markPostSealPushModalSeen(userId?: string): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(getPostSealPushModalKey(userId), '1')
    }
  } catch {
    // Ignorar si localStorage está restringido
  }
}
