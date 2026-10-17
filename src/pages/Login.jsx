import { useEffect, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { useLang, text } from '../context/LangContext'
import PasswordInput from '../components/PasswordInput'
import { friendlyAuthError } from '../lib/authErrors'

function destinationFrom(state) {
  const from = state?.from
  const path = typeof from === 'string' ? from : from?.pathname ? `${from.pathname}${from.search || ''}` : '/'
  // Never bounce back to an auth page.
  return /^\/(connexion|inscription|mot-de-passe-oublie)/.test(path) ? '/' : path
}

export default function Login() {
  const { signIn, user, loading: authLoading } = useAuth()
  const { lang } = useLang()
  const navigate = useNavigate()
  const location = useLocation()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const dest = destinationFrom(location.state)
  const notice = location.state?.notice

  // Single redirect path: once a session exists, go where the user was
  // heading (cart, service page, admin…) instead of always home.
  useEffect(() => {
    if (!authLoading && user) navigate(dest, { replace: true })
  }, [authLoading, user, dest, navigate])

  async function handleSubmit(e) {
    e.preventDefault()
    setLoading(true)
    setError('')
    try {
      await signIn({ email: email.trim(), password })
    } catch (err) {
      setError(friendlyAuthError(err, lang))
      setLoading(false)
    }
  }

  return (
    <div className="mx-auto max-w-sm px-4 py-16">
      <h1 className="mb-6 text-2xl font-bold">{text(lang, 'Connexion', 'Sign in')}</h1>
      {notice && (
        <div role="status" className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">
          {notice === 'check-email'
            ? text(lang, 'Compte créé ! Confirmez votre email via le lien reçu, puis connectez-vous.', 'Account created! Confirm your email with the link you received, then sign in.')
            : text(lang, 'Compte créé. Vous pouvez vous connecter.', 'Account created. You can sign in.')}
        </div>
      )}
      <form onSubmit={handleSubmit} className="card space-y-4">
        <div>
          <label className="label" htmlFor="login-email">Email</label>
          <input
            id="login-email"
            type="email"
            required
            autoComplete="email"
            className="input"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </div>
        <PasswordInput
          id="login-password"
          label={text(lang, 'Mot de passe', 'Password')}
          value={password}
          onChange={setPassword}
        />
        <div className="-mt-2 text-right">
          <Link to="/mot-de-passe-oublie" className="text-sm text-oasis-blue">
            {text(lang, 'Mot de passe oublié ?', 'Forgot password?')}
          </Link>
        </div>
        {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
        <button disabled={loading} className="btn-primary w-full">
          {loading ? text(lang, 'Connexion…', 'Signing in…') : text(lang, 'Se connecter', 'Sign in')}
        </button>
        <p className="text-center text-sm text-slate-500">
          {text(lang, 'Pas de compte ?', 'No account?')}{' '}
          <Link to="/inscription" state={location.state} className="text-oasis-blue">
            {text(lang, 'Inscrivez-vous', 'Sign up')}
          </Link>
        </p>
      </form>
    </div>
  )
}
