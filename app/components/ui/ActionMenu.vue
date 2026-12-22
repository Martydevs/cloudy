<script setup lang="ts">
export interface ActionMenuItem {
  key: string
  label: string
  icon: string
  danger?: boolean
  /** Si se indica, la opción es un enlace (p. ej. descargas). */
  href?: string
}

const props = defineProps<{
  label: string
  items: ActionMenuItem[]
  disabled?: boolean
  /** El menú se dibuja fuera de su contenedor (en `body`, posición fija): para tarjetas dentro de listas con desplazamiento, que lo recortarían. */
  floating?: boolean
}>()
const emit = defineEmits<{ select: [key: string] }>()

const open = ref(false)
// Abre hacia arriba cuando abajo no cabe (p. ej. una tarjeta pegada al borde inferior de la pantalla).
const openUp = ref(false)
const root = useTemplateRef<HTMLElement>('root')
const panel = useTemplateRef<HTMLElement>('panel')
const position = ref<Record<string, string>>({})
const menuId = useId()

onClickOutside(root, () => {
  open.value = false
}, { ignore: [panel] })

// Un menú flotante no sigue a su tarjeta: se cierra cuando el botón se mueve al desplazar, y al redimensionar. Un evento
// `scroll` que no movió el botón no lo cierra: el navegador lo entrega un cuadro después, así que el desplazamiento que
// trajo la tarjeta a la vista (foco, inercia del dedo, un clic que primero la desplaza) llegaría con el menú ya abierto.
let anchor: { top: number, right: number } | null = null
const closeFloatingOnScroll = () => {
  if (!props.floating) return
  const rect = root.value?.getBoundingClientRect()
  if (!rect || !anchor || Math.abs(rect.top - anchor.top) > 2 || Math.abs(rect.right - anchor.right) > 2) open.value = false
}
const closeFloating = () => {
  if (props.floating) open.value = false
}
useEventListener(() => (open.value ? window : undefined), 'scroll', closeFloatingOnScroll, { capture: true, passive: true })
useEventListener(() => (open.value ? window : undefined), 'resize', closeFloating)

// 44 px por opción + relleno, borde y separación del menú.
const OPTION_PX = 44
const MENU_CHROME_PX = 28

// Calcula dónde va el menú respecto a su botón: abre hacia arriba cuando abajo no cabe.
function place(rect: DOMRect, up: boolean) {
  anchor = { top: rect.top, right: rect.right }
  openUp.value = up
  // Flotante: anclado al borde derecho del botón, hacia abajo (o hacia arriba si no cabe).
  position.value = {
    right: `${Math.max(8, window.innerWidth - rect.right)}px`,
    ...(up ? { bottom: `${window.innerHeight - rect.top + 4}px` } : { top: `${rect.bottom + 4}px` }),
  }
}

async function toggle() {
  if (open.value || !root.value) {
    open.value = !open.value
    return
  }
  const rect = root.value.getBoundingClientRect()
  const below = window.innerHeight - rect.bottom
  place(rect, below < props.items.length * OPTION_PX + MENU_CHROME_PX && rect.top > below)
  open.value = true
  // La estimación supone 44 px por opción, pero las etiquetas largas ocupan dos líneas y el menú real es más alto:
  // ya dibujado se mide y, si se sale por abajo y arriba sí cabe, se voltea.
  await nextTick()
  const height = panel.value?.getBoundingClientRect().height ?? 0
  if (open.value && !openUp.value && height > below - 4 && height + 4 <= rect.top) place(rect, true)
}

function choose(key: string) {
  open.value = false
  emit('select', key)
}
</script>

<template>
  <div ref="root" class="dropdown dropdown-end" :class="{ 'dropdown-open': open, 'dropdown-top': openUp }" @keydown.esc.stop="open = false">
    <button
      type="button"
      class="btn btn-ghost btn-square"
      :aria-label="label"
      :disabled="disabled"
      aria-haspopup="menu"
      :aria-expanded="open"
      :aria-controls="open ? menuId : undefined"
      @click.stop.prevent="toggle"
    >
      <Icon name="lucide:ellipsis" class="size-5" aria-hidden="true" />
    </button>
    <!-- El `<Teleport>` solo se monta con el menú abierto: así no deja anclas en `body` durante el SSR (que se
         desordenaban respecto a las de `AppSidebar` cuando la lista cargaba en `onServerPrefetch`). -->
    <Teleport v-if="open" to="body" :disabled="!floating">
      <ul
        :id="menuId"
        ref="panel"
        role="menu"
        class="menu z-30 w-52 rounded-box border border-base-300 bg-base-100 p-2 shadow-lg"
        :class="floating ? 'fixed z-50' : ['dropdown-content', openUp ? 'mb-1' : 'mt-1']"
        :style="floating ? position : undefined"
        @keydown.esc.stop="open = false"
      >
        <li v-for="item in items" :key="item.key" role="none">
          <a
            v-if="item.href"
            :href="item.href"
            role="menuitem"
            class="min-h-11"
            download
            @click="open = false"
          >
            <Icon :name="item.icon" class="size-4" aria-hidden="true" />
            {{ item.label }}
          </a>
          <button
            v-else
            type="button"
            role="menuitem"
            class="min-h-11"
            :class="{ 'text-error': item.danger }"
            @click.stop.prevent="choose(item.key)"
          >
            <Icon :name="item.icon" class="size-4" aria-hidden="true" />
            {{ item.label }}
          </button>
        </li>
      </ul>
    </Teleport>
  </div>
</template>
