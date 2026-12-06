export const AUTH_LOGOUT_STORAGE_KEY = 'getafe-auth-logout'
export const AUTH_CHANNEL_NAME = 'getafe-auth'

export function createAuthTabSync(onLogout, windowRef = window) {
  let channel = null
  try {
    if ('BroadcastChannel' in windowRef) {
      channel = new windowRef.BroadcastChannel(AUTH_CHANNEL_NAME)
      channel.addEventListener('message', event => {
        if (event.data === 'logout' || event.data?.type === 'logout') onLogout()
      })
    }
  } catch { /* Storage events remain available when channels are blocked. */ }

  const onStorage = event => {
    if (event.key === AUTH_LOGOUT_STORAGE_KEY && event.newValue) onLogout()
  }
  windowRef.addEventListener('storage', onStorage)

  return {
    publishLogout() {
      try { windowRef.localStorage.setItem(AUTH_LOGOUT_STORAGE_KEY, String(Date.now())) } catch { /* BroadcastChannel remains available. */ }
      try { channel?.postMessage('logout') } catch { /* Storage event remains available. */ }
    },
    close() {
      windowRef.removeEventListener('storage', onStorage)
      channel?.close()
    },
  }
}
