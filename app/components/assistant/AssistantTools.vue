<script setup lang="ts">
// «Herramientas» de la caja del asistente: un botón redondeado que abre hacia arriba un panel con la casilla «Buscar en la
// web» y, antes de marcarla, el aviso de que ese mensaje se enviará a Exa (o por qué no hay búsqueda). No es modal: se
// cierra con Escape (el foco vuelve al botón), al pulsar fuera o cuando el foco sale. Los clics no llegan a la caja
// (`@click.stop`), que si no llevaría el foco al texto.
const checked = defineModel<boolean>({ required: true })
defineProps<{
  /** Hay clave de Exa: sin ella la casilla va desactivada y el panel explica por qué. */
  available: boolean
  /** El asistente no está disponible: el botón no se usa. */
  disabled: boolean
}>()

const open = ref(false)
const root = useTemplateRef<HTMLElement>('root')
const trigger = useTemplateRef<HTMLButtonElement>('trigger')
const panel = useTemplateRef<HTMLElement>('panel')
const id = useId()
const noticeId = `${id}-notice`
const copy = messages.assistant.webSearch

// En `pointerdown` y en captura: se cierra antes de que el clic llegue a su destino, y aunque ese destino lo detenga.
useEventListener('pointerdown', (event) => {
  if (open.value && root.value && !event.composedPath().includes(root.value)) open.value = false
}, { capture: true, passive: true })

function leave(event: FocusEvent) {
  if (event.relatedTarget instanceof Node && !root.value?.contains(event.relatedTarget)) open.value = false
}

function escape() {
  if (!open.value) return
  open.value = false
  trigger.value?.focus()
}

// En pantallas bajas el panel puede abrirse fuera de la vista.
watch(open, (shown) => {
  if (shown) panel.value?.scrollIntoView({ block: 'nearest' })
}, { flush: 'post' })
</script>

<template>
  <div
    ref="root"
    class="dropdown dropdown-top shrink-0 cursor-auto"
    :class="open ? 'dropdown-open' : 'dropdown-close'"
    @click.stop
    @focusout="leave"
    @keydown.esc.stop="escape"
  >
    <button
      ref="trigger"
      type="button"
      class="btn rounded-full px-3"
      :class="checked ? 'btn-primary btn-soft' : 'btn-ghost'"
      :aria-expanded="open"
      :aria-controls="open ? id : undefined"
      :disabled="disabled"
      @click="open = !open"
    >
      <Icon :name="checked ? 'lucide:globe' : 'lucide:sliders-horizontal'" class="size-4" aria-hidden="true" />
      {{ copy.tools }}<span v-if="checked" class="sr-only">: {{ copy.label }}</span>
    </button>
    <!-- `mousedown.prevent`: pulsar el texto del panel no mueve el foco fuera (lo cerraría antes del clic en la etiqueta). -->
    <div
      v-if="open"
      :id="id"
      ref="panel"
      class="dropdown-content z-20 mb-2 max-h-[45dvh] w-72 max-w-[calc(100vw-4rem)] overflow-y-auto rounded-box border border-base-300 bg-base-100 p-3 text-left shadow-lg"
      @mousedown.prevent
    >
      <p :id="noticeId" class="text-sm text-base-content/80">{{ available ? copy.disclosure : copy.notConfigured }}</p>
      <label class="mt-1 flex min-h-11 items-center gap-3 font-medium" :class="available ? 'cursor-pointer' : 'cursor-not-allowed'">
        <input
          v-model="checked"
          class="checkbox checkbox-primary"
          type="checkbox"
          :disabled="!available || disabled"
          :aria-describedby="noticeId"
        >
        {{ copy.label }}
      </label>
    </div>
  </div>
</template>
