<script setup lang="ts">
// Conversación con scroll que se queda pegado al final (port de `ChatContainerRoot` de prompt-kit, sin `use-stick-to-bottom`).
// Mientras se esté al final, cada vez que el contenido crece (mensaje nuevo, texto transmitido) baja con él; si la persona
// sube, deja de seguirlo hasta que vuelva al final (a mano o con `ChatScrollButton`). El alto lo pone quien la usa (`class`).
// Ranuras: la predeterminada va dentro del área con scroll (normalmente un `ChatContainerContent`); `overlay` queda fuera
// del scroll, encima (para `ChatScrollButton`, posicionado con `absolute`).
const props = withDefaults(defineProps<{
  /** Nombre del registro de mensajes para lectores de pantalla. */
  label?: string
  /** Distancia al final (px) que todavía cuenta como «al final». */
  threshold?: number
  /**
   * `role="log"` anuncia cada cambio (implícito `aria-live="polite"`). Con `false` no lo hace: útil cuando el texto llega
   * a trozos y quien la usa anuncia la respuesta terminada en su propia región.
   */
  live?: boolean
}>(), { label: 'Conversación', threshold: 70, live: true })

const scroller = useTemplateRef<HTMLElement>('scroller')
const content = shallowRef<HTMLElement | null>(null)
const reducedMotion = usePreferredReducedMotion()

/** Seguir el final. Se apaga cuando la persona sube y se enciende al volver al final. */
const stick = ref(true)
const near = ref(true)
const isAtBottom = computed(() => stick.value || near.value)
let lastTop = 0

const distance = (el: HTMLElement) => el.scrollHeight - el.scrollTop - el.clientHeight

function scrollToBottom(behavior: ScrollBehavior = reducedMotion.value === 'reduce' ? 'auto' : 'smooth') {
  const el = scroller.value
  if (!el) return
  stick.value = true
  el.scrollTo({ top: el.scrollHeight, behavior })
}

function onScroll() {
  const el = scroller.value
  if (!el) return
  near.value = distance(el) <= props.threshold
  // Solo la persona sube: el scroll automático siempre baja.
  if (el.scrollTop < lastTop - 1 && !near.value) stick.value = false
  if (near.value) stick.value = true
  lastTop = el.scrollTop
}

function follow() {
  const el = scroller.value
  if (!el) return
  if (stick.value) scrollToBottom()
  else near.value = distance(el) <= props.threshold
}

useResizeObserver(() => [scroller.value, content.value].filter(Boolean) as HTMLElement[], follow)
onMounted(() => scrollToBottom('auto'))

provide(CHAT_SCROLL, {
  isAtBottom,
  scrollToBottom,
  focusLog: () => scroller.value?.focus({ preventScroll: true }),
  setContent: (el) => { content.value = el },
})

defineExpose({ scrollToBottom, isAtBottom })
</script>

<template>
  <div class="relative flex min-h-0 flex-col">
    <!-- `tabindex`: una región con scroll tiene que poder recorrerse con el teclado. Es `block`, no `flex`: en una fila
         flex el contenido se estira al alto del contenedor, ya no crece con los mensajes y el `ResizeObserver` no se
         entera de nada (la conversación dejaba de seguir el final). -->
    <div
      ref="scroller"
      role="log"
      :aria-label="label"
      :aria-live="live ? undefined : 'off'"
      tabindex="0"
      class="block min-h-0 flex-1 overflow-y-auto rounded-box outline-offset-2 focus-visible:outline-2 focus-visible:outline-primary"
      @scroll.passive="onScroll"
    >
      <slot />
    </div>
    <slot name="overlay" />
  </div>
</template>
