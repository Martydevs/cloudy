<script setup lang="ts">
// Fila «Packs» del panel de sonidos: los packs del equipo con su cantidad de sonidos, desplazable en horizontal dentro de su
// contenedor. Abrir un pack es un enlace a `/soundboard?pack=<id>` (el filtro vive en la URL); el abierto se marca con
// `aria-current`. Tiene sus cuatro estados; el vacío explica cómo crear uno.
import type { SoundPack } from '#shared/types/api'
import { soundMatches } from '#shared/validation/soundboard'

const props = defineProps<{
  packs: readonly SoundPack[] | null
  pending: boolean
  error: unknown
  activeId: string | null
  /** Filtro de texto de la página (`?buscar=`): solo los packs cuyo nombre lo contiene. */
  filterText?: string
}>()
const emit = defineEmits<{ retry: [] }>()
const m = messages.soundboard.packs
const headingId = useId()
const route = useRoute()

const shown = computed(() => (props.packs ?? []).filter(pack => pack.id === props.activeId || soundMatches(props.filterText, pack.name)))
/** Abrir un pack conserva el texto de búsqueda; el chip vuelve a «Todos» en la página. */
const linkTo = (pack: SoundPack) => ({ path: '/soundboard', query: { ...route.query, pack: pack.id } })
</script>

<template>
  <section class="flex min-w-0 flex-col gap-2" :aria-labelledby="headingId">
    <h2 :id="headingId" class="text-sm font-semibold uppercase tracking-wide text-base-content/70">{{ m.title }}</h2>
    <div v-if="!packs && pending" class="flex gap-2 overflow-hidden" aria-busy="true">
      <span class="sr-only">Cargando…</span>
      <div v-for="n in 3" :key="n" class="skeleton h-11 w-40 shrink-0 rounded-box" />
    </div>
    <ErrorState v-else-if="error && !packs" :message="messages.soundboard.loadPacks" @retry="emit('retry')" />
    <p v-else-if="!packs?.length" class="text-sm text-base-content/70">{{ m.empty }}</p>
    <ul v-else class="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1" :aria-label="m.list">
      <li v-for="pack in shown" :key="pack.id" class="shrink-0">
        <NuxtLink
          :to="linkTo(pack)"
          class="btn h-auto min-h-11 max-w-64 justify-start py-1"
          :class="pack.id === activeId ? 'btn-primary' : 'btn-soft'"
          :aria-current="pack.id === activeId ? 'true' : undefined"
          :aria-label="`${m.open(pack.name)}, ${messages.soundboard.count(pack.itemCount)}`"
          :data-search-hit="`pack:${pack.id}`"
        >
          <Icon name="lucide:package" class="size-4 shrink-0" aria-hidden="true" />
          <span class="truncate">{{ pack.name }}</span>
          <span class="badge badge-sm shrink-0" :class="pack.id === activeId ? 'badge-neutral' : 'badge-ghost'">{{ pack.itemCount }}</span>
        </NuxtLink>
      </li>
    </ul>
  </section>
</template>
