<script setup lang="ts">
// Cuerpo del panel de búsqueda (change `search-redesign`, design D1–D8): modos «Global» / «Esta página», etiquetas de
// categoría, resultados o buscar en la página. Se carga diferido con la primera apertura (`AppTopbar`) y ya no se desmonta:
// el modo y las etiquetas se conservan hasta cambiar de página. El campo y el abrir/cerrar viven en la barra.
import type { SearchCategoryId, SearchMode } from '~/utils/search-areas'
import type { SearchContext, SearchHit } from '~/utils/search-sources'

const props = defineProps<{ text: string, open: boolean, listboxId: string }>()
const emit = defineEmits<{ activeId: [id: string | null], close: [], announce: [text: string], listbox: [present: boolean] }>()

const m = messages.search
const route = useRoute()
const replaceQuery = useQueryReplace()
const pageSearch = usePageSearch()
const { reveal } = useSearchReveal()

// ---------------------------------------------------------------- modo y área
const mode = ref<SearchMode>(defaultSearchMode(route.path, route.query))
const pageArea = computed(() => searchAreaFor(route.path))
const area = computed(() => (mode.value === 'global' ? SEARCH_AREAS.drive : pageArea.value))
const isFind = computed(() => mode.value === 'page' && area.value.id === 'find')

// ---------------------------------------------------------------- etiquetas
const globalCategories = ref<SearchCategoryId[]>([])
const pageCategories = ref<SearchCategoryId[]>([])
// En las carpetas, las etiquetas de «Esta página» son el filtro de tipos de la página (`?type=`).
const drivePageTypes = computed(() => area.value.id === 'archivos' && mode.value === 'page')
const categories = computed<SearchCategoryId[]>({
  get: () => {
    if (mode.value === 'global') return globalCategories.value
    if (drivePageTypes.value) return parseDriveKinds(route.query.type)
    return pageCategories.value
  },
  set: (value) => {
    if (mode.value === 'global') globalCategories.value = value
    else if (drivePageTypes.value) void replaceQuery({ type: formatDriveKinds(value) })
    else pageCategories.value = value
  },
})
const effectiveCategories = computed(() => categoriesIn(area.value, categories.value))
const showTags = computed(() => showsCategoryTags(area.value))

// Otra página: modo por defecto y etiquetas de página en blanco.
watch(() => route.path, (path) => {
  mode.value = defaultSearchMode(path, route.query)
  pageCategories.value = []
})

// ---------------------------------------------------------------- resultados
const text = computed(() => props.text)
// Filtros de la página: los de la URL de Archivos (carpeta y orden) y los que la página publica (fechas, pestaña…).
const context = computed<SearchContext>(() => {
  if (mode.value !== 'page') return {}
  const fromRoute: SearchContext = area.value.id === 'archivos'
    ? {
        folderId: typeof route.params.folderId === 'string' ? route.params.folderId : undefined,
        sort: typeof route.query.sort === 'string' ? route.query.sort : undefined,
        dir: typeof route.query.dir === 'string' ? route.query.dir : undefined,
      }
    : {}
  return { ...fromRoute, ...readPageSearchContext(area.value.id) }
})
const results = useSearchResults({
  // Cerrado no busca: al abrir vuelve a buscar con lo que la página tenga entonces.
  area: computed(() => (props.open && !isFind.value ? area.value.id : null)),
  text,
  categories: effectiveCategories,
  context,
})
watch(() => props.open, (open) => {
  if (open) results.reset()
})

const resultsRef = useTemplateRef<{ optionId: (hit: SearchHit) => string }>('resultsRef')
const active = ref(-1)
const activeHit = computed(() => results.hits.value[active.value] ?? null)
watch(results.hits, () => {
  active.value = -1
})
watch([activeHit, () => props.open], async ([hit, open]) => {
  if (!hit || !open) return emit('activeId', null)
  await nextTick()
  const id = resultsRef.value?.optionId(hit) ?? null
  emit('activeId', id)
  if (id) document.getElementById(id)?.scrollIntoView({ block: 'nearest' })
})

// ---------------------------------------------------------------- buscar en la página
const find = useFindInPage(text, computed(() => props.open && isFind.value))
// Buscando en la página no hay lista de resultados: el campo deja de anunciarla.
watch(isFind, value => emit('listbox', !value), { immediate: true })

// ---------------------------------------------------------------- la página sigue al panel
// En «Esta página», el texto es el filtro de la página (`?buscar=`), con la misma pausa que los resultados. En Archivos
// quita `q` (la vista de resultados globales manda sobre el filtro de carpeta).
const syncsPage = computed(() => mode.value === 'page' && area.value.syncsPage)
function writePage() {
  if (!syncsPage.value) return
  void pageSearch.set(props.text, area.value.id === 'archivos' && route.query.q ? { q: undefined } : {})
}
const writePageLater = useDebounceFn(writePage, SEARCH_DEBOUNCE_MS)
watch(text, (value) => {
  if (!value.trim()) writePage()
  else void writePageLater()
})
// `immediate`: lo tecleado antes de que el panel terminara de cargar también llega a la página.
watch(syncsPage, writePage, { immediate: true })

// ---------------------------------------------------------------- anuncios
const announcement = computed(() => {
  if (!props.open || !props.text.trim()) return ''
  if (isFind.value) return find.total.value > 0 ? m.find.count(find.current.value + 1, find.total.value) : m.find.none
  if (results.status.value === 'done') return m.count(results.hits.value.length, results.hasMore.value)
  if (results.status.value === 'error') return m.error
  return ''
})
watch(announcement, value => emit('announce', value))

// ---------------------------------------------------------------- abrir y teclado
async function openHit(hit: SearchHit) {
  writePage()
  emit('close')
  if (hit.to) await navigateTo(hit.to)
  if (hit.reveal) await reveal(hit.key)
}

/** Enter en el campo: la opción activa, o lo que toca en cada modo. */
function submit(backwards = false) {
  if (isFind.value) return backwards ? find.previous() : find.next()
  if (activeHit.value) return void openHit(activeHit.value)
  const q = props.text.trim()
  if (mode.value === 'global') {
    if (!q) return
    emit('close')
    return void navigateTo({ path: '/archivos', query: { q } })
  }
  // «Esta página»: la página ya muestra lo mismo; se escribe sin esperar la pausa y el foco va al contenido.
  writePage()
  emit('close')
  document.getElementById('contenido')?.focus()
}

/** Teclas del campo con el panel abierto; `true` si se usó. */
function onKeydown(event: KeyboardEvent): boolean {
  const count = results.hits.value.length
  switch (event.key) {
    case 'ArrowDown':
      if (count === 0) return false
      active.value = (active.value + 1) % count
      return true
    case 'ArrowUp':
      if (count === 0) return false
      active.value = active.value <= 0 ? count - 1 : active.value - 1
      return true
    case 'Home':
    case 'End':
      if (active.value < 0 || count === 0) return false
      active.value = event.key === 'Home' ? 0 : count - 1
      return true
    case 'Enter':
      submit(event.shiftKey)
      return true
    default:
      return false
  }
}

defineExpose({ onKeydown, submit })
</script>

<template>
  <div class="flex flex-col">
    <div class="flex flex-col gap-2 border-b border-base-300 p-3">
      <fieldset class="flex flex-col gap-1">
        <legend class="sr-only">{{ m.modes }}</legend>
        <div class="join w-full">
          <input v-model="mode" class="join-item btn flex-1" type="radio" :name="`${listboxId}-mode`" value="global" :aria-label="m.global">
          <input v-model="mode" class="join-item btn flex-1" type="radio" :name="`${listboxId}-mode`" value="page" :aria-label="m.page">
        </div>
        <p class="text-sm text-base-content/70" data-search-scope>
          {{ mode === 'global' ? m.globalHint : m.pageHint(area.label) }}
        </p>
      </fieldset>
      <SearchCategoryTags v-if="showTags" v-model="categories" :categories="area.categories" />
    </div>

    <SearchFindBar
      v-if="isFind"
      :text="text"
      :total="find.total.value"
      :current="find.current.value"
      @previous="find.previous()"
      @next="find.next()"
    />
    <SearchResults
      v-else
      ref="resultsRef"
      :listbox-id="listboxId"
      :status="results.status.value"
      :groups="results.groups.value"
      :searched="results.searched.value"
      :text="text"
      :where="area.label"
      :active-key="activeHit?.key ?? null"
      :show-tags="showTags"
      :filtered="effectiveCategories.length > 0"
      :has-more="results.hasMore.value"
      :loading-more="results.loadingMore.value"
      :more-failed="results.moreFailed.value"
      @open="openHit"
      @more="results.loadMore()"
      @retry="results.retry()"
    />
    <NuxtLink
      v-if="mode === 'global' && results.status.value === 'done' && results.hits.value.length > 0"
      :to="{ path: '/archivos', query: { q: text.trim() } }"
      class="btn btn-ghost mx-3 mb-3 justify-start"
      @click="emit('close')"
    >
      <Icon name="lucide:arrow-right" class="size-4" aria-hidden="true" />
      {{ m.seeAll(text.trim()) }}
    </NuxtLink>
  </div>
</template>
