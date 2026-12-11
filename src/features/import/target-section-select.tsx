import { useEffect, useState } from 'react'
import type { Category, ImportTarget, Section } from '@wortschatz/shared'
import { useApp } from '@/state/app-provider'
import { Select } from '@/components/ui/field'
import { cachedScope, loadScope } from '@/lib/scope'
import { listCategories, listSections } from '@/lib/words'

/**
 * Where an import should land, defaulting to the section the learner last
 * browsed. "Library only" keeps the old behaviour of filing nowhere.
 */
export function useTargetSection(): {
  targetSectionId: string
  setTargetSectionId: (id: string) => void
  target: ImportTarget | undefined
  categories: Category[]
  sections: Section[]
} {
  const { profile } = useApp()
  const [picked, setPicked] = useState<string | null>(null)
  const [sections, setSections] = useState<Section[]>([])
  const [categories, setCategories] = useState<Category[]>([])

  useEffect(() => {
    if (!profile) return
    let active = true
    void Promise.all([listSections(profile.id), listCategories(profile.id)]).then(
      ([nextSections, nextCategories]) => {
        if (!active) return
        setSections(nextSections)
        setCategories(nextCategories)
      },
    )
    return () => {
      active = false
    }
  }, [profile])

  const cached = cachedScope(profile?.id ?? '')
  const scoped = cached.scope === 'section' ? cached.id : ''
  useEffect(() => {
    if (!profile) return
    let active = true
    void loadScope(profile.id).then((scope) => {
      if (!active || scope.scope !== 'section' || !scope.id) return
      setPicked((current) => current ?? scope.id!)
    })
    return () => {
      active = false
    }
  }, [profile])

  const candidate = picked ?? scoped
  const valid = sections.some((section) => section.id === candidate) ? candidate : ''
  return {
    targetSectionId: valid,
    setTargetSectionId: setPicked,
    target: valid ? { sectionId: valid } : undefined,
    categories,
    sections,
  }
}

export function TargetSectionSelect({
  value,
  onChange,
  categories,
  sections,
  style,
}: {
  value: string
  onChange: (sectionId: string) => void
  categories: Category[]
  sections: Section[]
  /** Forwarded to the field shell (gap-managed parents pass marginBottom: 0). */
  style?: { marginBottom?: number }
}) {
  if (sections.length === 0) return null
  const byCategory = new Map(categories.map((category) => [category.id, category.name]))
  return (
    <Select
      label="File into section"
      style={style}
      value={value}
      onChange={onChange}
      options={[
        { value: '', label: 'Library only' },
        ...sections.map((section) => ({
          value: section.id,
          label: `${byCategory.get(section.categoryId) ?? ''} / ${section.name}`,
        })),
      ]}
    />
  )
}
