<script setup lang="ts">
// Panel de sonidos (`/soundboard`): efectos que suenan al instante para dinámicas y actividades. La lista completa llega con
// el SSR y se filtra en el navegador por chip (todos, favoritos o categoría), por el texto de la barra de búsqueda
// (`?buscar=`) y por el pack abierto (`?pack=`). El reproductor (howler, cargado aparte) precarga primero los favoritos, luego
// el pack abierto y luego lo que se ve. Es de toda la app: al salir de la página lo que suena sigue (la bandeja lo muestra) y
// solo se suelta la precarga en reposo. Subir, agregar a un pack y renombrarlo son diálogos diferidos.
import type { Sound, SoundPack } from '#shared/types/api'
import type { ActionMenuItem } from '~/components/ui/ActionMenu.vue'
import type { SoundChip } from '~/composables/useSounds'

definePageMeta({ layout: 'dashboard', access: 'private', roles: ['editor', 'admin'] })
useHead({ title: 'Soundboard · Cloudy' })

const m = messages.soundboard
const route = useRoute()
const library = useSounds()
const packs = useSoundPacks()
const player = useSoundPlayer()
const pageSearch = usePageSearch()
const replaceQuery = useQueryReplace()

// ---- filtros
const chip = ref<SoundChip>('all')
const packId = computed(() => (typeof route.query.pack === 'string' && route.query.pack ? route.query.pack : null))
const activePack = computed(() => (packId.value ? packs.packs.value.find(pack => pack.id === packId.value) ?? null : null))
/** Con `?pack=` mientras la fila de packs todavía no llegó, la rejilla espera. */
const packLoading = computed(() => !!packId.value && !packs.data.value && packs.pending.value)
const packGone = computed(() => !!packId.value && !!packs.data.value && !activePack.value)

// Un chip de una categoría que ya no existe (se borró su último sonido) vuelve a «Todos».
watch(library.categories, (categories) => {
  if (chip.value.startsWith('cat:') && !categories.includes(chip.value.slice(4))) chip.value = 'all'
})

const visible = computed(() => filterSounds(library.sounds.value, {
  chip: chip.value,
  text: pageSearch.text.value,
  packSoundIds: packId.value ? activePack.value?.soundIds ?? [] : null,
}))
const filtered = computed(() => chip.value !== 'all' || !!pageSearch.text.value || !!packId.value)

function clearFilters() {
  chip.value = 'all'
  replaceQuery({ buscar: undefined, pack: undefined })
}

// ---- selección: solo lo que se ve
const selected = ref<string[]>([])
watch(visible, (list) => {
  const shown = new Set(list.map(sound => sound.id))
  if (selected.value.some(id => !shown.has(id))) selected.value = selected.value.filter(id => shown.has(id))
})
const selectedSounds = computed(() => library.sounds.value.filter(sound => selected.value.includes(sound.id)))
const busy = ref(false)

function toggleSelect(id: string) {
  selected.value = selected.value.includes(id) ? selected.value.filter(item => item !== id) : [...selected.value, id]
}

async function removeSelected() {
  busy.value = true
  const trashed = await library.trash(selectedSounds.value)
  busy.value = false
  selected.value = selected.value.filter(id => !trashed.includes(id))
}

async function unpackSelected() {
  if (!activePack.value) return
  busy.value = true
  if (await packs.removeSounds(activePack.value, selectedSounds.value)) selected.value = []
  busy.value = false
}

// ---- reproducción
/** Favoritos, luego el pack abierto y luego lo que se ve: lo que más se usa en vivo empieza sin esperar. */
const preloadOrder = computed<Sound[]>(() => {
  const all = library.sounds.value
  const inPack = new Set(activePack.value?.soundIds ?? [])
  return [...all.filter(sound => sound.isFavorite), ...all.filter(sound => inPack.has(sound.id)), ...visible.value]
})
const ready = ref(false)
onNuxtReady(() => {
  ready.value = true
})
watch([ready, preloadOrder], ([isReady, order]) => {
  if (isReady) player.preload(order)
})
// Un sonido que ya no está (borrado, o su audio en la papelera) se detiene y se libera.
watch(() => library.sounds.value.map(sound => sound.id), ids => player.forget(ids))
// Un audio que no carga puede ser uno que alguien mandó a la papelera: se vuelve a pedir la lista (una vez por ráfaga).
// La llamada final de la ráfaga sale hasta 5 s después y su temporizador no se cancela al desmontar: si la persona ya
// salió de la página (otra ruta o cerrar sesión), no se pide nada; esa lista ya no la ve nadie.
let left = false
const refreshAfterLoadError = useThrottleFn(() => {
  if (!left) return library.refresh()
}, 5000)
onMounted(() => {
  player.onLoadError(refreshAfterLoadError)
  // Mientras el panel está en pantalla sus tarjetas muestran los efectos: la bandeja no los repite.
  player.setBoardShown(true)
})
onBeforeUnmount(() => {
  left = true
  player.onLoadError(null)
  player.setBoardShown(false)
  player.releaseIdle()
})

// ---- diálogos
const uploadOpen = ref(false)
const packDialog = ref<{ soundIds: string[] } | { pack: SoundPack } | null>(null)

function onPackDone() {
  selected.value = []
}

const packMenu = computed<ActionMenuItem[]>(() => [
  { key: 'rename', label: m.packs.rename, icon: 'lucide:pencil' },
  { key: 'remove', label: m.packs.remove, icon: 'lucide:trash-2', danger: true },
])

async function onPackAction(key: string) {
  const pack = activePack.value
  if (!pack) return
  if (key === 'rename') packDialog.value = { pack }
  else if (await packs.remove(pack)) await replaceQuery({ pack: undefined })
}
</script>

<template>
  <div class="flex flex-col gap-5" :class="{ 'pb-56 sm:pb-24': selected.length > 0 }">
    <!-- La barra global (reproducción, volumen y «Subir sonido») va en la esquina del encabezado desde `lg`; en teléfono y
         tableta, a todo el ancho bajo el título. -->
    <header class="flex flex-col gap-4 lg:flex-row lg:items-center">
      <div class="min-w-0 flex-1">
        <h1 class="text-2xl font-semibold">{{ m.title }}</h1>
        <p class="text-base-content/70">{{ m.description }}</p>
      </div>
      <SoundGlobalBar
        v-model:volume="player.volume.value"
        :any-playing="player.anyPlaying.value"
        :any-active="player.anyActive.value"
        :can-resume="player.canResume.value"
        @resume="player.resumeAll()"
        @pause="player.pauseAll()"
        @stop="player.stopAll()"
        @upload="uploadOpen = true"
      />
    </header>

    <SoundCategoryChips v-if="library.sounds.value.length > 0" v-model="chip" :categories="library.categories.value" />

    <SoundPackRow
      :packs="packs.data.value?.items ?? null"
      :pending="packs.pending.value"
      :error="packs.error.value"
      :active-id="packId"
      :filter-text="pageSearch.text.value"
      @retry="packs.refresh()"
    />

    <div v-if="activePack" class="flex flex-wrap items-center gap-2 rounded-box border border-primary/40 bg-primary/5 p-3">
      <Icon name="lucide:package-open" class="size-5 shrink-0 text-primary" aria-hidden="true" />
      <div class="flex min-w-0 flex-1 flex-col">
        <span class="break-words font-semibold">{{ m.packs.viewing(activePack.name) }}</span>
        <span class="text-sm text-base-content/70">
          {{ m.count(activePack.itemCount) }} · {{ activePack.author.active ? activePack.author.name : messages.youtube.inactiveUser }}
        </span>
      </div>
      <NuxtLink :to="{ path: '/soundboard', query: { ...route.query, pack: undefined } }" class="btn">
        <Icon name="lucide:arrow-left" class="size-4" aria-hidden="true" />
        {{ m.packs.back }}
      </NuxtLink>
      <ActionMenu v-if="packs.canManage(activePack)" :label="m.packs.actions(activePack.name)" :items="packMenu" @select="onPackAction" />
    </div>

    <p class="sr-only" role="status" aria-live="polite">{{ player.state.value.announcement }}</p>

    <SkeletonList v-if="(!library.data.value && library.pending.value) || packLoading" :rows="8" variant="grid" />
    <ErrorState v-else-if="library.error.value && !library.data.value" :message="m.load" @retry="library.refresh()" />
    <EmptyState v-else-if="library.sounds.value.length === 0" icon="lucide:audio-lines" :title="m.empty" :description="m.emptyHelp">
      <button type="button" class="btn btn-primary" @click="uploadOpen = true">
        <Icon name="lucide:upload" class="size-5" aria-hidden="true" />
        {{ m.upload }}
      </button>
    </EmptyState>
    <EmptyState v-else-if="packGone" icon="lucide:package-x" :title="m.packs.gone">
      <NuxtLink :to="{ path: '/soundboard', query: { ...route.query, pack: undefined } }" class="btn">{{ m.packs.back }}</NuxtLink>
    </EmptyState>
    <EmptyState
      v-else-if="visible.length === 0 && activePack && activePack.itemCount === 0 && chip === 'all' && !pageSearch.text.value"
      icon="lucide:package-open"
      :title="m.packEmpty"
      :description="m.packEmptyHelp"
    />
    <EmptyState
      v-else-if="visible.length === 0 && chip === 'favorites' && !pageSearch.text.value && !packId"
      icon="lucide:star"
      :title="m.favoritesEmpty"
      :description="m.favoritesEmptyHelp"
    />
    <EmptyState v-else-if="visible.length === 0" icon="lucide:search-x" :title="m.filteredEmpty" :description="m.filteredEmptyHelp">
      <button v-if="filtered" type="button" class="btn" @click="clearFilters">{{ m.clearFilters }}</button>
    </EmptyState>
    <SoundGrid
      v-else
      :sounds="visible"
      :grouped="chip === 'all'"
      :selected="selected"
      :status-of="player.statusOf"
      :position-of="player.positionOf"
      @toggle="sound => player.toggle(sound)"
      @favorite="sound => library.toggleFavorite(sound)"
      @select="toggleSelect"
    />

    <SoundSelectionBar
      v-if="selected.length > 0"
      :count="selected.length"
      :in-pack="!!activePack"
      :busy="busy"
      @pack="packDialog = { soundIds: [...selected] }"
      @unpack="unpackSelected"
      @remove="removeSelected"
      @clear="selected = []"
    />

    <LazySoundUploadDialog v-if="uploadOpen" :categories="library.categories.value" @close="uploadOpen = false" @uploaded="sounds => library.added(sounds)" />
    <LazySoundPackDialog
      v-if="packDialog"
      :sound-ids="'soundIds' in packDialog ? packDialog.soundIds : []"
      :pack="'pack' in packDialog ? packDialog.pack : null"
      @close="packDialog = null"
      @done="onPackDone"
    />
  </div>
</template>
