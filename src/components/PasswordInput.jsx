import { useState } from 'react'
import { useLang, text } from '../context/LangContext'

export default function PasswordInput({ id, label, value, onChange, autoComplete = 'current-password', minLength }) {
  const { lang } = useLang()
  const [visible, setVisible] = useState(false)

  return (
    <div>
      <label className="label" htmlFor={id}>{label}</label>
      <div className="relative">
        <input
          id={id}
          type={visible ? 'text' : 'password'}
          required
          minLength={minLength}
          autoComplete={autoComplete}
          className="input pr-20"
          value={value}
          onChange={(e) => onChange(e.target.value)}
        />
        <button
          type="button"
          onClick={() => setVisible((v) => !v)}
          className="absolute inset-y-0 right-2 my-auto h-8 rounded-lg px-2 text-xs font-semibold text-oasis-blue hover:bg-oasis-blue-light"
          aria-controls={id}
          aria-pressed={visible}
        >
          {visible ? text(lang, 'Masquer', 'Hide') : text(lang, 'Afficher', 'Show')}
        </button>
      </div>
    </div>
  )
}
