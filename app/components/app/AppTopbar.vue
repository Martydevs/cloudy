<script setup lang="ts">
// Barra del panel: «Abrir menú» y la búsqueda. Es un solo `<header>`: bajo `lg` flota abajo, redondeada y sobre el área
// segura (al alcance del pulgar); desde `lg` es la barra superior pegajosa de siempre. Nada se duplica ni depende de JS
// para elegir variante (el SSR no conoce el ancho).
// La búsqueda (change `search-redesign`) es un combobox: el campo abre un panel (arriba de la barra bajo `lg`, debajo
// desde `lg`) cuyo cuerpo (`SearchPanel`) se carga con la primera apertura. Aquí viven el campo, abrir/cerrar y el aviso
// para lectores de pantalla; los modos, etiquetas y resultados, en el panel.
import { breakpointsTailwind } from '@vueuse/core'

// `menuOpen`: si el menú móvil (la hoja `#app-mobile-menu` de AppShell) está abierto, para anunciarlo en el botón.
const props = withDefaults(defineProps<{ menuOpen?: boolean }>(), { menuOpen: false })
const emit = defineEmits<{ toggleMenu: [] }>()

const route = useRoute()
const router = useRouter()
const listboxId = 'search-panel-results'

/** El texto con que abre cada página: el filtro de la página (`?buscar=`) o, en los resultados del drive, `?q=`. */
function routeText(): string {
  const area = searchAreaFor(route.path)
  const value = area.id === 'archivos' && typeof route.query.q === 'string' && route.query.q.trim()
    ? route.query.q
    : area.syncsPage ? route.query[PAGE_SEARCH_PARAM] : undefined
  return typeof value === 'string' ? value.trim() : ''
}

const search = ref(routeText())
const searchInput = useTemplateRef<HTMLInputElement>('searchInput')
const form = useTemplateRef<HTMLFormElement>('form')
// Otra página: su propio texto. En la misma página solo se adopta un cambio que no vino del campo (p. ej. «Quitar filtro»
// o el buscador de Peticiones): lo escrito aquí llega a la URL después de la pausa y no debe volver atrás.
watch(() => route.path, () => {
  search.value = routeText()
})
watch(() => [route.query[PAGE_SEARCH_PARAM], route.query.q], () => {
  const next = routeText()
  if (next !== search.value.trim() && !(open.value && document.activeElement === searchInput.value)) search.value = next
})

const open = ref(false)
// El cuerpo del panel se monta con la primera apertura y ya no se desmonta (conserva modo y etiquetas).
const opened = ref(false)
const activeId = ref<string | null>(null)
const hasListbox = ref(true)
const announcement = ref('')
const panel = useTemplateRef<{ onKeydown: (event: KeyboardEvent) => boolean, submit: () => void }>('panel')

function openPanel() {
  open.value = true
  opened.value = true
}
function closePanel() {
  open.value = false
  activeId.value = null
}

// `/` enfoca la búsqueda (y abre el panel), salvo mientras se escribe en otro campo.
onKeyStroke('/', (event) => {
  const target = event.target as HTMLElement | null
  if (target?.closest('input, textarea, select, [contenteditable="true"]')) return
  event.preventDefault()
  searchInput.value?.focus()
  openPanel()
})

function onKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape') {
    if (!open.value) return
    event.preventDefault()
    closePanel()
    return
  }
  if (event.key === 'Enter' && !open.value) openPanel()
  if (open.value && panel.value?.onKeydown(event)) event.preventDefault()
}

// Escape desde cualquier control del panel lo cierra y devuelve el foco al campo.
function onRegionKeydown(event: KeyboardEvent) {
  if (event.key !== 'Escape' || event.target === searchInput.value || !open.value) return
  event.preventDefault()
  closePanel()
  searchInput.value?.focus()
}

// Enviar sin el panel cargado (Enter muy rápido): como siempre, a los resultados del drive.
function submitSearch() {
  if (panel.value) return panel.value.submit()
  const q = search.value.trim()
  if (q) navigateTo({ path: '/archivos', query: { q } })
}

// Se cierra al tocar fuera, al salir el foco de la búsqueda y al navegar.
onClickOutside(form, closePanel)
function onFocusout(event: FocusEvent) {
  const next = event.relatedTarget as Node | null
  if (next && !form.value?.contains(next)) closePanel()
}
// Solo al cambiar de página: el panel mismo cambia la URL de la página actual (`?buscar=`, `?type=`) y debe seguir abierto.
onScopeDispose(router.afterEach((to, from) => {
  if (to.path !== from.path) closePanel()
}))

// El cuerpo va en su propio chunk: se pide con la página lista para que la primera apertura no espere.
onNuxtReady(() => {
  import('~/components/search/SearchPanel.vue')
})

const header = useTemplateRef<HTMLElement>('header')
const { height } = useElementSize(header, undefined, { box: 'border-box' })
const isDesktop = useBreakpoints(breakpointsTailwind).greaterOrEqual('lg')

// Teclado virtual: en iOS y en Chrome de Android se superpone al viewport y taparía una barra fija abajo. Mientras se
// usa la búsqueda (el campo o el panel), la barra sube lo que el teclado quita al viewport visual. Solo con el foco en la
// búsqueda: el zoom con los dedos también encoge el viewport visual y no debe mover la barra.
const { focused: searchFocused } = useFocusWithin(form)
const keyboardInset = ref(0)
function syncKeyboard() {
  const viewport = window.visualViewport
  keyboardInset.value = viewport && searchFocused.value && !isDesktop.value
    ? Math.max(0, Math.round(window.innerHeight - viewport.height - viewport.offsetTop))
    : 0
}
useEventListener(() => (import.meta.client ? window.visualViewport : null), ['resize', 'scroll'], syncKeyboard, { passive: true })
watch([searchFocused, isDesktop], syncKeyboard)

// Alto máximo del panel bajo `lg`: lo que queda entre el borde superior del viewport visual y la barra (con el teclado
// abierto, el viewport visual ya es más bajo). Desde `lg` manda la clase (`min(70dvh, 36rem)`).
const panelMaxHeight = ref<string | undefined>(undefined)
function syncPanelHeight() {
  const el = header.value
  if (!open.value || isDesktop.value || !el) {
    panelMaxHeight.value = undefined
    return
  }
  const top = window.visualViewport?.offsetTop ?? 0
  panelMaxHeight.value = `${Math.max(160, Math.floor(el.getBoundingClientRect().top - top - 12))}px`
}
useEventListener(() => (import.meta.client ? window.visualViewport : null), 'resize', syncPanelHeight, { passive: true })
watch([open, isDesktop, keyboardInset, height], () => nextTick(syncPanelHeight))

// `--mobile-bar-h`: lo que la barra ocupa desde el borde inferior (alto + separación en reposo, sin el teclado).
// `--mobile-nav-h`: eso más `--mobile-dock-h`, lo que ocupa una barra de página anclada justo encima (la barra global del
// Soundboard; 0 si no hay), para que bandejas, barras de selección y el relleno del contenido se apilen encima de las dos.
// Solo bajo `lg`: en escritorio se quitan y mandan los `0px` de `globals.css`, que también dan el valor de reserva.
watchEffect(() => {
  if (!import.meta.client) return
  const root = document.documentElement
  const el = header.value
  // `height` (ResizeObserver) solo avisa del cambio; se lee `offsetHeight`, el alto con borde ya redondeado.
  const size = height.value >= 0 && el ? el.offsetHeight : 0
  if (isDesktop.value || !el || size <= 0) {
    root.style.removeProperty('--mobile-nav-h')
    root.style.removeProperty('--mobile-bar-h')
    return
  }
  const bottom = Math.max(0, (Number.parseFloat(getComputedStyle(el).bottom) || 0) - keyboardInset.value)
  const bar = `${Math.ceil(size + bottom)}px`
  root.style.setProperty('--mobile-bar-h', bar)
  root.style.setProperty('--mobile-nav-h', `calc(${bar} + var(--mobile-dock-h, 0px))`)
})
onScopeDispose(() => {
  if (!import.meta.client) return
  document.documentElement.style.removeProperty('--mobile-nav-h')
  document.documentElement.style.removeProperty('--mobile-bar-h')
})
</script>

<template>
  <!-- Desde `lg`, alto fijo: los avisos (AppToast, `lg:top-20`) se colocan justo debajo. Con el panel abierto la barra
       sube de capa: el panel queda sobre las bandejas y las barras de selección. -->
  <header
    ref="header"
    class="fixed inset-x-3 bottom-[calc(max(0.75rem,env(safe-area-inset-bottom))+var(--keyboard-inset,0px))] flex items-center gap-2 rounded-box border border-base-300 bg-base-100/95 p-2 shadow-lg backdrop-blur lg:sticky lg:inset-x-auto lg:bottom-auto lg:top-0 lg:h-16 lg:rounded-none lg:border-x-0 lg:border-t-0 lg:px-4 lg:py-0 lg:shadow-none"
    :class="open ? 'z-50' : 'z-30'"
    :style="keyboardInset ? { '--keyboard-inset': `${keyboardInset}px` } : undefined"
  >
    <button
      type="button"
      class="btn btn-ghost btn-square lg:hidden"
      aria-label="Abrir menú"
      aria-haspopup="dialog"
      aria-controls="app-mobile-menu"
      :aria-expanded="props.menuOpen"
      @click="emit('toggleMenu')"
    >
      <Icon name="lucide:menu" class="size-5" aria-hidden="true" />
    </button>

    <form
      ref="form"
      role="search"
      class="flex min-w-0 flex-1 justify-center lg:relative"
      @submit.prevent="submitSearch"
      @focusout="onFocusout"
      @keydown="onRegionKeydown"
    >
      <!-- `min-h-11`: objetivo táctil ≥ 44 px en teléfono (T162, el campo medía 43 px). -->
      <label class="input min-h-11 w-full max-w-xl">
        <Icon name="lucide:search" class="size-4 opacity-60" aria-hidden="true" />
        <input
          ref="searchInput"
          v-model="search"
          type="search"
          class="grow"
          :placeholder="messages.search.placeholder"
          :aria-label="messages.search.field"
          role="combobox"
          autocomplete="off"
          aria-autocomplete="list"
          aria-haspopup="listbox"
          :aria-expanded="open && hasListbox"
          :aria-controls="opened && hasListbox ? listboxId : undefined"
          :aria-activedescendant="open && activeId ? activeId : undefined"
          enterkeyhint="search"
          @focus="openPanel"
          @click="openPanel"
          @input="openPanel"
          @keydown="onKeydown"
        >
        <kbd class="kbd kbd-sm hidden lg:inline-flex" aria-hidden="true">/</kbd>
      </label>
      <!-- Bajo `lg` el panel se abre arriba de la barra y de todo su ancho (se posiciona respecto del `<header>` fijo);
           desde `lg`, debajo del encabezado y del ancho del campo (respecto del formulario). -->
      <div
        v-if="opened"
        v-show="open"
        id="search-panel"
        class="absolute inset-x-0 bottom-full mb-3 overflow-y-auto overscroll-contain rounded-box border border-base-300 bg-base-100 shadow-xl lg:top-full lg:bottom-auto lg:mx-auto lg:mt-3 lg:mb-0 lg:max-h-[min(70dvh,36rem)] lg:max-w-xl"
        :style="panelMaxHeight ? { maxHeight: panelMaxHeight } : undefined"
      >
        <LazySearchPanel
          ref="panel"
          :text="search"
          :open="open"
          :listbox-id="listboxId"
          @active-id="activeId = $event"
          @listbox="hasListbox = $event"
          @announce="announcement = $event"
          @close="closePanel"
        />
      </div>
      <p class="sr-only" role="status">{{ announcement }}</p>
    </form>
  </header>
</template>
