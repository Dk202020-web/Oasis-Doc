import { Component } from 'react'

// Catches render errors (and failed lazy-chunk loads after a redeploy) so
// a single broken page shows a recovery screen instead of a blank app.
export default class ErrorBoundary extends Component {
  constructor(props) {
    super(props)
    this.state = { error: null }
  }

  static getDerivedStateFromError(error) {
    return { error }
  }

  componentDidCatch(error, info) {
    console.error('Unhandled UI error:', error, info)
  }

  componentDidUpdate(prevProps) {
    // Navigating elsewhere clears the error.
    if (this.state.error && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ error: null })
    }
  }

  render() {
    if (!this.state.error) return this.props.children

    const chunkError = /Loading chunk|Failed to fetch dynamically imported module|Importing a module script failed/i
      .test(String(this.state.error?.message || ''))

    return (
      <div className="mx-auto max-w-lg px-4 py-16 text-center">
        <div className="card">
          <h1 className="text-xl font-bold">
            {chunkError ? 'Nouvelle version disponible' : 'Une erreur est survenue'}
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            {chunkError ? 'A new version is available' : 'Something went wrong'}
          </p>
          <p className="mt-4 text-sm text-slate-600">
            {chunkError
              ? 'Rechargez la page pour continuer. / Reload the page to continue.'
              : 'Rechargez la page ou revenez à l’accueil. / Reload the page or go back home.'}
          </p>
          <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:justify-center">
            <button type="button" className="btn-primary" onClick={() => window.location.reload()}>
              Recharger / Reload
            </button>
            <a href="/" className="btn-outline">Accueil / Home</a>
          </div>
        </div>
      </div>
    )
  }
}
