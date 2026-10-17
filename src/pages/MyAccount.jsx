import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { useLang, text } from '../context/LangContext'
import { useToast } from '../context/ToastContext'
import PageLoader from '../components/PageLoader'
import { supabase } from '../supabaseClient'

export default function MyAccount() {
  const { user, profile, loading, refreshProfile } = useAuth()
  const { lang, setLang } = useLang()
  const toast = useToast()
  const [fullName, setFullName] = useState(profile?.full_name || '')
  const [phone, setPhone] = useState(profile?.phone || '')
  const [saving, setSaving] = useState(false)
  const profileId = profile?.id || user?.id
  const email = profile?.email || user?.email || ''

  useEffect(() => {
    setFullName(profile?.full_name || '')
    setPhone(profile?.phone || '')
  }, [profile])

  async function handleSave(e) {
    e.preventDefault()
    if (!profileId) return
    setSaving(true)

    const { error } = await supabase
      .from('users')
      .update({ full_name: fullName.trim(), phone: phone.trim() })
      .eq('id', profileId)

    setSaving(false)
    if (error) {
      console.error(error)
      toast.error(text(lang, 'Impossible d’enregistrer vos informations.', 'Could not save your details.'))
      return
    }

    await refreshProfile()
    toast.success(text(lang, 'Informations enregistrées.', 'Details saved.'))
  }

  if (loading) return <PageLoader />
  if (!profileId) {
    return (
      <div className="mx-auto max-w-lg px-4 py-8 text-sm text-red-600">
        {text(lang, 'Impossible de charger votre profil.', 'Could not load your profile.')}
      </div>
    )
  }

  return (
    <div className="mx-auto max-w-lg px-4 py-8">
      <h1 className="mb-6 text-2xl font-bold">{text(lang, 'Mon compte', 'My account')}</h1>
      <form onSubmit={handleSave} className="card space-y-4">
        <div>
          <label className="label" htmlFor="account-name">{text(lang, 'Nom complet', 'Full name')}</label>
          <input
            id="account-name"
            className="input"
            autoComplete="name"
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
          />
        </div>
        <div>
          <label className="label" htmlFor="account-phone">{text(lang, 'Téléphone (WhatsApp)', 'Phone (WhatsApp)')}</label>
          <input
            id="account-phone"
            type="tel"
            className="input"
            autoComplete="tel"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
          />
        </div>
        <div>
          <label className="label" htmlFor="account-email">Email</label>
          <input id="account-email" className="input bg-slate-50" value={email} disabled />
        </div>
        <div>
          <label className="label" htmlFor="account-lang">{text(lang, 'Langue préférée', 'Preferred language')}</label>
          <select
            id="account-lang"
            className="input"
            value={lang}
            onChange={(e) => setLang(e.target.value)}
          >
            <option value="fr">Français</option>
            <option value="en">English</option>
          </select>
        </div>
        <button disabled={saving} className="btn-primary w-full">
          {saving ? text(lang, 'Enregistrement…', 'Saving…') : text(lang, 'Enregistrer', 'Save')}
        </button>
        <p className="text-center text-sm">
          <Link to="/mot-de-passe-oublie" className="text-oasis-blue">
            {text(lang, 'Changer mon mot de passe', 'Change my password')}
          </Link>
        </p>
      </form>
    </div>
  )
}
