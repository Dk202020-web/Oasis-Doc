import { useEffect, useId, useMemo, useState } from 'react'
import { supabase } from '../supabaseClient'
import { useLang, text } from '../context/LangContext'

// Reference list shared by every institution field on the page.
let institutionsPromise = null
function loadInstitutions() {
  if (!institutionsPromise) {
    institutionsPromise = supabase
      .from('credential_institutions')
      .select('id, parent_id, name_fr, name_en, country_code, sort_order, aliases:credential_institution_aliases(alias)')
      .eq('active', true)
      .order('sort_order')
      .then(({ data, error }) => {
        if (error) {
          institutionsPromise = null
          return []
        }
        return data || []
      })
  }
  return institutionsPromise
}

// Searchable list of universities and their faculties / schools
// ("Université de Douala › ESSEC"), with aliases (ENSP, UCAC…) as search
// hints. Free text stays possible for institutions not in the list.
export default function InstitutionPicker({ id, value, onChange }) {
  const { lang } = useLang()
  const listId = useId()
  const [institutions, setInstitutions] = useState([])

  useEffect(() => {
    let active = true
    loadInstitutions().then((data) => { if (active) setInstitutions(data) })
    return () => { active = false }
  }, [])

  const options = useMemo(() => {
    const name = (row) => (lang === 'en' ? row.name_en || row.name_fr : row.name_fr || row.name_en)
    const byId = Object.fromEntries(institutions.map((row) => [row.id, row]))
    return institutions
      .map((row) => {
        const parent = row.parent_id ? byId[row.parent_id] : null
        const label = parent ? `${name(parent)} › ${name(row)}` : name(row)
        const aliases = (row.aliases || []).map((a) => a.alias).filter((alias) => alias !== row.name_fr && alias !== row.name_en)
        return { label, hint: aliases.join(' · '), sort: parent ? `${name(parent)}-${row.sort_order}` : `${name(row)}-0` }
      })
      .sort((a, b) => a.sort.localeCompare(b.sort))
  }, [institutions, lang])

  const known = !value || options.some((option) => option.label === value)

  return (
    <div>
      <input
        id={id}
        className="input"
        list={listId}
        autoComplete="off"
        maxLength={300}
        value={value || ''}
        placeholder={text(lang, 'Rechercher : Université de Douala, ENSP, UCAC…', 'Search: University of Douala, ENSP, UCAC…')}
        onChange={(e) => onChange(e.target.value)}
      />
      <datalist id={listId}>
        {options.map((option) => (
          <option key={option.label} value={option.label} label={option.hint || undefined} />
        ))}
      </datalist>
      {!known && value.trim().length > 2 && (
        <p className="mt-1 text-xs text-amber-700">
          {text(lang, 'Établissement non répertorié : il sera vérifié par notre équipe. Indiquez le nom complet et la ville.', 'Institution not listed: our team will verify it. Give its full name and city.')}
        </p>
      )}
    </div>
  )
}
