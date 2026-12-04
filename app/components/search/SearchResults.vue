<script setup lang="ts">
// Resultados del panel de búsqueda (change `search-redesign`, design D1/D8): la lista (`role="listbox"`) que controla el
// campo de la barra, agrupada por fuente, y sus estados: indicación, cargando, vacío, error y contenido. El foco nunca
// entra aquí: la opción activa se anuncia con `aria-activedescendant` desde el campo.
import type { SearchGroup, SearchStatus } from '~/composables/useSearchResults'
import type { SearchHit } from '~/utils/search-sources'

const props = defineProps<{
  listboxId: string
  status: SearchStatus
  groups: SearchGroup[]
  /** Texto de los resultados que se ven. */
  searched: string
  /** Lo que está escrito en el campo (la indicación se ve sin texto). */
  text: string
  /** Dónde se busca, para la indicación. */
  where: string
  activeKey: string | null
  showTags: boolean
  filtered: boolean
  hasMore: boolean
  loadingMore: boolean
  moreFailed: boolean
}>()
const emit = defineEmits<{ open: [hit: SearchHit], more: [], retry: [] }>()

const m = messages.search
const optionId = (hit: SearchHit) => `${props.listboxId}-${hit.key.replace(/[^\w-]/g, '-')}`
const empty = computed(() => props.status === 'done' && props.groups.every(group => group.hits.length === 0))
// Con varios grupos, cada uno lleva su encabezado.
const grouped = computed(() => props.groups.filter(group => group.hits.length > 0).length > 1)

defineExpose({ optionId })
</script>

<template>
  <div class="flex flex-col">
    <p v-if="!text.trim()" class="flex flex-col gap-1 px-3 py-5 text-base-content/70" data-search-prompt>
      <span class="flex items-center gap-2 font-medium text-base-content">
        <Icon name="lucide:search" class="size-5 shrink-0" aria-hidden="true" />
        {{ m.prompt(where) }}
      </span>
      <span v-if="showTags" class="text-sm">{{ m.promptHelp }}</span>
    </p>
    <div v-else-if="status === 'loading' || status === 'idle'" class="p-3">
      <SkeletonList :rows="3" />
    </div>
    <div v-else-if="status === 'error'" class="p-3">
      <ErrorState :message="m.error" @retry="emit('retry')" />
    </div>
    <div v-else-if="empty" class="flex flex-col items-center gap-1 px-3 py-6 text-center" data-search-empty>
      <Icon name="lucide:search-x" class="size-8 text-base-content/50" aria-hidden="true" />
      <p class="font-semibold">{{ m.empty(searched) }}</p>
      <p class="text-sm text-base-content/70">{{ filtered ? m.emptyWithCategories : m.emptyHelp }}</p>
    </div>

    <!-- La lista existe siempre (el campo la controla con `aria-controls`); vacía mientras no hay resultados. -->
    <div
      :id="listboxId"
      role="listbox"
      :aria-label="m.results"
      class="flex flex-col"
      :class="{ 'px-2 pb-2': status === 'done' && !empty }"
    >
      <template v-if="status === 'done'">
        <div
          v-for="group in groups.filter(g => g.hits.length > 0)"
          :key="group.source.id"
          role="group"
          :aria-label="group.source.label"
          class="flex flex-col"
        >
          <div v-if="grouped" aria-hidden="true" class="px-2 pt-3 pb-1 text-xs font-semibold tracking-wide text-base-content/70 uppercase">
            {{ group.source.label }}
          </div>
          <div
            v-for="hit in group.hits"
            :id="optionId(hit)"
            :key="hit.key"
            role="option"
            :aria-selected="activeKey === hit.key"
            :data-hit="hit.key"
            class="flex min-h-11 cursor-pointer items-center gap-3 rounded-field px-2 py-1.5"
            :class="activeKey === hit.key ? 'bg-primary/10 ring-1 ring-primary' : 'hover:bg-base-200'"
            @mousedown.prevent
            @click="emit('open', hit)"
          >
            <span class="grid size-9 shrink-0 place-items-center rounded-field bg-base-200" aria-hidden="true">
              <Icon :name="SEARCH_CATEGORIES[hit.category].icon" class="size-5" />
            </span>
            <span class="flex min-w-0 flex-1 flex-col">
              <span class="truncate">
                <template v-for="(part, index) in [splitMatch(hit.title, searched)]" :key="index">{{ part.before }}<mark class="bg-transparent font-semibold text-inherit underline decoration-primary decoration-2 underline-offset-2">{{ part.match }}</mark>{{ part.after }}</template>
              </span>
              <span v-if="hit.detail" class="truncate text-sm text-base-content/70">{{ hit.detail }}</span>
            </span>
            <span v-if="showTags" class="badge badge-ghost shrink-0 gap-1.5">
              <span class="size-2 rounded-full" :class="TONE_DOT[SEARCH_CATEGORIES[hit.category].tone]" aria-hidden="true" />
              {{ SEARCH_CATEGORIES[hit.category].label }}
            </span>
          </div>
        </div>
      </template>
    </div>

    <div v-if="status === 'done' && !empty && (hasMore || moreFailed)" class="flex flex-col gap-2 px-3 pb-3">
      <p v-if="moreFailed" role="alert" class="text-sm text-error">{{ m.moreError }}</p>
      <button type="button" class="btn w-full" :disabled="loadingMore" @click="emit('more')">
        <span v-if="loadingMore" class="loading loading-spinner" aria-hidden="true" />
        {{ m.more }}
      </button>
    </div>
  </div>
</template>
