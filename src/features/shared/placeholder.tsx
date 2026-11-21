import { Page, PageHeader, Section } from '@/components/ui/layout'
import { AppText } from '@/components/ui/text'

export function Placeholder({
  title,
  description,
  note,
}: {
  title: string
  description: string
  note?: string
}) {
  return (
    <Page>
      <PageHeader title={title} description={description} />
      <Section title="Coming in the next build step">
        <AppText size="base" muted>
          {note ?? 'This destination is wired into navigation and being built.'}
        </AppText>
      </Section>
    </Page>
  )
}
