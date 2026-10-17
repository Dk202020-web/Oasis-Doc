import { useEffect } from 'react'
import { useLocation } from 'react-router-dom'

// SPA navigations keep the previous scroll position by default; reset it
// on every path change (hash links keep their native behaviour).
export default function ScrollToTop() {
  const { pathname, hash } = useLocation()

  useEffect(() => {
    if (hash) return
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' })
  }, [pathname, hash])

  return null
}
