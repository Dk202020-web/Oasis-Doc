import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { useLang, text } from '../context/LangContext'

export default function ForgotPassword() {
  const { requestPasswordReset } = useAuth()
  const { lang } = useLang()
  const [email, setEmail] = useState('')
  const [sent, setSent] = useState(false)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  async function handleSubmit(e) {
    e.preventDefault()
    setLoading(true)
    setError('')
    try {
      await requestPasswordReset(email.trim())
      setSent(true)
    } catch (err) {
      console.error(err)
      setError(text(lang, 'Impossible d’envoyer l’email pour le moment. Réessayez plus tard.', 'Could not send the email right now. Please try again later.'))
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="mx-auto max-w-sm px-4 py-16">
      <h1 className="mb-2 text-2xl font-bold">{text(lang, 'Mot de passe oublié', 'Forgot password')}</h1>
      <p className="mb-6 text-sm text-slate-600">
        {text(lang, 'Saisissez votre email : nous vous enverrons un lien pour choisir un nouveau mot de passe.', 'Enter your email and we will send you a link to choose a new password.')}
      </p>
      {sent ? (
        <div className="card space-y-4 text-sm text-slate-700">
          <p role="status">
            {text(lang, 'Si un compte existe pour cette adresse, un email vient d’être envoyé. Pensez à vérifier vos spams.', 'If an account exists for this address, an email is on its way. Remember to check your spam folder.')}
          </p>
          <Link to="/connexion" className="btn-primary w-full">{text(lang, 'Retour à la connexion', 'Back to sign in')}</Link>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="card space-y-4">
          <div>
            <label className="label" htmlFor="forgot-email">Email</label>
            <input
              id="forgot-email"
              type="email"
              required
              autoComplete="email"
              className="input"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </div>
          {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
          <button disabled={loading} className="btn-primary w-full">
            {loading ? text(lang, 'Envoi…', 'Sending…') : text(lang, 'Envoyer le lien', 'Send link')}
          </button>
          <p className="text-center text-sm text-slate-500">
            <Link to="/connexion" className="text-oasis-blue">{text(lang, 'Retour à la connexion', 'Back to sign in')}</Link>
          </p>
        </form>
      )}
    </div>
  )
}
