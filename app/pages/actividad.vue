<script setup lang="ts">
import type { ActivityEntry, Paginated, UsersPage } from '#shared/types/api'

definePageMeta({ layout: 'dashboard', access: 'private', roles: ['admin'] })
useHead({ title: 'Actividad · Cloudy' })

const api = useApi()
const action = ref('')
const actor = ref('')
// `q`: filtro de texto de la página (`?buscar=`), que escribe el panel de búsqueda de la barra (change `search-redesign`).
const pageSearch = usePageSearch()
const filters = computed(() => ({
  ...(action.value ? { action: action.value } : {}),
  ...(actor.value ? { actor: actor.value } : {}),
  ...(pageSearch.text.value ? { q: pageSearch.text.value } : {}),
}))
const hasFilters = computed(() => !!(action.value || actor.value))
// El panel busca con la misma acción y la misma persona que la página.
usePageSearchContext('actividad', () => ({ action: action.value || undefined, actor: actor.value || undefined }))

function clearFilters() {
  action.value = ''
  actor.value = ''
}

// La primera página llega con el SSR (LCP sin esperar a la hidratación); al cambiar un filtro se vuelve a pedir.
const { data: firstPage, error, pending, refresh } = await useApiFetch<Paginated<ActivityEntry>>('/api/activity', {
  lazy: true,
  query: filters,
})

// Páginas siguientes del scroll infinito; se descartan cuando cambia la primera página.
const more = ref<ActivityEntry[]>([])
const nextCursor = ref<string | null>(null)
const loadingMore = ref(false)
const moreFailed = ref(false)
watch(firstPage, (page) => {
  more.value = []
  nextCursor.value = page?.nextCursor ?? null
  moreFailed.value = false
}, { immediate: true })

const items = computed(() => [...(firstPage.value?.items ?? []), ...more.value])

async function loadMore() {
  if (loadingMore.value || !nextCursor.value) return
  loadingMore.value = true
  moreFailed.value = false
  try {
    const page = await api<Paginated<ActivityEntry>>('/api/activity', { query: { ...filters.value, cursor: nextCursor.value } })
    more.value = [...more.value, ...page.items]
    nextCursor.value = page.nextCursor
  }
  catch {
    moreFailed.value = true
  }
  finally {
    loadingMore.value = false
  }
}

// Scroll infinito: cuando el centinela del final entra en pantalla se pide la página siguiente.
const sentinel = useTemplateRef<HTMLElement>('sentinel')
const sentinelVisible = useElementVisibility(sentinel)
watch(sentinelVisible, (visible) => {
  if (visible) loadMore()
})

// Filtro por persona: la lista de cuentas (sin las eliminadas) es corta. Si no llega, el filtro se
// desactiva con una explicación; la actividad se sigue mostrando.
const { data: users, error: usersError } = await useApiFetch<UsersPage>('/api/users', { lazy: true, query: { pageSize: 50 } })
const usersHintId = useId()
</script>

<template>
  <div class="flex flex-col gap-4">
    <header class="flex flex-col gap-1">
      <h1 class="text-2xl font-semibold">Actividad</h1>
      <p class="text-base-content/70">Quién hizo qué en el disco del equipo.</p>
    </header>

    <div class="flex flex-col gap-2 sm:flex-row">
      <!-- Mismo ancho para ambas etiquetas: los dos selectores quedan alineados en teléfono. -->
      <label class="flex min-w-0 flex-1 items-center gap-2">
        <span class="w-16 shrink-0 text-sm">Acción</span>
        <select v-model="action" class="select min-w-0 flex-1">
          <option value="">Todas</option>
          <option v-for="key in ACTIVITY_ACTIONS" :key="key" :value="key">{{ activityLabel(key) }}</option>
        </select>
      </label>
      <label class="flex min-w-0 flex-1 items-center gap-2">
        <span class="w-16 shrink-0 text-sm">Persona</span>
        <select
          v-model="actor"
          class="select min-w-0 flex-1"
          :disabled="!!usersError"
          :aria-describedby="usersError ? usersHintId : undefined"
        >
          <option value="">Todas</option>
          <option v-for="user in users?.items ?? []" :key="user.userId" :value="user.userId">{{ user.name }}</option>
        </select>
      </label>
    </div>
    <p v-if="usersError" :id="usersHintId" class="text-sm text-base-content/70">{{ messages.load.people }}</p>

    <SkeletonList v-if="!firstPage && pending" :rows="8" />
    <ErrorState v-else-if="error" :message="messages.load.activity" @retry="refresh()" />
    <SearchEmptyState v-else-if="items.length === 0 && pageSearch.text.value && !hasFilters" :text="pageSearch.text.value" />
    <EmptyState
      v-else-if="items.length === 0 && hasFilters"
      icon="lucide:filter-x"
      title="No hay actividad con estos filtros"
      description="Prueba con otra acción u otra persona, o quita los filtros para ver todo."
    >
      <button type="button" class="btn" @click="clearFilters">Quitar filtros</button>
    </EmptyState>
    <EmptyState
      v-else-if="items.length === 0"
      icon="lucide:activity"
      title="Sin actividad todavía"
      description="Aquí verás las subidas, cambios y aprobaciones del equipo."
    />
    <template v-else>
      <ul class="list rounded-box border border-base-300 bg-base-100" aria-label="Actividad">
        <li v-for="entry in items" :key="entry.id" class="list-row items-center" :data-search-hit="`activity:${entry.id}`">
          <Icon :name="activityIcon(entry.action)" class="size-6 text-primary" aria-hidden="true" />
          <div class="list-col-grow flex min-w-0 flex-col">
            <span class="break-words">
              <span class="font-medium">{{ entry.actorLabel }}</span>
              {{ activityLabel(entry.action) }}
              <span class="font-medium">{{ entry.targetLabel }}</span>
              <span v-if="activityDetail(entry.action, entry.meta)" class="text-base-content/70"> · {{ activityDetail(entry.action, entry.meta) }}</span>
            </span>
            <!-- Un registro de auditoría necesita la hora exacta, visible. -->
            <LocalTime :iso="entry.createdAt" class="text-xs text-base-content/70" />
          </div>
        </li>
      </ul>
      <div ref="sentinel" class="flex min-h-11 justify-center py-2">
        <span v-if="loadingMore" class="loading loading-spinner" aria-label="Cargando más actividad" />
        <!-- El fallo va antes que «Cargar más»: tras fallar, el cursor sigue ahí y si no el aviso nunca se vería. -->
        <p v-else-if="moreFailed" role="alert" class="text-error">{{ messages.load.moreActivity }} <button type="button" class="link" @click="loadMore()">Reintentar</button></p>
        <button v-else-if="nextCursor" type="button" class="btn" @click="loadMore()">Cargar más</button>
      </div>
    </template>
  </div>
</template>
