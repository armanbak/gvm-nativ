import { useCallback, useEffect, useRef, useState } from 'react'
import { Pressable, TextInput, View, type StyleProp, type TextStyle } from 'react-native'
import { useFocusEffect } from 'expo-router'
import {
  CaretRight,
  DotsSixVertical,
  Palette,
  PencilSimple,
  Plus,
  Trash,
  WarningCircle,
} from 'phosphor-react-native'
import { NestedReorderableList, ScrollViewContainer, reorderItems, useReorderableDrag, type ReorderableListReorderEvent } from 'react-native-reorderable-list'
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
  type CategoryStat,
  type LibraryStats,
} from '@/lib/words'
import { categoryDotColor } from '@/features/words/word-content'
import { bodySize } from '@/theme/tokens'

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
            hitSlop={5}
            onPress={() => onChange(key)}
            style={{
              width: 32,
              height: 32,
              borderRadius: 999,
              backgroundColor: categoryDotColor(key, theme.mode),
              borderWidth: 2,
              borderColor: active ? theme.colors.text : 'transparent',
              transform: [{ scale: active ? 1.08 : 1 }],
            }}
          />
        )
      })}
    </View>
  )
}

function InlineName({
  value,
  onChange,
  onCommit,
  autoFocus = false,
  maxLength,
  placeholder,
  accessibilityLabel,
  style,
}: {
  value: string
  onChange: (value: string) => void
  onCommit: () => void
  autoFocus?: boolean
  maxLength: number
  placeholder?: string
  accessibilityLabel: string
  style?: StyleProp<TextStyle>
}) {
  const { theme } = useApp()
  const [focused, setFocused] = useState(false)
  return (
    <TextInput
      value={value}
      autoFocus={autoFocus}
      maxLength={maxLength}
      placeholder={placeholder}
      placeholderTextColor={theme.colors.textMuted}
      accessibilityLabel={accessibilityLabel}
      onChangeText={onChange}
      onFocus={() => setFocused(true)}
      onBlur={() => {
        setFocused(false)
        onCommit()
      }}
      onSubmitEditing={onCommit}
      selectTextOnFocus={autoFocus}
      style={[
        {
          flex: 1,
          minWidth: 0,
          minHeight: 40,
          paddingHorizontal: theme.layout.fieldPx,
          paddingVertical: 6,
          borderRadius: theme.radius.control,
          borderWidth: 1,
          borderColor: focused ? theme.colors.border : 'transparent',
          backgroundColor: 'transparent',
          color: theme.colors.text,
          fontSize: bodySize(theme),
          fontWeight: '600',
        },
        style,
      ]}
    />
  )
}

function byPosition(a: Section, b: Section): number {
  return a.sortOrder - b.sortOrder || a.name.localeCompare(b.name)
}

function SectionRow({
  section,
  stat,
  editing,
  draftName,
  onDraftChange,
  onEditStart,
  onRename,
  onDelete,
}: {
  section: Section
  stat: CategoryStat['sections'][number] | undefined
  editing: boolean
  draftName: string
  onDraftChange: (value: string) => void
  onEditStart: () => void
  onRename: () => void
  onDelete: () => void
}) {
  const { theme } = useApp()
  const drag = useReorderableDrag()
  return (
    <View
      style={{
        borderRadius: theme.radius.control,
        backgroundColor: theme.colors.surface2,
        paddingHorizontal: 6,
        paddingVertical: 6,
        gap: 4,
      }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 2 }}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Drag to reorder ${section.name}`}
          accessibilityHint="Long press, then move up or down"
          onLongPress={drag}
          delayLongPress={150}
          hitSlop={4}
          style={({ pressed }) => ({
            width: 32,
            height: 36,
            alignItems: 'center',
            justifyContent: 'center',
            opacity: pressed ? 0.6 : 1,
          })}
        >
          <DotsSixVertical size={18} weight="bold" color={theme.colors.textMuted} />
        </Pressable>
        {editing ? (
          <InlineName
            value={draftName}
            autoFocus
            maxLength={80}
            accessibilityLabel={`Rename ${section.name}`}
            onChange={onDraftChange}
            onCommit={onRename}
            style={{ fontWeight: '400' }}
          />
        ) : (
          <AppText size="md" style={{ flex: 1, minWidth: 0, paddingHorizontal: 8 }} numberOfLines={1}>
            {section.name}
          </AppText>
        )}
        <IconButton
          icon={<PencilSimple size={16} color={theme.colors.textMuted} />}
          accessibilityLabel={`Rename ${section.name}`}
          size={40}
          onPress={onEditStart}
        />
        <IconButton
          icon={<Trash size={16} color={theme.colors.textMuted} />}
          accessibilityLabel={`Delete ${section.name}`}
          size={40}
          onPress={onDelete}
        />
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 6 }}>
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
  progress: CategoryStat | undefined
  onChanged: () => void
}) {
  const { theme } = useApp()
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const adding = useRef(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [draftName, setDraftName] = useState('')
  const [pendingDelete, setPendingDelete] = useState<Section | null>(null)
  const [orderError, setOrderError] = useState(false)

  const [order, setOrder] = useState<Section[]>(() => [...sections].sort(byPosition))
  const serverKey = sections
    .map((section) => `${section.id}:${section.sortOrder}:${section.name}`)
    .join('|')
  const lastServerKey = useRef(serverKey)
  useEffect(() => {
    if (lastServerKey.current === serverKey) return
    lastServerKey.current = serverKey
    setOrder([...sections].sort(byPosition))
  }, [serverKey, sections])

  const progressBySection = new Map(
    (progress?.sections ?? []).map((entry) => [entry.section.id, entry]),
  )

  async function add() {
    const trimmed = name.trim()
    if (!trimmed || adding.current) return
    adding.current = true
    setBusy(true)
    try {
      await createSection(userId, category.id, trimmed)
      setName('')
      onChanged()
    } finally {
      adding.current = false
      setBusy(false)
    }
  }

  async function rename(section: Section) {
    const trimmed = draftName.trim()
    setEditingId(null)
    if (!trimmed || trimmed === section.name) return
    try {
      await updateSection(userId, section.id, { name: trimmed })
    } catch {
      // Fall through: the refresh below restores the stored name.
    }
    onChanged()
  }

  function handleReorder({ from, to }: ReorderableListReorderEvent) {
    const previous = order
    const next = reorderItems(order, from, to)
    setOrder(next)
    setOrderError(false)
    void reorderSections(
      userId,
      category.id,
      next.map((section) => section.id),
    ).catch(() => {
      setOrder(previous)
      setOrderError(true)
    })
  }

  return (
    <View style={{ gap: 10 }}>
      {order.length > 0 ? (
        <NestedReorderableList
          data={order}
          onReorder={handleReorder}
          keyExtractor={(section) => section.id}
          scrollEnabled={false}
          style={{ flexGrow: 0 }}
          contentContainerStyle={{ gap: 8 }}
          renderItem={({ item }) => (
            <SectionRow
              section={item}
              stat={progressBySection.get(item.id)}
              editing={editingId === item.id}
              draftName={draftName}
              onDraftChange={setDraftName}
              onEditStart={() => {
                setEditingId(item.id)
                setDraftName(item.name)
              }}
              onRename={() => void rename(item)}
              onDelete={() => setPendingDelete(item)}
            />
          )}
        />
      ) : null}

      {orderError ? (
        <AppText size="sm" color={theme.colors.dangerStrong}>
          The new order could not be saved. Try again.
        </AppText>
      ) : null}

      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <InlineName
          value={name}
          maxLength={80}
          placeholder="New section"
          accessibilityLabel="New section name"
          onChange={setName}
          onCommit={() => void add()}
          style={{ fontWeight: '400', backgroundColor: theme.colors.surface2 }}
        />
        <Button
          title="Add"
          variant="outline"
          small
          icon={<Plus size={15} weight="bold" color={theme.colors.text} />}
          disabled={!name.trim() || busy}
          onPress={() => void add()}
        />
      </View>

      <Dialog
        visible={pendingDelete !== null}
        onClose={() => setPendingDelete(null)}
        title={`Delete ${pendingDelete?.name ?? ''}?`}
        description="Words inside stay in your library."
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
  progress: CategoryStat | undefined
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
    try {
      await updateCategory(userId, category.id, { name: trimmed })
    } catch {
      setName(category.name)
      return
    }
    onChanged()
  }

  async function commitColor(next: CategoryColor) {
    setColor(next)
    try {
      await updateCategory(userId, category.id, { color: next })
    } catch {
      setColor(category.color)
      return
    }
    onChanged()
  }

  const pct = progress && progress.total > 0 ? (progress.known / progress.total) * 100 : 0

  return (
    <Card>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 2 }}>
        <View
          style={{
            width: 12,
            height: 12,
            borderRadius: 999,
            marginRight: 4,
            backgroundColor: categoryDotColor(color, theme.mode),
          }}
        />
        <InlineName
          value={name}
          maxLength={60}
          accessibilityLabel={`Name of category ${category.name}`}
          onChange={setName}
          onCommit={() => void commitName()}
        />
        <IconButton
          icon={<Palette size={16} color={theme.colors.textMuted} />}
          accessibilityLabel={`Edit colour of ${category.name}`}
          active={colorOpen}
          size={40}
          onPress={() => setColorOpen((open) => !open)}
        />
        <IconButton
          icon={<Trash size={16} color={theme.colors.textMuted} />}
          accessibilityLabel={`Delete ${category.name}`}
          size={40}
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
          size={40}
          onPress={() => setExpanded((value) => !value)}
        />
      </View>

      {colorOpen ? (
        <View
          style={{
            marginTop: 10,
            borderRadius: theme.radius.control,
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
            marginTop: 6,
            borderTopWidth: 1,
            borderTopColor: theme.colors.border,
            paddingTop: 6,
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
        description="Words inside stay in your library."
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
  const adding = useRef(false)
  const [error, setError] = useState<string | null>(null)
  const [loaded, setLoaded] = useState(false)
  const [loadFailed, setLoadFailed] = useState(false)

  const refresh = useCallback(async () => {
    if (!profile) return
    try {
      const [nextCategories, nextSections, nextStats] = await Promise.all([
        listCategories(profile.id),
        listSections(profile.id),
        libraryStats(profile.id),
      ])
      setCategories(nextCategories)
      setSections(nextSections)
      setStats(nextStats)
      setLoadFailed(false)
    } catch {
      // Without this the screen spun on "Loading…" forever after any failure.
      setLoadFailed(true)
    } finally {
      setLoaded(true)
    }
  }, [profile])

  useFocusEffect(
    useCallback(() => {
      void refresh()
    }, [refresh]),
  )
  useRefreshAfterSync(refresh)

  async function add() {
    const trimmed = name.trim()
    if (!trimmed || !profile || adding.current) return
    adding.current = true
    setBusy(true)
    setError(null)
    try {
      await createCategory(profile.id, trimmed, color)
      setName('')
      await refresh()
    } catch {
      setError('That category could not be saved. Try again.')
    } finally {
      adding.current = false
      setBusy(false)
    }
  }

  const progressByCategory = new Map(
    (stats?.categories ?? []).map((entry) => [entry.category.id, entry]),
  )

  return (
    <Page scroll={false}>
      <PageHeader title="Categories" />
      <ScrollViewContainer
        style={{ flex: 1 }}
        contentContainerStyle={{ gap: 16, paddingBottom: 8 }}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets
      >
        <Card>
          <AppText size="xs" weight="700" muted style={{ letterSpacing: 0.7, textTransform: 'uppercase' }}>
            New category
          </AppText>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 10 }}>
            <InlineName
              value={name}
              maxLength={60}
              placeholder="Name"
              accessibilityLabel="New category name"
              onChange={setName}
              onCommit={() => void add()}
              style={{ backgroundColor: theme.colors.surface2 }}
            />
            <Button
              title="Add"
              variant="outline"
              small
              loading={busy}
              disabled={!name.trim() || busy}
              icon={<Plus size={15} weight="bold" color={theme.colors.text} />}
              onPress={() => void add()}
            />
          </View>
          <View style={{ gap: 8, marginTop: 14 }}>
            <AppText size="xs" weight="700" muted style={{ letterSpacing: 0.7, textTransform: 'uppercase' }}>
              Colour
            </AppText>
            <ColorPicker value={color} onChange={setColor} />
          </View>
          {error ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 10 }}>
              <WarningCircle size={15} color={theme.colors.dangerStrong} />
              <AppText size="sm" color={theme.colors.dangerStrong}>
                {error}
              </AppText>
            </View>
          ) : null}
        </Card>

        {!loaded ? (
          <AppText muted>Loading categories…</AppText>
        ) : loadFailed && categories.length === 0 ? (
          <Card style={{ alignItems: 'center', paddingVertical: 28, gap: 10 }}>
            <AppText size="md" weight="600" color={theme.colors.danger}>
              Your categories could not be loaded.
            </AppText>
            <Button title="Try again" variant="outline" onPress={() => void refresh()} />
          </Card>
        ) : categories.length === 0 ? (
          <AppText muted>You have no categories yet.</AppText>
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
      </ScrollViewContainer>
    </Page>
  )
}
