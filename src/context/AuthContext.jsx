import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import { supabase } from '../supabaseClient'

const AuthContext = createContext(null)

export function AuthProvider({ children }) {
  const [session, setSession] = useState(null)
  const [profile, setProfile] = useState(null) // row from public.users
  // Only true until the first session + profile are known. Token refreshes
  // never flip it back, so protected pages are not unmounted mid-edit.
  const [loading, setLoading] = useState(true)
  const [passwordRecovery, setPasswordRecovery] = useState(false)
  const profileSeq = useRef(0)
  const currentUserId = useRef(undefined)

  const loadProfile = useCallback(async (userId) => {
    const seq = ++profileSeq.current

    if (!userId) {
      setProfile(null)
      return null
    }

    const { data, error } = await supabase
      .from('users')
      .select('*')
      .eq('id', userId)
      .maybeSingle()

    if (seq !== profileSeq.current) return null

    if (error) {
      console.error('Failed to load profile:', error)
      setProfile(null)
      return null
    }

    setProfile(data || null)
    return data || null
  }, [])

  useEffect(() => {
    let active = true
    // Reset on (re)subscribe — StrictMode mounts effects twice in dev and
    // the first subscription's profile load is cancelled by its cleanup.
    currentUserId.current = undefined

    // onAuthStateChange fires INITIAL_SESSION on subscribe, so no separate
    // getSession() call is needed. Supabase calls are deferred out of the
    // callback: awaiting them inside it can deadlock the auth client.
    const { data: listener } = supabase.auth.onAuthStateChange((event, nextSession) => {
      if (!active) return
      setSession(nextSession)
      if (event === 'PASSWORD_RECOVERY') setPasswordRecovery(true)
      if (event === 'SIGNED_OUT') setPasswordRecovery(false)

      const nextUserId = nextSession?.user?.id || null
      const userChanged = nextUserId !== currentUserId.current
      currentUserId.current = nextUserId

      if (!userChanged && event !== 'USER_UPDATED') {
        setLoading(false)
        return
      }

      // A different user (sign-in / sign-out): hold guards until their
      // profile — and therefore their role — is known.
      if (userChanged) setLoading(true)
      setTimeout(async () => {
        if (!active) return
        await loadProfile(nextUserId)
        if (active) setLoading(false)
      }, 0)
    })

    return () => {
      active = false
      listener.subscription.unsubscribe()
    }
  }, [loadProfile])

  async function signUp({ email, password, fullName, phone }) {
    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: {
        data: { full_name: fullName, phone: phone || '' },
        emailRedirectTo: `${window.location.origin}/connexion`
      }
    })
    if (error) throw error
    // The row in public.users is created by a DB trigger (see migration)
    // that copies id/email/full_name/phone from auth.users on insert.
    return data
  }

  async function signIn({ email, password }) {
    const { data, error } = await supabase.auth.signInWithPassword({
      email,
      password
    })
    if (error) throw error
    return data
  }

  async function signOut() {
    await supabase.auth.signOut()
  }

  async function requestPasswordReset(email) {
    const { error } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: `${window.location.origin}/reinitialiser-mot-de-passe`
    })
    if (error) throw error
  }

  async function updatePassword(password) {
    const { error } = await supabase.auth.updateUser({ password })
    if (error) throw error
    setPasswordRecovery(false)
  }

  const isAdmin = profile?.role === 'admin'

  return (
    <AuthContext.Provider
      value={{
        session,
        user: session?.user || null,
        profile,
        isAdmin,
        loading,
        passwordRecovery,
        signUp,
        signIn,
        signOut,
        requestPasswordReset,
        updatePassword,
        refreshProfile: () => loadProfile(session?.user?.id)
      }}
    >
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth() {
  return useContext(AuthContext)
}
