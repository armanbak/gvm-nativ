import type { Meaning, Word, WordType } from '@wortschatz/shared'
import { wordSchema } from '@wortschatz/shared'

export function newExample(): { german: string } {
  return { german: '' }
}

export function newMeaning(isMain = true): Meaning {
  return {
    persian: '',
    germanExplanation: '',
    persianNote: null,
    preposition: null,
    prepositionCase: null,
    isMain,
    similarWords: [],
    examples: [newExample(), newExample()],
  }
}

function baseOf(word: Word) {
  return {
    lemma: word.lemma,
    cefrLevel: word.cefrLevel,
    isImportant: word.isImportant,
    knownStatus: word.knownStatus,
    notes: word.notes,
    meanings: word.meanings,
  }
}

/** Switching type rebuilds the draft so `details` always matches the new variant. */
export function changeType(word: Word, type: WordType): Word {
  const base = baseOf(word)
  switch (type) {
    case 'noun':
      return { ...base, type, details: { article: 'der', plural: '' } }
    case 'verb':
      return {
        ...base,
        type,
        details: {
          mainVerb: '',
          praeteritum: '',
          partizipPerfekt: '',
          auxiliary: 'haben',
          isReflexive: false,
          reflexiveCase: null,
          isSeparable: false,
        },
      }
    case 'adjective':
      return { ...base, type, details: { comparative: null, superlative: null, opposite: null } }
    default:
      return { ...base, type, details: { register: 'neutral', usageNote: null } }
  }
}

export function newDraft(): Word {
  return {
    type: 'noun',
    lemma: '',
    cefrLevel: null,
    isImportant: false,
    knownStatus: 'unknown',
    notes: null,
    details: { article: 'der', plural: '' },
    meanings: [newMeaning()],
  }
}

export type FieldErrors = Record<string, string>

export function validate(word: Word): FieldErrors {
  const result = wordSchema.safeParse(word)
  if (result.success) return {}
  const errors: FieldErrors = {}
  for (const issue of result.error.issues) {
    const key = issue.path.join('.') || 'word'
    if (!(key in errors)) errors[key] = issue.message
  }
  return errors
}

export function isDirty(draft: Word, saved: Word | null): boolean {
  return saved === null || JSON.stringify(draft) !== JSON.stringify(saved)
}

export type WordPatch = { [K in keyof Word]?: Word[K] }
