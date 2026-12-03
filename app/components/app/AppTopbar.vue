<script setup lang="ts">
// Barra del panel: «Abrir menú» y la búsqueda. Es un solo `<header>`: bajo `lg` flota abajo, redondeada y sobre el área
// segura (al alcance del pulgar); desde `lg` es la barra superior pegajosa de siempre. Nada se duplica ni depende de JS
// para elegir variante (el SSR no conoce el ancho).
import { breakpointsTailwind } from '@vueuse/core'

// `menuOpen`: si el menú móvil (la hoja `#app-mobile-menu` de AppShell) está abierto, para anunciarlo en el botón.
const props = withDefaults(defineProps<{ menuOpen?: boolean }>(), { menuOpen: false })
const emit = defineEmits<{ toggleMenu: [] }>()

const route = useRoute()

const search = ref(typeof route.query.q === 'string' ? route.query.q : '')
const searchInput = useTemplateRef<HTMLInputElement>('searchInput')
watch(() => route.query.q, (q) => {
  search.value = typeof q === 'string' ? q : ''
})

// `/` enfoca la búsqueda, salvo mientras se escribe en otro campo.
onKeyStroke('/', (event) => {
  const target = event.target as HTMLElement | null
  if (target?.closest('input, textarea, select, [contenteditable="true"]')) return
  event.preventDefault()
  searchInput.value?.focus()
})

function submitSearch() {
  const q = search.value.trim()
  navigateTo({ path: '/archivos', query: q ? { q } : {} })
}

const header = useTemplateRef<HTMLElement>('header')
const { height } = useElementSize(header, undefined, { box: 'border-box' })
const isDesktop = useBreakpoints(breakpointsTailwind).greaterOrEqual('lg')

// Teclado virtual: en iOS y en Chrome de Android se superpone al viewport y taparía una barra fija abajo. Mientras se
// escribe en la búsqueda, la barra sube lo que el teclado quita al viewport visual. Solo con el campo enfocado: el zoom
// con los dedos también encoge el viewport visual y no debe mover la barra.
const searchFocused = ref(false)
const keyboardInset = ref(0)
function syncKeyboard() {
  const viewport = window.visualViewport
  keyboardInset.value = viewport && searchFocused.value && !isDesktop.value
    ? Math.max(0, Math.round(window.innerHeight - viewport.height - viewport.offsetTop))
    : 0
}
useEventListener(() => (import.meta.client ? window.visualViewport : null), ['resize', 'scroll'], syncKeyboard, { passive: true })
watch([searchFocused, isDesktop], syncKeyboard)

// `--mobile-nav-h`: lo que la barra ocupa desde el borde inferior (alto + separación en reposo, sin el teclado), para
// que bandejas, barras de selección y el relleno del contenido se apilen encima. Solo bajo `lg`: en escritorio se quita
// y manda el `0px` de `globals.css`, que también da el valor de reserva antes de medir.
watchEffect(() => {
  if (!import.meta.client) return
  const root = document.documentElement
  const el = header.value
  // `height` (ResizeObserver) solo avisa del cambio; se lee `offsetHeight`, el alto con borde ya redondeado.
  const size = height.value >= 0 && el ? el.offsetHeight : 0
  if (isDesktop.value || !el || size <= 0) {
    root.style.removeProperty('--mobile-nav-h')
    return
  }
  const bottom = Math.max(0, (Number.parseFloat(getComputedStyle(el).bottom) || 0) - keyboardInset.value)
  root.style.setProperty('--mobile-nav-h', `${Math.ceil(size + bottom)}px`)
})
onScopeDispose(() => {
  if (import.meta.client) document.documentElement.style.removeProperty('--mobile-nav-h')
})
</script>

<template>
  <!-- Desde `lg`, alto fijo: los avisos (AppToast, `lg:top-20`) se colocan justo debajo. -->
  <header
    ref="header"
    class="fixed inset-x-3 bottom-[calc(max(0.75rem,env(safe-area-inset-bottom))+var(--keyboard-inset,0px))] z-30 flex items-center gap-2 rounded-box border border-base-300 bg-base-100/95 p-2 shadow-lg backdrop-blur lg:sticky lg:inset-x-auto lg:bottom-auto lg:top-0 lg:h-16 lg:rounded-none lg:border-x-0 lg:border-t-0 lg:px-4 lg:py-0 lg:shadow-none"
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

    <form role="search" class="flex min-w-0 flex-1 justify-center" @submit.prevent="submitSearch">
      <!-- `min-h-11`: objetivo táctil ≥ 44 px en teléfono (T162, el campo medía 43 px). -->
      <label class="input min-h-11 w-full max-w-xl">
        <Icon name="lucide:search" class="size-4 opacity-60" aria-hidden="true" />
        <input
          ref="searchInput"
          v-model="search"
          type="search"
          class="grow"
          placeholder="Buscar archivos"
          aria-label="Buscar archivos"
          enterkeyhint="search"
          @focus="searchFocused = true"
          @blur="searchFocused = false"
        >
        <kbd class="kbd kbd-sm hidden lg:inline-flex" aria-hidden="true">/</kbd>
      </label>
    </form>
  </header>
</template>
