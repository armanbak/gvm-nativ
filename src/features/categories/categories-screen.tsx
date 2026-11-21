import { useCallback, useEffect, useState } from 'react'
import { Pressable, View } from 'react-native'
import { useFocusEffect } from 'expo-router'
import {
  ArrowDown,
  ArrowUp,
  CaretRight,
  PencilSimple,
  Plus,
  Trash,
  WarningCircle,
} from 'phosphor-react-native'
import {
  CATEGORY_COLOR_KEYS,
  type Category,
  type CategoryColor,
  type Section,
} from '@wortschatz/shared'
import { useApp } from '@/state/app-provider'
import { useRefreshAfterSync } from '@/state/use-refresh-after-sync'
import { Page, PageHeader, Section as Card } from '@/components/ui/layout'
import { AppText } from '@/components/ui/text'
import { Button, IconButton } from '@/components/ui/button'
import { Input } from '@/components/ui/field'
import { Dialog } from '@/components/ui/overlay'
import {
  createCategory,
  createSection,
  deleteCategory,
  deleteSection,
  libraryStats,
  listCategories,
  listSections,
  reorderSections,
  updateCategory,
  updateSection,
  type LibraryStats,
} from '@/lib/words'
import { categoryDotColor } from '@/features/words/word-content'

function ProgressBar({ value, label }: { value: number; label: string }) {
  const { theme } = useApp()
  return (
    <View
      accessibilityLabel={label}
      style={{
        height: 7,
        borderRadius: 999,
        backgroundColor: theme.colors.surface2,
        overflow: 'hidden',
        flexDirection: 'row',
      }}
    >
      <View
        style={{
          width: `${Math.max(0, Math.min(100, value))}%`,
          backgroundColor: theme.colors.accent,
          borderRadius: 999,
        }}
      />
    </View>
  )
}

function ColorPicker({
  value,
  onChange,
}: {
  value: CategoryColor
  onChange: (color: CategoryColor) => void
}) {
  const { theme } = useApp()
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
      {CATEGORY_COLOR_KEYS.map((key) => {
        const active = key === value
        return (
          <Pressable
            key={key}
            accessibilityRole="radio"
            accessibilityState={{ selected: active }}
            accessibilityLabel={key}
            onPress={() => onChange(key)}
            style={{
              width: 30,
              height: 30,
              borderRadius: 999,
              backgroundColor: categoryDotColor(key, theme.mode),
              borderWidth: 2,
              borderColor: active ? theme.colors.text : 'transparent',
            }}
          />
        )
      })}
    </View>
  )
}

function SectionsBlock({
  userId,
  category,
  sections,
  progress,
  onChanged,
}: {
  userId: string
  category: Category
  sections: Section[]
  progress: LibraryStats['categories'][number] | undefined
  onChanged: () => void
}) {
  const { theme } = useApp()
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [draftName, setDraftName] = useState('')
  const [pendingDelete, setPendingDelete] = useState<Section | null>(null)

  const ordered = [...sections].sort(
    (a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name),
  )

  async function add() {
    const trimmed = name.trim()
    if (!trimmed || busy) return
    setBusy(true)
    try {
      await createSection(userId, category.id, trimmed)
      setName('')
      onChanged()
    } finally {
      setBusy(false)
    }
  }

  async function rename(section: Section) {
    const trimmed = draftName.trim()
    setEditingId(null)
    if (!trimmed || trimmed === section.name) return
    await updateSection(userId, section.id, { name: trimmed })
    onChanged()
  }

  async function move(section: Section, delta: number) {
    const index = ordered.findIndex((entry) => entry.id === section.id)
    const target = index + delta
    if (index < 0 || target < 0 || target >= ordered.length) return
    const next = [...ordered]
    const [item] = next.splice(index, 1)
    if (!item) return
    next.splice(target, 0, item)
    await reorderSections(userId, category.id, next.map((entry) => entry.id))
    onChanged()
  }

  return (
    <View style={{ gap: 8 }}>
      {ordered.length === 0 ? (
        <AppText size="sm" muted>
          No sections yet. Add the first one below.
        </AppText>
      ) : null}

      {ordered.map((section, index) => {
        const stat = progress?.sections.find((entry) => entry.section.id === section.id)
        return (
          <View
            key={section.id}
            style={{
              borderRadius: theme.radius.control,
              borderWidth: 1,
              borderColor: theme.colors.border,
              backgroundColor: theme.colors.surface2,
              paddingHorizontal: 9,
              paddingVertical: 7,
              gap: 5,
            }}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3 }}>
              {editingId === section.id ? (
                <View style={{ flex: 1 }}>
                  <Input
                    value={draftName}
                    autoFocus
                    maxLength={80}
                    onChangeText={setDraftName}
                    onBlur={() => void rename(section)}
                    onSubmitEditing={() => void rename(section)}
                  />
                </View>
              ) : (
                <AppText size="md" style={{ flex: 1 }} numberOfLines={1}>
                  {section.name}
                </AppText>
              )}
              <IconButton
                icon={<ArrowUp size={15} color={theme.colors.textMuted} />}
                accessibilityLabel={`Move ${section.name} up`}
                size={28}
                onPress={() => void move(section, -1)}
              />
              <IconButton
                icon={<ArrowDown size={15} color={theme.colors.textMuted} />}
                accessibilityLabel={`Move ${section.name} down`}
                size={28}
                onPress={() => void move(section, 1)}
              />
              <IconButton
                icon={<PencilSimple size={15} color={theme.colors.textMuted} />}
                accessibilityLabel={`Rename ${section.name}`}
                size={28}
                onPress={() => {
                  setEditingId(section.id)
                  setDraftName(section.name)
                }}
              />
              <IconButton
                icon={<Trash size={15} color={theme.colors.textMuted} />}
                accessibilityLabel={`Delete ${section.name}`}
                size={28}
                onPress={() => setPendingDelete(section)}
              />
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <View style={{ flex: 1 }}>
                <ProgressBar
                  value={stat && stat.total > 0 ? (stat.known / stat.total) * 100 : 0}
                  label={`${section.name} learning progress`}
                />
              </View>
              <AppText size="xs" muted>
                {stat && stat.total > 0 ? `${stat.known}/${stat.total} known` : 'No words yet'}
              </AppText>
            </View>
          </View>
        )
      })}

      <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 6 }}>
        <View style={{ flex: 1 }}>
          <Input
            label="New section"
            value={name}
            maxLength={80}
            placeholder="e.g. At the station"
            onChangeText={setName}
            onSubmitEditing={() => void add()}
          />
        </View>
        <Button
          title="Add"
          variant="outline"
          small
          icon={<Plus size={15} weight="bold" color={theme.colors.text} />}
          disabled={!name.trim() || busy}
          onPress={() => void add()}
          style={{ marginBottom: 12 }}
        />
      </View>

      <Dialog
        visible={pendingDelete !== null}
        onClose={() => setPendingDelete(null)}
        title={`Delete ${pendingDelete?.name ?? ''}?`}
        description="The section goes away; the words inside it stay in your library."
        footer={
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Button title="Cancel" variant="outline" onPress={() => setPendingDelete(null)} style={{ flex: 1 }} />
            <Button
              title="Delete"
              variant="danger"
              onPress={() => {
                if (pendingDelete) void deleteSection(userId, pendingDelete.id).then(onChanged)
                setPendingDelete(null)
              }}
              style={{ flex: 1 }}
            />
          </View>
        }
      />
    </View>
  )
}

function CategoryCard({
  userId,
  category,
  sections,
  progress,
  onChanged,
}: {
  userId: string
  category: Category
  sections: Section[]
  progress: LibraryStats['categories'][number] | undefined
  onChanged: () => void
}) {
  const { theme } = useApp()
  const [name, setName] = useState(category.name)
  const [color, setColor] = useState<CategoryColor>(category.color)
  const [expanded, setExpanded] = useState(false)
  const [colorOpen, setColorOpen] = useState(false)
  const [pendingDelete, setPendingDelete] = useState(false)

  useEffect(() => {
    const timer = setTimeout(() => setName(category.name), 0)
    return () => clearTimeout(timer)
  }, [category.name])
  useEffect(() => {
    const timer = setTimeout(() => setColor(category.color), 0)
    return () => clearTimeout(timer)
  }, [category.color])

  async function commitName() {
    const trimmed = name.trim()
    if (!trimmed || trimmed === category.name) {
      setName(category.name)
      return
    }
    await updateCategory(userId, category.id, { name: trimmed })
    onChanged()
  }

  async function commitColor(next: CategoryColor) {
    setColor(next)
    await updateCategory(userId, category.id, { color: next })
    onChanged()
  }

  const pct = progress && progress.total > 0 ? (progress.known / progress.total) * 100 : 0

  return (
    <Card>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <View
          style={{
            width: 11,
            height: 11,
            borderRadius: 999,
            backgroundColor: categoryDotColor(color, theme.mode),
          }}
        />
        <View style={{ flex: 1 }}>
          <Input
            value={name}
            maxLength={60}
            onChangeText={setName}
            onBlur={() => void commitName()}
            onSubmitEditing={() => void commitName()}
          />
        </View>
        <IconButton
          icon={<PencilSimple size={16} color={theme.colors.textMuted} />}
          accessibilityLabel={`Edit colour of ${category.name}`}
          active={colorOpen}
          onPress={() => setColorOpen((open) => !open)}
        />
        <IconButton
          icon={<Trash size={16} color={theme.colors.textMuted} />}
          accessibilityLabel={`Delete ${category.name}`}
          onPress={() => setPendingDelete(true)}
        />
        <IconButton
          icon={
            <CaretRight
              size={16}
              color={theme.colors.textMuted}
              style={{ transform: [{ rotate: expanded ? '90deg' : '0deg' }] }}
            />
          }
          accessibilityLabel={`${expanded ? 'Hide' : 'Show'} sections of ${category.name}`}
          onPress={() => setExpanded((value) => !value)}
        />
      </View>

      {colorOpen ? (
        <View
          style={{
            marginTop: 10,
            borderRadius: theme.radius.control,
            borderWidth: 1,
            borderColor: theme.colors.border,
            backgroundColor: theme.colors.surface2,
            padding: 10,
            gap: 8,
          }}
        >
          <AppText size="xs" weight="700" muted style={{ letterSpacing: 0.7, textTransform: 'uppercase' }}>
            Colour
          </AppText>
          <ColorPicker value={color} onChange={(next) => void commitColor(next)} />
        </View>
      ) : null}

      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 10 }}>
        <View style={{ flex: 1 }}>
          <ProgressBar value={pct} label={`${category.name} learning progress`} />
        </View>
        <AppText size="xs" muted>
          {progress && progress.total > 0
            ? `${progress.known}/${progress.total} known`
            : 'No words yet'}
        </AppText>
      </View>

      {expanded ? (
        <View
          style={{
            marginTop: 12,
            borderTopWidth: 1,
            borderTopColor: theme.colors.border,
            paddingTop: 12,
          }}
        >
          <SectionsBlock
            userId={userId}
            category={category}
            sections={sections}
            progress={progress}
            onChanged={onChanged}
          />
        </View>
      ) : null}

      <Dialog
        visible={pendingDelete}
        onClose={() => setPendingDelete(false)}
        title={`Delete ${category.name}?`}
        description="Its sections go away too; the words themselves stay in your library."
        footer={
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Button title="Cancel" variant="outline" onPress={() => setPendingDelete(false)} style={{ flex: 1 }} />
            <Button
              title="Delete"
              variant="danger"
              onPress={() => {
                void deleteCategory(userId, category.id).then(onChanged)
                setPendingDelete(false)
              }}
              style={{ flex: 1 }}
            />
          </View>
        }
      />
    </Card>
  )
}

export function CategoriesScreen() {
  const { profile, theme } = useApp()
  const [categories, setCategories] = useState<Category[]>([])
  const [sections, setSections] = useState<Section[]>([])
  const [stats, setStats] = useState<LibraryStats | null>(null)
  const [name, setName] = useState('')
  const [color, setColor] = useState<CategoryColor>('indigo')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [loaded, setLoaded] = useState(false)

  const refresh = useCallback(async () => {
    if (!profile) return
    const [nextCategories, nextSections, nextStats] = await Promise.all([
      listCategories(profile.id),
      listSections(profile.id),
      libraryStats(profile.id),
    ])
    setCategories(nextCategories)
    setSections(nextSections)
    setStats(nextStats)
    setLoaded(true)
  }, [profile])

  useFocusEffect(
    useCallback(() => {
      void refresh()
    }, [refresh]),
  )
  useRefreshAfterSync(refresh)

  async function add() {
    const trimmed = name.trim()
    if (!trimmed || !profile || busy) return
    setBusy(true)
    setError(null)
    try {
      await createCategory(profile.id, trimmed, color)
      setName('')
      await refresh()
    } catch {
      setError('That category could not be saved. Try again.')
    } finally {
      setBusy(false)
    }
  }

  const progressByCategory = new Map(
    (stats?.categories ?? []).map((entry) => [entry.category.id, entry]),
  )

  return (
    <Page>
      <PageHeader
        title="Categories"
        description="Categories and their sections keep your library browsable."
      />

      <Card>
        <AppText size="xs" weight="700" muted style={{ letterSpacing: 0.7, textTransform: 'uppercase' }}>
          New category
        </AppText>
        <View style={{ gap: 10, marginTop: 10 }}>
          <Input
            label="Name"
            value={name}
            maxLength={60}
            placeholder="e.g. Travel"
            onChangeText={setName}
            onSubmitEditing={() => void add()}
          />
          <View style={{ gap: 8 }}>
            <AppText size="xs" weight="700" muted style={{ letterSpacing: 0.7, textTransform: 'uppercase' }}>
              Colour
            </AppText>
            <ColorPicker value={color} onChange={setColor} />
          </View>
          <Button
            title="Add category"
            variant="primary"
            full
            loading={busy}
            disabled={!name.trim() || busy}
            icon={<Plus size={17} weight="bold" color={theme.colors.onAccent} />}
            onPress={() => void add()}
          />
          {error ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <WarningCircle size={15} color={theme.colors.dangerStrong} />
              <AppText size="sm" color={theme.colors.dangerStrong}>
                {error}
              </AppText>
            </View>
          ) : null}
        </View>
      </Card>

      <View style={{ gap: 12, marginTop: 16 }}>
        {!loaded ? (
          <AppText muted>Loading categories…</AppText>
        ) : categories.length === 0 ? (
          <AppText muted>You have no categories yet. Add one above.</AppText>
        ) : (
          categories.map((category) => (
            <CategoryCard
              key={category.id}
              userId={profile!.id}
              category={category}
              sections={sections.filter((section) => section.categoryId === category.id)}
              progress={progressByCategory.get(category.id)}
              onChanged={() => void refresh()}
            />
          ))
        )}
      </View>
    </Page>
  )
}
