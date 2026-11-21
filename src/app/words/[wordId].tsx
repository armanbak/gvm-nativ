import { useLocalSearchParams } from 'expo-router'
import { WordEditor } from '@/features/words/word-editor'

export default function EditWordScreen() {
  const { wordId } = useLocalSearchParams<{ wordId: string }>()
  return <WordEditor key={wordId} wordId={wordId ?? null} />
}
