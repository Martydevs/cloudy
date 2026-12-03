<script setup lang="ts">
// Hoja inferior reutilizable: un `<dialog>` nativo (`showModal()`, como `ConfirmDialog`) que sube desde abajo al abrirse
// y baja al cerrarse. No sabe qué lleva dentro (ranura). El foco atrapado, Esc, el bloqueo del scroll de la página y la
// capa superior los da el propio diálogo (y la regla `:root:has(.modal[open])` de daisyUI): aquí no se gestiona `inert`.
//
// Quien la usa controla `open`; el botón de cerrar, el fondo y Esc solo emiten `close`. Al cerrar, el diálogo sigue
// abierto (`data-phase="closing"`) hasta que termina la transición de bajada: así la animación se ve y los avisos
// (`AppToast` + `useOpenModal`, que miran el atributo `open`) siguen dentro hasta el final.
const props = withDefaults(defineProps<{
  open: boolean
  title: string
  closeLabel?: string
  /** Selector de quien recibe el foco al cerrar si quien abrió la hoja ya no se ve (p. ej. un botón oculto al cambiar el ancho). */
  fallbackFocus?: string
}>(), { closeLabel: 'Cerrar', fallbackFocus: '' })

const emit = defineEmits<{ close: [] }>()

type Phase = 'closed' | 'open' | 'closing'

/** Por si `transitionend` no llega (pestaña oculta, transición interrumpida): algo más que los 0,3 s de la bajada. */
const CLOSE_FALLBACK_MS = 350
const FOCUS_RETRY_MS = 600
const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

const dialog = useTemplateRef<HTMLDialogElement>('dialog')
const box = useTemplateRef<HTMLElement>('box')
const body = useTemplateRef<HTMLElement>('body')
const closeButton = useTemplateRef<HTMLButtonElement>('closeButton')
const titleId = useId()
const phase = ref<Phase>('closed')
const reducedMotion = usePreferredReducedMotion()
let opener: HTMLElement | null = null

const { start: startFallback, stop: stopFallback } = useTimeoutFn(finishClose, CLOSE_FALLBACK_MS, { immediate: false })

/**
 * Foco inicial: lo marcado con `data-autofocus` en el contenido, si no su primer control y, si no hay, el botón de cerrar.
 * daisyUI anima `visibility` al abrir y un elemento todavía oculto no acepta el foco (con `prefers-reduced-motion` tarda
 * unos cuadros más): se reintenta cuadro a cuadro hasta que el foco queda puesto o vence el plazo, sin quitárselo a otro
 * control del contenido que la persona ya haya alcanzado.
 */
function focusContent(deadline = performance.now() + FOCUS_RETRY_MS) {
  if (phase.value !== 'open') return
  const scope = body.value
  const target = scope?.querySelector<HTMLElement>('[data-autofocus]') ?? scope?.querySelector<HTMLElement>(FOCUSABLE) ?? closeButton.value
  if (!target) return
  target.focus()
  const active = document.activeElement
  if (active === target || (active && active !== closeButton.value && scope?.contains(active))) return
  if (performance.now() < deadline) requestAnimationFrame(() => focusContent(deadline))
}

function show() {
  const el = dialog.value
  if (!el) return
  // Reabrir mientras bajaba: el diálogo nunca llegó a cerrarse, solo se invierte la transición.
  stopFallback()
  if (!el.open) {
    opener = document.activeElement instanceof HTMLElement ? document.activeElement : null
    el.showModal()
  }
  phase.value = 'open'
  nextTick(() => focusContent())
}

function restoreFocus() {
  const target = opener
  opener = null
  // `checkVisibility` no existe en navegadores antiguos: ahí se confía en quien abrió.
  const visible = !!target?.isConnected && (typeof target.checkVisibility !== 'function' || target.checkVisibility())
  if (target && visible) target.focus()
  else if (props.fallbackFocus) document.querySelector<HTMLElement>(props.fallbackFocus)?.focus()
}

/** Cierra de verdad. No hace nada si la hoja se reabrió entretanto (un `transitionend` o un plazo ya viejos). */
function finishClose() {
  if (phase.value !== 'closing') return
  stopFallback()
  phase.value = 'closed'
  if (dialog.value?.open) dialog.value.close()
  restoreFocus()
}

function hide() {
  if (!dialog.value?.open) {
    phase.value = 'closed'
    return
  }
  if (phase.value === 'closing') return
  phase.value = 'closing'
  // Sin animación no hay `transitionend` que esperar.
  if (reducedMotion.value === 'reduce') finishClose()
  else startFallback()
}

function onTransitionEnd(event: TransitionEvent) {
  if (event.target === box.value && event.propertyName === 'translate') finishClose()
}

/** El navegador cerró el diálogo por su cuenta (p. ej. un segundo Esc seguido): el estado se pone al día. */
function onNativeClose() {
  if (phase.value === 'closed') return
  stopFallback()
  phase.value = 'closed'
  restoreFocus()
  if (props.open) emit('close')
}

watch(() => props.open, open => (open ? show() : hide()), { flush: 'post' })
onMounted(() => {
  if (props.open) show()
})
// Desmontada a media transición o abierta: se cierra para no dejar la página bloqueada.
onBeforeUnmount(() => {
  stopFallback()
  phase.value = 'closed'
  if (dialog.value?.open) dialog.value.close()
})

defineExpose({ focusContent: () => focusContent() })
</script>

<template>
  <dialog
    ref="dialog"
    class="modal modal-bottom"
    :data-phase="phase"
    :aria-labelledby="titleId"
    @keydown.esc.prevent="emit('close')"
    @cancel.prevent="emit('close')"
    @close="onNativeClose"
  >
    <!-- El cuerpo es el que se desplaza, no la caja: una caja desplazable es enfocable y se quedaría con el foco inicial. -->
    <div ref="box" class="modal-box flex max-h-[90dvh] flex-col overflow-hidden p-0 motion-reduce:transition-none" @transitionend="onTransitionEnd">
      <div class="flex shrink-0 items-center gap-2 border-b border-base-300 py-2 pl-4 pr-2">
        <h2 :id="titleId" class="flex-1 text-lg font-semibold">{{ title }}</h2>
        <button ref="closeButton" type="button" class="btn btn-ghost btn-square" :aria-label="closeLabel" @click="emit('close')">
          <Icon name="lucide:x" class="size-5" aria-hidden="true" />
        </button>
      </div>
      <div ref="body" class="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))]">
        <slot />
      </div>
    </div>
    <div class="modal-backdrop">
      <button type="button" tabindex="-1" aria-hidden="true" @click="emit('close')">{{ closeLabel }}</button>
    </div>
  </dialog>
</template>

<style scoped>
/* Bajada: el diálogo sigue `open` (daisyUI lo mantiene visible y arriba) y solo la caja vuelve a salir por abajo. */
dialog[data-phase='closing'] {
  background-color: transparent;
}

dialog[data-phase='closing'] > .modal-box {
  translate: 0 100%;
}
</style>
