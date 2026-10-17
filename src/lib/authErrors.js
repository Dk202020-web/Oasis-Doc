import { text } from '../context/LangContext'

// Supabase returns English technical messages; map the common ones to
// friendly bilingual copy and fall back to a generic message.
export function friendlyAuthError(error, lang) {
  const message = String(error?.message || '').toLowerCase()

  if (message.includes('invalid login credentials')) {
    return text(lang, 'Email ou mot de passe incorrect.', 'Incorrect email or password.')
  }
  if (message.includes('email not confirmed')) {
    return text(lang, 'Confirmez d’abord votre email : ouvrez le lien reçu dans votre boîte de réception.', 'Please confirm your email first: open the link sent to your inbox.')
  }
  if (message.includes('already registered') || message.includes('already exists')) {
    return text(lang, 'Un compte existe déjà avec cet email. Connectez-vous ou réinitialisez votre mot de passe.', 'An account already exists for this email. Sign in or reset your password.')
  }
  if (message.includes('password should be') || message.includes('weak password')) {
    return text(lang, 'Mot de passe trop faible : utilisez au moins 8 caractères.', 'Password too weak: use at least 8 characters.')
  }
  if (message.includes('rate limit') || message.includes('too many')) {
    return text(lang, 'Trop de tentatives. Patientez quelques minutes puis réessayez.', 'Too many attempts. Wait a few minutes and try again.')
  }
  if (message.includes('failed to fetch') || message.includes('network')) {
    return text(lang, 'Connexion internet indisponible. Vérifiez votre réseau.', 'No internet connection. Check your network.')
  }
  return text(lang, 'Une erreur est survenue. Réessayez.', 'Something went wrong. Please try again.')
}
