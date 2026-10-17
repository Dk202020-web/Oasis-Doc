import { useEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { useLang, text } from '../context/LangContext'
import PasswordInput from '../components/PasswordInput'
import { friendlyAuthError } from '../lib/authErrors'

export default function Signup() {
  const { signUp, signOut, user, loading: authLoading } = useAuth()
  const { lang } = useLang()
  const navigate = useNavigate()
  const location = useLocation()
  const [fullName, setFullName] = useState('')
  const [phone, setPhone] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const submitting = useRef(false)

  useEffect(() => {
    if (!authLoading && user && !submitting.current) navigate('/', { replace: true })
  }, [authLoading, navigate, user])

  async function handleSubmit(e) {
    e.preventDefault()
    if (password.length < 8) {
      setError(text(lang, 'Le mot de passe doit contenir au moins 8 caractères.', 'Password must be at least 8 characters.'))
      return
    }
    setLoading(true)
    setError('')
    submitting.current = true
    try {
      const data = await signUp({ email: email.trim(), password, fullName: fullName.trim(), phone: phone.trim() })
      // With email confirmation on, there is no session yet: tell the user
      // to check their inbox. Otherwise sign out so they log in explicitly.
      const needsConfirmation = !data.session
      if (!needsConfirmation) await signOut().catch(() => {})
      navigate('/connexion', {
        replace: true,
        state: { ...location.state, notice: needsConfirmation ? 'check-email' : 'created' }
      })
    } catch (err) {
      submitting.current = false
      setError(friendlyAuthError(err, lang))
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="mx-auto max-w-sm px-4 py-16">
      <h1 className="mb-6 text-2xl font-bold">{text(lang, 'Inscription', 'Sign up')}</h1>
      <form onSubmit={handleSubmit} className="card space-y-4">
        <div>
          <label className="label" htmlFor="signup-name">{text(lang, 'Nom complet', 'Full name')}</label>
          <input
            id="signup-name"
            required
            autoComplete="name"
            className="input"
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
          />
        </div>
        <div>
          <label className="label" htmlFor="signup-phone">{text(lang, 'Téléphone (WhatsApp)', 'Phone (WhatsApp)')}</label>
          <input
            id="signup-phone"
            type="tel"
            autoComplete="tel"
            inputMode="tel"
            placeholder="+237 6XX XX XX XX"
            className="input"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
          />
        </div>
        <div>
          <label className="label" htmlFor="signup-email">Email</label>
          <input
            id="signup-email"
            type="email"
            required
            autoComplete="email"
            className="input"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </div>
        <PasswordInput
          id="signup-password"
          label={text(lang, 'Mot de passe (8 caractères minimum)', 'Password (at least 8 characters)')}
          value={password}
          onChange={setPassword}
          autoComplete="new-password"
          minLength={8}
        />
        {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
        <button disabled={loading} className="btn-primary w-full">
          {loading ? text(lang, 'Création…', 'Creating…') : text(lang, 'Créer mon compte', 'Create my account')}
        </button>
        <p className="text-center text-sm text-slate-500">
          {text(lang, 'Déjà inscrit ?', 'Already registered?')}{' '}
          <Link to="/connexion" state={location.state} className="text-oasis-blue">
            {text(lang, 'Connectez-vous', 'Sign in')}
          </Link>
        </p>
      </form>
    </div>
  )
}
