import { createContext, useContext } from 'react'

// Kept apart from AuthProvider, so public pages can ask who is signed in
// without loading the code that signs people in.
export const AuthContext = createContext(null)

export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used within an AuthProvider')
  return ctx
}

// Published pages intentionally do not bootstrap a private session.
export function useOptionalAuth() {
  return useContext(AuthContext) || { user: null, loading: false }
}
