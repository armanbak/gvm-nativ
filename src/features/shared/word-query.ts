import type { FilterState, SortOrder, Category, Section } from '@wortschatz/shared'
import type { WordListQuery } from '@/lib/words'
import type { BrowsedScope } from '@/lib/scope'

/** Same filter → list-query mapping the Library uses, shared by Learn/Quiz. */
export function filtersToQuery(filters: FilterState, sort: SortOrder = 'newest'): WordListQuery {
  return {
    type: filters.type === 'all' ? undefined : filters.type,
    article: filters.article === 'all' ? undefined : filters.article,
    known: filters.known === 'all' ? undefined : filters.known,
    importantOnly: filters.importantOnly || undefined,
    cefr: filters.cefr === 'all' ? undefined : filters.cefr,
    multiMeaningOnly: filters.multiMeaningOnly || undefined,
    q: filters.q.trim() || undefined,
    sort,
  }
}

/** The browsed folder as a list query, falling back to everything if deleted. */
export function scopeQuery(
  scope: BrowsedScope,
  categories: Category[],
  sections: Section[],
): Pick<WordListQuery, 'sectionId' | 'categoryId'> {
  if (scope.scope === 'section' && sections.some((section) => section.id === scope.id))
    return { sectionId: scope.id }
  if (scope.scope === 'category' && categories.some((category) => category.id === scope.id))
    return { categoryId: scope.id }
  return {}
}

export function describeScope(
  categories: Category[],
  sections: Section[],
  scope: BrowsedScope,
): string {
  if (scope.scope === 'section') {
    const section = sections.find((entry) => entry.id === scope.id)
    if (section) return section.name
  }
  if (scope.scope === 'category') {
    const category = categories.find((entry) => entry.id === scope.id)
    if (category) return category.name
  }
  return 'All words'
}
