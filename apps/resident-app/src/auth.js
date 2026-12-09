import { InMemoryWebStorage, UserManager, WebStorageStateStore } from 'oidc-client-ts'

const config = {
  authority: import.meta.env.VITE_GETAFE_PASS_ISSUER?.trim(),
  clientId: import.meta.env.VITE_GETAFE_PASS_CLIENT_ID?.trim(),
  redirectUri: import.meta.env.VITE_GETAFE_PASS_REDIRECT_URI?.trim(),
  postLogoutRedirectUri: import.meta.env.VITE_GETAFE_PASS_POST_LOGOUT_URI?.trim(),
  apiUrl: import.meta.env.VITE_GETAFE_PASS_API_URL?.trim(),
}

export const missingAuthConfig = Object.entries(config)
  .filter(([, value]) => !value)
  .map(([key]) => key)

export const userManager = missingAuthConfig.length ? null : new UserManager({
  authority: config.authority,
  client_id: config.clientId,
  redirect_uri: config.redirectUri,
  post_logout_redirect_uri: config.postLogoutRedirectUri,
  response_type: 'code',
  scope: 'openid profile email resident:basic resident:consents resident:profile:update',
  userStore: new WebStorageStateStore({ store: new InMemoryWebStorage(), prefix: 'getafe-pass-user:' }),
  stateStore: new WebStorageStateStore({ store: window.sessionStorage, prefix: 'getafe-pass-state:' }),
  automaticSilentRenew: false,
  monitorSession: false,
  loadUserInfo: false,
})

export async function getUsableUser() {
  const user = await userManager?.getUser()
  return user && !user.expired ? user : null
}
