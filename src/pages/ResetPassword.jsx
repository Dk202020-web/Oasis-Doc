import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { useLang, text } from '../context/LangContext'
import { useToast } from '../context/ToastContext'
import PageLoader from '../components/PageLoader'
import PasswordInput from '../components/PasswordInput'

// Landing page of the reset email. supabase-js reads the recovery token
// from the URL and signs the user in, so a session means the link worked.
export default function ResetPassword() {
  const { user, loading: authLoading, updatePassword } = useAuth()
  const { lang } = useLang()
  const toast = useToast()
  const navigate = useNavigate()
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  async function handleSubmit(e) {
    e.preventDefault()
    if (password.length < 8) {
      setError(text(lang, 'Le mot de passe doit contenir au moins 8 caractères.', 'Password must be at least 8 characters.'))
      return
    }
    if (password !== confirm) {
      setError(text(lang, 'Les deux mots de passe ne correspondent pas.', 'The two passwords do not match.'))
      return
    }
    setSaving(true)
    setError('')
    try {
      await updatePassword(password)
      toast.success(text(lang, 'Mot de passe mis à jour.', 'Password updated.'))
      navigate('/', { replace: true })
    } catch (err) {
      console.error(err)
      setError(text(lang, 'Impossible de mettre à jour le mot de passe. Le lien a peut-être expiré.', 'Could not update the password. The link may have expired.'))
    } finally {
      setSaving(false)
    }
  }

  if (authLoading) return <PageLoader />

  if (!user) {
    return (
      <div className="mx-auto max-w-sm px-4 py-16">
        <div className="card space-y-4 text-center text-sm text-slate-700">
          <h1 className="text-xl font-bold">{text(lang, 'Lien invalide ou expiré', 'Invalid or expired link')}</h1>
          <p>{text(lang, 'Demandez un nouveau lien de réinitialisation.', 'Request a new reset link.')}</p>
          <Link to="/mot-de-passe-oublie" className="btn-primary w-full">{text(lang, 'Nouveau lien', 'New link')}</Link>
        </div>
      </div>
    )
  }

  return (
    <div className="mx-auto max-w-sm px-4 py-16">
      <h1 className="mb-6 text-2xl font-bold">{text(lang, 'Nouveau mot de passe', 'New password')}</h1>
      <form onSubmit={handleSubmit} className="card space-y-4">
        <PasswordInput
          id="reset-password"
          label={text(lang, 'Nouveau mot de passe', 'New password')}
          value={password}
          onChange={setPassword}
          autoComplete="new-password"
          minLength={8}
        />
        <PasswordInput
          id="reset-password-confirm"
          label={text(lang, 'Confirmer le mot de passe', 'Confirm password')}
          value={confirm}
          onChange={setConfirm}
          autoComplete="new-password"
          minLength={8}
        />
        {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
        <button disabled={saving} className="btn-primary w-full">
          {saving ? text(lang, 'Enregistrement…', 'Saving…') : text(lang, 'Enregistrer', 'Save')}
        </button>
      </form>
    </div>
  )
}
